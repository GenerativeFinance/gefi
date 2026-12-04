"""GF-M74 slice 2: panel-composition drift, cross-vendor holdout and declared signal-portfolio arithmetic.

Builds on `alt_data` (slice 1, unchanged): admission and vintages come from `admit_snapshots`, and the
holdout fits reuse its exact rational OLS helper. Model-local research arithmetic only; nothing here is
a predictive, alpha or investment claim, and vendor/licence facts are as declared by the caller.
"""
from fractions import Fraction as F
import math
from .reference_common import fields, identity, decimal, ratio, metadata, blocked, integer, day, NumericalError
from .alt_data import NOT_AVAILABLE, admit_snapshots, _ids, _list, _rows, _usable, _fit, _public

MODEL, VERSION = 'GF-M74', 'alt-data-panel-1.0.0'


def _unit(value, field):
    result = decimal(value, field)
    if not 0 <= result <= 1:
        raise NumericalError('THRESHOLD_RANGE', field)
    return result


def _maybe(value):
    return None if value is None else ratio(value)


# ---------------------------------------------------------------- panel-composition drift

def _compare(prev, cur, threshold, max_drop, max_gap):
    a, b = prev['set'], cur['set']
    union = a | b
    jaccard = F(len(a & b), len(union)) if union else None
    drop = prev['coverage'] - cur['coverage']
    gap = (cur['collectedAt'] - prev['collectedAt']).days
    reasons = []
    if jaccard is not None and jaccard < threshold:
        reasons.append('jaccard_below_threshold')
    if drop > max_drop:
        reasons.append('coverage_drop_exceeds_limit')
    return {'previousSnapshotId': prev['snapshotId'], 'entries': sorted(b - a), 'exits': sorted(a - b),
            'jaccard': _maybe(jaccard), 'jaccardStatus': 'computed' if union else 'unavailable_empty_entity_sets',
            'coverageChange': ratio(-drop), 'gapDays': gap, 'refreshGap': gap > max_gap,
            'compositionBreak': bool(reasons), 'breakReasons': reasons}


def panel_drift(c):
    """Entity entry/exit, Jaccard, coverage change and refresh gaps between consecutive admitted vintages of one source."""
    fields(c, 'admission sourceId jaccardThreshold maxCoverageDrop maxRefreshGapDays requestedAssurance', 'altDataPanelDrift')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    source = identity(c['sourceId'], 'sourceId')
    threshold, max_drop = _unit(c['jaccardThreshold'], 'jaccardThreshold'), _unit(c['maxCoverageDrop'], 'maxCoverageDrop')
    max_gap = integer(c['maxRefreshGapDays'], 1, 3650, 'maxRefreshGapDays')
    admitted = admit_snapshots(c['admission'])  # validates the whole admission config; slice-1 rules apply unchanged
    if admitted['computationStatus'] == 'blocked':
        return blocked(meta)
    adm = c['admission']
    mapping = {m['entityKey']: m['assetId'] for m in adm['entityMap']}
    universe = set(adm['universe'])
    decision = day(adm['decisionDate'], 'decisionDate')
    decisions = {s['snapshotId']: s for s in admitted['snapshots']}
    raw = sorted((s for s in adm['snapshots'] if s['sourceId'] == source), key=lambda s: (s['collectedAt'], s['snapshotId']))

    vintages, previous = [], None
    for s in raw:
        collected, decided = day(s['collectedAt'], 'collectedAt'), decisions[s['snapshotId']]
        item = {'snapshotId': s['snapshotId'], 'collectedAt': collected.isoformat(), 'admissionStatus': decided['status'],
                'admissionReason': decided['reason'], 'entities': None, 'entityCount': None, 'coverage': None,
                'outOfUniverse': None, 'unmappedEntityKeys': None, 'nullOnlyEntities': None, 'change': None}
        if decided['status'] != 'admitted':
            vintages.append({**item, 'status': 'excluded_rejected_by_admission'})
            continue
        if collected > decision:
            vintages.append({**item, 'status': 'excluded_collected_after_decision'})
            continue
        observed = {mapping[o['entityKey']] for o in s['observations'] if o['entityKey'] in mapping}
        entities = {mapping[o['entityKey']] for o in s['observations'] if o['entityKey'] in mapping and o['value'] is not None}
        current = {'snapshotId': s['snapshotId'], 'collectedAt': collected, 'set': entities,
                   'coverage': F(len(entities & universe), len(universe))}
        change = None if previous is None else _compare(previous, current, threshold, max_drop, max_gap)
        vintages.append({**item, 'status': 'first_vintage' if previous is None else 'compared',
                         'entities': sorted(entities), 'entityCount': len(entities), 'coverage': ratio(current['coverage']),
                         'outOfUniverse': sorted(entities - universe), 'nullOnlyEntities': sorted(observed - entities),
                         'unmappedEntityKeys': sorted({o['entityKey'] for o in s['observations'] if o['entityKey'] not in mapping}),
                         'change': change})
        previous = current

    used = [v for v in vintages if v['status'] in ('first_vintage', 'compared')]
    changes = [v['change'] for v in used if v['change'] is not None]
    since = None if previous is None else (decision - previous['collectedAt']).days
    return {**meta, **NOT_AVAILABLE,
            'computationStatus': 'computed_provisional' if changes else 'unavailable_fewer_than_two_admitted_vintages',
            'sourceId': source, 'admissionModelVersion': admitted['modelVersion'], 'decisionDate': decision.isoformat(),
            'policy': {'jaccardThreshold': ratio(threshold), 'maxCoverageDrop': ratio(max_drop), 'maxRefreshGapDays': max_gap},
            'vintageOrder': 'collectedAt_then_snapshotId_ascending',
            'entityRule': 'mapped_assets_with_at_least_one_non_null_observation_in_the_snapshot',
            'breakRule': 'jaccard_below_threshold_or_coverage_drop_greater_than_maxCoverageDrop',
            'refreshGapRule': 'days_between_consecutive_compared_vintages_greater_than_maxRefreshGapDays',
            'units': {'jaccard': 'exact_fraction_of_union', 'coverage': 'exact_fraction_of_declared_universe',
                      'coverageChange': 'exact_fraction_of_declared_universe', 'gapDays': 'calendar_days'},
            'vintages': vintages,
            'summary': {'vintages': len(vintages), 'usedVintages': len(used), 'comparisons': len(changes),
                        'compositionBreaks': sum(ch['compositionBreak'] for ch in changes),
                        'refreshGaps': sum(ch['refreshGap'] for ch in changes),
                        'excluded': len(vintages) - len(used), 'daysSinceLastVintageAtDecision': since,
                        'staleAtDecision': None if since is None else since > max_gap}}


