"""GF-M74 licensed alternative-data admission, point-in-time vintages and incremental evaluation.

Model-local research arithmetic only. Nothing here verifies vendor rights, publication dates
or entity mappings beyond what the caller declares, and no result is a predictive claim.
"""
from datetime import timedelta
from fractions import Fraction as F
import math
from .reference_common import fields, identity, decimal, ratio, metadata, blocked, integer, day, NumericalError
from .portfolio_math import solve

MODEL, VERSION = 'GF-M74', 'alt-data-1.0.0'
NOT_AVAILABLE = {'federatedPooling': 'unavailable_requires_reviewed_protocol', 'privacyFindings': 'not_run'}


def _list(value, low, high, field):
    if not isinstance(value, list) or not low <= len(value) <= high:
        raise NumericalError('INVALID_LIST', field)
    return value


def _ids(value, low, high, field):
    result = [identity(v, field) for v in _list(value, low, high, field)]
    if len(set(result)) != len(result):
        raise NumericalError('DUPLICATE_ID', field)
    return result


def _optional(value, field):
    return None if value is None else decimal(value, field)


# ---------------------------------------------------------------- admission and vintages

def _licences(rows):
    result = {}
    for row in _list(rows, 0, 200, 'licences'):
        fields(row, 'licenceId sourceId permittedUses coverageStart coverageEnd expiresOn', 'licences')
        key = identity(row['licenceId'], 'licenceId')
        if key in result:
            raise NumericalError('DUPLICATE_ID', 'licenceId')
        start, end = day(row['coverageStart'], 'coverageStart'), day(row['coverageEnd'], 'coverageEnd')
        if start > end:
            raise NumericalError('COVERAGE_RANGE', 'coverageEnd')
        result[key] = {'sourceId': identity(row['sourceId'], 'sourceId'), 'start': start, 'end': end,
                       'uses': set(_ids(row['permittedUses'], 1, 20, 'permittedUses')),
                       'expiresOn': day(row['expiresOn'], 'expiresOn')}
    return result


def _entity_map(rows):
    result = {}
    for row in _list(rows, 0, 5000, 'entityMap'):
        fields(row, 'entityKey assetId', 'entityMap')
        key = identity(row['entityKey'], 'entityKey')
        if key in result:
            raise NumericalError('DUPLICATE_ENTITY_KEY', 'entityKey')
        result[key] = identity(row['assetId'], 'assetId')
    if len(set(result.values())) != len(result):
        raise NumericalError('AMBIGUOUS_ENTITY_MAPPING', 'entityMap')
    return result


def _snapshots(rows):
    result, seen, total = [], set(), 0
    for row in _list(rows, 0, 500, 'snapshots'):
        fields(row, 'snapshotId sourceId licenceId collectedAt use observations', 'snapshots')
        key = identity(row['snapshotId'], 'snapshotId')
        if key in seen:
            raise NumericalError('DUPLICATE_ID', 'snapshotId')
        seen.add(key)
        collected = day(row['collectedAt'], 'collectedAt')
        observations = []
        for obs in _list(row['observations'], 0, 5000, 'observations'):
            fields(obs, 'entityKey period value revisionPublishedOn', 'observations')
            published = day(obs['revisionPublishedOn'], 'revisionPublishedOn')
            if published > collected:
                raise NumericalError('REVISION_AFTER_COLLECTION', 'revisionPublishedOn')
            observations.append({'entityKey': identity(obs['entityKey'], 'entityKey'), 'period': day(obs['period'], 'period'),
                                 'value': _optional(obs['value'], 'value'), 'published': published})
        total += len(observations)
        if total > 20000:
            raise NumericalError('OBSERVATION_LIMIT', 'observations')
        result.append({'snapshotId': key, 'sourceId': identity(row['sourceId'], 'sourceId'),
                       'licenceId': None if row['licenceId'] is None else identity(row['licenceId'], 'licenceId'),
                       'collectedAt': collected, 'use': identity(row['use'], 'use'), 'observations': observations})
    return result


def _decide(snapshot, licences, decision):
    """Reasons in fixed precedence; an empty list means admitted."""
    licence = licences.get(snapshot['licenceId'])
    if snapshot['licenceId'] is None:
        return ['unlicensed'], 'no_licence_declared'
    if licence is None:
        return ['unlicensed'], 'licence_not_registered'
    if licence['sourceId'] != snapshot['sourceId']:
        return ['unlicensed'], 'licence_for_other_source'
    reasons = []
    if snapshot['use'] not in licence['uses']:
        reasons.append('use_not_permitted')
    if not licence['start'] <= snapshot['collectedAt'] <= licence['end']:
        reasons.append('outside_coverage')
    if licence['expiresOn'] < decision:
        reasons.append('expired_licence')
    return reasons, None


