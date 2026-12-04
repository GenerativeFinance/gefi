"""GF-M39 follow-up: seeded timing scenarios and forecast error around fund-cash-1.0.0.

Selectable modes: 'deterministic' runs the unchanged slice-1 engine once;
'seeded_timing' shifts planned investment/call and distribution/exit bundles by
whole-period delays drawn from declared discrete distributions with a
self-contained 64-bit LCG, re-running slice 1 unchanged for every scenario.
Forecast error compares a slice-1 plan with supplied realised observations.
"""

from __future__ import annotations

import copy
from fractions import Fraction
from math import ceil

from .fund_cash import fund_cash_flow
from .reference_common import (NumericalError, amount, blocked, day, decimal, fields,
                               identity, integer, metadata, nonnegative, ratio)

VERSION = 'fund-cash-scenarios-1.0.0'
LCG_MULTIPLIER = 6364136223846793005  # Knuth MMIX constants, modulus 2**64
LCG_INCREMENT = 1442695040888963407
LCG_MODULUS = 2 ** 64
INVESTMENT_KEYS = ('ordinaryCallMinor', 'recallCallMinor', 'investmentsMinor', 'recycledInvestmentMinor')
DISTRIBUTION_KEYS = ('portfolioDistributionsMinor', 'lpDistributionsMinor',
                     'recallableLpDistributionsMinor', 'retainedForRecyclingMinor')
METRICS = ('maxFundingGapMinor', 'minClosingCashMinor', 'totalCalledMinor',
           'totalDistributedMinor', 'endingUnfundedOriginalCommitmentMinor')
UNITS = {'money': 'integer minor units of base.currency as decimal strings',
         'delay': 'whole slice-1 periods (non-negative)', 'weight': 'exact probability ratio',
         'quantile': 'exact probability ratio, nearest-rank order statistic'}


class Lcg:
    """state' = (6364136223846793005 * state + 1442695040888963407) mod 2**64."""

    def __init__(self, seed):
        self.state = seed % LCG_MODULUS

    def draw(self, cumulative):
        """Advance once; return index of first cumulative weight w with state/2**64 < w."""
        self.state = (LCG_MULTIPLIER * self.state + LCG_INCREMENT) % LCG_MODULUS
        u = Fraction(self.state, LCG_MODULUS)
        return next(i for i, w in enumerate(cumulative) if u < w)


def _delays(value, field):
    if not isinstance(value, list) or not 1 <= len(value) <= 20:
        raise NumericalError('DELAY_DISTRIBUTION', field)
    rows, seen = [], set()
    for entry in value:
        fields(entry, 'delayPeriods weight', field)
        delay = integer(entry['delayPeriods'], 0, 120, field)
        weight = decimal(entry['weight'], field)
        if delay in seen:
            raise NumericalError('DUPLICATE_DELAY', field)
        if weight <= 0:
            raise NumericalError('NONPOSITIVE_WEIGHT', field)
        seen.add(delay)
        rows.append((delay, weight))
    if sum(w for _, w in rows) != 1:
        raise NumericalError('WEIGHTS_SUM', field)
    cumulative, running = [], Fraction(0)
    for _, weight in rows:
        running += weight
        cumulative.append(running)
    return [d for d, _ in rows], cumulative, [{'delayPeriods': d, 'weight': ratio(w)} for d, w in rows]


def _quantiles(value):
    if not isinstance(value, list) or not 1 <= len(value) <= 20:
        raise NumericalError('QUANTILES', 'quantiles')
    result = []
    for text in value:
        p = decimal(text, 'quantiles')
        if not 0 < p <= 1 or text in [t for t, _ in result]:
            raise NumericalError('QUANTILES', 'quantiles')
        result.append((text, p))
    return result


def _summary(plan, config):
    periods = plan['periods']
    return {
        'planStatus': plan['computationStatus'],
        'maxFundingGapMinor': str(max(int(p['fundingGapMinor']) for p in periods)),
        'minClosingCashMinor': str(min(int(p['closingCashMinor']) for p in periods)),
        'totalCalledMinor': str(sum(int(p['ordinaryCallMinor']) + int(p['recallCallMinor'])
                                    for p in config['periods'])),
        'totalDistributedMinor': str(sum(int(p['lpDistributionsMinor']) for p in config['periods'])),
        'endingUnfundedOriginalCommitmentMinor': plan['endingUnfundedOriginalCommitmentMinor'],
    }


