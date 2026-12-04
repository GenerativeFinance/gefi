"""GF-M70 follow-up: financing, transaction cost and stress concentration for risk-budget output.

Wraps the unchanged ``risk-parity-1.0.1`` allocation. Nothing here changes its weights,
statuses or receipts; this layer only reports costs and stress risk for the weights it
returned, and for the same-input equal-weight and constrained-minimum-variance baselines.
"""
from fractions import Fraction as F
from itertools import combinations
from .reference_common import fields, decimal, identity, ratio, metadata, blocked, day, NumericalError
from .portfolio_math import determinant, variance
from .risk_parity import risk_parity

VERSION = 'risk-parity-costs-1.0.0'
DAY_COUNT = 'ACT/365F'


def _fraction(value):
    return F(int(value['numerator']), int(value['denominator']))


def _borrowing_terms(terms, period):
    if terms is None:
        return None
    fields(terms, 'annualRate dayCount start endExclusive sourceId', 'borrowingTerms')
    rate = decimal(terms['annualRate'], 'annualRate')
    if not 0 <= rate <= 1:
        raise NumericalError('BORROWING_RATE_RANGE', 'annualRate')
    if terms['dayCount'] != DAY_COUNT:
        raise NumericalError('DAY_COUNT_POLICY', 'dayCount')
    identity(terms['sourceId'], 'borrowingTerms.sourceId')
    start, end = day(terms['start'], 'borrowingTerms.start'), day(terms['endExclusive'], 'borrowingTerms.endExclusive')
    # Financing must cover exactly the allocation's holding period; otherwise the
    # cost and the risk/return horizon would silently refer to different intervals.
    if (terms['start'], terms['endExclusive']) != (period['start'], period['endExclusive']):
        raise NumericalError('FINANCING_PERIOD_CONTEXT', 'borrowingTerms')
    return rate, (end - start).days


def _stress_matrix(stress, n):
    if stress is None:
        return None
    fields(stress, 'covariance sourceId scenarioId', 'stressCovariance')
    identity(stress['sourceId'], 'stressCovariance.sourceId')
    identity(stress['scenarioId'], 'stressCovariance.scenarioId')
    raw = stress['covariance']
    if not isinstance(raw, list) or len(raw) != n or any(not isinstance(r, list) or len(r) != n for r in raw):
        raise NumericalError('STRESS_COVARIANCE_DIMENSION', 'stressCovariance')
    q = [[decimal(v, 'stressCovariance') for v in row] for row in raw]
    if any(q[i][j] != q[j][i] for i in range(n) for j in range(n)):
        raise NumericalError('STRESS_COVARIANCE_ASYMMETRIC', 'stressCovariance')
    # Same exact rule as the base market: every principal minor nonnegative, tolerance 0.
    for k in range(1, n + 1):
        for subset in combinations(range(n), k):
            if determinant([[q[i][j] for j in subset] for i in subset]) < 0:
                raise NumericalError('STRESS_COVARIANCE_NOT_PSD', 'stressCovariance')
    return q


def _concentration(w, q):
    """Exact variance contributions and shares of weights ``w`` under covariance ``q``."""
    total = variance(w, q)
    contributions = [w[i] * sum(q[i][j] * w[j] for j in range(len(w))) for i in range(len(w))]
    if total == 0:
        return {'status': 'unavailable_zero_stress_variance', 'variance': ratio(0),
                'varianceContributions': [ratio(v) for v in contributions], 'riskShares': None,
                'maxRiskShare': None, 'riskShareHerfindahl': None}
    shares = [v / total for v in contributions]
    return {'status': 'computed', 'variance': ratio(total), 'volatility': float(total) ** .5,
            'varianceContributions': [ratio(v) for v in contributions], 'riskShares': [ratio(v) for v in shares],
            'maxRiskShare': ratio(max(shares)), 'riskShareHerfindahl': ratio(sum(v * v for v in shares))}


