"""Raw SVI fit for each expiry, with no-arbitrage diagnostics (GF-M64).

    w(k) = a + b (rho (k - m) + sqrt((k - m)^2 + sigma^2)),  k = ln(K / F),  w = iv^2 T

Each expiry is fitted to the total variance of its calibration quotes by the
quasi-explicit method (Zeliade 2009). For fixed (m, sigma), write
y = (k - m) / sigma, c = b sigma and d = rho b sigma; then w = a + d y + c sqrt(y^2 + 1)
is linear in (a, d, c). That least-squares problem is solved exactly over the
convex domain 0 <= a <= max w, |d| <= c and |d| <= 4 sigma - c by enumerating
active constraint sets.

The outer (m, sigma) search is deterministic: first a fixed grid, then
Nelder-Mead on (m, log sigma) from the best grid point. The constraint
c + |d| <= 4 sigma is b (1 + |rho|) <= 4, Lee's moment bound on the wings.

Diagnostics on a fixed log-moneyness grid:
- Gatheral-Jacquier butterfly density g(k) >= 0;
- calendar ordering w_{T2}(k) >= w_{T1}(k) for consecutive expiries;
- calibration and holdout RMSE in vol points; and
- parameter stability against an optional prior fit.

A failing diagnostic is reported, never repaired.
"""
from copy import deepcopy
from itertools import combinations
import math

from .hawkes_fit import _nelder_mead
from .reference_common import NumericalError, blocked, decimal, fields, identity, integer, metadata

VERSION = "vol-surface-svi-fit-1.0.0"
PARAMS = ("a", "b", "rho", "m", "sigma")
LIMITATIONS = [
    "raw SVI per expiry; no SSVI or jointly calibrated surface, so calendar arbitrage can remain and is only reported",
    "implied volatilities and forwards are supplied (e.g. from quote_iv); quote quality is not re-checked here",
    "diagnostics are checked on a finite log-moneyness grid, not proved for all strikes",
    "a fitted surface and its residuals are not evidence of mispricing or of tradable edge",
]


def svi_w(p, k):
    x = k - p["m"]
    return p["a"] + p["b"] * (p["rho"] * x + math.sqrt(x * x + p["sigma"] ** 2))


def butterfly_g(p, k):
    """Gatheral-Jacquier density function; g >= 0 is no butterfly arbitrage."""
    x = k - p["m"]
    root = math.sqrt(x * x + p["sigma"] ** 2)
    w = svi_w(p, k)
    w1 = p["b"] * (p["rho"] + x / root)
    w2 = p["b"] * p["sigma"] ** 2 / root ** 3
    if w <= 0:
        return -math.inf
    return (1 - k * w1 / (2 * w)) ** 2 - w1 * w1 / 4 * (1 / w + 0.25) + w2 / 2


def _solve(m, v):
    """Gaussian elimination with partial pivoting; None when singular."""
    n = len(v)
    a = [row[:] + [v[i]] for i, row in enumerate(m)]
    for col in range(n):
        piv = max(range(col, n), key=lambda r: abs(a[r][col]))
        if abs(a[piv][col]) < 1e-14:
            return None
        a[col], a[piv] = a[piv], a[col]
        for r in range(n):
            if r != col:
                f = a[r][col] / a[col][col]
                for j in range(col, n + 1):
                    a[r][j] -= f * a[col][j]
    return [a[i][n] / a[i][i] for i in range(n)]


def inner_fit(ks, ws, weights, m, sigma):
    """Exact constrained weighted LS for (a, d, c) at fixed (m, sigma)."""
    rows = [(1.0, (k - m) / sigma, math.sqrt(((k - m) / sigma) ** 2 + 1)) for k in ks]
    q = [[sum(wt * r[i] * r[j] for r, wt in zip(rows, weights)) for j in range(3)] for i in range(3)]
    lin = [sum(wt * r[i] * w for r, w, wt in zip(rows, ws, weights)) for i in range(3)]
    top = max(ws)
    # Constraints g . x <= h over x = (a, d, c).
    cons = [((-1, 0, 0), 0.0), ((1, 0, 0), top), ((0, 1, -1), 0.0), ((0, -1, -1), 0.0),
            ((0, 1, 1), 4 * sigma), ((0, -1, 1), 4 * sigma)]
    best = None
    for size in range(4):
        for active in combinations(range(len(cons)), size):
            kkt = [q[i] + [cons[j][0][i] for j in active] for i in range(3)]
            kkt += [list(cons[j][0]) + [0.0] * size for j in active]
            x = _solve(kkt, lin + [cons[j][1] for j in active])
            if x is None:
                continue
            x = x[:3]
            if any(sum(g * v for g, v in zip(cons[j][0], x)) > cons[j][1] + 1e-12 for j in range(len(cons))):
                continue
            loss = sum(wt * (sum(r[i] * x[i] for i in range(3)) - w) ** 2 for r, w, wt in zip(rows, ws, weights))
            if best is None or loss < best[0] - 1e-18:
                best = (loss, x)
    if best is None:
        raise NumericalError("SVI_INNER_INFEASIBLE", "svi_fit")
    loss, (a, d, c) = best
    b = c / sigma
    return loss, {"a": a, "b": b, "rho": 0.0 if c == 0 else max(-1.0, min(1.0, d / c)), "m": m, "sigma": sigma}