def _scenario(base, items, delays):
    """Shift each item bundle; bundles landing beyond the last period are dropped and counted."""
    config = copy.deepcopy(base)
    count = len(config['periods'])
    totals = [{k: 0 for k in INVESTMENT_KEYS + DISTRIBUTION_KEYS} for _ in range(count)]
    beyond = {'investmentCallItems': 0, 'distributionExitItems': 0, 'droppedCallMinor': 0,
              'droppedInvestmentsMinor': 0, 'droppedPortfolioDistributionsMinor': 0,
              'droppedLpDistributionsMinor': 0}
    for (index, kind), delay in zip(items, delays):
        keys = INVESTMENT_KEYS if kind == 'investment_call' else DISTRIBUTION_KEYS
        source = base['periods'][index]
        target = index + delay
        if target >= count:
            if kind == 'investment_call':
                beyond['investmentCallItems'] += 1
                beyond['droppedCallMinor'] += int(source['ordinaryCallMinor']) + int(source['recallCallMinor'])
                beyond['droppedInvestmentsMinor'] += int(source['investmentsMinor'])
            else:
                beyond['distributionExitItems'] += 1
                beyond['droppedPortfolioDistributionsMinor'] += int(source['portfolioDistributionsMinor'])
                beyond['droppedLpDistributionsMinor'] += int(source['lpDistributionsMinor'])
            continue
        for key in keys:
            totals[target][key] += int(source[key])
    for period, total in zip(config['periods'], totals):
        period.update({key: str(value) for key, value in total.items()})
    beyond = {k: (str(v) if k.startswith('dropped') else v) for k, v in beyond.items()}
    try:
        plan = fund_cash_flow(config)
    except NumericalError as error:
        return {'status': 'infeasible_shifted_plan', 'errorCode': error.code,
                'errorField': error.field, 'beyondTerm': beyond, **{m: None for m in METRICS},
                'planStatus': None}
    return {'status': 'computed', 'errorCode': None, 'errorField': None,
            'beyondTerm': beyond, **_summary(plan, config)}


def _dispersion(scenarios, quantiles):
    computed = [s for s in scenarios if s['status'] == 'computed']
    if not computed:
        return {'status': 'unavailable_no_feasible_scenarios', 'scenarioCount': 0, 'metrics': None}
    n, metrics = len(computed), {}
    for metric in METRICS:
        values = sorted(int(s[metric]) for s in computed)
        metrics[metric] = {
            'min': str(values[0]), 'max': str(values[-1]),
            'quantiles': [{'p': text, 'rank': ceil(p * n), 'value': str(values[ceil(p * n) - 1])}
                          for text, p in quantiles]}
    return {'status': 'computed', 'method': 'nearest_rank_rank_ceil_p_times_n_over_feasible_scenarios',
            'scenarioCount': n, 'metrics': metrics}


