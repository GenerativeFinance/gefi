"""GF-M71 slice 2: feature ablation, fold stability and a declared score-to-position policy.

Wraps the unchanged `boosted-alpha-1.0.0` slice. Every evaluation uses outer-test (holdout)
predictions and labels only; training-fit figures stay in separate objects. Synthetic numerical
conformance only; no predictive or investment utility is claimed.
"""
from fractions import Fraction
import math
from .boosted_alpha import boosted_alpha, spearman, VERSION as BASE_VERSION
from .reference_common import fields, identity, decimal, metadata, blocked, ratio, NumericalError

MODEL, VERSION = 'GF-M71', 'boosted-alpha-evaluation-1.0.0'
BASE_FIELDS = 'featureSchema target rows missingValuePolicy folds embargoDays hyperparameterGrid baseline requestedAssurance'
COMPUTED = 'computed_provisional'


def _policy(p):
    fields(p, 'topFraction bottomFraction costRate', 'positionPolicy')
    top = decimal(p['topFraction'], 'positionPolicy.topFraction')
    bottom = decimal(p['bottomFraction'], 'positionPolicy.bottomFraction')
    cost = decimal(p['costRate'], 'positionPolicy.costRate')
    for value, field in ((top, 'topFraction'), (bottom, 'bottomFraction')):
        if not 0 < value <= Fraction(1, 2):
            raise NumericalError('POSITION_POLICY', 'positionPolicy.' + field)
    if not 0 <= cost <= 1:
        raise NumericalError('POSITION_POLICY', 'positionPolicy.costRate')
    return top, bottom, cost


def _ablation_spec(spec):
    """'each' or a list (0-50) of unique feature identities; membership is checked after the base run."""
    if spec == 'each':
        return spec
    if not isinstance(spec, list) or len(spec) > 50:
        raise NumericalError('ABLATION', 'ablation')
    names = [identity(v, 'ablation') for v in spec]
    if len(set(names)) != len(names):
        raise NumericalError('ABLATION', 'ablation')
    return names


def _ablated_config(c, excluded, name, fold, selected):
    """Slice-1 config without `name`, restricted to the base run's eligible rows, one fold, fixed grid."""
    drop = lambda d: {k: v for k, v in d.items() if k != name}
    rows = [{**r, 'features': drop(r['features']), 'featureAvailableAt': drop(r['featureAvailableAt'])}
            for i, r in enumerate(c['rows']) if i not in excluded]
    return {**{k: c[k] for k in BASE_FIELDS.split()}, 'featureSchema': [s for s in c['featureSchema'] if s['name'] != name],
            'rows': rows, 'folds': [fold],
            'hyperparameterGrid': {'learningRate': [selected['learningRate']], 'nRounds': [selected['nRounds']]}}


def _diff(a, b):
    return None if a is None or b is None else a - b


def _ablate(c, full, names, features):
    excluded = {e['rowIndex'] for e in full['dataQuality']['excludedRows']}
    out, trials = [], 0
    for fold, f in zip(c['folds'], full['folds']):
        entries = []
        for name in features:
            missing = {'trainingFit': None, 'holdout': None}
            if f['status'] != COMPUTED:
                entries.append({'feature': name, 'status': 'not_computed_fold_unavailable', **missing})
                continue
            if len(names) == 1:
                entries.append({'feature': name, 'status': 'not_computable_no_remaining_features', **missing})
                continue
            sel = f['search']['selected']
            a = boosted_alpha(_ablated_config(c, excluded, name, fold, sel))['folds'][0]
            if (a['status'], a['outerSplit'], a['innerSplit']) != (f['status'], f['outerSplit'], f['innerSplit']):
                raise NumericalError('ABLATION_SPLIT_MISMATCH', f"folds.{f['foldId']}")
            trials += a['search']['searchTrialCount']
            fh, ah, ft, at = f['holdout'], a['holdout'], f['trainingFit'], a['trainingFit']
            ic_full, ic_ablated = fh['rankIc']['mean'], ah['rankIc']['mean']
            ic_delta = _diff(ic_ablated, ic_full)
            entries.append({'feature': name, 'status': COMPUTED,
                            'fixedHyperparameters': {'learningRate': sel['learningRate'], 'nRounds': sel['nRounds']},
                            'ablationTrialCount': a['search']['searchTrialCount'], 'roundsFitted': a['model']['roundsFitted'],
                            'trainingFit': {'observation': 'trainingFit', 'partition': 'outer_training_purged', 'rows': at['rows'],
                                            'fullMse': ft['mse'], 'ablatedMse': at['mse'], 'mseDelta': at['mse'] - ft['mse']},
                            'holdout': {'observation': 'holdout', 'partition': 'outer_test', 'rows': ah['rows'],
                                        'fullMse': fh['mse'], 'ablatedMse': ah['mse'], 'mseDelta': ah['mse'] - fh['mse'],
                                        'fullMeanIc': ic_full, 'ablatedMeanIc': ic_ablated, 'meanIcDelta': ic_delta,
                                        'icDateCounts': {'full': fh['rankIc']['count'], 'ablated': ah['rankIc']['count']},
                                        'meanIcDeltaStatus': COMPUTED if ic_delta is not None else 'undefined_mean_ic_unavailable'}})
        out.append({'foldId': f['foldId'], 'foldStatus': f['status'], 'features': entries})
    return out, trials


