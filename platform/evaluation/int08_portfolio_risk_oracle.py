"""GEFI-INT-08.05 independent oracle: portfolio feasibility/optimality, covariance
conditioning, discrete VaR/ES and PD/LGD/EAD expected loss.

This module is a *reference*, written without importing or copying the
producers under test (``gefi_quant.portfolio_math``, ``portfolio_optimiser``,
``execution_stress`` and ``ecl``). Everything that matters is computed in exact
``fractions.Fraction`` arithmetic; ``numpy`` is used only to *estimate*
condition numbers and to measure how much accuracy a float64 solve would lose.

Scope statement. The oracle checks mathematical correctness of the producers
on declared synthetic inputs. It says nothing about the empirical performance
of a mean-variance portfolio, the accuracy of a VaR model or the calibration of
PD/LGD/EAD inputs: those are model-risk questions and need out-of-sample data.

Conventions (all explicit, all exact):

* Linear algebra. ``rank`` uses reduced row echelon form with *largest
  magnitude* pivoting; ``determinant`` uses fraction-free Bareiss elimination
  on an integer-scaled copy. Neither shares code or pivot order with the
  producer's ``solve``/``determinant``.
* PSD. A symmetric matrix is PSD iff symmetric elimination never meets a
  negative pivot and every zero pivot has an all-zero remaining row/column.
  Tolerance 0; no projection.
* Portfolio. ``minimise (alpha/2) w'Sw - mu'w`` subject to ``sum w = 1`` and
  optional bounds ``l <= w <= u``. The equality-only problem is solved with the
  KKT system ``[[alpha S, 1], [1', 0]] [w; nu] = [mu; 1]``. The bounded problem
  is solved by enumerating, per asset, {at lower, at upper, free}, solving the
  equality KKT system on the free assets and *accepting only points that pass
  an exact KKT certificate* (primal feasibility plus dual sign conditions).
  For a convex QP any certified KKT point is a global minimiser, so the
  oracle's objective is the true optimum even when the minimiser is not
  unique. ``minimum_variance`` uses ``alpha = 2, mu = 0`` so the objective is
  the portfolio variance, matching the producer's declared objective.
* Feasibility. Box/budget feasibility is decided in closed form; general
  ``a.w <= b`` rows (groups, turnover) plus the budget are decided exactly by
  Fourier-Motzkin elimination.
* Tail risk. Losses are positive (larger is worse); N scenarios are equally
  weighted; ``0 < alpha < 1``. ``VaR_alpha`` is the *lower* alpha-quantile of
  the empirical loss distribution, ``min{x : #{x_i <= x} / N >= alpha}``,
  found by scanning the empirical CDF. ``ES_alpha`` is the quantile integral
  ``(1/(1-alpha)) * integral_alpha^1 q(u) du`` evaluated exactly over the
  order-statistic intervals ``((i-1)/N, i/N]``. This is the Acerbi-Tasche
  expected shortfall; it is well defined with ties and equals
  ``[sum_{x_i > VaR} x_i + (#{x_i <= VaR} - alpha N) VaR] / ((1-alpha) N)``.
  Relation to the producer (``execution_stress._tail``): the producer takes
  ``k = ceil(alpha N)``, ``VaR = x_(k)`` and the Rockafellar-Uryasev value
  ``VaR + sum max(x_i - VaR, 0) / ((1-alpha) N)``. ``x_(ceil(alpha N))`` *is*
  the lower quantile (so when ``alpha N`` is an integer the producer reports
  ``x_(alpha N)``, not ``x_(alpha N + 1)`` as some historical-simulation
  conventions do), and R-U evaluated at the lower quantile is algebraically the
  Acerbi-Tasche value. Ties at the quantile are therefore handled identically:
  tied values contribute ``0`` to the R-U excess sum and the fractional tail
  mass ``(#{x_i <= VaR} - alpha N)`` is charged at ``VaR``.
* Expected loss. ``EL = sum_s w_s sum_t PD_st LGD_st EAD_t DF_t`` with
  ``DF_t = (m / (m + r))^t`` for periodic rate ``r`` compounded ``m`` times a
  year, or ``DF_t = 1`` undiscounted. Probabilities must lie in ``[0, 1]``,
  marginal PDs of one curve must sum to at most 1, EAD must be ``>= 0`` and
  scenario weights must sum to exactly 1.
"""
from fractions import Fraction as Q
from itertools import product
import math