def admit_snapshots(c):
    """Admit licensed snapshots and build the point-in-time panel at the declared decision date."""
    fields(c, 'licences snapshots entityMap universe decisionDate outcomeDate requestedAssurance', 'altDataAdmission')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    decision = day(c['decisionDate'], 'decisionDate')
    outcome = None if c['outcomeDate'] is None else day(c['outcomeDate'], 'outcomeDate')
    if outcome is not None and outcome < decision:
        raise NumericalError('OUTCOME_BEFORE_DECISION', 'outcomeDate')
    licences, mapping = _licences(c['licences']), _entity_map(c['entityMap'])
    universe = _ids(c['universe'], 1, 1000, 'universe')
    snapshots = _snapshots(c['snapshots'])

    report, candidates, excluded, unmapped = [], {}, [], {}
    counts = {'afterDecisionRevisions': 0, 'postOutcomeRevisions': 0, 'unmappedObservations': 0, 'supersededRevisions': 0}
    for s in snapshots:
        reasons, detail = _decide(s, licences, decision)
        report.append({'snapshotId': s['snapshotId'], 'sourceId': s['sourceId'], 'licenceId': s['licenceId'],
                       'collectedAt': s['collectedAt'].isoformat(), 'use': s['use'],
                       'status': 'rejected' if reasons else 'admitted', 'reason': reasons[0] if reasons else None,
                       'reasons': reasons, 'detail': detail, 'observationCount': len(s['observations'])})
        if reasons:
            continue  # retained in the report, never used
        for obs in s['observations']:
            asset = mapping.get(obs['entityKey'])
            where = {'snapshotId': s['snapshotId'], 'sourceId': s['sourceId'], 'entityKey': obs['entityKey'],
                     'period': obs['period'].isoformat(), 'revisionPublishedOn': obs['published'].isoformat()}
            if asset is None:
                counts['unmappedObservations'] += 1
                unmapped.setdefault(s['sourceId'], set()).add(obs['entityKey'])
            elif outcome is not None and obs['published'] > outcome:
                counts['postOutcomeRevisions'] += 1
                excluded.append({**where, 'reason': 'post_outcome_revision'})
            elif obs['published'] > decision:
                counts['afterDecisionRevisions'] += 1
                excluded.append({**where, 'reason': 'published_after_decision'})
            else:
                candidates.setdefault((s['sourceId'], asset, obs['period']), []).append((obs['published'], obs['value'], s['snapshotId']))

    panel = []
    for (source, asset, period), revisions in sorted(candidates.items()):
        latest = max(r[0] for r in revisions)
        chosen = [r for r in revisions if r[0] == latest]
        counts['supersededRevisions'] += len(revisions) - len(chosen)
        values = {r[1] for r in chosen}
        value = next(iter(values)) if len(values) == 1 else None
        status = 'conflicting_revisions' if len(values) > 1 else ('observed' if value is not None else 'reported_missing')
        panel.append({'sourceId': source, 'assetId': asset, 'period': period.isoformat(), 'value': None if value is None else ratio(value),
                      'revisionPublishedOn': latest.isoformat(), 'snapshotIds': sorted({r[2] for r in chosen}),
                      'status': status, 'inUniverse': asset in universe})

    sources = []
    for source in sorted({s['sourceId'] for s in snapshots}):
        cells = [p for p in panel if p['sourceId'] == source]
        periods = {p['period'] for p in cells}
        with_value = [p for p in cells if p['inUniverse'] and p['value'] is not None]
        expected = len(universe) * len(periods)
        admitted = [r for r in report if r['sourceId'] == source and r['status'] == 'admitted']
        sources.append({'sourceId': source, 'status': 'admitted_snapshots' if admitted else 'no_admitted_snapshots',
                        'admittedSnapshots': len(admitted), 'periods': len(periods),
                        'coverage': ratio(F(len({p['assetId'] for p in with_value}), len(universe))),
                        'missingness': ratio(F(expected - len(with_value), expected)) if expected else None,
                        'unmappedEntityKeys': sorted(unmapped.get(source, ())),
                        'outOfUniverseAssets': sorted({p['assetId'] for p in cells if not p['inUniverse']})})
    any_admitted = any(r['status'] == 'admitted' for r in report)
    return {**meta, **NOT_AVAILABLE,
            'computationStatus': 'computed_provisional' if any_admitted else 'unavailable_no_admitted_snapshots',
            'decisionDate': decision.isoformat(), 'outcomeDate': None if outcome is None else outcome.isoformat(),
            'postOutcomeCheck': 'declared' if outcome is not None else 'not_declared',
            'vintageRule': 'latest_revision_published_on_or_before_decision_date_per_source_asset_period',
            'admissionRule': 'licence_same_source_permits_use_covers_collectedAt_not_expired_at_decision',
            'units': {'value': 'exact_rational_vendor_units', 'coverage': 'fraction_of_universe_assets_with_value',
                      'missingness': 'fraction_of_universe_by_period_cells_without_value', 'dates': 'calendar_date'},
            'snapshots': report, 'panel': panel, 'excludedRevisions': excluded, 'revisionCounts': counts, 'sources': sources}


