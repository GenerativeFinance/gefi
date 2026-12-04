"""GF-M71 bounded boosted-alpha evaluation slice.

Point-in-time panel validation, purged nested walk-forward splits and deterministic
least-squares gradient boosting with depth-1 regression stumps. Regression targets
only; no predictive or investment utility is claimed.
"""
from datetime import timedelta
import math
from .reference_common import fields, identity, decimal, metadata, blocked, day, integer, NumericalError

MODEL, VERSION = 'GF-M71', 'boosted-alpha-1.0.0'
ROW_FIELDS = 'assetId decisionDate features featureAvailableAt label labelStart labelEnd'
FOLD_FIELDS = 'id trainEnd validationStart validationEnd testStart testEnd'


def _schema(c):
    schema, target = c['featureSchema'], c['target']
    if not isinstance(schema, list) or not 1 <= len(schema) <= 50:
        raise NumericalError('FEATURE_SCHEMA', 'featureSchema')
    names, units, lags = [], {}, {}
    for item in schema:
        fields(item, 'name unit maxAvailabilityLagDays', 'featureSchema')
        name = identity(item['name'], 'featureSchema.name')
        if name in units:
            raise NumericalError('FEATURE_SCHEMA', 'featureSchema.name')
        names.append(name)
        units[name] = identity(item['unit'], 'featureSchema.unit')
        lags[name] = integer(item['maxAvailabilityLagDays'], 0, 3660, 'maxAvailabilityLagDays')
    fields(target, 'name unit horizonDays', 'target')
    identity(target['name'], 'target.name')
    identity(target['unit'], 'target.unit')
    horizon = integer(target['horizonDays'], 1, 3660, 'target.horizonDays')
    return names, units, lags, horizon


def _panel(rows, names, lags, horizon):
    """Validate every row; rows with a missing value are excluded with reasons, never imputed."""
    if not isinstance(rows, list) or not 1 <= len(rows) <= 5000:
        raise NumericalError('PANEL_SIZE', 'rows')
    eligible, excluded, seen = [], [], set()
    for i, r in enumerate(rows):
        f = f'rows[{i}]'
        fields(r, ROW_FIELDS, f)
        asset, t = identity(r['assetId'], f + '.assetId'), day(r['decisionDate'], f + '.decisionDate')
        if (asset, t) in seen:
            raise NumericalError('DUPLICATE_ROW', f)
        seen.add((asset, t))
        for key in ('features', 'featureAvailableAt'):
            if not isinstance(r[key], dict) or set(r[key]) != set(names):
                raise NumericalError('FEATURE_SCHEMA', f'{f}.{key}')
        start, end = day(r['labelStart'], f + '.labelStart'), day(r['labelEnd'], f + '.labelEnd')
        if start <= t:
            raise NumericalError('LABEL_TIMING', f + '.labelStart')
        if (end - start).days != horizon:
            raise NumericalError('LABEL_HORIZON', f + '.labelEnd')
        x, reasons = [], []
        for name in names:
            value, available = r['features'][name], r['featureAvailableAt'][name]
            if available is None:
                if value is not None:
                    raise NumericalError('FEATURE_AVAILABILITY', f'{f}.featureAvailableAt.{name}')
            else:
                at = day(available, f'{f}.featureAvailableAt.{name}')
                if at > t:
                    raise NumericalError('FUTURE_FEATURE', f'{f}.featureAvailableAt.{name}')
                if (t - at).days > lags[name]:
                    raise NumericalError('STALE_FEATURE', f'{f}.featureAvailableAt.{name}')
            if value is None:
                reasons.append('missing_feature:' + name)
            else:
                x.append(float(decimal(value, f'{f}.features.{name}')))
        label = None if r['label'] is None else float(decimal(r['label'], f + '.label'))
        if label is None:
            reasons.append('missing_label')
        if reasons:
            excluded.append({'rowIndex': i, 'assetId': asset, 'decisionDate': r['decisionDate'], 'reasons': reasons})
        else:
            eligible.append({'i': i, 'asset': asset, 't': t, 'start': start, 'end': end, 'x': x, 'y': label})
    return eligible, excluded


def assert_separated(train, evaluation, window_start, span_end, zone_end):
    """Hard failure if any training row shares, overlaps or sits in the embargo zone of the evaluation rows."""
    shared = {r['i'] for r in train} & {r['i'] for r in evaluation}
    for r in train:
        if shared or (r['start'] <= span_end and r['end'] >= window_start) or window_start <= r['t'] <= zone_end:
            raise NumericalError('SPLIT_OVERLAP', 'folds')


