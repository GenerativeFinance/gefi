"""GF-M02 bounded convex QP, certified by exhaustive exact active-face solutions."""
from fractions import Fraction as F
from itertools import combinations
import math
from .reference_common import fields, decimal, nonnegative, ratio, metadata, blocked, NumericalError
from .portfolio_math import market, constraints, dot, variance, solve, residuals


def portfolio_optimiser(c):
    fields(c, 'market capitalMinor objective riskAversion limits requestedAssurance', 'portfolio')
    meta = metadata(c, 'GF-M02', 'portfolio-optimiser-1.0.0')
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    ids, mu, q, effective = market(c['market'])
    capital = nonnegative(c['capitalMinor'], 'capitalMinor')
    rows, current = constraints(c['limits'], ids)
    risk = decimal(c['riskAversion'], 'riskAversion')
    if c['objective'] not in ('minimum_variance', 'mean_variance') or risk <= 0:
        raise NumericalError('OBJECTIVE_POLICY', 'objective/riskAversion')
    n = len(ids)
    alpha = F(2) if c['objective'] == 'minimum_variance' else risk
    linear = [F(0)] * n if c['objective'] == 'minimum_variance' else mu
    best = None
    evaluated = 0
    # Every optimum of a convex quadratic on this compact polytope is a
    # stationary point on a face, or has an equivalent optimum on its boundary.
    # Vertices are included, including entirely flat/singular objectives.
    for size in range(n):
        for active in combinations(rows, size):
            a = [[F(1)] * n] + [list(row[0]) for row in active]
            b = [F(1)] + [row[1] for row in active]
            matrix = [[alpha * effective[i][j] for j in range(n)] + [row[i] for row in a] for i in range(n)]
            matrix += [row + [F(0)] * len(a) for row in a]
            solution = solve(matrix, linear + b)
            if solution is None:
                continue
            w = tuple(solution[:n])
            if sum(w) != 1 or any(dot(row, w) > bound for row, bound, _ in rows):
                continue
            evaluated += 1
            objective = alpha / 2 * variance(w, effective) - dot(linear, w)
            candidate = (objective, w)
            if best is None or candidate < best:
                best = candidate
    common = {**meta, 'currency': c['market']['currency'], 'minorDigits': c['market']['minorDigits'],
              'period': dict(c['market']['period']), 'solver': 'exact_rational_active_faces_max4',
              'psdTolerance': '0', 'symmetryTolerance': '0', 'regularization': c['market']['ridge'],
              'objectiveKind': c['objective'], 'feasibleCandidatesEvaluated': evaluated,
              'weightTiePolicy': 'lexicographically_smallest_enumerated_optimum',
              'exposurePolicy': 'continuous_rational_minor_units_not_executable_lots'}
    if best is None:
        return {**common, 'computationStatus': 'infeasible', 'weights': None, 'objective': None,
                'constraintReport': None, 'reason': 'no_feasible_vertex_or_stationary_face'}
    objective, w = best
    var = variance(w, q)
    return {**common, 'computationStatus': 'optimal', 'objective': ratio(objective),
            'weights': [{'assetId': i, 'weight': ratio(v), 'exposureMinor': ratio(capital * v)} for i, v in zip(ids, w)],
            'expectedReturn': ratio(dot(mu, w)), 'variance': ratio(var),
            'effectiveVariance': ratio(variance(w, effective)), 'volatility': math.sqrt(float(var)),
            'budgetResidual': ratio(sum(w) - 1), 'constraintReport': residuals(w, rows),
            'oneWayTurnover': ratio(sum(abs(x - y) for x, y in zip(w, current)) / 2) if current is not None else None}