# ---------------------------------------------------------------- incremental evaluation

def _rows(rows, base, sources):
    result, seen = [], set()
    for row in _list(rows, 1, 2000, 'rows'):
        fields(row, 'assetId date baselineFeatures sourceFeatures sourceAvailableAt target', 'rows')
        for name, keys in (('baselineFeatures', base), ('sourceFeatures', sources), ('sourceAvailableAt', sources)):
            if not isinstance(row[name], dict) or set(row[name]) != set(keys):
                raise NumericalError('FEATURE_SET_MISMATCH', name)
        key = (identity(row['assetId'], 'assetId'), day(row['date'], 'date'))
        if key in seen:
            raise NumericalError('DUPLICATE_ROW', 'rows')
        seen.add(key)
        result.append({'assetId': key[0], 'date': key[1], 'y': decimal(row['target'], 'target'),
                       'x': [decimal(row['baselineFeatures'][n], 'baselineFeatures') for n in base],
                       's': {s: _optional(row['sourceFeatures'][s], 'sourceFeatures') for s in sources},
                       'at': {s: None if row['sourceAvailableAt'][s] is None else day(row['sourceAvailableAt'][s], 'sourceAvailableAt')
                              for s in sources}})
    return result


def _usable(row, source, lag):
    """Value present and available on or before (row date - lag days)."""
    at = row['at'][source]
    return row['s'][source] is not None and at is not None and at <= row['date'] - timedelta(days=lag)


def _ranks(values):
    order = sorted(range(len(values)), key=values.__getitem__)
    ranks, i = [None] * len(values), 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and values[order[j + 1]] == values[order[i]]:
            j += 1
        for k in order[i:j + 1]:
            ranks[k] = F(i + j + 2, 2)  # average 1-based rank for ties
        i = j + 1
    return ranks


def _spearman(a, b):
    if len(a) < 2:
        return None
    ra, rb = _ranks(a), _ranks(b)
    ma, mb = sum(ra) / len(ra), sum(rb) / len(rb)
    cov = sum((x - ma) * (y - mb) for x, y in zip(ra, rb))
    va, vb = sum((x - ma) ** 2 for x in ra), sum((y - mb) ** 2 for y in rb)
    return float(cov) / math.sqrt(float(va * vb)) if va and vb else None


def _fit(train, test, base, extra):
    """OLS with intercept from exact normal equations on training rows only."""
    names = ['intercept'] + base + extra
    design = lambda r: [F(1)] + r['x'] + [r['s'][s] for s in extra]
    common = {'features': names, 'trainRows': len(train), 'testRows': len(test)}
    xs = [design(r) for r in train]
    k = len(names)
    xtx = [[sum(x[i] * x[j] for x in xs) for j in range(k)] for i in range(k)]
    xty = [sum(x[i] * r['y'] for x, r in zip(xs, train)) for i in range(k)]
    beta = solve(xtx, xty)
    if beta is None:
        return {**common, 'status': 'unavailable_singular_design', 'coefficients': None, 'holdoutMse': None,
                'holdoutMseExact': None, 'spearman': None, 'mse': None}
    predict = lambda r: sum(b * v for b, v in zip(beta, design(r)))
    train_mse = sum((r['y'] - predict(r)) ** 2 for r in train) / len(train)
    out = {**common, 'coefficients': {n: ratio(b) for n, b in zip(names, beta)}, 'trainMse': float(train_mse)}
    if not test:
        return {**out, 'status': 'unavailable_empty_holdout', 'holdoutMse': None, 'holdoutMseExact': None, 'spearman': None, 'mse': None}
    preds = [predict(r) for r in test]
    mse = sum((r['y'] - p) ** 2 for r, p in zip(test, preds)) / len(test)
    rho = _spearman(preds, [r['y'] for r in test])
    return {**out, 'status': 'computed_provisional', 'mse': mse, 'holdoutMse': float(mse), 'holdoutMseExact': ratio(mse),
            'spearman': rho, 'spearmanStatus': 'computed' if rho is not None else 'unavailable_constant_ranks'}


def _difference(a, b):
    if a['mse'] is None or b['mse'] is None:
        return None
    return float(a['mse'] - b['mse'])


def _public(model):
    return {k: v for k, v in model.items() if k != 'mse'}