def fund_cash_scenarios(c: dict) -> dict:
    """Deterministic or seeded-timing scenarios over the unchanged slice-1 engine."""
    fields(c, 'requestedAssurance mode base timing', 'fundCashScenarios')
    meta = metadata(c, 'GF-M39', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if c['mode'] not in ('deterministic', 'seeded_timing'):
        raise NumericalError('SCENARIO_MODE', 'mode')
    base_plan = fund_cash_flow(c['base'])  # validates the base plan; invalid base raises
    common = {**meta, 'mode': c['mode'], 'units': UNITS, 'currency': c['base']['currency'],
              'minorDigits': c['base']['minorDigits'], 'callNotices': 'not_issued_forecast_only',
              'baseline': _summary(base_plan, c['base'])}
    if c['mode'] == 'deterministic':
        if c['timing'] is not None:
            raise NumericalError('TIMING_NOT_APPLICABLE', 'timing')
        return {**common, 'computationStatus': 'computed_provisional', 'plan': base_plan,
                'scenarios': None, 'dispersion': {'status': 'not_applicable_deterministic'}}
    t = c['timing']
    fields(t, 'seed scenarioCount investmentDelays distributionDelays quantiles', 'timing')
    seed = integer(t['seed'], 0, 2 ** 63 - 1, 'seed')
    count = integer(t['scenarioCount'], 1, 1000, 'scenarioCount')
    inv_values, inv_cum, inv_echo = _delays(t['investmentDelays'], 'investmentDelays')
    dist_values, dist_cum, dist_echo = _delays(t['distributionDelays'], 'distributionDelays')
    quantiles = _quantiles(t['quantiles'])
    items = []
    for index, period in enumerate(c['base']['periods']):
        for kind, keys in (('investment_call', INVESTMENT_KEYS), ('distribution_exit', DISTRIBUTION_KEYS)):
            if any(int(period[key]) for key in keys):
                items.append((index, kind))
    generator, scenarios = Lcg(seed), []
    for number in range(count):
        delays = [inv_values[generator.draw(inv_cum)] if kind == 'investment_call'
                  else dist_values[generator.draw(dist_cum)] for _, kind in items]
        row = _scenario(c['base'], items, delays)
        scenarios.append({'scenarioIndex': number, 'sampledDelayPeriods': delays, **row})
    feasible = [s for s in scenarios if s['status'] == 'computed']
    return {
        **common, 'computationStatus': 'computed_provisional',
        'generator': {'algorithm': 'lcg64', 'multiplier': str(LCG_MULTIPLIER),
                      'increment': str(LCG_INCREMENT), 'modulus': '2^64', 'seed': seed,
                      'drawRule': 'advance then pick first delay with state/2^64 < cumulative weight',
                      'drawOrder': 'scenario, then timingItems order'},
        'investmentDelays': inv_echo, 'distributionDelays': dist_echo,
        'timingItems': [{'itemIndex': i, 'periodIndex': p, 'kind': k} for i, (p, k) in enumerate(items)],
        'beyondTermPolicy': 'dropped_from_scenario_and_counted',
        'scenarioCount': count, 'feasibleScenarioCount': len(feasible),
        'infeasibleScenarioCount': count - len(feasible),
        'unfundedScenarioCount': sum(s['planStatus'] == 'unfunded_plan' for s in feasible),
        'scenarios': scenarios, 'dispersion': _dispersion(scenarios, quantiles),
        'plan': None,
    }


def _forecast_periods(forecast):
    fields(forecast, 'kind value', 'forecast')
    if forecast['kind'] == 'plan_config':
        plan, source = fund_cash_flow(forecast['value']), 'recomputed_from_plan_config'
    elif forecast['kind'] == 'plan_output':
        plan, source = forecast['value'], 'caller_supplied_plan_output_not_recomputed'
        if (not isinstance(plan, dict) or plan.get('model') != 'GF-M39'
                or plan.get('modelVersion') != 'fund-cash-1.0.0'
                or not isinstance(plan.get('periods'), list) or not 1 <= len(plan['periods']) <= 120):
            raise NumericalError('FORECAST_SOURCE', 'forecast')
    else:
        raise NumericalError('FORECAST_SOURCE', 'forecast.kind')
    rows = []
    for period in plan['periods']:
        if not isinstance(period, dict) or not isinstance(period.get('lps'), list):
            raise NumericalError('FORECAST_SOURCE', 'forecast.periods')
        start, end = day(period.get('startDate'), 'forecast.periods'), day(period.get('endExclusive'), 'forecast.periods')
        called = distributed = 0
        for lp in period['lps']:
            if not isinstance(lp, dict):
                raise NumericalError('FORECAST_SOURCE', 'forecast.lps')
            called += amount(lp.get('ordinaryCallMinor'), 'forecast.lps') + amount(lp.get('recallCallMinor'), 'forecast.lps')
            distributed += amount(lp.get('distributionMinor'), 'forecast.lps')
        rows.append((start, end, called, distributed))
    return plan, source, rows


def fund_cash_forecast_error(c: dict) -> dict:
    """Exact realised-minus-forecast errors per matched period start; nothing imputed."""
    fields(c, 'requestedAssurance forecast currency minorDigits observationCutoffExclusive observations',
           'fundCashForecastError')
    meta = metadata(c, 'GF-M39', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    plan, source, rows = _forecast_periods(c['forecast'])
    if c['currency'] != plan.get('currency') or c['minorDigits'] != plan.get('minorDigits'):
        raise NumericalError('CURRENCY_MISMATCH', 'currency')
    cutoff = day(c['observationCutoffExclusive'], 'observationCutoffExclusive')
    if not isinstance(c['observations'], list) or len(c['observations']) > 240:
        raise NumericalError('OBSERVATION_LIMIT', 'observations')
    forecast = {start: (end, called, dist) for start, end, called, dist in rows}
    realised = {}
    for obs in c['observations']:
        fields(obs, 'period calledMinor distributedMinor sourceRef', 'observation')
        start = day(obs['period'], 'observation.period')
        identity(obs['sourceRef'], 'observation.sourceRef')
        values = (nonnegative(obs['calledMinor'], 'calledMinor'),
                  nonnegative(obs['distributedMinor'], 'distributedMinor'))
        if start in realised:
            raise NumericalError('DUPLICATE_OBSERVATION', 'observation.period')
        if start >= cutoff or (start in forecast and forecast[start][0] > cutoff):
            raise NumericalError('LOOK_AHEAD', 'observation.period')
        realised[start] = (values, obs['sourceRef'])
    matched, unmatched_forecast, cumulative = [], [], [0, 0]
    for start, end, called, dist in rows:
        if start not in realised:
            reason = 'no_realised_observation' if end <= cutoff else 'not_observable_before_cutoff'
            unmatched_forecast.append({'period': start.isoformat(), 'reason': reason})
            continue
        (r_called, r_dist), ref = realised[start]
        errors = (r_called - called, r_dist - dist)
        cumulative = [cumulative[0] + errors[0], cumulative[1] + errors[1]]
        matched.append({'period': start.isoformat(), 'endExclusive': end.isoformat(), 'sourceRef': ref,
                        'forecastCalledMinor': str(called), 'realisedCalledMinor': str(r_called),
                        'calledErrorMinor': str(errors[0]), 'cumulativeCalledErrorMinor': str(cumulative[0]),
                        'forecastDistributedMinor': str(dist), 'realisedDistributedMinor': str(r_dist),
                        'distributedErrorMinor': str(errors[1]),
                        'cumulativeDistributedErrorMinor': str(cumulative[1])})
    unmatched_realised = [{'period': s.isoformat(), 'sourceRef': realised[s][1], 'reason': 'no_forecast_period_start'}
                          for s in sorted(realised) if s not in forecast]
    n = len(matched)

    def mae(key):
        return ratio(Fraction(sum(abs(int(m[key])) for m in matched), n)) if n else None

    return {
        **meta, 'computationStatus': 'computed_provisional' if n else 'unavailable_no_matched_periods',
        'forecastSource': source, 'forecastModelVersion': plan['modelVersion'],
        'callNotices': 'not_issued_forecast_only', 'currency': c['currency'], 'minorDigits': c['minorDigits'],
        'units': {'money': 'integer minor units as decimal strings', 'mae': 'exact ratio of minor units per matched period',
                  'error': 'realised minus forecast'},
        'matchingRule': 'observation.period equals forecast period startDate; forecast called = ordinary + recall '
                        'requested calls; forecast distributed = LP distributions',
        'observationCutoffExclusive': cutoff.isoformat(),
        'matchedPeriodCount': n, 'periods': matched,
        'meanAbsoluteError': {'calledMinor': mae('calledErrorMinor'), 'distributedMinor': mae('distributedErrorMinor')},
        'cumulativeError': {'calledMinor': str(cumulative[0]) if n else None,
                            'distributedMinor': str(cumulative[1]) if n else None},
        'unmatchedForecastPeriods': unmatched_forecast, 'unmatchedRealisedPeriods': unmatched_realised,
    }