def fit_expiry(ks, ws, weights):
    lo, hi = min(ks), max(ks)
    span = max(hi - lo, 0.05)
    grid_m = [lo - span / 2 + i * (2 * span) / 20 for i in range(21)]
    grid_s = [math.exp(math.log(0.005) + i * (math.log(2.0) - math.log(0.005)) / 15) for i in range(16)]
    best = min(((inner_fit(ks, ws, weights, m, s)[0], m, s) for m in grid_m for s in grid_s), key=lambda t: (t[0], t[1], t[2]))

    def outer(x):
        if not (lo - 2 * span <= x[0] <= hi + 2 * span and -8 <= x[1] <= 2):
            return math.inf
        return inner_fit(ks, ws, weights, x[0], math.exp(x[1]))[0]
    x, loss, used, converged = _nelder_mead(outer, [best[1], math.log(best[2])], 0.1, 2000, 1e-14)
    if loss > best[0]:
        x, loss = [best[1], math.log(best[2])], best[0]
    return inner_fit(ks, ws, weights, x[0], math.exp(x[1]))[1], {"weightedSquaredError": loss, "iterations": used, "converged": converged}


def _rmse(errors):
    return math.sqrt(sum(e * e for e in errors) / len(errors)) if errors else None


def svi_fit(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "svi_fit")
    meta = metadata(c, "GF-M64", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "underlyingId quoteArtifactSha256 expiries gridPoints gridPadding requestedAssurance", "svi_fit")
    identity(c["underlyingId"], "underlyingId")
    if c["quoteArtifactSha256"] is not None and (not isinstance(c["quoteArtifactSha256"], str) or len(c["quoteArtifactSha256"]) != 64):
        raise NumericalError("INVALID_DIGEST", "quoteArtifactSha256")
    points = integer(c["gridPoints"], 11, 1001, "gridPoints")
    pad = float(decimal(c["gridPadding"], "gridPadding"))
    if not 0 <= pad <= 2:
        raise NumericalError("GRID_DOMAIN", "gridPadding")
    if not isinstance(c["expiries"], list) or not 1 <= len(c["expiries"]) <= 24:
        raise NumericalError("EXPIRY_LIMIT", "expiries")
    parsed, ids = [], set()
    for e in c["expiries"]:
        fields(e, "id timeToExpiryYears forward quotes priorFit", "expiries")
        identity(e["id"], "expiries.id")
        if e["id"] in ids:
            raise NumericalError("DUPLICATE_ID", "expiries.id")
        ids.add(e["id"])
        t, f = float(decimal(e["timeToExpiryYears"], "timeToExpiryYears")), float(decimal(e["forward"], "forward"))
        if t <= 0 or f <= 0:
            raise NumericalError("EXPIRY_DOMAIN", "expiries")
        if not isinstance(e["quotes"], list) or not 1 <= len(e["quotes"]) <= 500:
            raise NumericalError("QUOTE_LIMIT", "quotes")
        quotes, qids = [], set()
        for q in e["quotes"]:
            fields(q, "id strike impliedVol weight role", "quotes")
            identity(q["id"], "quotes.id")
            if q["id"] in qids or q["role"] not in ("calibration", "holdout"):
                raise NumericalError("QUOTE_DOMAIN", "quotes")
            qids.add(q["id"])
            k, iv, wt = float(decimal(q["strike"], "strike")), float(decimal(q["impliedVol"], "impliedVol")), float(decimal(q["weight"], "weight"))
            if k <= 0 or not 0 < iv <= 10 or wt <= 0:
                raise NumericalError("QUOTE_DOMAIN", "quotes")
            quotes.append({"id": q["id"], "k": math.log(k / f), "iv": iv, "w": iv * iv * t, "weight": wt, "role": q["role"]})
        cal = [q for q in quotes if q["role"] == "calibration"]
        if len({q["k"] for q in cal}) < 5:
            raise NumericalError("INSUFFICIENT_CALIBRATION_STRIKES", "quotes")
        prior = None
        if e["priorFit"] is not None:
            fields(e["priorFit"], "a b rho m sigma fitId", "priorFit")
            identity(e["priorFit"]["fitId"], "priorFit.fitId")
            prior = {p: float(decimal(e["priorFit"][p], "priorFit." + p)) for p in PARAMS}
            if prior["b"] < 0 or abs(prior["rho"]) >= 1 or prior["sigma"] <= 0:
                raise NumericalError("PRIOR_DOMAIN", "priorFit")
        parsed.append({"id": e["id"], "t": t, "forward": f, "quotes": quotes, "prior": prior,
                       "priorId": e["priorFit"]["fitId"] if prior else None})
    parsed.sort(key=lambda e: e["t"])
    if any(b["t"] == a["t"] for a, b in zip(parsed, parsed[1:])):
        raise NumericalError("DUPLICATE_EXPIRY_TIME", "expiries")
    all_k = [q["k"] for e in parsed for q in e["quotes"]]
    lo, hi = min(all_k) - pad, max(all_k) + pad
    grid = [lo + i * (hi - lo) / (points - 1) for i in range(points)]

    rows = []
    for e in parsed:
        cal = [q for q in e["quotes"] if q["role"] == "calibration"]
        params, opt = fit_expiry([q["k"] for q in cal], [q["w"] for q in cal], [q["weight"] for q in cal])
        quotes, errs = [], {"calibration": [], "holdout": []}
        for q in e["quotes"]:
            w = svi_w(params, q["k"])
            model_iv = math.sqrt(w / e["t"]) if w > 0 else None
            err = None if model_iv is None else (model_iv - q["iv"]) * 100
            if err is not None:
                errs[q["role"]].append(err)
            quotes.append({"id": q["id"], "role": q["role"], "logMoneyness": q["k"], "marketVol": q["iv"], "modelVol": model_iv,
                           "residualVolPoints": err, "totalVarianceResidual": w - q["w"]})
        g = [(k, butterfly_g(params, k)) for k in grid]
        bad = [k for k, v in g if v < -1e-10]
        stability = None
        if e["prior"]:
            p0 = e["prior"]
            stability = {"priorFitId": e["priorId"], "parameterChange": {p: params[p] - p0[p] for p in PARAMS},
                         "maxAbsTotalVarianceChangeOnGrid": max(abs(svi_w(params, k) - svi_w(p0, k)) for k in grid),
                         "atmVolChangePoints": (math.sqrt(max(svi_w(params, 0.0), 0) / e["t"]) - math.sqrt(max(svi_w(p0, 0.0), 0) / e["t"])) * 100}
        rows.append({"id": e["id"], "timeToExpiryYears": e["t"], "forward": e["forward"], "parameters": params,
                     "leeWingBound": {"value": params["b"] * (1 + abs(params["rho"])), "limit": 4.0},
                     "minimumTotalVariance": params["a"] + params["b"] * params["sigma"] * math.sqrt(max(0.0, 1 - params["rho"] ** 2)),
                     "atmVol": math.sqrt(max(svi_w(params, 0.0), 0) / e["t"]), "optimizer": opt,
                     "calibrationRmseVolPoints": _rmse(errs["calibration"]), "holdoutRmseVolPoints": _rmse(errs["holdout"]),
                     "calibrationCount": len(errs["calibration"]), "holdoutCount": len(errs["holdout"]), "quotes": quotes,
                     "butterfly": {"minimumG": min(v for _, v in g), "violationCount": len(bad),
                                   "violationRange": [min(bad), max(bad)] if bad else None},
                     "stability": stability})
    calendar = []
    for a, b in zip(rows, rows[1:]):
        diff = [(k, svi_w(b["parameters"], k) - svi_w(a["parameters"], k)) for k in grid]
        bad = [k for k, d in diff if d < -1e-12]
        calendar.append({"nearExpiryId": a["id"], "farExpiryId": b["id"], "minimumTotalVarianceIncrease": min(d for _, d in diff),
                         "violationCount": len(bad), "violationRange": [min(bad), max(bad)] if bad else None})
    clean = all(r["butterfly"]["violationCount"] == 0 for r in rows) and all(x["violationCount"] == 0 for x in calendar)
    return {**meta, "artifactType": "svi_surface_fit", "artifactVersion": 1, "underlyingId": c["underlyingId"],
            "quoteArtifactSha256": c["quoteArtifactSha256"], "surfaceType": "raw_svi_per_expiry", "volUnit": "decimal_annualised",
            "residualUnit": "vol_points_model_minus_market", "computationStatus": "computed_provisional",
            "grid": {"from": lo, "to": hi, "points": points}, "expiries": rows, "calendar": calendar,
            "arbitrageDiagnostics": "no_violation_on_grid" if clean else "violations_reported_not_repaired",
            "permittedUse": "research_diagnostic_only", "limitations": LIMITATIONS, "input": deepcopy(c)}
