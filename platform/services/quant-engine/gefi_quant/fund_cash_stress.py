"""GF-M39 slice 3: named experiment stresses and an independent reconciliation audit.

`fund_cash_stress` applies caller-declared deterministic stresses to a validated
fund-cash-1.0.0 base plan (accelerated deployment, delayed exits, a recycling-limit
override and defaulting participants, alone or combined), re-runs the unchanged
slice-1 engine per stress, and reports metrics, deltas and per-period pacing.
`fund_cash_reconciliation` audits any fund-cash-1.0.0 output against its config
with identities recomputed here (called/paid/unpaid/unfunded, cash roll-forward,
recallable capacity, recycled capital counted once). No outcome is predictive.
"""

from __future__ import annotations

import copy

from .cash import round_even
from .fund_cash import fund_cash_flow
from .fund_cash_scenarios import DISTRIBUTION_KEYS, INVESTMENT_KEYS
from .reference_common import (NumericalError, amount, blocked, fields, identity, integer,
                               metadata, nonnegative)

VERSION = 'fund-cash-stress-1.0.0'
PPM = 1_000_000
DELTA_METRICS = ('maxFundingGapMinor', 'minClosingCashMinor', 'endingCashMinor', 'totalCalledMinor',
                 'totalPaidMinor', 'endingUnpaidCallsMinor', 'totalDistributedMinor',
                 'endingUnfundedOriginalCommitmentMinor', 'endingRecallableUncalledMinor',
                 'cumulativeRecycledInvestmentMinor')
UNITS = {'money': 'integer minor units of base.currency as decimal strings',
         'shift': 'whole slice-1 periods', 'fulfillment': 'parts per million of each requested call',
         'delta': 'stressed minus baseline, minor units'}


def _stress(entry, lp_ids):
    fields(entry, 'id advanceInvestmentPeriods delayExitPeriods recyclingLimitMinor fulfillmentOverrides', 'stress')
    sid = identity(entry['id'], 'stress.id')
    advance = integer(entry['advanceInvestmentPeriods'], 0, 119, 'advanceInvestmentPeriods')
    delay = integer(entry['delayExitPeriods'], 0, 120, 'delayExitPeriods')
    limit = entry['recyclingLimitMinor']
    if limit is not None:
        limit = nonnegative(limit, 'recyclingLimitMinor')
    overrides = entry['fulfillmentOverrides']
    if not isinstance(overrides, list) or len(overrides) > 100:
        raise NumericalError('OVERRIDE_LIMIT', 'fulfillmentOverrides')
    ppm = {}
    for row in overrides:
        fields(row, 'lpId callFulfillmentPpm', 'fulfillmentOverrides')
        lp = identity(row['lpId'], 'fulfillmentOverrides.lpId')
        if lp not in lp_ids:
            raise NumericalError('UNKNOWN_LP', 'fulfillmentOverrides.lpId')
        if lp in ppm:
            raise NumericalError('DUPLICATE_LP', 'fulfillmentOverrides.lpId')
        ppm[lp] = integer(row['callFulfillmentPpm'], 0, PPM, 'callFulfillmentPpm')
    axes = [name for name, active in (('accelerated_deployment', advance), ('delayed_exits', delay),
                                      ('recycling_limit', limit is not None), ('defaulting_participants', ppm))
            if active]
    if not axes:
        raise NumericalError('EMPTY_STRESS', 'stress')
    return sid, advance, delay, limit, ppm, axes