def _purge(candidates, evaluation, window_start, window_end, embargo):
    """Drop candidates whose label span overlaps [window start, last evaluation label end]
    (label overlap) or whose decision date lies in [window start, span end + embargo] (embargo)."""
    span_end = max([window_end] + [r['end'] for r in evaluation])
    zone_end = span_end + timedelta(days=embargo)
    kept, overlap, embargoed = [], 0, 0
    for r in candidates:
        if r['start'] <= span_end and r['end'] >= window_start:
            overlap += 1
        elif window_start <= r['t'] <= zone_end:
            embargoed += 1
        else:
            kept.append(r)
    assert_separated(kept, evaluation, window_start, span_end, zone_end)
    return kept, {'candidates': len(candidates), 'labelOverlapPurged': overlap, 'embargoed': embargoed,
                  'retained': len(kept), 'evaluationLabelSpan': [window_start.isoformat(), span_end.isoformat()],
                  'embargoZoneEnd': zone_end.isoformat()}


def fit(X, y, learning_rate, rounds):
    """Least-squares boosting of depth-1 stumps (x <= threshold goes left).
    Ties in SSE keep the lowest feature index, then the lowest threshold."""
    n, k = len(y), len(X[0])
    base = sum(y) / n
    pred, stumps = [base] * n, []
    orders = [sorted(range(n), key=lambda i, j=j: X[i][j]) for j in range(k)]
    for _ in range(rounds):
        res = [a - b for a, b in zip(y, pred)]
        total, total_sq = sum(res), sum(v * v for v in res)
        best = None
        for j, order in enumerate(orders):
            s = q = 0.0
            for pos in range(n - 1):
                i = order[pos]
                s, q = s + res[i], q + res[i] * res[i]
                a, b = X[i][j], X[order[pos + 1]][j]
                if a == b:
                    continue
                nl, nr = pos + 1, n - pos - 1
                sse = (q - s * s / nl) + ((total_sq - q) - (total - s) ** 2 / nr)
                if best is None or sse < best[0]:
                    best = (sse, j, (a + b) / 2, s / nl, (total - s) / nr)
        if best is None:
            break
        _, j, threshold, left, right = best
        stumps.append({'feature': j, 'threshold': threshold, 'leftLeaf': left, 'rightLeaf': right})
        pred = [p + learning_rate * (left if x[j] <= threshold else right) for p, x in zip(pred, X)]
    return {'base': base, 'learningRate': learning_rate, 'stumps': stumps}


def explain(model, x, rounds=None):
    """Score and exact additive per-feature contributions (base + sum(contributions) == score)."""
    score, contributions = model['base'], [0.0] * len(x)
    for s in model['stumps'][:rounds]:
        v = model['learningRate'] * (s['leftLeaf'] if x[s['feature']] <= s['threshold'] else s['rightLeaf'])
        score += v
        contributions[s['feature']] += v
    return score, contributions


def mse(pred, y):
    return sum((p - a) ** 2 for p, a in zip(pred, y)) / len(y)


def _ranks(v):
    order, r, i = sorted(range(len(v)), key=lambda k: v[k]), [0.0] * len(v), 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and v[order[j + 1]] == v[order[i]]:
            j += 1
        for k in range(i, j + 1):
            r[order[k]] = (i + j) / 2 + 1
        i = j + 1
    return r


def spearman(a, b):
    """Pearson correlation of average-tie ranks; None when either side has constant ranks."""
    ra, rb = _ranks(a), _ranks(b)
    ma, mb = sum(ra) / len(ra), sum(rb) / len(rb)
    cov = sum((u - ma) * (v - mb) for u, v in zip(ra, rb))
    va, vb = sum((u - ma) ** 2 for u in ra), sum((v - mb) ** 2 for v in rb)
    return None if va == 0 or vb == 0 else cov / math.sqrt(va * vb)