# ---------------------------------------------------------------- cross-vendor holdout

def _gap(a, b):
    return None if a['mse'] is None or b['mse'] is None else ratio(a['mse'] - b['mse'])


def vendor_holdout(c):
    """Fit baseline+feature on one vendor's training rows; evaluate on every vendor's test rows (incl. its own)."""
    fields(c, 'rows baselineFeatures vendors featureName trainEnd testStart embargoDays requestedAssurance', 'altDataVendorHoldout')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    base = _ids(c['baselineFeatures'], 0, 8, 'baselineFeatures')
    vendors = _ids(c['vendors'], 2, 8, 'vendors')
    feature = identity(c['featureName'], 'featureName')
    if feature in base or 'intercept' in base + [feature]:
        raise NumericalError('FEATURE_NAME_COLLISION', 'featureName')
    train_end, test_start = day(c['trainEnd'], 'trainEnd'), day(c['testStart'], 'testStart')
    embargo = integer(c['embargoDays'], 0, 3650, 'embargoDays')
    if (test_start - train_end).days <= embargo:
        raise NumericalError('EMBARGO_VIOLATION', 'testStart')
    rows = _rows(c['rows'], base, vendors)  # each row carries every vendor's value for the same feature
    complete = lambda r: all(_usable(r, v, 0) for v in vendors)
    train_all = [r for r in rows if r['date'] <= train_end]
    test_all = [r for r in rows if r['date'] >= test_start]
    train, test = [r for r in train_all if complete(r)], [r for r in test_all if complete(r)]
    as_vendor = lambda rs, v: [{'x': r['x'], 'y': r['y'], 's': {feature: r['s'][v]}} for r in rs]
    fits = {(a, b): _fit(as_vendor(train, a), as_vendor(test, b), base, [feature]) for a in vendors for b in vendors}
    directions = []
    for a in vendors:
        for b in vendors:
            fit = fits[(a, b)]
            cross = a != b
            directions.append({'trainVendor': a, 'testVendor': b, 'kind': 'cross_vendor' if cross else 'within_vendor',
                               **_public(fit),
                               'crossMinusWithinTrainVendor': _gap(fit, fits[(a, a)]) if cross else None,
                               'crossMinusWithinTestVendor': _gap(fit, fits[(b, b)]) if cross else None})
    computed = sum(d['status'] == 'computed_provisional' for d in directions if d['kind'] == 'cross_vendor')
    total = len(vendors) * (len(vendors) - 1)
    status = ('computed_provisional' if computed == total else
              'partially_computed_provisional' if computed else 'unavailable_no_cross_vendor_direction')
    return {**meta, **NOT_AVAILABLE, 'computationStatus': status, 'featureName': feature,
            'fitMethod': 'ols_with_intercept_exact_rational_normal_equations_train_vendor_training_rows_only',
            'comparisonPopulation': 'common_complete_case_every_vendor_value_available_at_row_date',
            'lossDefinitions': {'holdoutMse': 'mean squared error of train-vendor model on test-vendor feature values, test window',
                                'crossMinusWithinTrainVendor': 'holdoutMse(A->B) - holdoutMse(A->A)',
                                'crossMinusWithinTestVendor': 'holdoutMse(A->B) - holdoutMse(B->B)'},
            'split': {'trainEnd': train_end.isoformat(), 'testStart': test_start.isoformat(), 'embargoDays': embargo,
                      'trainRows': len(train_all), 'testRows': len(test_all), 'embargoRows': len(rows) - len(train_all) - len(test_all)},
            'population': {'completeCaseTrain': len(train), 'completeCaseTest': len(test),
                           'excludedIncompleteTrain': len(train_all) - len(train), 'excludedIncompleteTest': len(test_all) - len(test)},
            'vendorMissingRows': {v: {'train': sum(not _usable(r, v, 0) for r in train_all),
                                      'test': sum(not _usable(r, v, 0) for r in test_all)} for v in vendors},
            'units': {'holdoutMse': 'target_units_squared_float', 'holdoutMseExact': 'exact_rational_target_units_squared',
                      'crossMinusWithin': 'exact_rational_target_units_squared', 'coefficients': 'exact_rational_target_per_feature_unit',
                      'embargoDays': 'calendar_days'},
            'baseline': _public(_fit(train, test, base, [])), 'directions': directions,
            'summary': {'crossDirections': total, 'computedCrossDirections': computed}}


