"""GF-M39 slice 4: call-date distributions and per-period scenario dispersion.

`fund_cash_dispersion` runs the unchanged seeded-timing generator of
fund-cash-scenarios-1.0.0, rebuilds each scenario's shifted plan from the
reported timing items and sampled delays, re-runs the unchanged slice-1 engine
(fund-cash-1.0.0) and reports, reproducibly from the seed:
- per planned call bundle, the empirical distribution of the period it lands in
  (counts, exact frequencies, nearest-rank quantiles; beyond-term kept);
- per period, the dispersion of requested calls, paid calls, closing cash and
  funding gap over feasible scenarios (min, max, range, exact mean, quantiles);
- the distribution of the first funding-gap date.
Each rebuilt scenario is cross-checked against slice 2's own metrics.
"""

from __future__ import annotations

import copy
from fractions import Fraction
from math import ceil

from .fund_cash import fund_cash_flow
from .fund_cash_scenarios import DISTRIBUTION_KEYS, INVESTMENT_KEYS, fund_cash_scenarios
from .reference_common import NumericalError, blocked, fields, metadata, ratio

VERSION = 'fund-cash-dispersion-1.0.0'
BEYOND = 'beyond_term'
PERIOD_METRICS = ('calledMinor', 'paidMinor', 'closingCashMinor', 'fundingGapMinor')
CROSS_CHECKED = ('maxFundingGapMinor', 'minClosingCashMinor', 'totalCalledMinor', 'totalDistributedMinor',
                 'endingUnfundedOriginalCommitmentMinor')
QUANTILE_RULE = 'nearest_rank: rank = ceil(p * N) over the ascending sorted values, N = scenarios in the basis'
UNITS = {'money': 'integer minor units of base.currency as decimal strings',
         'date': 'slice-1 period startDate (YYYY-MM-DD); period-level, not a notice date',
         'frequency': 'exact ratio count / N', 'mean': 'exact ratio of minor units',
         'quantile': 'exact probability p; value is an observed order statistic'}


def _rank(p, n):
    return ceil(p * n)


def _shifted(base, items, delays):
    """Independent rebuild of a slice-2 scenario: bundles move whole; beyond-term bundles are dropped."""
    config = copy.deepcopy(base)
    count = len(config['periods'])
    totals = [{k: 0 for k in INVESTMENT_KEYS + DISTRIBUTION_KEYS} for _ in range(count)]
    landing = []
    for item, delay in zip(items, delays):
        index, kind = item['periodIndex'], item['kind']
        target = index + delay
        if kind == 'investment_call':
            landing.append(target if target < count else None)
        if target >= count:
            continue
        for key in INVESTMENT_KEYS if kind == 'investment_call' else DISTRIBUTION_KEYS:
            totals[target][key] += int(base['periods'][index][key])
    for period, total in zip(config['periods'], totals):
        period.update({k: str(v) for k, v in total.items()})
    return config, landing


def _path(config):
    """Per-period path of a shifted config, or None if slice 1 rejects it."""
    try:
        plan = fund_cash_flow(config)
    except NumericalError as error:
        return None, error.code
    rows = [{'calledMinor': int(q['ordinaryCallMinor']) + int(q['recallCallMinor']),
             'paidMinor': int(p['actualContributionsMinor']), 'closingCashMinor': int(p['closingCashMinor']),
             'fundingGapMinor': int(p['fundingGapMinor'])} for p, q in zip(plan['periods'], config['periods'])]
    summary = {'maxFundingGapMinor': str(max(r['fundingGapMinor'] for r in rows)),
               'minClosingCashMinor': str(min(r['closingCashMinor'] for r in rows)),
               'totalCalledMinor': str(sum(r['calledMinor'] for r in rows)),
               'totalDistributedMinor': str(sum(int(q['lpDistributionsMinor']) for q in config['periods'])),
               'endingUnfundedOriginalCommitmentMinor': plan['endingUnfundedOriginalCommitmentMinor']}
    return {'rows': rows, 'summary': summary}, None


def _spread(values, quantiles):
    ordered = sorted(values)
    n = len(ordered)
    return {'min': str(ordered[0]), 'max': str(ordered[-1]), 'range': str(ordered[-1] - ordered[0]),
            'mean': ratio(Fraction(sum(ordered), n)), 'nonzeroCount': sum(1 for v in ordered if v),
            'quantiles': [{'p': text, 'rank': _rank(p, n), 'value': str(ordered[_rank(p, n) - 1])}
                          for text, p in quantiles]}


def _landing_distribution(item, slot, scenarios, starts, quantiles):
    """Landing period of one call bundle over ALL sampled scenarios; beyond-term sorts last."""
    n, count = len(scenarios), len(starts)
    keys = [count if s['landing'][slot] is None else s['landing'][slot] for s in scenarios]
    outcomes = []
    for key in sorted(set(keys)):
        hits = [s for s, k in zip(scenarios, keys) if k == key]
        outcomes.append({'callDate': BEYOND if key == count else starts[key], 'count': len(hits),
                         'feasibleCount': sum(1 for s in hits if s['status'] == 'computed'),
                         'frequency': ratio(Fraction(len(hits), n))})
    ordered = sorted(keys)
    label = (lambda k: BEYOND if k == count else starts[k])
    return {'itemIndex': item['itemIndex'], 'plannedPeriodIndex': item['periodIndex'],
            'plannedCallDate': starts[item['periodIndex']], 'scenarioCount': n, 'outcomes': outcomes,
            'quantiles': [{'p': text, 'rank': _rank(p, n), 'callDate': label(ordered[_rank(p, n) - 1])}
                          for text, p in quantiles]}