import numpy as np

ORACLE_VERSION = "int08-05-portfolio-risk-oracle-1.0.0"

# Tolerances used by the comparators. Exact quantities are compared with 0.
TOLERANCES = {
    "weights": 0,
    "objective": 0,
    "variance": 0,
    "var_es": 0,
    "expected_loss": 0,
    # Producer volatility is math.sqrt(float(variance)); the oracle recomputes
    # it from its own exact variance. Both round the same exact value once.
    "volatility_relative": 1e-15,
}


class OracleRefusal(ValueError):
    """The oracle declines an input; ``code`` is stable and asserted in tests."""

    def __init__(self, code, detail=""):
        self.code, self.detail = code, detail
        super().__init__(f"{code}: {detail}" if detail else code)


def q(value):
    """Exact rational from int, Fraction or decimal text (never from float)."""
    if isinstance(value, bool) or isinstance(value, float):
        raise OracleRefusal("NON_EXACT_INPUT", repr(value))
    return Q(value)


def qmatrix(rows):
    return [[q(v) for v in row] for row in rows]


def from_ratio(r):
    return Q(int(r["numerator"]), int(r["denominator"]))


# --------------------------------------------------------------------------
# Exact linear algebra
# --------------------------------------------------------------------------

def rref(matrix):
    """Reduced row echelon form with largest-magnitude pivoting.

    Returns ``(R, pivot_columns)``; ``len(pivot_columns)`` is the exact rank.
    """
    a = [list(map(q, row)) for row in matrix]
    rows = len(a)
    cols = len(a[0]) if rows else 0
    pivots = []
    r = 0
    for c in range(cols):
        if r == rows:
            break
        best = max(range(r, rows), key=lambda i: abs(a[i][c]))
        if a[best][c] == 0:
            continue
        a[r], a[best] = a[best], a[r]
        p = a[r][c]
        a[r] = [v / p for v in a[r]]
        for i in range(rows):
            if i != r and a[i][c] != 0:
                f = a[i][c]
                a[i] = [x - f * y for x, y in zip(a[i], a[r])]
        pivots.append(c)
        r += 1
    return a, pivots


def rank(matrix):
    return len(rref(matrix)[1])


def determinant(matrix):
    """Exact determinant via Bareiss elimination on an integer-scaled copy."""
    n = len(matrix)
    if n == 0:
        return Q(1)
    a = [list(map(q, row)) for row in matrix]
    scale = Q(1)
    ints = []
    for row in a:
        lcm = 1
        for v in row:
            lcm = lcm * v.denominator // math.gcd(lcm, v.denominator)
        scale *= lcm
        ints.append([int(v * lcm) for v in row])
    sign, prev = 1, 1
    for k in range(n - 1):
        if ints[k][k] == 0:
            swap = next((i for i in range(k + 1, n) if ints[i][k] != 0), None)
            if swap is None:
                return Q(0)
            ints[k], ints[swap] = ints[swap], ints[k]
            sign = -sign
        for i in range(k + 1, n):
            for j in range(k + 1, n):
                ints[i][j] = (ints[i][j] * ints[k][k] - ints[i][k] * ints[k][j]) // prev
        prev = ints[k][k]
    return Q(sign * ints[n - 1][n - 1]) / scale


def solve_unique(matrix, rhs):
    """Unique exact solution of ``A x = b``; refuses singular or inconsistent systems."""
    n = len(matrix)
    aug = [list(row) + [b] for row, b in zip(matrix, rhs)]
    r, piv = rref(aug)
    if n in piv:
        raise OracleRefusal("INCONSISTENT_SYSTEM")
    if len(piv) < len(matrix[0]):
        raise OracleRefusal("KKT_SINGULAR", f"rank {len(piv)} < {len(matrix[0])}")
    return [r[i][-1] for i in range(len(matrix[0]))]


def matvec(a, x):
    return [sum((ai * xi for ai, xi in zip(row, x)), Q(0)) for row in a]


def quad(w, s):
    return sum((wi * v for wi, v in zip(w, matvec(s, w))), Q(0))


# --------------------------------------------------------------------------
# Covariance diagnostics
# --------------------------------------------------------------------------

