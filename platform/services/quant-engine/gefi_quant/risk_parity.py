"""GF-M70 risk-budget proposals, with explicit budget/target/borrowing conflicts."""
from fractions import Fraction as F
import math
from .reference_common import fields, decimal, nonnegative, ratio, metadata, blocked, integer, NumericalError
from .portfolio_math import market, constraints, determinant
from .portfolio_optimiser import portfolio_optimiser


def risk_parity(c):
    fields(c, 'market capitalMinor riskBudgets limits targetVolatility maxLeverage solver requestedAssurance', 'riskParity')
    meta = metadata(c, 'GF-M70', 'risk-parity-1.0.1')
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    ids, mu, original, effective = market(c['market'])
    capital = nonnegative(c['capitalMinor'], 'capitalMinor')
    rows, current = constraints(c['limits'], ids)
    if not isinstance(c['riskBudgets'], list) or len(c['riskBudgets']) != len(ids):
        raise NumericalError('RISK_BUDGET_DIMENSION', 'riskBudgets')
    budgets = [decimal(v, 'riskBudgets') for v in c['riskBudgets']]
    if min(budgets) <= 0 or sum(budgets) != 1:
        raise NumericalError('RISK_BUDGET_SUM', 'riskBudgets')
    fields(c['solver'], 'maxIterations tolerance', 'solver')
    iterations = integer(c['solver']['maxIterations'], 1, 20000, 'maxIterations')
    tolerance = float(decimal(c['solver']['tolerance'], 'tolerance'))
    if not 1e-12 <= tolerance <= 1e-6:
        raise NumericalError('SOLVER_TOLERANCE', 'tolerance')
    target = None if c['targetVolatility'] is None else float(decimal(c['targetVolatility'], 'targetVolatility'))
    leverage_cap = float(decimal(c['maxLeverage'], 'maxLeverage'))
    if target is not None and target < 0 or not 0 < leverage_cap <= 4:
        raise NumericalError('LEVERAGE_OR_TARGET_RANGE', 'maxLeverage/targetVolatility')
    n = len(ids)
    q = [[float(v) for v in row] for row in effective]
    oq = [[float(v) for v in row] for row in original]
    b = list(map(float, budgets))
    qp = portfolio_optimiser({'market': c['market'], 'capitalMinor': c['capitalMinor'], 'objective': 'minimum_variance',
                             'riskAversion': '1', 'limits': c['limits'], 'requestedAssurance': 'none'})

    def assess(w, matrix):
        marginal = [sum(a * v for a, v in zip(row, w)) for row in matrix]
        var = sum(a * v for a, v in zip(w, marginal))
        vol = math.sqrt(max(0, var))
        return {'variance': var, 'volatility': vol,
                'varianceContributions': [a * v for a, v in zip(w, marginal)],
                'volatilityContributions': [a * v / vol for a, v in zip(w, marginal)] if vol else None,
                'riskShares': [a * v / var for a, v in zip(w, marginal)] if var else None}

    def bounds(w):
        return [{'id': name, 'slack': float(bound) - sum(float(a) * v for a, v in zip(row, w)),
                 'withinTolerance': sum(float(a) * v for a, v in zip(row, w)) <= float(bound) + 10 * tolerance}
                for row, bound, name in rows]

    equal = [1 / n] * n
    common = {**meta, 'currency': c['market']['currency'], 'minorDigits': c['market']['minorDigits'],
              'period': dict(c['market']['period']), 'covarianceForRiskBudget': 'effective_after_explicit_ridge',
              'regularization': c['market']['ridge'], 'psdTolerance': '0', 'solverTolerance': tolerance,
              'constraintTolerance': 10 * tolerance, 'riskBudgets': c['riskBudgets'][:],
              'solver': 'positive_coordinate_descent_quadratic_minus_budget_log',
              'exposurePolicy': 'rationalized_converged_coordinates_continuous_not_posted_trades',
              'comparisons': {'equalWeight': {'weights': equal, 'risk': assess(equal, oq), 'constraintReport': bounds(equal)},
                              'constrainedMinimumVariance': qp}}
    if determinant(effective) <= 0:
        return {**common, 'computationStatus': 'unavailable_zero_risk' if all(v == 0 for row in q for v in row) else 'unavailable_singular_covariance',
                'weights': None, 'candidate': None, 'solverStatus': 'not_run_singular'}
    # Minimise .5*x'Q*x - sum(b_i log(x_i)), x_i>0; SPD makes the minimizer unique.
    x = [math.sqrt(v / q[i][i]) for i, v in enumerate(b)]
    converged = False
    residual = None
    for step in range(1, iterations + 1):
        for i in range(n):
            cross = sum(q[i][j] * x[j] for j in range(n) if i != j)
            root = math.sqrt(cross * cross + 4 * q[i][i] * b[i])
            x[i] = 2 * b[i] / (root + cross) if cross >= 0 else (root - cross) / (2 * q[i][i])
        marginal = [sum(a * v for a, v in zip(row, x)) for row in q]
        residual = max(abs(v * y - budget) for v, y, budget in zip(x, marginal, b))
        if not all(math.isfinite(v) and v > 0 for v in x):
            break
        if residual <= tolerance:
            converged = True
            break
    if not converged:
        return {**common, 'computationStatus': 'solver_failed', 'solverStatus': 'iteration_limit_or_nonfinite',
                'iterations': step, 'stationarityResidual': residual, 'weights': None, 'candidate': None}
    # Rationalization applies only after solver convergence; failed output is never normalized.
    raw = [F(str(v)) for v in x]
    composition = [v / sum(raw) for v in raw]
    w = list(map(float, composition))
    achieved = assess(w, q)
    original_risk = assess(w, oq)
    shares = achieved['riskShares']
    budget_residual = [v - budget for v, budget in zip(shares, b)]
    if max(map(abs, budget_residual)) > 10 * tolerance:
        return {**common, 'computationStatus': 'solver_failed', 'solverStatus': 'risk_budget_residual',
                'weights': None, 'candidate': None, 'riskBudgetResiduals': budget_residual}
    required = 1.0 if target is None else (target / original_risk['volatility'] if original_risk['volatility'] else None)
    reports = bounds(w)
    state = 'computed_provisional'
    if not all(row['withinTolerance'] for row in reports):
        state = 'infeasible_exact_risk_budgets_under_limits'
    if required is None:
        state = 'unavailable_original_zero_risk'
    elif required > leverage_cap + 10 * tolerance:
        state = 'infeasible_target_volatility_leverage'
    elif required == 0:
        state = 'unavailable_zero_target_risk_budget'
    lev = F(str(required)) if required is not None else None
    exposure = [v * lev * capital for v in composition] if lev is not None else None
    borrowing = max(F(0), capital * (lev - 1)) if lev is not None else None
    cash = max(F(0), capital * (1 - lev)) if lev is not None else None
    candidate = {'composition': [{'assetId': i, 'weight': ratio(v)} for i, v in zip(ids, composition)],
                 'grossWeights': [{'assetId': i, 'weight': ratio(v * lev)} for i, v in zip(ids, composition)] if lev is not None else None,
                 'grossExposure': ratio(lev) if lev is not None else None, 'effectiveRisk': achieved, 'originalRisk': original_risk, 'riskBudgetResiduals': budget_residual,
                 'requiredLeverage': required, 'maxLeverage': leverage_cap,
                 'leverageSlack': leverage_cap - required if required is not None else None,
                 'targetVolatility': target, 'achievedVolatility': original_risk['volatility'] * required if required is not None else None,
                 'constraintReport': reports, 'exposuresMinor': [ratio(v) for v in exposure] if exposure is not None else None,
                 'borrowingRequiredMinor': ratio(borrowing) if borrowing is not None else None,
                 'uninvestedCashMinor': ratio(cash) if cash is not None else None,
                 'fundingIdentityResidualMinor': ratio(sum(exposure) + cash - capital - borrowing) if exposure is not None else None,
                 'oneWayTurnover': sum(abs(a-float(v)) for a,v in zip(w,current))/2 if current is not None else None}
    return {**common, 'computationStatus': state, 'solverStatus': 'converged', 'iterations': step,
            'stationarityResidual': residual, 'candidate': candidate,
            'weights': candidate['grossWeights'] if state == 'computed_provisional' else None,
            'financingCost': 'unavailable_borrowing_terms_required'}
