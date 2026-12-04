"""GF-M56 FX forward carry: exact accrual, CIP check, carry vs mark-to-market and stress.

Bounded numerical slice for one explicit asset family (FX). Spot is quoted as
quote-currency units per one base-currency unit. The carry position holds a
base-currency deposit funded by a quote-currency loan. Accrued carry, funding
cost and spot mark-to-market are reported separately; the hedged variant
locks the quoted forward and pays the declared hedge cost, so it does not
remove exchange-rate risk for free.
"""
from fractions import Fraction as F
import math
from .reference_common import fields, identity, decimal, metadata, blocked, integer, posted, ratio, NumericalError
from .strategy_common import max_drawdown, notional as amount_value
from .cash import day

VERSION = 'carry-trade-1.0.0'
BASIS = {'ACT/360': 360, 'ACT/365F': 365}


def year_fraction(start, end, convention):
    if convention not in BASIS:
        raise NumericalError('DAY_COUNT', 'dayCount')
    return F((end - start).days, BASIS[convention])


def positive(value, field):
    result = decimal(value, field)
    if result <= 0:
        raise NumericalError('NONPOSITIVE_VALUE', field)
    return result


def rate(value, field):
    result = decimal(value, field)
    if not -F(1, 10) <= result <= 1:
        raise NumericalError('RATE_RANGE', field)
    return result


def cip_forward(spot, base_rate, quote_rate, tau_base, tau_quote):
    """Covered-interest-parity outright: S * (1 + r_quote*tau_quote) / (1 + r_base*tau_base)."""
    return spot * (1 + quote_rate * tau_quote) / (1 + base_rate * tau_base)


