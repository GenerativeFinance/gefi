"""GF-M75 slice 2: covariance risk term and dated multi-period outcomes of constructed targets.

Model-local synthetic conformance only. Each period is a full, unchanged slice-1 config passed to
`construct_strategy`; this module never alters construction. It adds (a) a supplied full covariance
risk model used to recompute the objective risk term and a predicted period volatility on the
slice-1 final (post-lot-rounding) weights, and (b) realised gross/net outcomes of those targets over a
dated window strictly after each decision date. Periods without targets (infeasible, unavailable) are
retained, counted and given null outcomes; they are never dropped from the aggregate counts.
"""
from fractions import Fraction as F
from itertools import combinations
import math
from .reference_common import fields, identity, decimal, ratio, metadata, blocked, NumericalError, day, amount
from .portfolio_math import determinant
from .strategy_construction import construct_strategy, VERSION as CONSTRUCTION_VERSION

VERSION = 'strategy-outcomes-1.0.0'
MAX_PERIODS = 60
MAX_COVARIANCE_ASSETS = 10
EVALUATED = {'computed_provisional': 'evaluated', 'computed_provisional_rounding_breach': 'evaluated_rounding_breach'}
UNITS = {'covariance': 'annualised_decimal_return_squared', 'periodYearFraction': 'years_caller_declared',
         'weights': 'fraction_of_navMinor_signed_slice1_final_post_lot_rounding',
         'riskTerm': 'riskAversion*w_transpose*Sigma*w (annualised variance units, by declaration)',
         'predictedVariance': 'decimal_return_squared_over_period = w_transpose*Sigma*w*periodYearFraction',
         'predictedVol': 'decimal_return_over_period_float = sqrt(predictedVariance)',
         'realisedReturns': 'simple_decimal_return_over_window', 'grossReturn': 'fraction_of_navMinor_over_window',
         'netReturn': 'fraction_of_navMinor_over_window_after_slice1_cost', 'money': 'minor_currency_units_exact_rational',
         'realisedVol': 'sample_std_n_minus_1_of_evaluated_period_gross_returns_float',
         'volRatio': 'realisedVol / mean(predictedVol), dimensionless_float'}


def _fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def _covariance(m, ids, decision, field):
    """Exact validation: complete coverage of the universe, symmetric, every principal minor >= 0."""
    fields(m, 'modelId version asOf assetIds covariance', field)
    identity(m['modelId'], f'{field}.modelId')
    identity(m['version'], f'{field}.version')
    if day(m['asOf'], f'{field}.asOf') > decision:
        raise NumericalError('LOOK_AHEAD', f'{field}.asOf')
    names = m['assetIds']
    if not isinstance(names, list) or not 1 <= len(names) <= MAX_COVARIANCE_ASSETS:
        raise NumericalError('ASSET_LIMIT', f'{field}.assetIds')
    for a in names:
        identity(a, f'{field}.assetIds')
    if len(set(names)) != len(names):
        raise NumericalError('DUPLICATE_ASSET', f'{field}.assetIds')
    if set(names) - set(ids):
        raise NumericalError('UNKNOWN_ASSET', f'{field}.assetIds')
    if set(ids) - set(names):
        raise NumericalError('MISSING_ASSET', f'{field}.assetIds')
    n, raw = len(names), m['covariance']
    if not isinstance(raw, list) or len(raw) != n or any(not isinstance(row, list) or len(row) != n for row in raw):
        raise NumericalError('COVARIANCE_DIMENSION', f'{field}.covariance')
    q = [[decimal(v, f'{field}.covariance') for v in row] for row in raw]
    if any(q[i][j] != q[j][i] for i in range(n) for j in range(i)):
        raise NumericalError('COVARIANCE_ASYMMETRIC', f'{field}.covariance')
    # Same rule as portfolio_math.market: symmetric PSD iff all principal minors >= 0, tolerance 0.
    for k in range(1, n + 1):
        for subset in combinations(range(n), k):
            if determinant([[q[i][j] for j in subset] for i in subset]) < 0:
                raise NumericalError('COVARIANCE_NOT_PSD', f'{field}.covariance')
    return {(names[i], names[j]): q[i][j] for i in range(n) for j in range(n)}


def _realised(m, ids, decision, field):
    fields(m, 'startDate endDate returns', field)
    start, end = day(m['startDate'], f'{field}.startDate'), day(m['endDate'], f'{field}.endDate')
    if start <= decision:
        raise NumericalError('LOOK_AHEAD', f'{field}.startDate')
    if end < start:
        raise NumericalError('PERIOD_ORDER', f'{field}.endDate')
    r = m['returns']
    if not isinstance(r, dict):
        raise NumericalError('INPUT_FIELDS', f'{field}.returns')
    if set(r) - set(ids):
        raise NumericalError('UNKNOWN_ASSET', f'{field}.returns')
    if set(ids) - set(r):
        raise NumericalError('MISSING_ASSET', f'{field}.returns')
    out = {a: decimal(v, f'{field}.returns.{a}') for a, v in r.items()}
    if any(v < -1 for v in out.values()):
        raise NumericalError('SIMPLE_RETURN_RANGE', f'{field}.returns')
    return start, end, out


