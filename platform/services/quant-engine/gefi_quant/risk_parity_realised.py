"""GF-M70 held-out realised-risk evaluation of risk-budget proposals and same-input baselines.

Calls the unchanged ``risk-parity-1.0.1`` allocation and evaluates its proposed gross weights,
the equal-weight baseline and the constrained-minimum-variance baseline on caller-supplied
realised returns dated strictly after the covariance cutoff. Synthetic numerical conformance
only: this is not a backtest of a live strategy and implies no superiority.
"""
from fractions import Fraction as F
import math
from .reference_common import fields, decimal, identity, ratio, metadata, blocked, day, NumericalError
from .risk_parity import risk_parity

VERSION = 'risk-parity-realised-1.0.0'
MAX_PERIODS = 520
WEIGHT_POLICY = 'constant_weights_each_return_period_rebalancing_costs_not_charged'


def _fraction(value):
    return F(int(value['numerator']), int(value['denominator']))


def _returns(r, ids, cutoff):
    fields(r, 'sourceId assetIds dates returns returnUnit', 'realisedReturns')
    identity(r['sourceId'], 'realisedReturns.sourceId')
    if r['assetIds'] != ids:
        raise NumericalError('ASSET_ALIGNMENT', 'realisedReturns.assetIds')
    if r['returnUnit'] != 'decimal_simple_return_per_covariance_period':
        raise NumericalError('RETURN_UNITS', 'realisedReturns.returnUnit')
    dates, rows = r['dates'], r['returns']
    if not isinstance(dates, list) or not isinstance(rows, list) or len(dates) != len(rows) or not 1 <= len(dates) <= MAX_PERIODS:
        raise NumericalError('RETURN_DIMENSION', 'realisedReturns')
    parsed = [day(d, 'realisedReturns.dates') for d in dates]
    if any(a >= b for a, b in zip(parsed, parsed[1:])):
        raise NumericalError('DATE_ORDER', 'realisedReturns.dates')
    # Evaluation returns must postdate the information used to estimate covariance.
    if parsed[0] <= cutoff:
        raise NumericalError('LOOK_AHEAD', 'realisedReturns.dates')
    out = []
    for row in rows:
        if not isinstance(row, list) or len(row) != len(ids):
            raise NumericalError('RETURN_DIMENSION', 'realisedReturns.returns')
        values = [decimal(v, 'realisedReturns.returns') for v in row]
        if min(values) < -1:
            raise NumericalError('SIMPLE_RETURN_RANGE', 'realisedReturns.returns')
        out.append(values)
    return out


def _evaluate(w, rows, covariance):
    """Exact realised statistics for constant weights ``w`` over the return rows."""
    n = len(rows)
    portfolio = [sum((a * b for a, b in zip(w, row)), F(0)) for row in rows]
    predicted = sum(w[i] * covariance[i][j] * w[j] for i in range(len(w)) for j in range(len(w)))
    wealth, peak, drawdown, path = F(1), F(1), F(0), []
    for value in portfolio:
        wealth *= 1 + value
        path.append(wealth)
        peak = max(peak, wealth)
        drawdown = max(drawdown, 1 - wealth / peak if peak > 0 else F(1))
    report = {'periods': n, 'portfolioReturns': [ratio(v) for v in portfolio], 'cumulativeReturn': ratio(wealth - 1),
              'maxDrawdown': ratio(drawdown), 'predictedVariance': ratio(predicted),
              'predictedVolatility': math.sqrt(float(predicted))}
    if n < 2:
        return {**report, 'status': 'insufficient_returns_for_dispersion', 'realisedVariance': None,
                'realisedVolatility': None, 'realisedToPredictedVolatility': None, 'realisedRiskShares': None}
    mean = sum(portfolio) / n
    var = sum((v - mean) ** 2 for v in portfolio) / (n - 1)
    means = [sum(row[i] for row in rows) / n for i in range(len(w))]
    # Euler decomposition of sample variance: sum_i w_i*cov(r_i, r_p) = var(r_p).
    cov_with_portfolio = [sum((row[i] - means[i]) * (p - mean) for row, p in zip(rows, portfolio)) / (n - 1) for i in range(len(w))]
    contributions = [a * c for a, c in zip(w, cov_with_portfolio)]
    vol = math.sqrt(float(var))
    return {**report, 'status': 'computed', 'meanReturn': ratio(mean), 'realisedVariance': ratio(var), 'realisedVolatility': vol,
            'realisedToPredictedVolatility': vol / report['predictedVolatility'] if predicted else None,
            'realisedVarianceContributions': [ratio(v) for v in contributions],
            'realisedRiskShares': [ratio(v / var) for v in contributions] if var else None,
            'contributionIdentityResidual': ratio(sum(contributions) - var)}


def risk_parity_realised(c):
    fields(c, 'allocation realisedReturns requestedAssurance', 'riskParityRealised')
    meta = metadata(c, 'GF-M70', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    allocation = c['allocation']
    if not isinstance(allocation, dict) or allocation.get('requestedAssurance') != 'none':
        raise NumericalError('ALLOCATION_ASSURANCE', 'allocation.requestedAssurance')
    base = risk_parity(allocation)
    market = allocation['market']
    ids = market['assetIds']
    rows = _returns(c['realisedReturns'], ids, day(market['covarianceAsOfDate'], 'covarianceAsOfDate'))
    covariance = [[F(v) for v in row] for row in market['covariance']]
    equal = [F(1, len(ids))] * len(ids)
    qp = base['comparisons']['constrainedMinimumVariance']
    qp_w = [_fraction(x['weight']) for x in qp['weights']] if qp.get('weights') else None
    proposal = None if base['weights'] is None else [_fraction(x['weight']) for x in base['weights']]
    return {**meta, 'baseModelVersion': base['modelVersion'], 'baseConfigurationSha256': base['configurationSha256'],
            'baseComputationStatus': base['computationStatus'],
            'computationStatus': 'computed_provisional' if proposal is not None else 'proposal_not_available_baselines_only',
            'weightPolicy': WEIGHT_POLICY, 'covarianceForPrediction': 'original_before_ridge',
            'returnsSourceId': c['realisedReturns']['sourceId'], 'evaluationDates': c['realisedReturns']['dates'][:],
            'units': {'returns': 'decimal simple return per covariance period', 'variance': 'period return squared',
                      'volatility': 'period return standard deviation (not annualised)',
                      'maxDrawdown': 'fraction of running peak wealth', 'realisedRiskShares': 'share of sample variance (may be negative)'},
            'proposal': None if proposal is None else {'weights': base['weights'], **_evaluate(proposal, rows, covariance)},
            'baselines': {'equalWeight': {'weights': [ratio(v) for v in equal], **_evaluate(equal, rows, covariance)},
                          'constrainedMinimumVariance': {'status': qp['computationStatus'],
                                                         'evaluation': None if qp_w is None else _evaluate(qp_w, rows, covariance)}},
            'limitations': ['Gross weights are evaluated without financing or rebalancing costs (see risk-parity-costs-1.0.0)',
                            'Synthetic or caller-supplied returns; no permitted-data study or superiority claim']}
