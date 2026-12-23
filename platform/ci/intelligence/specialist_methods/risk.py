"""Optimization, stress and tail-risk methods for the INT-10.03 specialist (#1653).

Every method takes `(arguments, evidence)` and returns exact values, or raises `Refusal`. Conventions:

* Minimum variance: minimise w'Sw with weights summing to one, inside per-asset bounds. S must be symmetric and
  positive semidefinite, tested exactly. It may be singular: the minimum variance is then still exact, but the
  weights may not be the only optimum. `uniqueness` is `proven` or `not_proven`, never a claim that others exist.
* An infeasible problem is a result with no weights. It is never repaired by relaxing a bound.
* A stress loss is minus the sum of exposure x shock. A scenario must shock every factor that is exposed; a missing
  shock refuses instead of counting as zero.
* Losses are positive when money is lost. VaR is the lower quantile min{x : P(L <= x) >= c}. Expected shortfall
  averages the worst 1-c of probability, taking part of the mass at VaR when needed.
"""
from fractions import Fraction

from ..local_runtime.common import Refusal
from .inputs import currency, exact, fields, minor, name, ratio, rows

MAX_ASSETS = 12
MAX_STEPS = 2000


def _solve(matrix, rhs):
    """One exact solution of a consistent system, with free variables at zero, and whether it is the only one."""
    table = [list(row) + [value] for row, value in zip(matrix, rhs)]
    width, pivots = len(matrix[0]), []
    for column in range(width):
        row = next((i for i in range(len(pivots), len(table)) if table[i][column]), None)
        if row is None:
            continue
        rank = len(pivots)
        table[rank], table[row] = table[row], table[rank]
        lead = table[rank][column]
        table[rank] = [value / lead for value in table[rank]]
        for i, other in enumerate(table):
            if i != rank and other[column]:
                factor = other[column]
                table[i] = [a - factor * b for a, b in zip(other, table[rank])]
        pivots.append(column)
    if any(row[-1] for row in table[len(pivots):]):
        raise Refusal("optimizer_system_inconsistent")
    solution = [Fraction()] * width
    for row, column in zip(table, pivots):
        solution[column] = row[-1]
    return solution, len(pivots) == width


def _covariance(raw, size):
    matrix = [[exact(value) for value in rows(row, MAX_ASSETS)] for row in rows(raw, MAX_ASSETS)]
    if len(matrix) != size or any(len(row) != size for row in matrix):
        raise Refusal("covariance_shape_invalid")
    if any(matrix[i][j] != matrix[j][i] for i in range(size) for j in range(i)):
        raise Refusal("covariance_not_symmetric")
    # Exact symmetric elimination: no negative pivot, and a zero pivot only above an all-zero row.
    work = [row[:] for row in matrix]
    for k in range(size):
        pivot = work[k][k]
        if pivot < 0 or (pivot == 0 and any(work[k][k + 1:])):
            raise Refusal("covariance_not_positive_semidefinite")
        for i in range(k + 1, size):
            if pivot and work[i][k]:
                factor = work[i][k] / pivot
                work[i] = [a - factor * b for a, b in zip(work[i], work[k])]
    return matrix


def _product(matrix, vector):
    return [sum((a * b for a, b in zip(row, vector)), Fraction()) for row in matrix]


def _optimum(matrix, bounds):
    """Primal active-set search from a feasible corner. Lowest-index choices keep degenerate steps from cycling."""
    size = len(bounds)
    weights, budget = [low for low, _ in bounds], 1 - sum(low for low, _ in bounds)
    for i, (low, high) in enumerate(bounds):
        step = min(budget, high - low)
        weights[i] += step
        budget -= step
    free = [i for i, (low, high) in enumerate(bounds) if low < weights[i] < high]
    for _ in range(MAX_STEPS):
        gradient = _product(matrix, weights)
        multiplier, direction = None, [Fraction()] * size
        if free:
            # The budget multiplier comes first, so it is always a pivot and a zero step is found when one exists.
            system = [[Fraction(0)] + [Fraction(1)] * len(free)]
            system += [[Fraction(-1)] + [matrix[i][j] for j in free] for i in free]
            solution, _ = _solve(system, [Fraction()] + [-gradient[i] for i in free])
            multiplier = solution[0]
            for i, value in zip(free, solution[1:]):
                direction[i] = value
        if any(direction):
            step, blocking = Fraction(1), None
            for i in free:
                if direction[i]:
                    limit = ((bounds[i][1] if direction[i] > 0 else bounds[i][0]) - weights[i]) / direction[i]
                    if limit < step:
                        step, blocking = limit, i
            weights = [w + step * d for w, d in zip(weights, direction)]
            if blocking is not None:
                free.remove(blocking)
            continue
        movable = [i for i, (low, high) in enumerate(bounds) if low < high and i not in free]
        up = [i for i in movable if weights[i] == bounds[i][0]]
        down = [i for i in movable if weights[i] == bounds[i][1]]
        if multiplier is not None:
            release = next((i for i in movable if (i in up and gradient[i] < multiplier)
                            or (i in down and gradient[i] > multiplier)), None)
            if release is None:
                return weights, free
            free = sorted([*free, release])
        else:
            # Every weight sits on a bound: a pair that lowers variance must be released together.
            pair = next(((i, j) for i in up for j in down if gradient[i] < gradient[j]), None)
            if pair is None:
                return weights, free
            free = sorted(pair)
    raise Refusal("optimizer_step_limit")


