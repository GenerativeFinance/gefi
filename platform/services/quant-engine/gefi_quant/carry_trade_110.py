"""Carry 1.1 research entry point with exact positive-accrual domain checks."""
from fractions import Fraction

from .carry_trade import BASIS, carry_trade as _historical, positive, rate, year_fraction
from .cash import NumericalError, day, integer
from .reference_common import blocked, decimal, fields, metadata
from .strategy_common import notional

VERSION = 'carry-trade-1.1.0'
LEGS = {'base': 'baseRate', 'quote': 'quoteRate'}
QUOTE_FIELDS = 'asOf quotedOn maturity spot forwardOutright baseRate quoteRate maxQuoteAgeDays maxBasisBps'


def _check_factor(increment, field, start, end):
    if 1 + increment <= 0:
        raise NumericalError('NONPOSITIVE_ACCRUAL_FACTOR', f'{field}@{start}..{end}')


def _interval_increments(rates, counts, start, end, paths):
    growth = {leg: rates[leg] * year_fraction(start, end, counts[leg]) for leg in LEGS}
    for leg in LEGS:
        _check_factor(growth[leg], paths[leg], start, end)
    return growth


def _marks_are_applicable(request, start, quoted_on):
    quote = request['quote']
    max_age = integer(quote['maxQuoteAgeDays'], 0, 30, 'quote.maxQuoteAgeDays')
    if (start - quoted_on).days > max_age:
        return False
    p = request['position']
    fields(p, 'baseNotional capitalQuote maxLeverage hedged hedgeCostBps entryCostBps exitCostBps', 'position')
    quote_notional = notional(p['baseNotional'], 'position.baseNotional') * positive(quote['spot'], 'quote.spot')
    return quote_notional / notional(p['capitalQuote'], 'position.capitalQuote') <= positive(
        p['maxLeverage'], 'position.maxLeverage')


def _validate_marks(marks, rates, counts, start, maturity):
    if not isinstance(marks, list) or not 1 <= len(marks) <= 2000:
        raise NumericalError('MARK_COUNT', 'marks')
    previous = start
    current_rates = rates
    paths = {leg: f'quote.{key}' for leg, key in LEGS.items()}
    accumulated = dict.fromkeys(LEGS, Fraction(0))
    for i, mark in enumerate(marks):
        fields(mark, 'date spot baseRate quoteRate', f'marks.{i}')
        when = day(mark['date'], 'marks.date')
        if not previous < when <= maturity:
            raise NumericalError('MARK_DATES', 'marks.date')
        increments = _interval_increments(current_rates, counts, previous, when, paths)
        for leg in LEGS:
            # The original accounting accrues each period on its opening notional,
            # so the realised factor adds simple accruals across mark intervals.
            accumulated[leg] += increments[leg]
            _check_factor(accumulated[leg], f'marks.{i}.{leg}CumulativeAccrual', start, when)
        paths = {leg: f'marks.{i}.{key}' for leg, key in LEGS.items()}
        current_rates = {leg: rate(mark[key], f'marks.{key}') for leg, key in LEGS.items()}
        previous = when


def _validate_scenarios(scenarios, rates, counts, start, maturity):
    if not isinstance(scenarios, list) or not 1 <= len(scenarios) <= 20:
        raise NumericalError('SCENARIO_COUNT', 'scenarios')
    for i, scenario in enumerate(scenarios):
        fields(scenario, 'id spotMove baseRateShiftBps quoteRateShiftBps volatilityMultiplier', f'scenarios.{i}')
        paths = {leg: f'scenarios.{i}.{key}ShiftBps' for leg, key in LEGS.items()}
        shifted = {leg: rates[leg] + decimal(scenario[f'{key}ShiftBps'], paths[leg]) / 10000
                   for leg, key in LEGS.items()}
        _interval_increments(shifted, counts, start, maturity, paths)


def carry_trade(request):
    fields(request, 'pair dayCounts quote position marks scenarios risk minorDigits requestedAssurance', 'carryTrade')
    meta = metadata(request, 'GF-M56', VERSION)
    if request['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    quote, day_counts = request['quote'], request['dayCounts']
    fields(quote, QUOTE_FIELDS, 'quote')
    fields(day_counts, 'base quote', 'dayCounts')
    if any(day_counts[leg] not in BASIS for leg in LEGS):
        raise NumericalError('DAY_COUNT', 'dayCounts')
    start, quoted_on, maturity = (day(quote[key], f'quote.{key}') for key in ('asOf', 'quotedOn', 'maturity'))
    if quoted_on > start or maturity <= start:
        raise NumericalError('QUOTE_DATES', 'quote')
    rates = {leg: rate(quote[key], f'quote.{key}') for leg, key in LEGS.items()}
    _interval_increments(rates, day_counts, start, maturity, {leg: f'quote.{key}' for leg, key in LEGS.items()})
    if _marks_are_applicable(request, start, quoted_on):
        _validate_marks(request['marks'], rates, day_counts, start, maturity)
        _validate_scenarios(request['scenarios'], rates, day_counts, start, maturity)
    return {**_historical(request), **meta}
