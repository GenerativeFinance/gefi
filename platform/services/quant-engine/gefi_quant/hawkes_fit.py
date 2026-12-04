"""Maximum-likelihood fit of a univariate exponential Hawkes process (GF-M66).

    lambda(t) = mu + alpha * sum_{t_i < t} exp(-beta (t - t_i)),  0 < alpha < beta

The fit maximises the exact log-likelihood (`hft_signal.hawkes`) on the
declared window by a deterministic Nelder-Mead search from fixed starts, in
the unconstrained parameters (log mu, logit(alpha/beta), log beta), so the
branching ratio stays in (0, 1). There is no randomness in the fit, so a fixed
input gives a fixed output.

The outputs are:
- standard errors from the inverse observed information, using central
  differences of the log-likelihood in (mu, alpha, beta);
- a likelihood-ratio statistic against the homogeneous Poisson MLE; and
- a Kolmogorov-Smirnov statistic on time-rescaled residuals.

No p-value is reported for either statistic. With alpha = 0, beta is not
identified and the null sits on the boundary, so the likelihood-ratio
statistic does not have a chi-square distribution. The KS reference value
ignores that the parameters were estimated.

`simulate_hawkes` is a seeded Ogata thinning simulator. It is only used to
build parameter-recovery fixtures.
"""
from copy import deepcopy
import math
import random

from .hft_signal import hawkes
from .reference_common import NumericalError, blocked, decimal, fields, identity, integer, metadata

VERSION = "hawkes-exponential-mle-1.0.0"
MAX_EVENTS = 5_000
LIMITATIONS = [
    "univariate exponential kernel with constant baseline; marks, seasonality and multivariate excitation are not modelled",
    "event times are caller supplied on a caller clock; ties must be resolved by the caller before fitting",
    "standard errors are asymptotic; the likelihood-ratio and KS statistics carry no p-value (non-standard null, estimated parameters)",
    "a good in-sample fit is not evidence of forecasting value",
]


def simulate_hawkes(mu, alpha, beta, end, seed):
    """Ogata thinning on [0, end] with a seeded generator (fixture builder)."""
    if not (mu > 0 and 0 <= alpha < beta and end > 0):
        raise NumericalError("PARAMETER_DOMAIN", "simulate_hawkes")
    rng, t, times, excite = random.Random(seed), 0.0, [], 0.0
    while True:
        bound = mu + excite  # intensity only decays until the next event
        w = rng.expovariate(bound)
        excite *= math.exp(-beta * w)
        t += w
        if t >= end:
            return times
        if rng.random() * bound <= mu + excite:
            times.append(t)
            excite += alpha


def _unpack(x):
    mu, beta = math.exp(x[0]), math.exp(x[2])
    n = 1 / (1 + math.exp(-x[1]))
    return mu, n * beta, beta


def _nelder_mead(f, start, scale, iterations, tolerance):
    """Minimise f from `start`; standard coefficients, deterministic simplex."""
    dim = len(start)
    simplex = [list(start)] + [[start[j] + (scale if j == i else 0.0) for j in range(dim)] for i in range(dim)]
    values = [f(p) for p in simplex]
    used = 0
    for used in range(1, iterations + 1):
        order = sorted(range(dim + 1), key=lambda i: values[i])
        simplex, values = [simplex[i] for i in order], [values[i] for i in order]
        if abs(values[-1] - values[0]) <= tolerance * (abs(values[0]) + tolerance) and \
                max(abs(simplex[i][j] - simplex[0][j]) for i in range(1, dim + 1) for j in range(dim)) <= 1e-8:
            return simplex[0], values[0], used, True
        centroid = [sum(p[j] for p in simplex[:-1]) / dim for j in range(dim)]
        worst = simplex[-1]
        reflect = [centroid[j] + (centroid[j] - worst[j]) for j in range(dim)]
        fr = f(reflect)
        if values[0] <= fr < values[-2]:
            simplex[-1], values[-1] = reflect, fr; continue
        if fr < values[0]:
            expand = [centroid[j] + 2 * (centroid[j] - worst[j]) for j in range(dim)]
            fe = f(expand)
            simplex[-1], values[-1] = (expand, fe) if fe < fr else (reflect, fr); continue
        if fr < values[-1]:
            contract = [centroid[j] + 0.5 * (reflect[j] - centroid[j]) for j in range(dim)]
        else:
            contract = [centroid[j] + 0.5 * (worst[j] - centroid[j]) for j in range(dim)]
        fc = f(contract)
        if fc < min(fr, values[-1]):
            simplex[-1], values[-1] = contract, fc; continue
        best = simplex[0]
        simplex = [best] + [[best[j] + 0.5 * (p[j] - best[j]) for j in range(dim)] for p in simplex[1:]]
        values = [values[0]] + [f(p) for p in simplex[1:]]
    i = min(range(dim + 1), key=lambda k: values[k])
    return simplex[i], values[i], used, False