# ---------------------------------------------------------------- declared signal portfolio

def _returns(rows):
    result = {}
    for row in _list(rows, 0, 2000, 'returns'):
        fields(row, 'signalDate realisedOn assetReturns', 'returns')
        signal, realised = day(row['signalDate'], 'signalDate'), day(row['realisedOn'], 'realisedOn')
        if realised <= signal:
            raise NumericalError('LOOK_AHEAD', 'realisedOn')
        if signal in result:
            raise NumericalError('DUPLICATE_RETURN_PERIOD', 'signalDate')
        if not isinstance(row['assetReturns'], dict) or len(row['assetReturns']) > 1000:
            raise NumericalError('INVALID_LIST', 'assetReturns')
        values = {identity(k, 'assetId'): decimal(v, 'assetReturns') for k, v in row['assetReturns'].items()}
        if any(v < -1 for v in values.values()):
            raise NumericalError('RETURN_RANGE', 'assetReturns')
        result[signal] = (realised, values)
    return result


def _scores(rows):
    result = {}
    for row in _list(rows, 0, 20000, 'scores'):
        fields(row, 'date assetId score', 'scores')
        when, asset = day(row['date'], 'date'), identity(row['assetId'], 'assetId')
        if asset in result.setdefault(when, {}):
            raise NumericalError('DUPLICATE_SCORE', 'scores')
        result[when][asset] = None if row['score'] is None else decimal(row['score'], 'score')
    return result


def _weights(scores, long_f, short_f):
    """Ascending (score, assetId): bottom floor(short*n) short at -1/k, top floor(long*n) long at +1/k."""
    ranked = sorted((s, a) for a, s in scores.items() if s is not None)
    n = len(ranked)
    k_long, k_short = math.floor(long_f * n), math.floor(short_f * n)
    weights = {a: F(-1, k_short) for _, a in ranked[:k_short]}
    weights.update({a: F(1, k_long) for _, a in ranked[n - k_long:]})  # empty slice when k_long == 0
    ties = []
    if 0 < k_short < n and ranked[k_short - 1][0] == ranked[k_short][0]:
        ties.append('short')
    if 0 < k_long < n and ranked[n - k_long - 1][0] == ranked[n - k_long][0]:
        ties.append('long')
    return weights, k_long, k_short, n, ties