def check_covariance(s):
    """Refuse non-square, non-symmetric (exactly) or non-PSD covariance."""
    s = qmatrix(s)
    n = len(s)
    if n == 0 or any(len(row) != n for row in s):
        raise OracleRefusal("NOT_SQUARE")
    if any(s[i][j] != s[j][i] for i in range(n) for j in range(i)):
        raise OracleRefusal("NOT_SYMMETRIC")
    if not is_psd(s):
        raise OracleRefusal("NOT_PSD")
    return s


def is_psd(s):
    """Exact PSD test by symmetric elimination (requires a symmetric input)."""
    a = [list(map(q, row)) for row in s]
    n = len(a)
    for k in range(n):
        p = a[k][k]
        if p < 0:
            return False
        if p == 0:
            if any(a[k][j] != 0 for j in range(k + 1, n)):
                return False
            continue
        for i in range(k + 1, n):
            f = a[i][k] / p
            for j in range(k + 1, n):
                a[i][j] -= f * a[k][j]
    return True


def condition_number(s):
    """2-norm condition estimate (float64). ``inf`` when exactly singular."""
    if rank(s) < len(s):
        return math.inf
    return float(np.linalg.cond(np.array([[float(v) for v in row] for row in s], dtype=float), 2))


def covariance_report(s):
    s = qmatrix(s)
    n = len(s)
    return {"n": n, "rank": rank(s), "determinant": determinant(s),
            "symmetric": all(s[i][j] == s[j][i] for i in range(n) for j in range(n)),
            "psd": is_psd(s) if all(s[i][j] == s[j][i] for i in range(n) for j in range(n)) else False,
            "condition2": condition_number(s)}


# --------------------------------------------------------------------------
# Portfolio: feasibility, equality KKT, bounded certified optimum
# --------------------------------------------------------------------------

def box_feasibility(lower, upper):
    """Decide ``l <= w <= u, sum w = 1`` exactly. Returns ``None`` or a refusal code."""
    lower, upper = [q(x) for x in lower], [q(x) for x in upper]
    if any(lo > hi for lo, hi in zip(lower, upper)):
        return "BOUNDS_INVERTED"
    if sum(lower) > 1 or sum(upper) < 1:
        return "BUDGET_UNREACHABLE"
    return None


def fourier_motzkin_feasible(rows, n):
    """Exact feasibility of ``{w : a.w <= b for (a, b) in rows, sum w = 1}``.

    The budget is substituted (``w_n = 1 - sum_{i<n} w_i``) and the remaining
    variables are eliminated one at a time. Returns ``None`` when feasible,
    else the code ``CONSTRAINTS_CONTRADICTORY``.
    """
    system = set()
    for a, b in rows:
        a = [q(x) for x in a]
        b = q(b)
        last = a[n - 1]
        system.add((tuple(a[i] - last for i in range(n - 1)), b - last))
    for v in range(n - 1):
        pos, neg, keep = [], [], set()
        for a, b in system:
            if a[v] > 0:
                pos.append((a, b))
            elif a[v] < 0:
                neg.append((a, b))
            else:
                keep.add((a, b))
        for ap, bp in pos:
            for an, bn in neg:
                cp, cn = ap[v], -an[v]
                coeffs = tuple(ap[i] * cn + an[i] * cp for i in range(n - 1))
                rhs = bp * cn + bn * cp
                scale = max((abs(x) for x in coeffs), default=0) or 1
                keep.add((tuple(x / scale for x in coeffs), rhs / scale))
        system = keep
    for a, b in system:
        if all(x == 0 for x in a) and b < 0:
            return "CONSTRAINTS_CONTRADICTORY"
    return None


def equality_kkt(s, mu, alpha):
    """Exact ``argmin (alpha/2) w'Sw - mu'w`` s.t. ``sum w = 1`` (no bounds)."""
    s, mu, alpha = qmatrix(s), [q(x) for x in mu], q(alpha)
    n = len(s)
    k = [[alpha * s[i][j] for j in range(n)] + [Q(1)] for i in range(n)] + [[Q(1)] * n + [Q(0)]]
    x = solve_unique(k, mu + [Q(1)])
    return x[:n], x[n]


def objective(w, s, mu, alpha):
    return q(alpha) / 2 * quad(w, s) - sum((a * b for a, b in zip(mu, w)), Q(0))