def fold_stability(folds, names):
    """Across-fold dispersion of holdout mean IC, selected-hyperparameter frequency and
    Spearman correlation of per-feature mean |contribution| between consecutive declared folds."""
    done = [f for f in folds if f['status'] == COMPUTED]
    ics = [f['holdout']['rankIc']['mean'] for f in done if f['holdout']['rankIc']['mean'] is not None]
    m = sum(ics) / len(ics) if ics else None
    sd = math.sqrt(sum((v - m) ** 2 for v in ics) / (len(ics) - 1)) if len(ics) > 1 else None
    counts = {}
    for f in done:
        key = (f['search']['selected']['learningRate'], f['search']['selected']['nRounds'])
        counts[key] = counts.get(key, 0) + 1
    order = sorted(counts, key=lambda k: (-counts[k], Fraction(k[0]), k[1]))
    frequency = [{'learningRate': lr, 'nRounds': n, 'folds': counts[(lr, n)], 'fraction': ratio(Fraction(counts[(lr, n)], len(done)))}
                 for lr, n in order]
    pairs = []
    for a, b in zip(folds, folds[1:]):
        pair = {'fromFold': a['foldId'], 'toFold': b['foldId'], 'spearman': None}
        if a['status'] != COMPUTED or b['status'] != COMPUTED:
            pairs.append({**pair, 'status': 'unavailable_fold_not_computed'})
            continue
        rho = spearman(*([f['holdout']['meanAbsContribution'][n] for n in names] for f in (a, b)))
        pairs.append({**pair, 'spearman': rho, 'status': COMPUTED if rho is not None else 'undefined_constant_ranks'})
    return {'computedFolds': len(done),
            'holdoutMeanIc': {'mean': m, 'std': sd, 'stdDefinition': 'sample_n_minus_1', 'foldsWithIc': len(ics),
                              'foldsWithoutIc': len(done) - len(ics), 'weighting': 'equal_per_fold'},
            'selectedHyperparameterFrequency': frequency,
            'contributionRankStability': {'statistic': 'spearman_of_mean_abs_contribution_by_feature',
                                          'pairs': 'consecutive_declared_folds', 'values': pairs}}


def position_path(entries, top, bottom, cost_rate):
    """Equal-weight long top / short bottom per decision date (gross 2, net 0), exact Fractions.
    entries: [{assetId, decisionDate, score (float), label (Fraction)}]. Turnover is measured against
    the previous positioned date (flat before the first); skipped dates carry no trades and no return."""
    by_date = {}
    for e in entries:
        by_date.setdefault(e['decisionDate'], []).append(e)
    dates, few, overlap, prev, prev_date = [], 0, 0, {}, None
    totals = {'gross': Fraction(0), 'traded': Fraction(0), 'cost': Fraction(0), 'net': Fraction(0)}
    for t in sorted(by_date):
        group = sorted(by_date[t], key=lambda e: (e['score'], e['assetId']))
        n = len(group)
        if n < 2:
            few += 1
            dates.append({'date': t, 'assets': n, 'status': 'skipped_fewer_than_2_assets'})
            continue
        n_long, n_short = math.ceil(top * n), math.ceil(bottom * n)
        if n_long + n_short > n:
            overlap += 1
            dates.append({'date': t, 'assets': n, 'status': 'skipped_sides_overlap'})
            continue
        short, long = group[:n_short], group[n - n_long:]
        w = {e['assetId']: Fraction(1, n_long) for e in long}
        w.update({e['assetId']: -Fraction(1, n_short) for e in short})
        gross = sum(w[e['assetId']] * e['label'] for e in short + long)
        traded = sum(abs(w.get(a, 0) - prev.get(a, 0)) for a in set(w) | set(prev))
        cost = cost_rate * traded
        tie = group[n_short - 1]['score'] == group[n_short]['score'] or group[n - n_long - 1]['score'] == group[n - n_long]['score']
        for key, value in (('gross', gross), ('traded', traded), ('cost', cost), ('net', gross - cost)):
            totals[key] += value
        dates.append({'date': t, 'assets': n, 'status': 'positioned', 'long': [e['assetId'] for e in long],
                      'short': [e['assetId'] for e in short], 'weights': {a: ratio(v) for a, v in sorted(w.items())},
                      'boundaryScoreTie': tie, 'turnoverFrom': prev_date or 'flat', 'grossReturn': ratio(gross),
                      'tradedFraction': ratio(traded), 'oneWayTurnover': ratio(traded / 2), 'cost': ratio(cost),
                      'netReturn': ratio(gross - cost)})
        prev, prev_date = w, t
    k = len(dates) - few - overlap
    return {'status': COMPUTED if k else 'unavailable_no_positioned_dates', 'dates': dates,
            'summary': {'positionedDates': k, 'skippedFewerThan2Assets': few, 'skippedSidesOverlap': overlap,
                        'totalGrossReturn': ratio(totals['gross']), 'totalTradedFraction': ratio(totals['traded']),
                        'totalCost': ratio(totals['cost']), 'totalNetReturn': ratio(totals['net']),
                        'meanNetReturn': ratio(totals['net'] / k) if k else None,
                        'meanOneWayTurnover': ratio(totals['traded'] / 2 / k) if k else None}}