def _certified(matrix, bounds, weights):
    """Optimality checked from the answer alone: feasible, and one multiplier separates every gradient."""
    if sum(weights) != 1 or any(not low <= w <= high for w, (low, high) in zip(weights, bounds)):
        return False
    gradient = _product(matrix, weights)
    can_rise = [g for g, w, (_, high) in zip(gradient, weights, bounds) if w < high]
    can_fall = [g for g, w, (low, _) in zip(gradient, weights, bounds) if w > low]
    return not can_rise or not can_fall or min(can_rise) >= max(can_fall)


def _uniqueness(matrix, bounds, weights):
    """`proven` when no other feasible point can have the same variance."""
    gradient = _product(matrix, weights)
    interior = [i for i, (low, high) in enumerate(bounds) if low < high]
    # Another optimum could move only assets whose gradient equals the multiplier, along d with Sd = 0 and sum d = 0.
    rising = [gradient[i] for i in interior if weights[i] < bounds[i][1]]
    falling = [gradient[i] for i in interior if weights[i] > bounds[i][0]]
    if not rising or not falling or min(rising) > max(falling):
        return "proven"
    level = min(rising)
    tied = [i for i in interior if gradient[i] == level]
    system = [[row[i] for i in tied] for row in matrix] + [[Fraction(1)] * len(tied)]
    _, only = _solve(system, [Fraction()] * len(system))
    return "proven" if only else "not_proven"


def minimum_variance(args, _evidence=None):
    assets, covariance = fields(args, "assets", "covariance")
    names, bounds = [], []
    for asset in rows(assets, MAX_ASSETS):
        label, low, high = fields(asset, "asset", "minimum", "maximum")
        names.append(name(label, "asset"))
        bounds.append((exact(low), exact(high)))
    if len(set(names)) != len(names):
        raise Refusal("asset_duplicate")
    if any(not -10 <= low <= high <= 10 for low, high in bounds):
        raise Refusal("weight_bounds_invalid")
    matrix = _covariance(covariance, len(names))
    low_sum, high_sum = sum(low for low, _ in bounds), sum(high for _, high in bounds)
    result = {"sum_minimum": ratio(low_sum), "sum_maximum": ratio(high_sum), "weights": None, "variance": None,
              "uniqueness": None}
    if not low_sum <= 1 <= high_sum:
        return {"state": "infeasible", **result}
    weights, _ = _optimum(matrix, bounds)
    if not _certified(matrix, bounds, weights):
        raise Refusal("optimality_not_certified")
    variance = sum((w * g for w, g in zip(weights, _product(matrix, weights))), Fraction())
    return {"state": "optimal", **result, "weights": [{"asset": label, "weight": ratio(w)} for label, w in zip(names, weights)],
            "variance": ratio(variance), "uniqueness": _uniqueness(matrix, bounds, weights)}


def stress_loss(args, _evidence=None):
    unit, exposures, scenarios, limit = fields(args, "currency", "exposures", "scenarios", "loss_limit_minor")
    unit, limit = currency(unit), minor(limit)
    if limit < 0:
        raise Refusal("loss_limit_negative")
    factors = {}
    for exposure in rows(exposures, 64):
        position, factor, amount = fields(exposure, "position", "factor", "exposure_minor")
        key = (name(position, "position"), name(factor, "factor"))
        if key in factors:
            raise Refusal("exposure_duplicate")
        factors[key] = minor(amount)
    results, seen = [], set()
    for scenario in rows(scenarios, 64):
        label, shocks = fields(scenario, "scenario", "shocks")
        if name(label, "scenario") in seen:
            raise Refusal("scenario_duplicate")
        seen.add(label)
        if not isinstance(shocks, dict) or any(factor not in shocks for _, factor in factors):
            raise Refusal("scenario_shock_missing")
        shocks = {name(factor, "factor"): exact(shock) for factor, shock in shocks.items()}
        loss = -sum((amount * shocks[factor] for (_, factor), amount in factors.items()), Fraction())
        results.append((label, loss))
    worst = max(loss for _, loss in results)
    return {"currency": unit, "unit": "minor", "state": "limit_breached" if worst > limit else "within_limit",
            "worst_loss": ratio(worst), "worst_scenarios": [label for label, loss in results if loss == worst],
            "losses": [{"scenario": label, "loss": ratio(loss)} for label, loss in results]}


def scenario_tail(args, _evidence=None):
    unit, confidence, scenarios = fields(args, "currency", "confidence", "scenarios")
    unit, confidence = currency(unit), exact(confidence)
    if not 0 < confidence < 1:
        raise Refusal("confidence_outside_profile")
    outcomes = []
    for scenario in rows(scenarios, 512):
        loss, probability = fields(scenario, "loss_minor", "probability")
        loss, probability = minor(loss), exact(probability)
        if probability <= 0:
            raise Refusal("scenario_probability_not_positive")
        outcomes.append((loss, probability))
    if sum(probability for _, probability in outcomes) != 1:
        raise Refusal("scenario_probabilities_do_not_sum_to_one")
    # Walk down from the worst loss until the tail holds exactly 1 - confidence of probability.
    remaining, total, value_at_risk = 1 - confidence, Fraction(), None
    for loss, probability in sorted(outcomes, reverse=True):
        used = min(probability, remaining)
        total += used * loss
        remaining -= used
        if probability > used:
            value_at_risk = loss
            break
    if value_at_risk is None:  # pragma: no cover - confidence > 0 always leaves some mass unused
        raise Refusal("tail_mass_inconsistent")
    return {"currency": unit, "unit": "minor", "var": ratio(value_at_risk),
            "expected_shortfall": ratio(total / (1 - confidence)), "scenario_count": len(outcomes)}


METHODS = {"minimum-variance": minimum_variance, "stress-loss": stress_loss, "scenario-tail": scenario_tail}
ESCALATION = "portfolio-risk-review"