def kkt_certificate(s, mu, alpha, lower, upper, w):
    """Exact optimality certificate for the box+budget QP at ``w``.

    Returns ``(ok, reason)``. ``ok`` means w is feasible and there is a budget
    multiplier ``lam`` with ``g_i = lam`` for free assets, ``g_i >= lam`` at a
    lower bound and ``g_i <= lam`` at an upper bound, where ``g = alpha S w - mu``.
    """
    s, mu, alpha = qmatrix(s), [q(x) for x in mu], q(alpha)
    lower, upper, w = [q(x) for x in lower], [q(x) for x in upper], [q(x) for x in w]
    if sum(w) != 1:
        return False, "budget"
    if any(not lo <= x <= hi for lo, x, hi in zip(lower, w, upper)):
        return False, "bounds"
    g = [alpha * v - m for v, m in zip(matvec(s, w), mu)]
    lo_lam, hi_lam = None, None  # admissible interval for lam
    for gi, x, lo, hi in zip(g, w, lower, upper):
        if lo < x < hi:
            lo_lam = gi if lo_lam is None else max(lo_lam, gi)
            hi_lam = gi if hi_lam is None else min(hi_lam, gi)
        elif x == lo and x == hi:
            continue
        elif x == lo:
            hi_lam = gi if hi_lam is None else min(hi_lam, gi)
        else:
            lo_lam = gi if lo_lam is None else max(lo_lam, gi)
    if lo_lam is not None and hi_lam is not None and lo_lam > hi_lam:
        return False, "dual"
    return True, "ok"


def bounded_optimum(s, mu, alpha, lower, upper):
    """Certified global optimum of the box+budget QP.

    Returns ``{'objective', 'weights', 'certified'}`` where ``weights`` is the
    list of distinct certified minimisers found by the enumeration (unique when
    ``S`` is positive definite). Raises ``OracleRefusal`` when infeasible.
    """
    s, mu, alpha = qmatrix(s), [q(x) for x in mu], q(alpha)
    lower, upper = [q(x) for x in lower], [q(x) for x in upper]
    code = box_feasibility(lower, upper)
    if code:
        raise OracleRefusal(code)
    n = len(s)
    found = []
    for states in product("LUF", repeat=n):
        fixed = {i: (lower[i] if st == "L" else upper[i]) for i, st in enumerate(states) if st != "F"}
        free = [i for i, st in enumerate(states) if st == "F"]
        w = [Q(0)] * n
        for i, v in fixed.items():
            w[i] = v
        if free:
            # stationarity on free assets with the fixed ones as constants
            k = [[alpha * s[i][j] for j in free] + [Q(1)] for i in free] + [[Q(1)] * len(free) + [Q(0)]]
            rhs = [mu[i] - alpha * sum((s[i][j] * fixed[j] for j in fixed), Q(0)) for i in free]
            rhs.append(1 - sum(fixed.values(), Q(0)))
            try:
                x = solve_unique(k, rhs)
            except OracleRefusal:
                continue
            for i, v in zip(free, x):
                w[i] = v
        ok, _ = kkt_certificate(s, mu, alpha, lower, upper, w)
        if ok and w not in found:
            found.append(w)
    if not found:
        raise OracleRefusal("NO_CERTIFIED_POINT")
    values = {objective(w, s, mu, alpha) for w in found}
    if len(values) != 1:  # convexity: every KKT point has the same value
        raise OracleRefusal("KKT_VALUES_DIFFER", str(values))
    return {"objective": values.pop(), "weights": sorted(found), "certified": True}


def float_solve_loss(s, mu, alpha):
    """Max |w_float64 - w_exact| for the equality KKT system and its cond estimate."""
    w_exact, _ = equality_kkt(s, mu, alpha)
    sq = qmatrix(s)
    n = len(sq)
    k = [[float(q(alpha) * sq[i][j]) for j in range(n)] + [1.0] for i in range(n)] + [[1.0] * n + [0.0]]
    rhs = [float(q(x)) for x in mu] + [1.0]
    x = np.linalg.solve(np.array(k), np.array(rhs))
    err = max(abs(Q(float(x[i])) - w_exact[i]) for i in range(n))
    scale = max(abs(v) for v in w_exact)
    return {"exact": w_exact, "float": [float(v) for v in x[:n]], "absError": err,
            "relError": err / scale if scale else err, "kktCondition": float(np.linalg.cond(np.array(k)))}


# --------------------------------------------------------------------------
# Discrete VaR / ES
# --------------------------------------------------------------------------