def _positions(c, full, top, bottom, cost):
    labels = {(r['assetId'], r['decisionDate']): r['label'] for r in c['rows']}
    out = []
    for f in full['folds']:
        if f['status'] != COMPUTED:
            out.append({'foldId': f['foldId'], 'status': 'not_computed_fold_unavailable', 'dates': [], 'summary': None})
            continue
        entries = [{'assetId': p['assetId'], 'decisionDate': p['decisionDate'], 'score': p['score'],
                    'label': decimal(labels[(p['assetId'], p['decisionDate'])], 'rows.label')} for p in f['holdout']['predictions']]
        out.append({'foldId': f['foldId'], 'observation': 'holdout', 'partition': 'outer_test',
                    **position_path(entries, top, bottom, cost)})
    return out


def boosted_alpha_evaluation(c):
    fields(c, BASE_FIELDS + ' ablation positionPolicy', 'boostedAlphaEvaluation')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    top, bottom, cost = _policy(c['positionPolicy'])
    spec = _ablation_spec(c['ablation'])
    full = boosted_alpha({k: c[k] for k in BASE_FIELDS.split()})
    names = full['featureNames']
    features = list(names) if spec == 'each' else spec
    if any(name not in names for name in features):
        raise NumericalError('ABLATION', 'ablation')
    ablations, trials = _ablate(c, full, names, features)
    unit = c['target']['unit']
    return {**meta, 'computationStatus': full['computationStatus'], 'baseModelVersion': BASE_VERSION, 'featureNames': names,
            'units': {'mseDelta': f'({unit})^2', 'meanIcDelta': 'spearman_rank_correlation_dimensionless',
                      'contributionRankSpearman': 'dimensionless', 'weights': 'fraction_of_capital',
                      'tradedFraction': 'sum_abs_weight_change_fraction_of_capital',
                      'oneWayTurnover': 'half_sum_abs_weight_change_fraction_of_capital',
                      'costRate': 'fraction_of_traded_notional', 'grossReturn': unit, 'cost': unit, 'netReturn': unit,
                      'frequencyFraction': 'exact_ratio_of_computed_folds'},
            'boostedAlpha': full,
            'featureAblation': {'features': features, 'folds': ablations, 'ablationTrialsTotal': trials,
                                'searchTrialsTotal': full['searchTrialsTotal'],
                                'rule': 'refit_without_feature_using_fold_selected_hyperparameters',
                                'trialAccounting': 'fixed_grid_one_trial_per_ablation_counted_separately_from_search',
                                'rows': 'base_run_eligible_rows_only', 'delta': 'ablated_minus_full'},
            'foldStability': fold_stability(full['folds'], names),
            'positionPolicy': {'declared': {'topFraction': ratio(top), 'bottomFraction': ratio(bottom), 'costRate': ratio(cost),
                                            'sideCount': 'ceil(fraction*assetsOnDate)', 'weighting': 'equal_within_side',
                                            'grossExposure': 2, 'netExposure': 0,
                                            'ordering': 'ascending_score_then_assetId_short_first_long_last',
                                            'cost': 'costRate*tradedFraction', 'initialPortfolio': 'flat',
                                            'terminalLiquidation': 'not_charged', 'compounding': 'none',
                                            'realisedReturn': 'sum(weight*holdout_label)_label_read_as_return_in_target_unit'},
                               'folds': _positions(c, full, top, bottom, cost)},
            'limitations': ['synthetic_numerical_conformance_only', 'no_predictive_or_investment_utility_claimed',
                            'float_statistics_not_exact', 'overlapping_label_horizons_make_per_date_returns_non_additive',
                            'no_slippage_borrow_or_capacity_model']}
