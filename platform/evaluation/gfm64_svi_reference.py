"""Independent raw-SVI reference for GF-M64 (S10-T08): formulae, calibration and a drift comparator.

Nothing here imports or copies `gefi_quant.svi_fit`; it is written from the published formulae so that
tests can compare the producer against a second implementation.

Raw SVI (Gatheral 2004), with x = k - m and R = sqrt(x^2 + sigma^2):
    w(k)   = a + b (rho x + R)
    w'(k)  = b (rho + x / R)
    w''(k) = b sigma^2 / R^3
Gatheral-Jacquier (2014) butterfly function:
    g(k) = (1 - k w' / (2 w))^2 - (w'^2 / 4) (1 / w + 1 / 4) + w'' / 2

Calibration (separate from the producer's constrained active-set method): for fixed (m, sigma) the model is
linear in (a, b rho, b) with regressors (1, x, R); it is solved as an UNCONSTRAINED least-squares problem
(numpy lstsq, or exact normal equations over Fractions when every R is rational). The outer (m, sigma) search
is a dense grid followed by a shrinking-box pattern search, then a damped Gauss-Newton polish of all five
parameters with the analytic Jacobian; no Nelder-Mead and no constraints.
"""
from decimal import Decimal, localcontext
from fractions import Fraction
import json
import math
import struct

import numpy as np

PARAMS = ("a", "b", "rho", "m", "sigma")


# ---------------------------------------------------------------- formulae
def parts(p, k, sqrt=math.sqrt):
    """(w, w', w'') in closed form. `sqrt` lets callers use Decimal or an exact rational root."""
    x = k - p["m"]
    r = sqrt(x * x + p["sigma"] * p["sigma"])
    return p["a"] + p["b"] * (p["rho"] * x + r), p["b"] * (p["rho"] + x / r), p["b"] * p["sigma"] * p["sigma"] / (r * r * r)


def g_of(k, w, w1, w2):
    """Gatheral-Jacquier g from (w, w', w''); works for float, Fraction or Decimal arguments of one type."""
    one, two, four = (type(w)(1), type(w)(2), type(w)(4))
    return (one - k * w1 / (two * w)) ** 2 - (w1 * w1 / four) * (one / w + one / four) + w2 / two


def total_variance(p, k):
    return parts(p, k)[0]


def butterfly(p, k):
    return g_of(k, *parts(p, k))


def pythagorean_point(m, sigma, t):
    """Exact rational k with rational R: x = sigma (t^2 - 1) / (2 t), R = sigma (t^2 + 1) / (2 t), t > 0 rational."""
    t = Fraction(t)
    return m + sigma * (t * t - 1) / (2 * t), sigma * (t * t + 1) / (2 * t)


def exact_parts(p, k, root):
    """Closed-form (w, w', w'') over Fractions given the exact rational root R(k)."""
    x = k - p["m"]
    assert root > 0 and root * root == x * x + p["sigma"] ** 2, "root is not exact"
    return parts(p, k, sqrt=lambda _: root)


def decimal_parts(p, k, prec=60, h="1e-15"):
    """(w, w', w'') by central differences of w in `prec`-digit Decimal arithmetic (cross-check of the closed form).

    Truncation is O(h^2 w''') and O(h^2 w'''') (~1e-30 for sane parameters); rounding is ~10^-prec / h^2 = 1e-30."""
    with localcontext() as ctx:
        ctx.prec = prec
        q = {n: Decimal(repr(float(v))) if not isinstance(v, Decimal) else v for n, v in p.items()}
        kk, hh = Decimal(repr(float(k))) if not isinstance(k, Decimal) else k, Decimal(h)

        def w(z):
            x = z - q["m"]
            return q["a"] + q["b"] * (q["rho"] * x + (x * x + q["sigma"] * q["sigma"]).sqrt())
        w0, wp, wm = w(kk), w(kk + hh), w(kk - hh)
        return w0, (wp - wm) / (2 * hh), (wp - 2 * w0 + wm) / (hh * hh)


# ---------------------------------------------------------------- calibration
def _design(ks, m, sigma):
    x = np.asarray(ks, dtype=float) - m
    return np.column_stack([np.ones_like(x), x, np.sqrt(x * x + sigma * sigma)])


def linear_fit(ks, ws, m, sigma):
    """Unconstrained LS for (a, b rho, b) at fixed (m, sigma); returns (sse, params)."""
    design, y = _design(ks, m, sigma), np.asarray(ws, dtype=float)
    coef = np.linalg.lstsq(design, y, rcond=None)[0]
    resid = design @ coef - y
    a, brho, b = (float(v) for v in coef)
    return float(resid @ resid), {"a": a, "b": b, "rho": brho / b if b else 0.0, "m": float(m), "sigma": float(sigma)}


def exact_linear_fit(ks, ws, roots, m, sigma):
    """Exact normal equations over Fractions, given rational roots R_i; returns (a, b rho, b)."""
    rows = [(Fraction(1), k - m, r) for k, r in zip(ks, roots)]
    n = [[sum(r[i] * r[j] for r in rows) for j in range(3)] + [sum(r[i] * w for r, w in zip(rows, ws))] for i in range(3)]
    for c in range(3):  # Gauss-Jordan; exact, so no pivoting heuristics needed beyond a non-zero pivot
        piv = next(r for r in range(c, 3) if n[r][c] != 0)
        n[c], n[piv] = n[piv], n[c]
        for r in range(3):
            if r != c and n[r][c] != 0:
                f = n[r][c] / n[c][c]
                n[r] = [u - f * v for u, v in zip(n[r], n[c])]
    return tuple(n[i][3] / n[i][i] for i in range(3))