def _book(construction):
    return {row['assetId']: amount(row['currentShares'], 'currentShares') for row in construction['portfolio']['positions']}


def _evaluate(result, sigma, aversion, returns, year_fraction):
    """Covariance objective, predicted period vol and realised gross/net on slice-1 final targets."""
    w = {row['assetId']: _fr(row['finalWeight']) for row in result['stages']['sizing']['assets']}
    exposure = {t['assetId']: _fr(t['targetExposureMinor']) for t in result['targets']}
    nav, cost = _fr(result['navMinor']), _fr(result['stages']['costs']['totalCostMinor'])
    var = sum(w[a] * w[b] * sigma[a, b] for a in w for b in w)
    diag = sum(w[a] ** 2 * sigma[a, a] for a in w)
    o = result['objective']
    alpha, slice1_risk, cost_term = _fr(o['expectedAlpha']), _fr(o['riskTerm']), _fr(o['costTerm'])
    risk = aversion * var
    gross = sum(exposure[a] * returns[a] for a in exposure) / nav
    predicted = var * year_fraction
    return {
        'objectiveRisk': {'covarianceRiskTerm': ratio(risk), 'covarianceDiagonalPart': ratio(aversion * diag),
                          'covarianceOffDiagonalPart': ratio(aversion * (var - diag)),
                          'slice1DiagonalRiskTerm': ratio(slice1_risk),
                          'differenceCovarianceMinusSlice1': ratio(risk - slice1_risk),
                          'diagonalMismatchCovarianceMinusSlice1': ratio(aversion * diag - slice1_risk),
                          'expectedAlpha': ratio(alpha), 'costTerm': ratio(cost_term),
                          'netWithCovariance': ratio(alpha - risk - cost_term),
                          'netSlice1Diagonal': ratio(alpha - slice1_risk - cost_term),
                          'weightsUsed': 'slice1_final_post_lot_rounding'},
        'prediction': {'portfolioVarianceAnnualised': ratio(var), 'predictedVariance': ratio(predicted),
                       'predictedVol': math.sqrt(predicted)},
        'outcome': {'grossReturn': ratio(gross), 'costMinor': ratio(cost), 'netReturn': ratio(gross - cost / nav),
                    'grossPnlMinor': ratio(gross * nav), 'residualCashReturn': 'zero_by_declaration'},
    }, (gross, gross - cost / nav, predicted, cost, nav)


def _aggregate(rows, evaluated):
    counts, outcomes = {}, {}
    for row in rows:
        counts[row['constructionStatus']] = counts.get(row['constructionStatus'], 0) + 1
        outcomes[row['outcomeStatus']] = outcomes.get(row['outcomeStatus'], 0) + 1
    n = len(evaluated)
    agg = {'periodCount': len(rows), 'evaluatedPeriodCount': n, 'notEvaluatedPeriodCount': len(rows) - n,
           'notEvaluatedPeriodIds': [r['periodId'] for r in rows if r['outcome'] is None],
           'countsByConstructionStatus': counts, 'countsByOutcomeStatus': outcomes,
           'meanGrossReturn': None, 'meanNetReturn': None, 'totalCostMinor': ratio(sum((e['cost'] for e in evaluated), F(0))),
           'realisedVol': None, 'meanPredictedVol': None, 'realisedToPredictedVolRatio': None,
           'periodLengthsEqual': len({e['yf'] for e in evaluated}) <= 1, 'meansOver': 'evaluated_periods_only'}
    if not n:
        agg['volComparisonStatus'] = 'unavailable_no_evaluated_periods'
        return agg
    mean_gross = sum(e['gross'] for e in evaluated) / n
    agg.update(meanGrossReturn=ratio(mean_gross), meanNetReturn=ratio(sum(e['net'] for e in evaluated) / n),
               meanPredictedVol=sum(math.sqrt(e['predicted']) for e in evaluated) / n)
    if n < 2:
        agg['volComparisonStatus'] = 'unavailable_fewer_than_two_evaluated_periods'
        return agg
    agg['realisedVol'] = math.sqrt(sum((e['gross'] - mean_gross) ** 2 for e in evaluated) / (n - 1))
    if agg['meanPredictedVol'] == 0:
        agg['volComparisonStatus'] = 'unavailable_zero_predicted_vol'
        return agg
    agg['realisedToPredictedVolRatio'] = agg['realisedVol'] / agg['meanPredictedVol']
    agg['volComparisonStatus'] = 'computed' if agg['periodLengthsEqual'] else 'computed_unequal_period_lengths'
    return agg