def _alpha(alpha):
    a = q(alpha)
    if not 0 < a < 1:
        raise OracleRefusal("ALPHA_RANGE", str(alpha))
    return a


def var_es(losses, alpha):
    """Exact lower-quantile VaR and Acerbi-Tasche ES (see module docstring)."""
    a = _alpha(alpha)
    xs = sorted(q(x) for x in losses)
    n = len(xs)
    if n == 0:
        raise OracleRefusal("EMPTY_SAMPLE")
    # VaR: scan the empirical CDF over distinct values
    var = None
    count = 0
    for i, x in enumerate(xs):
        count = i + 1
        if (i + 1 == n or xs[i + 1] != x) and Q(count, n) >= a:
            var = x
            break
    # ES: exact integral of the quantile function over (alpha, 1]
    total = Q(0)
    for i, x in enumerate(xs):
        left, right = Q(i, n), Q(i + 1, n)
        overlap = right - max(left, a)
        if overlap > 0:
            total += overlap * x
    es = total / (1 - a)
    index = next(i + 1 for i in range(n) if Q(i + 1, n) >= a)
    return {"var": var, "es": es, "orderStatisticIndex": index, "n": n}


def es_acerbi_tasche(losses, alpha):
    """Closed form ``[sum_{x>VaR} x + (#{x<=VaR} - alpha N) VaR] / ((1-alpha) N)``."""
    a = _alpha(alpha)
    xs = [q(x) for x in losses]
    v = var_es(xs, a)["var"]
    n = len(xs)
    above = sum((x for x in xs if x > v), Q(0))
    at_or_below = sum(1 for x in xs if x <= v)
    return (above + (at_or_below - a * n) * v) / ((1 - a) * n)


# --------------------------------------------------------------------------
# PD / LGD / EAD expected loss
# --------------------------------------------------------------------------

def _prob(x, code):
    v = q(x)
    if not 0 <= v <= 1:
        raise OracleRefusal(code, str(x))
    return v


def expected_loss(rows):
    """``sum PD * LGD * EAD`` over ``(pd, lgd, ead)`` rows, exact."""
    total = Q(0)
    for pd, lgd, ead in rows:
        pd, lgd, ead = _prob(pd, "PD_RANGE"), _prob(lgd, "LGD_RANGE"), q(ead)
        if ead < 0:
            raise OracleRefusal("EAD_NEGATIVE", str(ead))
        total += pd * lgd * ead
    return total


def discount_factor(rate, per_year, t):
    rate = q(rate)
    if rate < 0:
        raise OracleRefusal("RATE_NEGATIVE")
    if type(per_year) is not int or per_year < 1:
        raise OracleRefusal("PERIODS_PER_YEAR", str(per_year))
    return (Q(per_year) / (per_year + rate)) ** t


def lifetime_expected_loss(scenarios, ead, rate, per_year, horizon):
    """Probability-weighted ``sum_t PD_t LGD_t EAD_t DF_t`` over the first ``horizon`` periods.

    ``scenarios`` maps id -> ``(weight, pd_curve, lgd_curve)``. ``rate=None``
    means undiscounted and ``horizon=None`` means the whole life; both, and the periods
    per year, must be stated because none has a default. Returns ``(weighted, per_scenario)``.
    """
    if horizon is not None and (type(horizon) is not int or horizon < 1):
        raise OracleRefusal("HORIZON", str(horizon))
    ead = [q(x) for x in ead]
    if any(x < 0 for x in ead):
        raise OracleRefusal("EAD_NEGATIVE")
    life = len(ead)
    horizon = life if horizon is None else min(horizon, life)
    weights = {sid: _prob(v[0], "WEIGHT_RANGE") for sid, v in scenarios.items()}
    if sum(weights.values()) != 1:
        raise OracleRefusal("WEIGHTS_SUM")
    per = {}
    for sid, (_, pds, lgds) in scenarios.items():
        if len(pds) != life or len(lgds) != life:
            raise OracleRefusal("CURVE_LENGTH", sid)
        pds = [_prob(x, "PD_RANGE") for x in pds]
        lgds = [_prob(x, "LGD_RANGE") for x in lgds]
        if sum(pds) > 1:
            raise OracleRefusal("CUMULATIVE_PD", sid)
        per[sid] = sum((pds[t] * lgds[t] * ead[t] * (1 if rate is None else discount_factor(rate, per_year, t + 1))
                        for t in range(horizon)), Q(0))
    return sum((weights[s] * per[s] for s in per), Q(0)), per