def carry_trade(c):
    fields(c, 'pair dayCounts quote position marks scenarios risk minorDigits requestedAssurance', 'carryTrade')
    meta = metadata(c, 'GF-M56', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    fields(c['pair'], 'base quote', 'pair')
    base, quote_ccy = identity(c['pair']['base'], 'pair.base'), identity(c['pair']['quote'], 'pair.quote')
    if base == quote_ccy:
        raise NumericalError('SAME_CURRENCY', 'pair')
    fields(c['dayCounts'], 'base quote', 'dayCounts')
    dc_base, dc_quote = c['dayCounts']['base'], c['dayCounts']['quote']
    if dc_base not in BASIS or dc_quote not in BASIS:
        raise NumericalError('DAY_COUNT', 'dayCounts')
    minor = integer(c['minorDigits'], 0, 6, 'minorDigits')
    q = c['quote']
    fields(q, 'asOf quotedOn maturity spot forwardOutright baseRate quoteRate maxQuoteAgeDays maxBasisBps', 'quote')
    as_of, quoted_on, maturity = day(q['asOf'], 'quote.asOf'), day(q['quotedOn'], 'quote.quotedOn'), day(q['maturity'], 'quote.maturity')
    if quoted_on > as_of or maturity <= as_of:
        raise NumericalError('QUOTE_DATES', 'quote')
    max_age = integer(q['maxQuoteAgeDays'], 0, 30, 'quote.maxQuoteAgeDays')
    spot, fwd = positive(q['spot'], 'quote.spot'), positive(q['forwardOutright'], 'quote.forwardOutright')
    rb, rq = rate(q['baseRate'], 'quote.baseRate'), rate(q['quoteRate'], 'quote.quoteRate')
    max_basis = decimal(q['maxBasisBps'], 'quote.maxBasisBps')
    p = c['position']
    fields(p, 'baseNotional capitalQuote maxLeverage hedged hedgeCostBps entryCostBps exitCostBps', 'position')
    notional = amount_value(p['baseNotional'], 'position.baseNotional')
    capital = amount_value(p['capitalQuote'], 'position.capitalQuote')
    max_leverage = positive(p['maxLeverage'], 'position.maxLeverage')
    if type(p['hedged']) is not bool:
        raise NumericalError('INPUT_TYPE', 'position.hedged')
    hedge_bps, entry_bps, exit_bps = (decimal(p[k], 'position.' + k) for k in ('hedgeCostBps', 'entryCostBps', 'exitCostBps'))
    if min(hedge_bps, entry_bps, exit_bps) < 0:
        raise NumericalError('NEGATIVE_COST', 'position')
    fields(c['risk'], 'annualVolatility tailZ', 'risk')
    vol = positive(c['risk']['annualVolatility'], 'risk.annualVolatility')
    tail_z = positive(c['risk']['tailZ'], 'risk.tailZ')

    tau_b, tau_q = year_fraction(as_of, maturity, dc_base), year_fraction(as_of, maturity, dc_quote)
    theory = cip_forward(spot, rb, rq, tau_b, tau_q)
    basis_bps = (fwd / theory - 1) * 10000
    quote_value = notional * spot
    leverage = quote_value / capital
    common = {**meta, 'assetFamily': 'fx_forward_carry', 'pair': f'{base}/{quote_ccy}',
              'units': {'spot': f'{quote_ccy}_per_{base}', 'amounts': quote_ccy, 'rates': 'annual_simple_fraction',
                        'carry': 'basis_points_of_quote_notional', 'returns': 'fraction_of_capital'},
              'horizon': {'start': q['asOf'], 'end': q['maturity'], 'baseYearFraction': ratio(tau_b), 'quoteYearFraction': ratio(tau_q)},
              'roundingPolicy': f'exact_rational_internal; posted_{quote_ccy}_minor_half_even_{minor}_digits',
              'permittedUse': 'research_signal_and_risk_only_not_execution',
              'quoteAgeDays': (as_of - quoted_on).days, 'leverage': float(leverage)}
    if (as_of - quoted_on).days > max_age:
        return {**common, 'computationStatus': 'unavailable_stale_quote', 'result': None}
    if leverage > max_leverage:
        return {**common, 'computationStatus': 'infeasible_leverage', 'maxLeverage': float(max_leverage), 'result': None}

    forward_carry_bps = (spot / fwd - 1) * 10000
    expected_deposit = notional * rb * tau_b            # base currency interest
    expected_funding = quote_value * rq * tau_q         # quote currency interest
    expected_carry_quote = expected_deposit * spot - expected_funding
    entry_cost = quote_value * entry_bps / 10000

    marks = c['marks']
    if not isinstance(marks, list) or not 1 <= len(marks) <= 2000:
        raise NumericalError('MARK_COUNT', 'marks')
    prev_date, prev_spot = as_of, spot
    daily, exact_pnl, carry_total, funding_total, mtm_total, deposit_base = [], [], F(0), F(0), F(0), F(0)
    for m in marks:
        fields(m, 'date spot baseRate quoteRate', 'marks')
        d = day(m['date'], 'marks.date')
        if d <= prev_date or d > maturity:
            raise NumericalError('MARK_DATES', 'marks.date')
        s = positive(m['spot'], 'marks.spot')
        # Accrual over (prev_date, d] at the rates fixed at the start of the interval.
        r_b = rb if not daily else daily[-1]['_rb']
        r_q = rq if not daily else daily[-1]['_rq']
        accrued_base = notional * r_b * year_fraction(prev_date, d, dc_base)
        deposit_base += accrued_base
        carry_quote = accrued_base * s
        funding = quote_value * r_q * year_fraction(prev_date, d, dc_quote)
        mtm = notional * (s - prev_spot) + (deposit_base - accrued_base) * (s - prev_spot)
        exact_pnl.append(carry_quote - funding + mtm)
        carry_total += carry_quote
        funding_total += funding
        mtm_total += mtm
        daily.append({'date': m['date'], 'spot': float(s), 'accruedCarry': float(carry_quote), 'fundingCost': float(funding),
                      'markToMarket': float(mtm), 'pnl': float(carry_quote - funding + mtm),
                      '_rb': rate(m['baseRate'], 'marks.baseRate'), '_rq': rate(m['quoteRate'], 'marks.quoteRate')})
        prev_date, prev_spot = d, s
    end_spot = prev_spot
    exit_cost = notional * end_spot * exit_bps / 10000
    unhedged = carry_total - funding_total + mtm_total - entry_cost - exit_cost
    path, total = [], -entry_cost
    for row, pnl in zip(daily, exact_pnl):
        total += pnl
        path.append(float(total))
        del row['_rb'], row['_rq']
    # Hedged: base deposit + interest sold forward at the quoted outright; repay quote loan with interest.
    hedge_cost = quote_value * hedge_bps / 10000
    hedged = notional * (1 + rb * tau_b) * fwd - quote_value * (1 + rq * tau_q) - hedge_cost - entry_cost
    # Currency-conversion identity: base holdings (principal + all accrued interest) valued at the
    # final spot, less the quote principal and quote funding interest, must equal the daily sum.
    identity_residual = sum(exact_pnl) - ((notional + deposit_base) * end_spot - quote_value - funding_total)

    sigma_h = float(vol) * math.sqrt(float(tau_q))
    scenarios = []
    if not isinstance(c['scenarios'], list) or not 1 <= len(c['scenarios']) <= 20:
        raise NumericalError('SCENARIO_COUNT', 'scenarios')
    for sc in c['scenarios']:
        fields(sc, 'id spotMove baseRateShiftBps quoteRateShiftBps volatilityMultiplier', 'scenarios')
        move = decimal(sc['spotMove'], 'scenarios.spotMove')
        if move <= -1:
            raise NumericalError('VALUE_RANGE', 'scenarios.spotMove')
        srb, srq = rb + decimal(sc['baseRateShiftBps'], 'scenarios') / 10000, rq + decimal(sc['quoteRateShiftBps'], 'scenarios') / 10000
        mult = positive(sc['volatilityMultiplier'], 'scenarios.volatilityMultiplier')
        s_end = spot * (1 + move)
        carry = notional * srb * tau_b * s_end - quote_value * srq * tau_q
        mtm = notional * (s_end - spot)
        tail = float(quote_value) * sigma_h * float(mult) * float(tail_z)
        pnl = carry + mtm - entry_cost - notional * s_end * exit_bps / 10000
        scenarios.append({'id': identity(sc['id'], 'scenarios.id'), 'carry': float(carry), 'markToMarket': float(mtm),
                          'netPnl': float(pnl), 'netReturn': float(pnl / capital), 'tailLossAtDeclaredZ': tail,
                          'netPnlMinor': str(posted(pnl * 10 ** minor))})
    return {**common, 'computationStatus': 'computed_provisional',
            'cip': {'theoreticalForward': float(theory), 'quotedForward': float(fwd), 'basisBps': float(basis_bps),
                    'withinTolerance': abs(basis_bps) <= max_basis},
            'expected': {'forwardImpliedCarryBps': float(forward_carry_bps),
                         'annualisedCarryBps': float(forward_carry_bps / tau_q),
                         'carryQuote': float(expected_carry_quote),
                         'volatilityAdjustedCarry': float(expected_carry_quote) / (float(quote_value) * sigma_h)},
            'realised': {'accruedCarry': float(carry_total), 'fundingCost': float(funding_total),
                         'markToMarket': float(mtm_total), 'entryCost': float(entry_cost), 'exitCost': float(exit_cost),
                         'totalNetPnl': float(unhedged), 'totalNetPnlMinor': str(posted(unhedged * 10 ** minor)),
                         'totalNetReturn': float(unhedged / capital), 'maxDrawdown': max_drawdown([0.0] + path),
                         'decompositionResidual': ratio(identity_residual), 'daily': daily},
            'hedged': {'requested': p['hedged'], 'netPnl': float(hedged), 'hedgeCost': float(hedge_cost),
                       'note': 'locks quoted forward; residual equals CIP basis less costs'},
            'scenarios': scenarios,
            'limitations': ['Single FX carry position; bond and futures carry are different definitions and are not covered',
                            'Caller-supplied quotes and marks; no market data provenance is verified',
                            'Normal tail loss is a declared-z sensitivity, not a forecast',
                            'Full GF-M56 experiment not_run; complete-workload proof unsupported']}