def _rank_ic(test, scores):
    by_date = {}
    for r, s in zip(test, scores):
        by_date.setdefault(r['t'], []).append((s, r['y']))
    per, few, constant = [], 0, 0
    for t in sorted(by_date):
        pairs = by_date[t]
        if len(pairs) < 3:
            few += 1
            continue
        ic = spearman([p[0] for p in pairs], [p[1] for p in pairs])
        if ic is None:
            constant += 1
            continue
        per.append({'date': t.isoformat(), 'assets': len(pairs), 'ic': ic})
    values = [p['ic'] for p in per]
    m = sum(values) / len(values) if values else None
    sd = math.sqrt(sum((v - m) ** 2 for v in values) / (len(values) - 1)) if len(values) > 1 else None
    return {'perDate': per, 'mean': m, 'std': sd, 'stdDefinition': 'sample_n_minus_1', 'count': len(values),
            'skippedFewerThan3Assets': few, 'skippedConstantRanks': constant}


def _grid(g):
    fields(g, 'learningRate nRounds', 'hyperparameterGrid')
    lrs, ns = g['learningRate'], g['nRounds']
    if not isinstance(lrs, list) or not isinstance(ns, list) or not 1 <= len(lrs) <= 10 or not 1 <= len(ns) <= 10:
        raise NumericalError('HYPERPARAMETER_GRID', 'hyperparameterGrid')
    parsed = sorted((decimal(v, 'hyperparameterGrid.learningRate'), v) for v in lrs)
    rounds = sorted(integer(v, 1, 500, 'hyperparameterGrid.nRounds') for v in ns)
    if any(not 0 < v <= 1 for v, _ in parsed) or len({v for v, _ in parsed}) != len(parsed) or len(set(rounds)) != len(rounds):
        raise NumericalError('HYPERPARAMETER_GRID', 'hyperparameterGrid')
    return [(float(v), text) for v, text in parsed], rounds


def _fold(fold, rows, names, embargo, lrs, ns):
    fields(fold, FOLD_FIELDS, 'folds')
    fid = identity(fold['id'], 'folds.id')
    tr, vs, ve, ts, te = (day(fold[k], f'folds.{k}') for k in FOLD_FIELDS.split()[1:])
    if not vs <= ve <= tr < ts <= te:
        raise NumericalError('FOLD_BOUNDARY', f'folds.{fid}')
    test = [r for r in rows if ts <= r['t'] <= te]
    outer, outer_counts = _purge([r for r in rows if r['t'] <= tr], test, ts, te, embargo)
    validation = [r for r in outer if vs <= r['t'] <= ve]
    inner, inner_counts = _purge([r for r in outer if not vs <= r['t'] <= ve], validation, vs, ve, embargo)
    if not {r['i'] for r in inner + validation} <= {r['i'] for r in outer}:
        raise NumericalError('SPLIT_OVERLAP', f'folds.{fid}')
    result = {'foldId': fid, 'boundaries': dict(fold), 'outerSplit': {**outer_counts, 'test': len(test)},
              'innerSplit': {**inner_counts, 'validation': len(validation)}}
    if not (test and outer and validation and inner):
        return {**result, 'status': 'unavailable_insufficient_rows', 'search': None, 'model': None,
                'trainingFit': None, 'holdout': None}
    Xi, yi = [r['x'] for r in inner], [r['y'] for r in inner]
    trials = []
    for lr, text in lrs:  # a greedy n-round fit is the n-round prefix of the max-round fit
        model = fit(Xi, yi, lr, ns[-1])
        for n in ns:
            pred = [explain(model, r['x'], n)[0] for r in validation]
            trials.append({'learningRate': text, 'nRounds': n, 'validationMse': mse(pred, [r['y'] for r in validation])})
    chosen = min(trials, key=lambda t: (t['validationMse'], t['nRounds'], float(decimal(t['learningRate'], 'lr'))))
    model = fit([r['x'] for r in outer], [r['y'] for r in outer], float(decimal(chosen['learningRate'], 'lr')), chosen['nRounds'])
    train_pred = [explain(model, r['x'])[0] for r in outer]
    explained = [explain(model, r['x']) for r in test]
    scores, ys = [s for s, _ in explained], [r['y'] for r in test]
    baseline = sum(r['y'] for r in outer) / len(outer)
    identity_residual = max(abs(s - model['base'] - sum(c)) for s, c in explained)
    return {**result, 'status': 'computed_provisional',
            'search': {'trials': trials, 'searchTrialCount': len(trials), 'selected': chosen,
                       'selectionRule': 'min_inner_validation_mse_then_fewer_rounds_then_lower_learning_rate',
                       'refit': 'full_purged_outer_training_partition'},
            'model': {'base': model['base'], 'learningRate': chosen['learningRate'], 'nRoundsDeclared': chosen['nRounds'],
                      'roundsFitted': len(model['stumps']),
                      'stumps': [{**s, 'featureName': names[s['feature']]} for s in model['stumps']]},
            'trainingFit': {'observation': 'trainingFit', 'partition': 'outer_training_purged', 'rows': len(outer),
                            'mse': mse(train_pred, [r['y'] for r in outer])},
            'holdout': {'observation': 'holdout', 'partition': 'outer_test', 'rows': len(test), 'mse': mse(scores, ys),
                        'baseline': {'policy': 'training_mean', 'prediction': baseline, 'mse': mse([baseline] * len(ys), ys)},
                        'rankIc': _rank_ic(test, scores), 'contributionIdentityMaxAbsResidual': identity_residual,
                        'meanAbsContribution': {n: sum(abs(c[j]) for _, c in explained) / len(test) for j, n in enumerate(names)},
                        'predictions': [{'assetId': r['asset'], 'decisionDate': r['t'].isoformat(), 'label': r['y'], 'score': s,
                                         'contributions': dict(zip(names, c))} for r, (s, c) in zip(test, explained)]}}