def round_half_even(x):
    x = q(x)
    floor = x.numerator // x.denominator
    frac = x - floor
    if frac > Q(1, 2) or (frac == Q(1, 2) and floor % 2 == 1):
        return floor + 1
    return floor


# --------------------------------------------------------------------------
# Comparators (return a list of discrepancy strings; empty means agreement)
# --------------------------------------------------------------------------

def compare_portfolio(result, s, mu, alpha, lower, upper, raw=None):
    """Compare a producer ``portfolio_optimiser`` result to the oracle.

    ``s`` is the covariance the objective uses (``S + ridge I``); ``raw`` is the
    unregularised ``S`` whose ``w'Sw`` the producer reports as ``variance``
    (defaults to ``s``).
    """
    out = []
    ref = bounded_optimum(s, mu, alpha, lower, upper)
    if result.get("computationStatus") != "optimal":
        return [f"status {result.get('computationStatus')!r} but oracle found an optimum"]
    w = [from_ratio(x["weight"]) for x in result["weights"]]
    ok, why = kkt_certificate(s, mu, alpha, lower, upper, w)
    if not ok:
        out.append(f"producer weights fail KKT certificate ({why}): {w}")
    sq, muq = qmatrix(s), [q(x) for x in mu]
    if objective(w, sq, muq, alpha) != ref["objective"]:
        out.append(f"objective at producer weights {objective(w, sq, muq, alpha)} != oracle {ref['objective']}")
    var = quad(w, qmatrix(raw) if raw is not None else sq)
    if from_ratio(result["variance"]) != var:
        out.append(f"reported variance {from_ratio(result['variance'])} != w'Sw {var}")
    vol = math.sqrt(float(var))
    if abs(result["volatility"] - vol) > TOLERANCES["volatility_relative"] * max(vol, 1e-300):
        out.append(f"volatility {result['volatility']} != {vol}")
    if len(ref["weights"]) == 1 and w != ref["weights"][0]:
        out.append(f"unique optimum {ref['weights'][0]} != producer {w}")
    return out


def compare_tail(reported, losses, alpha):
    """``reported`` uses producer keys (valueAtRiskBps etc.) as Fractions or ratio dicts."""
    ref = var_es(losses, alpha)
    out = []

    def val(x):
        return from_ratio(x) if isinstance(x, dict) else q(x)

    if val(reported["valueAtRiskBps"]) != ref["var"]:
        out.append(f"VaR {val(reported['valueAtRiskBps'])} != {ref['var']}")
    if val(reported["conditionalValueAtRiskBps"]) != ref["es"]:
        out.append(f"ES {val(reported['conditionalValueAtRiskBps'])} != {ref['es']}")
    if reported.get("orderStatisticIndex") not in (None, ref["orderStatisticIndex"]):
        out.append(f"k {reported['orderStatisticIndex']} != {ref['orderStatisticIndex']}")
    return out


def compare_expected_loss(reported, expected_by_exposure):
    """``expected_by_exposure`` maps exposure id -> exact oracle EL.

    The producer posts each exposure's allowance with round-half-even to whole
    minor units and sums the posted values; the oracle checks both levels.
    """
    out = []
    rows = {r["id"]: r for r in reported["exposures"]}
    if set(rows) != set(expected_by_exposure):
        return [f"exposure ids {sorted(rows)} != {sorted(expected_by_exposure)}"]
    for eid, exp in expected_by_exposure.items():
        got = from_ratio(rows[eid]["weightedEcl"])
        if got != exp:
            out.append(f"{eid}: weightedEcl {got} != {exp}")
        if int(rows[eid]["allowanceMinor"]) != round_half_even(exp):
            out.append(f"{eid}: allowance {rows[eid]['allowanceMinor']} != {round_half_even(exp)}")
    total = sum(expected_by_exposure.values(), Q(0))
    if from_ratio(reported["exactWeightedEcl"]) != total:
        out.append(f"exactWeightedEcl {from_ratio(reported['exactWeightedEcl'])} != {total}")
    posted = sum(round_half_even(v) for v in expected_by_exposure.values())
    if int(reported["allowanceMinor"]) != posted:
        out.append(f"allowanceMinor {reported['allowanceMinor']} != {posted}")
    return out