def fund_cash_dispersion(c: dict) -> dict:
    """Call-date distributions and per-period dispersion across seeded timing scenarios."""
    fields(c, 'requestedAssurance base timing', 'fundCashDispersion')
    meta = metadata(c, 'GF-M39', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    # Slice 2 validates base and timing, draws the delays and reports its own scenario metrics.
    source = fund_cash_scenarios({'requestedAssurance': 'none', 'mode': 'seeded_timing',
                                  'base': c['base'], 'timing': c['timing']})
    quantiles = [(text, Fraction(text)) for text in c['timing']['quantiles']]
    starts = [p['startDate'] for p in c['base']['periods']]
    items = source['timingItems']
    call_items = [item for item in items if item['kind'] == 'investment_call']
    scenarios, mismatched = [], []
    for row in source['scenarios']:
        config, landing = _shifted(c['base'], items, row['sampledDelayPeriods'])
        path, code = _path(config)
        status = 'computed' if path else 'infeasible_shifted_plan'
        if (status != row['status'] or code != row['errorCode']
                or (path and any(path['summary'][k] != row[k] for k in CROSS_CHECKED))):
            mismatched.append(row['scenarioIndex'])
        gaps = [i for i, r in enumerate(path['rows']) if r['fundingGapMinor']] if path else []
        scenarios.append({'scenarioIndex': row['scenarioIndex'], 'status': status, 'errorCode': code,
                          'landing': landing, 'path': path,
                          'firstFundingGapDate': (starts[gaps[0]] if gaps else None) if path else None})
    feasible = [s for s in scenarios if s['status'] == 'computed']
    n_feasible = len(feasible)
    if n_feasible:
        periods = [{'periodIndex': i, 'startDate': start,
                    **{m: _spread([s['path']['rows'][i][m] for s in feasible], quantiles) for m in PERIOD_METRICS}}
                   for i, start in enumerate(starts)]
        period_dispersion = {'status': 'computed', 'basis': 'feasible_scenarios_only',
                             'scenarioCount': n_feasible, 'periods': periods}
        first_gap = {}
        for s in feasible:
            first_gap[s['firstFundingGapDate']] = first_gap.get(s['firstFundingGapDate'], 0) + 1
        gap_dates = {'status': 'computed', 'basis': 'feasible_scenarios_only', 'scenarioCount': n_feasible,
                     'outcomes': [{'firstFundingGapDate': d or 'no_funding_gap', 'count': first_gap[d],
                                   'frequency': ratio(Fraction(first_gap[d], n_feasible))}
                                  for d in sorted(first_gap, key=lambda d: (d is None, d or ''))]}
    else:
        period_dispersion = {'status': 'unavailable_no_feasible_scenarios', 'basis': 'feasible_scenarios_only',
                             'scenarioCount': 0, 'periods': None}
        gap_dates = {'status': 'unavailable_no_feasible_scenarios', 'basis': 'feasible_scenarios_only',
                     'scenarioCount': 0, 'outcomes': None}
    if mismatched:
        status = 'failed_consistency_with_scenarios'
    elif n_feasible:
        status = 'computed_provisional'
    else:
        status = 'unavailable_no_feasible_scenarios'
    return {
        **meta, 'computationStatus': status, 'units': UNITS, 'currency': c['base']['currency'],
        'minorDigits': c['base']['minorDigits'], 'callNotices': 'not_issued_forecast_only',
        'scenarioModelVersion': source['modelVersion'], 'generator': source['generator'],
        'quantileRule': QUANTILE_RULE,
        'callDateRule': 'startDate of the period a planned call bundle lands in after its sampled delay; '
                        'beyond_term if dropped past the last period (ordered after every in-term date)',
        'scenarioCount': len(scenarios), 'feasibleScenarioCount': n_feasible,
        'infeasibleScenarioCount': len(scenarios) - n_feasible,
        'consistencyCheck': {'status': 'failed' if mismatched else 'passed',
                             'method': 'rebuilt scenario status, error code and summary metrics equal '
                                       'fund-cash-scenarios-1.0.0 per scenario',
                             'mismatchedScenarioIndices': mismatched},
        'scenarios': [{'scenarioIndex': s['scenarioIndex'], 'status': s['status'], 'errorCode': s['errorCode'],
                       'callDates': [BEYOND if k is None else starts[k] for k in s['landing']],
                       'firstFundingGapDate': s['firstFundingGapDate']} for s in scenarios],
        'callDateDistributions': [_landing_distribution(item, slot, scenarios, starts, quantiles)
                                  for slot, item in enumerate(call_items)],
        'firstFundingGapDateDistribution': gap_dates,
        'periodDispersion': period_dispersion,
    }