def _shift(base, advance, delay):
    """Move whole bundles; early bundles clamp to period 0, late exits beyond term are dropped."""
    config = copy.deepcopy(base)
    count = len(config['periods'])
    totals = [{k: 0 for k in INVESTMENT_KEYS + DISTRIBUTION_KEYS} for _ in range(count)]
    report = {'investmentCallItems': 0, 'clampedToFirstPeriodItems': 0, 'distributionExitItems': 0,
              'beyondTermExitItems': 0, 'droppedPortfolioDistributionsMinor': 0, 'droppedLpDistributionsMinor': 0}
    for index, period in enumerate(base['periods']):
        if any(int(period[k]) for k in INVESTMENT_KEYS):
            report['investmentCallItems'] += 1
            report['clampedToFirstPeriodItems'] += index < advance
            for k in INVESTMENT_KEYS:
                totals[max(0, index - advance)][k] += int(period[k])
        if any(int(period[k]) for k in DISTRIBUTION_KEYS):
            report['distributionExitItems'] += 1
            if index + delay >= count:
                report['beyondTermExitItems'] += 1
                report['droppedPortfolioDistributionsMinor'] += int(period['portfolioDistributionsMinor'])
                report['droppedLpDistributionsMinor'] += int(period['lpDistributionsMinor'])
                continue
            for k in DISTRIBUTION_KEYS:
                totals[index + delay][k] += int(period[k])
    for period, total in zip(config['periods'], totals):
        period.update({k: str(v) for k, v in total.items()})
    report = {k: (str(v) if k.startswith('dropped') else int(v)) for k, v in report.items()}
    report['policy'] = 'advance_clamped_to_first_period; exits_beyond_term_dropped_and_counted'
    return config, report


def _metrics(plan, config):
    periods, last = plan['periods'], plan['periods'][-1]
    gaps = [p for p in periods if int(p['fundingGapMinor'])]
    called = [int(p['ordinaryCallMinor']) + int(p['recallCallMinor']) for p in config['periods']]
    recycled = int(last['cumulativeRecycledInvestmentMinor'])
    return {
        'planStatus': plan['computationStatus'],
        'maxFundingGapMinor': str(max(int(p['fundingGapMinor']) for p in periods)),
        'firstFundingGapPeriod': gaps[0]['startDate'] if gaps else None,
        'fundingGapPeriodCount': len(gaps),
        'minClosingCashMinor': str(min(int(p['closingCashMinor']) for p in periods)),
        'endingCashMinor': last['closingCashMinor'],
        'totalCalledMinor': str(sum(called)),
        'totalPaidMinor': str(sum(int(p['actualContributionsMinor']) for p in periods)),
        'endingUnpaidCallsMinor': str(sum(int(lp['unpaidCallsMinor']) for lp in last['lps'])),
        'totalDistributedMinor': str(sum(int(p['lpDistributionsMinor']) for p in config['periods'])),
        'endingUnfundedOriginalCommitmentMinor': plan['endingUnfundedOriginalCommitmentMinor'],
        'endingRecallableUncalledMinor': plan['endingRecallableUncalledMinor'],
        'cumulativeRecycledInvestmentMinor': str(recycled),
        'recyclingHeadroomMinor': str(int(config['recyclingLimitMinor']) - recycled),
        'pacing': [{'startDate': p['startDate'], 'calledMinor': str(c), 'paidMinor': p['actualContributionsMinor'],
                    'distributedMinor': q['lpDistributionsMinor'], 'closingCashMinor': p['closingCashMinor'],
                    'fundingGapMinor': p['fundingGapMinor']}
                   for p, q, c in zip(periods, config['periods'], called)],
    }


def _num(row, key):
    if not isinstance(row, dict):
        raise NumericalError('PLAN_STRUCTURE', 'plan')
    return amount(row.get(key), 'plan.' + key)