def _portfolio(scores, long_f, short_f, cost_rate, returns):
    dates, prev, net_all, totals = [], {}, [], [F(0), F(0)]
    for when in sorted(scores):
        weights, k_long, k_short, n, ties = _weights(scores[when], long_f, short_f)
        turnover = sum(abs(weights.get(a, 0) - prev.get(a, 0)) for a in set(weights) | set(prev))
        cost = cost_rate * turnover
        totals = [totals[0] + turnover, totals[1] + cost]
        item = {'date': when.isoformat(), 'scoredAssets': n, 'missingScores': len(scores[when]) - n,
                'longCount': k_long, 'shortCount': k_short, 'boundaryTies': ties,
                'weights': {a: ratio(w) for a, w in sorted(weights.items())},
                'turnover': ratio(turnover), 'cost': ratio(cost), 'realisedOn': None, 'grossReturn': None,
                'netReturn': None, 'missingAssetReturns': []}
        period = returns.get(when)
        if period is None:
            item['status'] = 'unavailable_missing_returns'
        else:
            missing = sorted(a for a in weights if a not in period[1])
            item.update({'realisedOn': period[0].isoformat(), 'missingAssetReturns': missing})
            if missing:
                item['status'] = 'unavailable_missing_asset_return'
            else:
                gross = sum((w * period[1][a] for a, w in weights.items()), F(0))
                net_all.append(gross - cost)
                item.update({'status': 'computed_provisional' if weights else 'computed_no_positions',
                             'grossReturn': ratio(gross), 'netReturn': ratio(gross - cost)})
        dates.append(item)
        prev = weights
    compounded = None
    if len(net_all) == len(dates):
        compounded = math.prod((1 + r for r in net_all), start=F(1)) - 1
    return dates, net_all, compounded, totals


def signal_portfolio(c):
    """Declared long-top/short-bottom equal-weight portfolio per source: turnover, proportional cost, net return."""
    fields(c, 'sources longFraction shortFraction costRate returns requestedAssurance', 'altDataSignalPortfolio')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    long_f, short_f = _unit(c['longFraction'], 'longFraction'), _unit(c['shortFraction'], 'shortFraction')
    if long_f + short_f > 1 or long_f + short_f == 0:
        raise NumericalError('FRACTION_RANGE', 'longFraction')
    cost_rate = _unit(c['costRate'], 'costRate')
    returns = _returns(c['returns'])
    report, seen = [], set()
    for src in _list(c['sources'], 1, 50, 'sources'):
        fields(src, 'sourceId upstreamStatus scoreKind scores', 'sources')
        key = identity(src['sourceId'], 'sourceId')
        if key in seen:
            raise NumericalError('DUPLICATE_ID', 'sourceId')
        seen.add(key)
        upstream = identity(src['upstreamStatus'], 'upstreamStatus')
        if src['scoreKind'] not in ('holdout_prediction', 'source_value'):
            raise NumericalError('INVALID_SCORE_KIND', 'scoreKind')
        scores = _scores(src['scores'])
        item = {'sourceId': key, 'upstreamStatus': upstream, 'scoreKind': src['scoreKind'], 'dates': [],
                'totalTurnover': None, 'totalCost': None, 'computedDates': 0, 'compoundedNetReturn': None}
        if upstream != 'computed_provisional':
            report.append({**item, 'status': 'excluded_upstream_status', 'reason': upstream})
            continue
        if not scores:
            report.append({**item, 'status': 'unavailable_no_scores', 'reason': None})
            continue
        dates, net_all, compounded, totals = _portfolio(scores, long_f, short_f, cost_rate, returns)
        status = ('computed_provisional' if len(net_all) == len(dates) else
                  'computed_with_unavailable_dates' if net_all else 'unavailable_no_net_returns')
        report.append({**item, 'status': status, 'reason': None, 'dates': dates, 'computedDates': len(net_all),
                       'totalTurnover': ratio(totals[0]), 'totalCost': ratio(totals[1]), 'compoundedNetReturn': _maybe(compounded)})
    constructed = any(r['status'] in ('computed_provisional', 'computed_with_unavailable_dates') for r in report)
    return {**meta, **NOT_AVAILABLE,
            'computationStatus': 'computed_provisional' if constructed else 'unavailable_no_constructed_source',
            'rule': {'longFraction': ratio(long_f), 'shortFraction': ratio(short_f), 'costRate': ratio(cost_rate),
                     'selection': 'ascending_score_then_assetId; top floor(longFraction*n) long, bottom floor(shortFraction*n) short',
                     'weighting': 'equal_weight_per_side_gross_one_per_side', 'initialPortfolio': 'flat',
                     'returnTiming': 'realisedOn_strictly_after_signalDate_else_LOOK_AHEAD'},
            'units': {'weights': 'exact_fraction_of_capital', 'turnover': 'exact_sum_abs_weight_change_fraction_of_capital',
                      'cost': 'exact_decimal_return_costRate_times_turnover', 'grossReturn': 'exact_decimal_return',
                      'netReturn': 'exact_decimal_return', 'compoundedNetReturn': 'exact_decimal_return_all_dates_required'},
            'sources': report}