def risk_parity_costs(c):
    fields(c, 'allocation borrowingTerms transactionCostRate stressCovariance requestedAssurance', 'riskParityCosts')
    meta = metadata(c, 'GF-M70', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    allocation = c['allocation']
    if not isinstance(allocation, dict) or allocation.get('requestedAssurance') != 'none':
        raise NumericalError('ALLOCATION_ASSURANCE', 'allocation.requestedAssurance')
    base = risk_parity(allocation)
    period = allocation['market']['period']
    ids = allocation['market']['assetIds']
    capital = F(int(allocation['capitalMinor']))
    terms = _borrowing_terms(c['borrowingTerms'], period)
    cost_rate = None if c['transactionCostRate'] is None else decimal(c['transactionCostRate'], 'transactionCostRate')
    if cost_rate is not None and not 0 <= cost_rate <= F(1, 10):
        raise NumericalError('TRANSACTION_COST_RANGE', 'transactionCostRate')
    stress = _stress_matrix(c['stressCovariance'], len(ids))
    current = allocation['limits']['currentWeights']
    current = None if current is None else [F(v) for v in current]

    common = {**meta, 'baseModelVersion': base['modelVersion'], 'baseConfigurationSha256': base['configurationSha256'],
              'baseComputationStatus': base['computationStatus'], 'base': base,
              'units': {'financingCostMinor': f"{allocation['market']['currency']} rational minor units over the allocation period",
                        'transactionCostMinor': f"{allocation['market']['currency']} rational minor units, charged once on traded notional",
                        'tradedNotionalMinor': 'absolute gross exposure change in rational minor units',
                        'riskShares': 'dimensionless share of stressed portfolio variance (may be negative)',
                        'variance': 'period decimal return squared under the stated covariance'},
              'dayCount': DAY_COUNT, 'costPolicy': 'financing_on_borrowed_amount_plus_proportional_trading_cost_once'}

    def stress_report(w):
        return None if stress is None or w is None else _concentration(w, stress)

    equal = [F(1, len(ids))] * len(ids)
    qp = base['comparisons']['constrainedMinimumVariance']
    qp_w = [_fraction(x['weight']) for x in qp['weights']] if qp.get('weights') else None
    baselines = {'equalWeight': {'weights': [ratio(v) for v in equal], 'stress': stress_report(equal)},
                 'constrainedMinimumVariance': {'weights': None if qp_w is None else [ratio(v) for v in qp_w],
                                                'status': qp['computationStatus'], 'stress': stress_report(qp_w)}}
    stress_meta = None if stress is None else {'scenarioId': c['stressCovariance']['scenarioId'],
                                               'sourceId': c['stressCovariance']['sourceId']}
    if base['weights'] is None:
        # No allocation was proposed: never infer costs or stress results for null weights.
        return {**common, 'computationStatus': 'not_applicable_' + base['computationStatus'], 'weights': None,
                'financing': None, 'turnover': None, 'stress': None, 'stressScenario': stress_meta, 'baselines': baselines}

    gross = [_fraction(x['weight']) for x in base['weights']]
    candidate = base['candidate']
    borrowed = _fraction(candidate['borrowingRequiredMinor'])
    if terms is None:
        financing = {'status': 'unavailable_borrowing_terms_required' if borrowed else 'computed_no_borrowing',
                     'borrowedMinor': ratio(borrowed), 'financingCostMinor': None if borrowed else ratio(0)}
    else:
        rate, days = terms
        financing = {'status': 'computed', 'borrowedMinor': ratio(borrowed), 'annualRate': c['borrowingTerms']['annualRate'],
                     'days': days, 'yearFraction': ratio(F(days, 365)), 'sourceId': c['borrowingTerms']['sourceId'],
                     'financingCostMinor': ratio(borrowed * rate * F(days, 365))}
    if current is None:
        turnover = {'status': 'unavailable_current_weights_required', 'tradedNotionalMinor': None, 'transactionCostMinor': None}
    else:
        traded = sum((abs(g - w) * capital for g, w in zip(gross, current)), F(0))
        turnover = {'status': 'computed' if cost_rate is not None else 'unavailable_transaction_cost_rate_required',
                    'tradedNotionalMinor': ratio(traded), 'oneWayGrossTurnover': ratio(traded / capital / 2) if capital else None,
                    'transactionCostRate': c['transactionCostRate'],
                    'transactionCostMinor': None if cost_rate is None else ratio(traded * cost_rate)}
    parts = [financing['financingCostMinor'], turnover['transactionCostMinor']]
    total = None if any(p is None for p in parts) else ratio(sum(_fraction(p) for p in parts))
    status = 'computed_provisional' if total is not None else 'partial_costs_unavailable'
    return {**common, 'computationStatus': status, 'weights': base['weights'], 'financing': financing,
            'turnover': turnover, 'totalCostMinor': total, 'stressScenario': stress_meta,
            'stress': stress_report(gross), 'baselines': baselines}