def strategy_outcomes(c):
    fields(c, 'periods requestedAssurance', 'strategyOutcomes')
    meta = metadata(c, 'GF-M75', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    periods = c['periods']
    if not isinstance(periods, list) or not 1 <= len(periods) <= MAX_PERIODS:
        raise NumericalError('INPUT_FIELDS', 'periods')
    rows, evaluated, seen, prev = [], [], set(), None
    for i, p in enumerate(periods):
        field = f'periods.{i}'
        fields(p, 'periodId construction covarianceModel realised periodYearFraction', field)
        pid = identity(p['periodId'], f'{field}.periodId')
        if pid in seen:
            raise NumericalError('DUPLICATE_PERIOD', f'{field}.periodId')
        seen.add(pid)
        k = p['construction']
        if not isinstance(k, dict) or k.get('requestedAssurance') != 'none':
            raise NumericalError('ASSURANCE_POLICY', f'{field}.construction.requestedAssurance')
        result = construct_strategy(k)
        decision = day(k['decisionDate'], f'{field}.construction.decisionDate')
        ids = [row['assetId'] for row in k['portfolio']['positions']]
        sigma = _covariance(p['covarianceModel'], ids, decision, f'{field}.covarianceModel')
        start, end, returns = _realised(p['realised'], ids, decision, f'{field}.realised')
        yf = decimal(p['periodYearFraction'], f'{field}.periodYearFraction')
        if not 0 < yf <= 10:
            raise NumericalError('YEAR_FRACTION_DOMAIN', f'{field}.periodYearFraction')
        book = _book(k)
        if prev is None:
            continuity, nav_check = 'initial_holdings_declared', {'status': 'initial_nav_declared', 'carriedNavMinor': None,
                                                                   'declaredMinusCarriedMinor': None}
        else:
            if result['currency'] != prev['currency']:
                raise NumericalError('CURRENCY_MISMATCH', f'{field}.construction.portfolio.currency')
            if decision <= prev['decision'] or decision < prev['end']:
                raise NumericalError('PERIOD_ORDER', f'{field}.construction.decisionDate')
            # Holdings carry: previous targets if it had any, else the previous (untraded) holdings.
            if any(prev['book'].get(a, 0) != book.get(a, 0) for a in set(prev['book']) | set(book)):
                raise NumericalError('HOLDINGS_CONTINUITY', f'{field}.construction.portfolio.positions.currentShares')
            continuity = 'matches_previous_targets' if prev['evaluated'] else 'matches_previous_untraded_holdings'
            nav = _fr(result['navMinor'])
            if prev['evaluated']:
                carried = prev['nav'] * (1 + prev['net'])
                nav_check = {'status': 'computed', 'carriedNavMinor': ratio(carried), 'declaredMinusCarriedMinor': ratio(nav - carried)}
            else:
                nav_check = {'status': 'unavailable_previous_period_not_evaluated', 'carriedNavMinor': None,
                             'declaredMinusCarriedMinor': None}
        status = result['computationStatus']
        row = {'periodId': pid, 'decisionDate': k['decisionDate'], 'realisedWindow': {'startDate': p['realised']['startDate'],
               'endDate': p['realised']['endDate']}, 'periodYearFraction': ratio(yf), 'constructionStatus': status,
               'outcomeStatus': EVALUATED.get(status, 'not_evaluated_' + status), 'holdingsContinuity': continuity,
               'navContinuity': nav_check,
               'covarianceModel': {key: p['covarianceModel'][key] for key in ('modelId', 'version', 'asOf', 'assetIds')},
               'objectiveRisk': None, 'prediction': None, 'outcome': None, 'construction': result}
        state = {'currency': result['currency'], 'decision': decision, 'end': end, 'evaluated': status in EVALUATED}
        if status in EVALUATED:
            aversion = decimal(k['objective']['riskAversion'], 'riskAversion')
            parts, (gross, net, predicted, cost, nav) = _evaluate(result, sigma, aversion, returns, yf)
            row.update(parts)
            evaluated.append({'gross': gross, 'net': net, 'predicted': predicted, 'cost': cost, 'yf': yf})
            state.update(book={t['assetId']: t['targetShares'] for t in result['targets']}, nav=nav, net=net)
        else:
            state['book'] = book
        rows.append(row)
        prev = state
    agg = _aggregate(rows, evaluated)
    n = agg['evaluatedPeriodCount']
    status = ('unavailable_no_evaluated_periods' if n == 0 else 'computed_provisional' if n == len(rows)
              else 'computed_provisional_with_unevaluated_periods')
    return {**meta, 'computationStatus': status, 'constructionVersion': CONSTRUCTION_VERSION, 'units': UNITS,
            'returnType': 'simple', 'costTreatment': 'slice1_cost_charged_once_per_period_at_rebalance',
            'riskModelScope': 'supplied_full_covariance_objective_and_prediction_only_construction_unchanged',
            'periods': rows, 'aggregate': agg}