def _solve3(m):
    """Inverse of a 3x3 matrix by cofactors; None when singular."""
    (a, b, c), (d, e, f), (g, h, i) = m
    det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
    if det == 0 or not math.isfinite(det):
        return None
    cof = [[e * i - f * h, c * h - b * i, b * f - c * e],
           [f * g - d * i, a * i - c * g, c * d - a * f],
           [d * h - e * g, b * g - a * h, a * e - b * d]]
    return [[v / det for v in row] for row in cof]


def _hessian(ll, theta):
    h = [max(abs(v) * 1e-4, 1e-7) for v in theta]
    out = [[0.0] * 3 for _ in range(3)]
    for i in range(3):
        for j in range(i, 3):
            def at(si, sj):
                p = list(theta); p[i] += si * h[i]; p[j] += sj * h[j]
                return ll(*p)
            if i == j:
                v = (at(1, 0) - 2 * ll(*theta) + at(-1, 0)) / (h[i] ** 2)
            else:
                v = (at(1, 1) - at(1, -1) - at(-1, 1) + at(-1, -1)) / (4 * h[i] * h[j])
            out[i][j] = out[j][i] = v
    return out


def rescaled_gaps(times, mu, alpha, beta):
    """Compensator increments Lambda(t_i) - Lambda(t_{i-1}); iid Exp(1) under the model."""
    gaps, prev, a = [], 0.0, 0.0  # a = sum_{j<=i-1} exp(-beta (t_{i-1} - t_j)) excluding none before first
    for k, t in enumerate(times):
        dt = t - prev
        excite = 0.0 if k == 0 else alpha / beta * a * (1 - math.exp(-beta * dt))
        gaps.append(mu * dt + excite)
        a = (a * math.exp(-beta * dt) if k else 0.0) + 1
        prev = t
    return gaps


def ks_uniform(u):
    u = sorted(u)
    n = len(u)
    return max(max((i + 1) / n - v, v - i / n) for i, v in enumerate(u))