def _audit(config, plan):
    """Recompute slice-1 identities from config and plan rows; mismatches are reported, not raised."""
    if (not isinstance(plan, dict) or plan.get('model') != 'GF-M39' or plan.get('modelVersion') != 'fund-cash-1.0.0'
            or not isinstance(plan.get('periods'), list) or len(plan['periods']) != len(config['periods'])):
        raise NumericalError('PLAN_STRUCTURE', 'plan')
    lps = sorted(config['lps'], key=lambda lp: lp['id'])
    commitment = {lp['id']: int(lp['commitmentMinor']) for lp in lps}
    ppm = {lp['id']: lp['callFulfillmentPpm'] for lp in lps}
    cum = {lp['id']: {'ord': 0, 'rec': 0, 'ordPaid': 0, 'paid': 0} for lp in lps}
    residual = {k: 0 for k in ('call_allocation_conservation', 'distribution_allocation_conservation',
                               'contribution_conservation', 'fulfillment_rule', 'cash_roll_forward',
                               'called_paid_unpaid_reconciliation', 'commitment_reconciliation',
                               'recallable_capacity_reconciliation', 'recycling_no_double_count')}
    cash = recallable = retained = recycled = 0
    for period, row in zip(config['periods'], plan['periods']):
        v = {k: int(period[k]) for k in INVESTMENT_KEYS + DISTRIBUTION_KEYS + ('feesMinor', 'expensesMinor')}
        rows = row.get('lps') if isinstance(row, dict) else None
        if (not isinstance(rows, list) or [r.get('lpId') if isinstance(r, dict) else None for r in rows] != list(cum)
                or row.get('startDate') != period['startDate']):
            raise NumericalError('PLAN_STRUCTURE', 'plan.periods')
        ords, recs, dists, paids = ([_num(r, k) for r in rows] for k in
                                    ('ordinaryCallMinor', 'recallCallMinor', 'distributionMinor',
                                     'actualContributionMinor'))
        paid_total = _num(row, 'actualContributionsMinor')
        residual['call_allocation_conservation'] += (abs(sum(ords) - v['ordinaryCallMinor'])
                                                     + abs(sum(recs) - v['recallCallMinor']))
        residual['distribution_allocation_conservation'] += abs(sum(dists) - v['lpDistributionsMinor'])
        residual['contribution_conservation'] += abs(sum(paids) - paid_total)
        for r, o, rc, pd in zip(rows, ords, recs, paids):
            s, f = cum[r['lpId']], ppm[r['lpId']]
            ord_paid = round_even(o * f, PPM)
            residual['fulfillment_rule'] += abs(pd - ord_paid - round_even(rc * f, PPM))
            s['ord'] += o
            s['rec'] += rc
            s['ordPaid'] += ord_paid
            s['paid'] += pd
            c = commitment[r['lpId']]
            unpaid = s['ord'] + s['rec'] - s['paid']
            residual['called_paid_unpaid_reconciliation'] += abs(_num(r, 'unpaidCallsMinor') - unpaid)
            residual['commitment_reconciliation'] += (
                abs(_num(r, 'uncalledOriginalCommitmentMinor') - (c - s['ord']))
                + abs(_num(r, 'unfundedOriginalCommitmentMinor') - (c - s['ordPaid'])))
        expected_cash = (cash + paid_total + v['portfolioDistributionsMinor'] - v['investmentsMinor'] - v['feesMinor']
                         - v['expensesMinor'] - v['lpDistributionsMinor'])
        residual['cash_roll_forward'] += (abs(_num(row, 'openingCashMinor') - cash)
                                          + abs(_num(row, 'closingCashMinor') - expected_cash))
        cash = expected_cash
        recallable += v['recallableLpDistributionsMinor'] - v['recallCallMinor']
        residual['recallable_capacity_reconciliation'] += abs(sum(_num(r, 'recallableUncalledMinor') for r in rows)
                                                              - recallable)
        retained += v['retainedForRecyclingMinor']
        recycled += v['recycledInvestmentMinor']
        residual['recycling_no_double_count'] += (
            abs(_num(row, 'cumulativeRecycledInvestmentMinor') - recycled)
            + abs(_num(row, 'closingRecyclingReserveMinor') - (retained - recycled))
            + max(0, v['recycledInvestmentMinor'] - v['investmentsMinor'])
            + max(0, recycled - retained) + max(0, recycled - int(config['recyclingLimitMinor'])))
    checks = [{'check': k, 'status': 'passed' if r == 0 else 'failed', 'absoluteResidualMinor': str(r)}
              for k, r in residual.items()]
    return {'status': 'passed' if all(r == 0 for r in residual.values()) else 'failed',
            'method': 'identities recomputed from config and plan rows; residuals summed over periods and LPs',
            'checks': checks}