def _evaluate(train, test, base, sources, lag):
    """All comparisons on the common complete-case population (every declared source usable)."""
    complete = lambda r: all(_usable(r, s, lag) for s in sources)
    tr, te = [r for r in train if complete(r)], [r for r in test if complete(r)]
    baseline = _fit(tr, te, base, [])
    every = _fit(tr, te, base, sources)
    per = {}
    for s in sources:
        alone = _fit(tr, te, base, [s])
        without = _fit(tr, te, base, [o for o in sources if o != s])
        status = alone['status'] if baseline['status'] == 'computed_provisional' else 'unavailable_baseline_' + baseline['status']
        per[s] = {'sourceId': s, 'status': status, 'model': alone, 'ablationModel': without,
                  'incrementalLoss': _difference(baseline, alone) if status == 'computed_provisional' else None,
                  'ablationLoss': _difference(without, every),
                  'missingRows': {'train': sum(not _usable(r, s, lag) for r in train), 'test': sum(not _usable(r, s, lag) for r in test)}}
    population = {'completeCaseTrain': len(tr), 'completeCaseTest': len(te),
                  'excludedIncompleteTrain': len(train) - len(tr), 'excludedIncompleteTest': len(test) - len(te)}
    return baseline, every, per, population


def incremental_evaluation(c):
    """Forward-time baseline vs baseline+source comparison with ablation and lag stress."""
    fields(c, 'rows baselineFeatures sources trainEnd testStart embargoDays lagDays requestedAssurance', 'altDataEvaluation')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    base = _ids(c['baselineFeatures'], 0, 8, 'baselineFeatures')
    sources = _ids(c['sources'], 1, 8, 'sources')
    if set(base) & set(sources) or 'intercept' in base + sources:
        raise NumericalError('FEATURE_NAME_COLLISION', 'sources')
    train_end, test_start = day(c['trainEnd'], 'trainEnd'), day(c['testStart'], 'testStart')
    embargo, lag = integer(c['embargoDays'], 0, 3650, 'embargoDays'), integer(c['lagDays'], 0, 3650, 'lagDays')
    if test_start <= train_end + timedelta(days=embargo):
        raise NumericalError('EMBARGO_VIOLATION', 'testStart')
    rows = _rows(c['rows'], base, sources)
    train = [r for r in rows if r['date'] <= train_end]
    test = [r for r in rows if r['date'] >= test_start]

    baseline, every, per, population = _evaluate(train, test, base, sources, 0)
    lag_base, lag_every, lag_per, lag_population = _evaluate(train, test, base, sources, lag)
    full_baseline = _fit(train, test, base, [])
    report = []
    for s in sources:
        item, stressed = per[s], lag_per[s]
        change = None if item['incrementalLoss'] is None or stressed['incrementalLoss'] is None else stressed['incrementalLoss'] - item['incrementalLoss']
        report.append({**item, 'model': _public(item['model']), 'ablationModel': _public(item['ablationModel']),
                       'notAvailableAtRowDate': sum(r['at'][s] is not None and r['at'][s] > r['date'] for r in rows),
                       'lagStress': {'status': stressed['status'], 'incrementalLoss': stressed['incrementalLoss'],
                                     'ablationLoss': stressed['ablationLoss'], 'incrementalLossChange': change,
                                     'missingRows': stressed['missingRows']}})
    return {**meta, **NOT_AVAILABLE,
            'computationStatus': baseline['status'],
            'comparisonPopulation': 'common_complete_case_all_declared_sources_available_at_row_date',
            'fitMethod': 'ols_with_intercept_exact_rational_normal_equations_training_rows_only',
            'lossDefinitions': {'incrementalLoss': 'holdoutMse(baseline) - holdoutMse(baseline+source)',
                                'ablationLoss': 'holdoutMse(allSources minus source) - holdoutMse(allSources)',
                                'lagStress': 'source values dropped unless available on or before row date minus lagDays; population shrinks accordingly'},
            'split': {'trainEnd': train_end.isoformat(), 'testStart': test_start.isoformat(), 'embargoDays': embargo,
                      'trainRows': len(train), 'testRows': len(test), 'embargoRows': len(rows) - len(train) - len(test)},
            'population': population,
            'units': {'holdoutMse': 'target_units_squared_float', 'incrementalLoss': 'target_units_squared_float',
                      'spearman': 'unitless_rank_correlation', 'coefficients': 'exact_rational_target_per_feature_unit',
                      'lagDays': 'calendar_days', 'embargoDays': 'calendar_days'},
            'baseline': _public(baseline), 'allSources': _public(every), 'sources': report,
            'missingnessSensitivity': {'baselineAllRows': _public(full_baseline),
                                       'holdoutMseAllRowsMinusCompleteCase': _difference(full_baseline, baseline)},
            'lagStress': {'lagDays': lag, 'population': lag_population, 'baseline': _public(lag_base), 'allSources': _public(lag_every)},
            'turnover': 'unavailable_requires_portfolio_construction', 'netReturns': 'unavailable_requires_portfolio_construction'}