def hawkes_fit(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "hawkes_fit")
    meta = metadata(c, "GF-M66", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "seriesId clockSource windowStart windowEnd eventTimes maxIterations requestedAssurance", "hawkes_fit")
    identity(c["seriesId"], "seriesId"); identity(c["clockSource"], "clockSource")
    start, end = decimal(c["windowStart"], "windowStart"), decimal(c["windowEnd"], "windowEnd")
    if end <= start:
        raise NumericalError("WINDOW_ORDER", "windowEnd")
    iterations = integer(c["maxIterations"], 50, 20_000, "maxIterations")
    if not isinstance(c["eventTimes"], list) or not 10 <= len(c["eventTimes"]) <= MAX_EVENTS:
        raise NumericalError("EVENT_LIMIT", "eventTimes")
    raw = [decimal(t, "eventTimes") for t in c["eventTimes"]]
    if any(b <= a for a, b in zip(raw, raw[1:])):
        raise NumericalError("EVENT_TIMES_NOT_STRICTLY_INCREASING", "eventTimes")
    if raw[0] < start or raw[-1] > end:
        raise NumericalError("EVENT_OUTSIDE_WINDOW", "eventTimes")
    times, horizon = [float(t - start) for t in raw], float(end - start)
    n = len(times)

    def ll(mu, alpha, beta):
        return hawkes(times, horizon, mu, alpha, beta)

    def objective(x):
        if max(abs(v) for v in x) > 50:
            return math.inf
        try:
            value = -ll(*_unpack(x))
        except (ValueError, OverflowError):
            return math.inf
        return value if math.isfinite(value) else math.inf

    rate = n / horizon
    runs = []
    for branching in (0.1, 0.5, 0.9):
        for decay in (rate, 10 * rate):
            x0 = [math.log(rate * (1 - branching)), math.log(branching / (1 - branching)), math.log(decay)]
            x, value, used, converged = _nelder_mead(objective, x0, 0.5, iterations, 1e-12)
            runs.append({"start": {"branchingRatio": branching, "beta": decay}, "negLogLikelihood": value, "iterations": used,
                         "converged": converged, "x": x})
    best = min(runs, key=lambda r: (r["negLogLikelihood"], runs.index(r)))
    mu, alpha, beta = _unpack(best["x"])
    loglik = -best["negLogLikelihood"]
    poisson = n * math.log(rate) - n
    cov = _solve3([[-v for v in row] for row in _hessian(ll, (mu, alpha, beta))])
    se = None
    if cov is not None and all(cov[i][i] > 0 for i in range(3)):
        se = {k: math.sqrt(cov[i][i]) for i, k in enumerate(("mu", "alpha", "beta"))}
    gaps = rescaled_gaps(times, mu, alpha, beta)
    ks = ks_uniform([1 - math.exp(-g) for g in gaps])
    ratio_n = alpha / beta
    boundary = "branching_ratio_near_zero" if ratio_n < 1e-4 else "branching_ratio_near_one" if ratio_n > 0.999 else "interior"
    agreeing = [r for r in runs if r["negLogLikelihood"] - best["negLogLikelihood"] <= 1e-6]
    return {**meta, "artifactType": "hawkes_fit", "artifactVersion": 1, "seriesId": c["seriesId"], "clockSource": c["clockSource"],
            "timeUnit": "caller_clock_units_relative_to_windowStart", "computationStatus": "computed_provisional",
            "eventCount": n, "windowLength": horizon,
            "estimate": {"mu": mu, "alpha": alpha, "beta": beta, "branchingRatio": ratio_n,
                         "stationaryIntensity": mu / (1 - ratio_n), "meanExcitationDecayTime": 1 / beta},
            "standardErrors": se, "standardErrorStatus": "inverse_observed_information" if se else "unavailable_not_negative_definite",
            "logLikelihood": loglik, "poissonBaseline": {"rate": rate, "logLikelihood": poisson},
            "likelihoodRatioStatistic": 2 * (loglik - poisson),
            "likelihoodRatioNote": "beta unidentified and alpha on the boundary under the Poisson null; no chi-square p-value is reported",
            "aic": {"hawkes": 6 - 2 * loglik, "poisson": 2 - 2 * poisson},
            "timeRescaling": {"ksStatistic": ks, "asymptoticFivePercentReference": 1.358 / math.sqrt(n),
                              "meanRescaledGap": sum(gaps) / n, "note": "reference ignores parameter estimation"},
            "optimizer": {"method": "nelder_mead_log_logit_log_fixed_starts", "starts": len(runs), "startsAgreeingOnOptimum": len(agreeing),
                          "converged": best["converged"], "iterations": best["iterations"], "parameterBoundary": boundary,
                          "runs": [{k: v for k, v in r.items() if k != "x"} for r in runs]},
            "permittedUse": "research_diagnostic_only", "limitations": LIMITATIONS, "input": deepcopy(c)}
