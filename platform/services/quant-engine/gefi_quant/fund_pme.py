"""GF-M40 public-market-equivalent measures against one caller-supplied index.

Kaplan-Schoar PME and Gredil-Griffiths-Stucke direct alpha are computed
separately for the gross and net series of fund-performance-1.0.0, with exact
index-date alignment (no interpolation). No pooled or federated benchmark.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal, localcontext
from fractions import Fraction
import math

from .dated_returns import dated_irr
from .fund_performance import fund_performance
from .reference_common import (
    NumericalError, blocked, day, decimal, fields, identity, metadata, ratio,
)

VERSION = 'fund-pme-1.0.0'
RETURN_BASES = ('total_return', 'price_return')
MAX_LEVELS = 10000


def _index(index: dict, asof: date) -> tuple[dict, dict]:
    """Validate the index series; return {date: level} through as-of and a summary."""
    fields(index, 'indexId sourceId levels returnBasis', 'index')
    identity(index['indexId'], 'indexId')
    identity(index['sourceId'], 'sourceId')
    if index['returnBasis'] not in RETURN_BASES:
        raise NumericalError('INDEX_RETURN_BASIS', 'returnBasis')
    rows = index['levels']
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_LEVELS:
        raise NumericalError('INDEX_LEVEL_LIMIT', 'levels')
    levels, ignored, previous = {}, [], None
    for row in rows:
        fields(row, 'date level', 'indexLevel')
        when = day(row['date'], 'indexLevel.date')
        level = decimal(row['level'], 'indexLevel.level')
        if level <= 0:
            raise NumericalError('NONPOSITIVE_INDEX_LEVEL', 'indexLevel.level')
        if previous is not None and when <= previous:
            raise NumericalError('INDEX_DATE_ORDER', 'indexLevel.date')
        previous = when
        if when > asof:
            ignored.append(when.isoformat())
        else:
            levels[when] = level
    summary = {
        'indexId': index['indexId'],
        'sourceId': index['sourceId'],
        'returnBasis': index['returnBasis'],
        'levelsSupplied': len(rows),
        'levelsThroughAsOf': len(levels),
        'ignoredAfterAsOfDates': ignored,
        'firstIndexDate': min(levels).isoformat() if levels else None,
        'lastIndexDateThroughAsOf': max(levels).isoformat() if levels else None,
    }
    return levels, summary


def _direct_alpha(future_cash: dict) -> dict:
    """Annual IRR of index-compounded flows via the bounded ACT/365F helper."""
    with localcontext() as context:
        context.prec = 70
        cash = {d: Decimal(v.numerator) / Decimal(v.denominator)
                for d, v in future_cash.items() if v}
    irr = dated_irr(cash)
    out = {'convention': 'annual_discrete_irr_of_index_compounded_flows_ACT_365F',
           'continuousConvention': 'log_one_plus_annual_discrete',
           'flowConversion': 'exact_fraction_to_decimal_precision_70', 'irr': irr}
    if irr['status'] == 'unique':
        rate = irr['annualRate']
        return {**out, 'status': 'computed_provisional', 'directAlphaAnnual': rate,
                'directAlphaContinuous': math.log1p(rate)}
    status = {'undefined': 'undefined', 'inconclusive': 'inconclusive',
              'unavailable': 'unavailable_multiple_roots'}[irr['status']]
    # Multiple sign changes: uniqueness is not established (Descartes bound > 1).
    return {**out, 'status': status, 'reason': irr['reason'],
            'directAlphaAnnual': None, 'directAlphaContinuous': None}


def _basis(series: dict, result: dict, levels: dict, summary: dict, asof: date) -> dict:
    """KS-PME, direct alpha and coverage for one series (gross or net)."""
    flows = [(day(f['date'], 'date'), int(f['contributionMinor']),
              int(f['distributionMinor'])) for f in series['flows']]
    nav = int(series['residualValueMinor'])
    required = sorted({flow[0] for flow in flows} | {asof})
    missing = [d.isoformat() for d in required if d not in levels]
    first_flow = min(flow[0] for flow in flows) if flows else None
    first_index = min(levels) if levels else None
    coverage = {
        'requiredDates': [d.isoformat() for d in required],
        'coveredDates': len(required) - len(missing),
        'requiredDateCount': len(required),
        'missingDates': missing,
        'status': 'complete' if not missing else 'incomplete',
        'alignmentRule': 'exact_date_no_interpolation',
    }
    alignment = {
        'firstFlowDate': first_flow.isoformat() if first_flow else None,
        'firstIndexDate': summary['firstIndexDate'],
        'status': ('no_flows' if first_flow is None else
                   'index_starts_after_first_flow'
                   if first_index is None or first_index > first_flow else
                   'index_starts_on_or_before_first_flow'),
        'valuationDate': asof.isoformat(),
        'valuationDateCovered': asof in levels,
    }
    base = {'basis': result['basis'], 'indexCoverage': coverage,
            'periodAlignment': alignment, 'markFreshness': result['markFreshness'],
            'tvpi': result['tvpi'], 'fundIrr': result['irr']}
    if missing:
        unavailable = {'status': 'unavailable_missing_index_level',
                       'missingDates': missing}
        return {**base, 'ksPme': {**unavailable, 'value': None},
                'directAlpha': {**unavailable, 'directAlphaAnnual': None,
                                'directAlphaContinuous': None}}
    terminal = levels[asof]
    fv_contrib, fv_dist, future_cash = Fraction(0), Fraction(0), {}
    for when, contribution, distribution in flows:
        growth = terminal / levels[when]
        fv_contrib += contribution * growth
        fv_dist += distribution * growth
        future_cash[when] = future_cash.get(when, 0) + (distribution - contribution) * growth
    future_cash[asof] = future_cash.get(asof, 0) + nav
    components = {'futureValuedContributionsMinor': ratio(fv_contrib),
                  'futureValuedDistributionsMinor': ratio(fv_dist),
                  'residualValueMinor': str(nav)}
    if fv_contrib == 0:
        pme = {'status': 'unavailable_zero_contributions', 'value': None, **components}
    else:
        pme = {'status': 'computed_provisional', 'value': ratio((fv_dist + nav) / fv_contrib),
               **components}
    return {**base, 'ksPme': pme, 'directAlpha': {
        **_direct_alpha(future_cash),
        'futureValuedCashDates': [{'date': d.isoformat(), 'amountMinor': ratio(v)}
                                  for d, v in sorted(future_cash.items())]}}


def fund_pme(c: dict) -> dict:
    """Entry point: {performance (slice-1 config), index, requestedAssurance}."""
    fields(c, 'performance index requestedAssurance', 'fundPme')
    meta = metadata(c, 'GF-M40', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    performance = fund_performance(c['performance'])
    asof = day(c['performance']['asOfDate'], 'asOfDate')
    levels, summary = _index(c['index'], asof)
    measures = {name: _basis(c['performance'][name], performance[name], levels, summary, asof)
                for name in ('gross', 'net')}
    return {
        **meta,
        'computationStatus': 'computed_provisional',
        'benchmarkScope': 'caller_supplied_single_index',
        'index': summary,
        **measures,
        'measureDefinitions': {
            'ksPme': '(sum D_t*I_T/I_t + NAV_T) / (sum C_t*I_T/I_t), unnetted flows',
            'directAlpha': 'IRR of (D_t - C_t)*I_T/I_t with NAV_T at T',
            'valuationDate': 'asOfDate; NAV mark carried as in fund-performance-1.0.0',
        },
        'units': {
            'ksPme': 'ratio_exact_fraction', 'directAlphaAnnual': 'annual_decimal_rate',
            'directAlphaContinuous': 'continuously_compounded_annual_rate',
            'futureValuedMinor': 'minor_units_exact_fraction',
            'indexLevel': 'index_points_decimal', 'dayCount': 'ACT/365F',
        },
        'fundPerformance': performance,
    }