def independent_fit(ks, ws, grid=41, refine_steps=600):
    """Grid over (m, log sigma), a shrinking 5x5 box search, then Gauss-Newton; returns (sse, params)."""
    lo, hi = min(ks), max(ks)
    span = max(hi - lo, 0.05)
    ms = np.linspace(lo - span, hi + span, grid)
    ls = np.linspace(math.log(1e-3), math.log(3.0), grid)
    best = min((linear_fit(ks, ws, m, math.exp(s))[0], m, s) for m in ms for s in ls)
    _, m0, s0 = best
    dm, ds = ms[1] - ms[0], ls[1] - ls[0]
    for _ in range(refine_steps):
        cand = min((linear_fit(ks, ws, m0 + i * dm / 2, math.exp(s0 + j * ds / 2))[0], m0 + i * dm / 2, s0 + j * ds / 2)
                   for i in range(-2, 3) for j in range(-2, 3))
        if cand[1:] == (m0, s0):
            dm, ds = dm / 2, ds / 2
        else:
            _, m0, s0 = cand
        if dm < 1e-15 and ds < 1e-15:
            break
    return gauss_newton(ks, ws, linear_fit(ks, ws, m0, math.exp(s0))[1])


def _sse(ks, ws, p):
    r = np.array([total_variance(p, k) - w for k, w in zip(ks, ws)])
    return float(r @ r)


def gauss_newton(ks, ws, p, steps=50):
    """Polish all five parameters by damped Gauss-Newton with the analytic Jacobian
    dw/d(a, b, rho, m, sigma) = (1, rho x + R, b x, -b (rho + x / R), b sigma / R). Returns (sse, params)."""
    best = (_sse(ks, ws, p), dict(p))
    for _ in range(steps):
        q = best[1]
        x = np.asarray(ks, dtype=float) - q["m"]
        r = np.sqrt(x * x + q["sigma"] ** 2)
        jac = np.column_stack([np.ones_like(x), q["rho"] * x + r, q["b"] * x, -q["b"] * (q["rho"] + x / r), q["b"] * q["sigma"] / r])
        resid = np.array([total_variance(q, k) - w for k, w in zip(ks, ws)])
        step = np.linalg.lstsq(jac, -resid, rcond=None)[0]
        for scale in (1.0, 0.5, 0.25, 0.125, 0.0625):
            cand = {n: q[n] + scale * float(d) for n, d in zip(PARAMS, step)}
            if cand["sigma"] > 0 and abs(cand["rho"]) < 1:
                e = _sse(ks, ws, cand)
                if e < best[0]:
                    best = (e, cand)
                    break
        else:
            break
    return best


# ---------------------------------------------------------------- drift review
def _ordered(x):
    i = struct.unpack("<q", struct.pack("<d", x))[0]
    return i if i >= 0 else -(i & 0x7FFFFFFFFFFFFFFF)


def ulp_distance(x, y):
    """Number of representable doubles between x and y (0 when bit-equal; +0.0 and -0.0 are 0 apart)."""
    if math.isnan(x) or math.isnan(y):
        return 0 if (math.isnan(x) and math.isnan(y)) else math.inf
    return abs(_ordered(float(x)) - _ordered(float(y)))


def drift_report(left, right):
    """Compare two decoded JSON results of the same fit.

    Returns {"firstDifferencePath", "structuralDifference", "maxUlp", "maxUlpPath", "floatDifferences"}.
    Paths are dotted (list indexes as integers). Structural differences (types, keys, lengths, non-float values)
    are reported by path; float pairs contribute their ULP distance."""
    state = {"first": None, "structural": None, "max": 0, "maxPath": None, "count": 0}

    def note(path):
        if state["first"] is None:
            state["first"] = path

    def walk(a, b, path):
        if isinstance(a, bool) or isinstance(b, bool) or not (isinstance(a, (int, float)) and isinstance(b, (int, float))):
            if type(a) is not type(b):
                note(path); state["structural"] = state["structural"] or path; return
        if isinstance(a, dict):
            if set(a) != set(b):
                note(path); state["structural"] = state["structural"] or path
            for key in sorted(set(a) & set(b)):
                walk(a[key], b[key], f"{path}.{key}" if path else str(key))
        elif isinstance(a, list):
            if len(a) != len(b):
                note(path); state["structural"] = state["structural"] or path
            for i, (u, v) in enumerate(zip(a, b)):
                walk(u, v, f"{path}.{i}" if path else str(i))
        elif isinstance(a, float) or isinstance(b, float):
            d = ulp_distance(float(a), float(b))
            if d:
                note(path); state["count"] += 1
                if d > state["max"]:
                    state["max"], state["maxPath"] = d, path
        elif a != b:
            note(path); state["structural"] = state["structural"] or path

    walk(left, right, "")
    return {"firstDifferencePath": state["first"], "structuralDifference": state["structural"], "maxUlp": state["max"],
            "maxUlpPath": state["maxPath"], "floatDifferences": state["count"]}


def drift_report_files(left_path, right_path):
    """Drift report for two JSON files (e.g. the same svi_fit output produced on two runner images)."""
    with open(left_path) as f:
        left = json.load(f)
    with open(right_path) as f:
        right = json.load(f)
    return drift_report(left, right)