def fund_cash_stress(c: dict) -> dict:
    """Named deterministic GF-M39 stresses over the unchanged slice-1 engine."""
    fields(c, 'requestedAssurance base stresses', 'fundCashStress')
    meta = metadata(c, 'GF-M39', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    base_plan = fund_cash_flow(c['base'])  # invalid base raises the slice-1 code
    if not isinstance(c['stresses'], list) or not 1 <= len(c['stresses']) <= 20:
        raise NumericalError('STRESS_LIMIT', 'stresses')
    lp_ids = {lp['id'] for lp in c['base']['lps']}
    parsed = [_stress(entry, lp_ids) for entry in c['stresses']]
    if len({p[0] for p in parsed}) != len(parsed):
        raise NumericalError('DUPLICATE_STRESS', 'stress.id')
    baseline = _metrics(base_plan, c['base'])
    results = []
    for sid, advance, delay, limit, ppm, axes in parsed:
        config, shift = _shift(c['base'], advance, delay)
        if limit is not None:
            config['recyclingLimitMinor'] = str(limit)
        for lp in config['lps']:
            lp['callFulfillmentPpm'] = ppm.get(lp['id'], lp['callFulfillmentPpm'])
        row = {'stressId': sid, 'axes': axes, 'shift': shift}
        try:
            plan = fund_cash_flow(config)
        except NumericalError as error:
            results.append({**row, 'status': 'infeasible_stressed_plan', 'errorCode': error.code,
                            'errorField': error.field, 'metrics': None, 'deltas': None, 'reconciliation': None})
            continue
        metrics = _metrics(plan, config)
        results.append({**row, 'status': 'computed', 'errorCode': None, 'errorField': None, 'metrics': metrics,
                        'deltas': {k: str(int(metrics[k]) - int(baseline[k])) for k in DELTA_METRICS},
                        'reconciliation': _audit(config, plan)})
    computed = [r for r in results if r['status'] == 'computed']
    peak = max([int(baseline['maxFundingGapMinor'])] + [int(r['metrics']['maxFundingGapMinor']) for r in computed])
    return {
        **meta, 'computationStatus': 'computed_provisional', 'units': UNITS,
        'currency': c['base']['currency'], 'minorDigits': c['base']['minorDigits'],
        'callNotices': 'not_issued_forecast_only', 'baseline': baseline,
        'baselineReconciliation': _audit(c['base'], base_plan), 'stresses': results,
        'computedStressCount': len(computed), 'infeasibleStressCount': len(results) - len(computed),
        'liquidityRequirement': {
            'maxFundingGapMinor': str(peak),
            'attainedBy': (['baseline'] if int(baseline['maxFundingGapMinor']) == peak else [])
            + [r['stressId'] for r in computed if int(r['metrics']['maxFundingGapMinor']) == peak],
            'excludedInfeasibleStressIds': [r['stressId'] for r in results if r['status'] != 'computed'],
            'basis': 'baseline and computed stresses only; infeasible stresses are excluded and listed'},
    }


def fund_cash_reconciliation(c: dict) -> dict:
    """Audit a supplied fund-cash-1.0.0 output against its (valid) config."""
    fields(c, 'requestedAssurance config plan', 'fundCashReconciliation')
    meta = metadata(c, 'GF-M39', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    fund_cash_flow(c['config'])  # validates the config only; the supplied plan is not replaced
    audit = _audit(c['config'], c['plan'])
    return {**meta, 'computationStatus': 'computed_provisional', 'reconciliationStatus': audit['status'],
            'reconciliation': audit, 'units': {'residual': 'absolute integer minor units summed over rows'}}