def boosted_alpha(c):
    fields(c, 'featureSchema target rows missingValuePolicy folds embargoDays hyperparameterGrid baseline requestedAssurance', 'boostedAlpha')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    names, units, lags, horizon = _schema(c)
    if c['missingValuePolicy'] != 'exclude_row':
        raise NumericalError('MISSING_VALUE_POLICY', 'missingValuePolicy')
    if c['baseline'] != 'training_mean':
        raise NumericalError('BASELINE_POLICY', 'baseline')
    embargo = integer(c['embargoDays'], 0, 3660, 'embargoDays')
    lrs, ns = _grid(c['hyperparameterGrid'])
    rows, excluded = _panel(c['rows'], names, lags, horizon)
    folds = c['folds']
    if not isinstance(folds, list) or not 1 <= len(folds) <= 20:
        raise NumericalError('FOLD_BOUNDARY', 'folds')
    results = [_fold(f, rows, names, embargo, lrs, ns) for f in folds]
    if len({r['foldId'] for r in results}) != len(results):
        raise NumericalError('DUPLICATE_FOLD', 'folds')
    computed = sum(r['status'] == 'computed_provisional' for r in results)
    reasons = {}
    for e in excluded:
        for reason in e['reasons']:
            reasons[reason] = reasons.get(reason, 0) + 1
    unit = c['target']['unit']
    return {**meta, 'computationStatus': 'computed_provisional' if computed == len(results) else
            ('partially_unavailable' if computed else 'unavailable_insufficient_rows'),
            'target': dict(c['target']), 'featureNames': names,
            'units': {'label': unit, 'score': unit, 'featureContributions': unit, 'base': unit, 'mse': f'({unit})^2',
                      'rankIc': 'spearman_rank_correlation_dimensionless', 'learningRate': 'dimensionless',
                      'features': units, 'dates': 'calendar_day_inclusive'},
            'dataQuality': {'rowsDeclared': len(c['rows']), 'rowsEligible': len(rows), 'rowsExcluded': len(excluded),
                            'missingValuePolicy': 'exclude_row', 'excludedReasonCounts': reasons, 'excludedRows': excluded},
            'splitPolicy': {'embargoDays': embargo, 'labelInterval': 'closed_[labelStart,labelEnd]',
                            'purge': 'training_label_overlaps_[windowStart,max(windowEnd,last_eval_labelEnd)]',
                            'embargo': 'training_decisionDate_in_[windowStart,labelSpanEnd+embargoDays]',
                            'inner': 'validation_block_inside_purged_outer_training_same_rule'},
            'folds': results, 'searchTrialsTotal': sum(r['search']['searchTrialCount'] for r in results if r['search']),
            'classificationCalibration': 'out_of_scope_regression_target_only',
            'positionConstruction': 'not_performed_separate_policy_required',
            'featureContributionInterpretation': 'describes_fitted_model_not_causal_drivers',
            'featureAblation': 'not_implemented',
            'limitations': ['synthetic_numerical_conformance_only', 'no_predictive_or_investment_utility_claimed',
                            'float_statistics_not_exact', 'depth_1_stumps_only']}
