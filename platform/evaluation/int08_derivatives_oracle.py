"""GEFI-INT-08.04 independent derivatives oracle: Black-76 on a forward, CRR binomial, bisection implied volatility.

Written from the published formulae only; nothing here imports or copies producer numerics from gefi_quant.

Conventions (shared unit contract, stated so a comparator cannot silently mix them):
- forward F, strike K: currency per one underlying unit, F > 0, K > 0.
- discount D: present value of one currency unit paid at expiry, D > 0.
- years T: ACT/365F year fraction to expiry, T >= 0.
- vol sigma: annualized decimal volatility (0.2 means 20 % per sqrt(year)), never total standard deviation.
- price: present value per one underlying unit, unrounded binary64 unless the Decimal routine is used.

Black (1976): with s = sigma*sqrt(T), d1 = ln(F/K)/s + s/2, d2 = d1 - s,
    C = D [F N(d1) - K N(d2)],  P = D [K N(-d2) - F N(-d1)],  C - P = D (F - K).
Greeks at fixed D (forward PV derivatives):
    dC/dF = D N(d1), dP/dF = -D N(-d1), gamma = D phi(d1) / (F s), vega = D F phi(d1) sqrt(T),
    theta = -dV/dT = -D F phi(d1) sigma / (2 sqrt(T)), dV/dD = V / D.
Cox, Ross and Rubinstein (1979) on a forward (zero drift under the T-forward measure):
    u = exp(sigma sqrt(T/n)), d = 1/u, p = (1 - d) / (u - d), V = D E[payoff(F u^j d^(n-j))].
The oracle certifies mathematical identities only. It makes no claim that Black-76 fits any market.
"""
from decimal import Decimal, localcontext
import math

import numpy as np

KINDS = ("call", "put")
SQRT2 = math.sqrt(2.0)
INV_SQRT_2PI = 1.0 / math.sqrt(2.0 * math.pi)
# Published constant, 110 significant digits; enough for 50-digit work with guard digits.
_PI = Decimal("3.1415926535897932384626433832795028841971693993751058209749445923078164062862089986280348253421170679821480865")


class OracleDomainError(ValueError):
    """Oracle refusal. The oracle never clamps or repairs an input outside its declared domain."""


def _check(f, k, d, t, vol, kind):
    for name, x in (("forward", f), ("strike", k), ("discount", d), ("years", t), ("vol", vol)):
        if isinstance(x, bool) or not isinstance(x, (int, float, Decimal)) or not math.isfinite(x):
            raise OracleDomainError(name)
    if not (f > 0 and k > 0 and d > 0 and t >= 0 and vol >= 0):
        raise OracleDomainError("domain")
    if kind not in KINDS:
        raise OracleDomainError("kind")


def norm_cdf(x):
    # erfc form keeps relative accuracy in the lower tail; 1 + erf would cancel there.
    return 0.5 * math.erfc(-x / SQRT2)


def norm_pdf(x):
    return INV_SQRT_2PI * math.exp(-0.5 * x * x)


def intrinsic(f, k, d, kind):
    return d * max(f - k, 0.0) if kind == "call" else d * max(k - f, 0.0)


def upper_bound(f, k, d, kind):
    """No-arbitrage price ceiling: a call is worth at most D F, a put at most D K."""
    return d * f if kind == "call" else d * k


def _d1(f, k, t, vol):
    s = vol * math.sqrt(t)
    return math.log(f / k) / s + 0.5 * s, s


def black76_price(f, k, d, t, vol, kind):
    _check(f, k, d, t, vol, kind)
    f, k, d, t, vol = (float(x) for x in (f, k, d, t, vol))
    if vol * math.sqrt(t) == 0:  # also when the product underflows binary64
        return intrinsic(f, k, d, kind)
    d1, s = _d1(f, k, t, vol)
    d2 = d1 - s
    if kind == "call":
        return d * (f * norm_cdf(d1) - k * norm_cdf(d2))
    return d * (k * norm_cdf(-d2) - f * norm_cdf(-d1))


def black76_greeks(f, k, d, t, vol, kind):
    """Closed-form forward greeks; None at T = 0 or vol = 0 where the payoff kink has no derivative."""
    _check(f, k, d, t, vol, kind)
    f, k, d, t, vol = (float(x) for x in (f, k, d, t, vol))
    if vol * math.sqrt(t) == 0:
        return None
    d1, s = _d1(f, k, t, vol)
    pdf = norm_pdf(d1)
    return {"deltaForward": d * norm_cdf(d1) if kind == "call" else -d * norm_cdf(-d1),
            "gammaForward": d * pdf / (f * s),
            "vegaPerUnitVol": d * f * pdf * math.sqrt(t),
            "thetaPerYearFixedForwardDiscount": -d * f * pdf * vol / (2.0 * math.sqrt(t)),
            "discountFactorSensitivity": black76_price(f, k, d, t, vol, kind) / d}


# ---- 50+ digit Decimal reference -------------------------------------------------------------------------------

def _erfc_cf(z, depth):
    """Laplace continued fraction erfc(z) = exp(-z^2)/sqrt(pi) / (z + (1/2)/(z + 1/(z + (3/2)/(z + ...)))), z > 0."""
    tail = z
    for n in range(depth, 0, -1):
        tail = z + Decimal(n) / 2 / tail
    return (-(z * z)).exp() / _PI.sqrt() / tail


def _erfc_decimal(z, digits):
    """erfc(z) for real Decimal z.

    |z| < 4: Maclaurin series of erf with z^2/ln(10) guard digits for its alternating cancellation.
    z >= 4: the continued fraction, evaluated backwards at doubling depth until two depths agree to `digits`
    (it keeps relative accuracy where erfc is far below 10^-digits). z <= -4: erfc(z) = 2 - erfc(-z).
    """
    if abs(z) >= 4:
        with localcontext() as ctx:
            ctx.prec = digits + 20
            a = abs(+z)
            depth, previous = 64, None
            while True:
                value = _erfc_cf(a, depth)
                if previous is not None and abs(value - previous) <= abs(value) * Decimal(10) ** (-(digits + 5)):
                    break
                previous, depth = value, depth * 2
            return value if z > 0 else 2 - value
    guard = int(float(z) ** 2 / math.log(10)) + 20
    with localcontext() as ctx:
        ctx.prec = digits + guard
        z = +z
        term, total, n = z, z, 0
        z2 = z * z
        eps = Decimal(10) ** (-(digits + guard))
        while True:
            n += 1
            term = -term * z2 / n
            add = term / (2 * n + 1)
            total += add
            if abs(add) < eps:
                break
        erf = 2 * total / _PI.sqrt()
        return 1 - erf


def norm_cdf_decimal(x, digits=50):
    x = Decimal(x)
    with localcontext() as ctx:
        ctx.prec = digits + 10
        return _erfc_decimal(-x / Decimal(2).sqrt(), digits) / 2


def black76_price_decimal(f, k, d, t, vol, kind, digits=50):
    """Black-76 price evaluated in Decimal; binary64 inputs are converted exactly, Decimal inputs are used as given."""
    _check(f, k, d, t, vol, kind)
    f, k, d, t, vol = (Decimal(x) for x in (f, k, d, t, vol))
    with localcontext() as ctx:
        ctx.prec = digits + 20
        if t == 0 or vol == 0:
            return d * max(f - k if kind == "call" else k - f, Decimal(0))
        s = vol * t.sqrt()
        d1 = (f / k).ln() / s + s / 2
        d2 = d1 - s
        if kind == "call":
            return d * (f * norm_cdf_decimal(d1, digits) - k * norm_cdf_decimal(d2, digits))
        return d * (k * norm_cdf_decimal(-d2, digits) - f * norm_cdf_decimal(-d1, digits))


# ---- CRR binomial ------------------------------------------------------------------------------------------------

def crr_price(f, k, d, t, vol, kind, steps):
    """European CRR price on a forward. Terminal probabilities from log-binomial weights (no backward induction)."""
    _check(f, k, d, t, vol, kind)
    if not isinstance(steps, int) or isinstance(steps, bool) or steps < 1:
        raise OracleDomainError("steps")
    f, k, d, t, vol = (float(x) for x in (f, k, d, t, vol))
    if t == 0 or vol == 0:
        return intrinsic(f, k, d, kind)
    u = math.exp(vol * math.sqrt(t / steps))
    if u == 1.0:
        raise OracleDomainError("vol too small for a binary64 tree")
    dn = 1.0 / u
    p = (1.0 - dn) / (u - dn)
    j = np.arange(steps + 1, dtype=float)
    log_w = (np.array([math.lgamma(steps + 1) - math.lgamma(i + 1) - math.lgamma(steps - i + 1) for i in range(steps + 1)])
             + j * math.log(p) + (steps - j) * math.log1p(-p))
    terminal = f * np.exp((2.0 * j - steps) * math.log(u))
    payoff = np.maximum(terminal - k, 0.0) if kind == "call" else np.maximum(k - terminal, 0.0)
    return float(d * np.sum(np.exp(log_w) * payoff))


# ---- Implied volatility ------------------------------------------------------------------------------------------

def implied_vol(price, f, k, d, t, kind, max_vol=5.0, price_tol=1e-12, vol_tol=1e-12, max_iter=200):
    """Bisection on [0, max_vol]. Returns (status, vol). Statuses are oracle-local and refuse, never clamp.

    ``zero_volatility_boundary`` means that the binary64 price equals its lower bound. In the money, small positive
    volatilities round to that same price, so 0.0 is then one consistent volatility and not an identified one.
    """
    _check(f, k, d, t, 0.0, kind)
    if isinstance(price, bool) or not isinstance(price, (int, float)) or not math.isfinite(price):
        return "invalid_price", None
    low_bound, high_bound = intrinsic(f, k, d, kind), upper_bound(f, k, d, kind)
    if price < low_bound or price > high_bound:
        return "outside_no_arbitrage_bounds", None
    if t == 0:
        return "expired_no_volatility", None
    if price == low_bound:
        return "zero_volatility_boundary", 0.0
    if black76_price(f, k, d, t, max_vol, kind) < price:
        return "outside_volatility_bracket", None
    lo, hi = 0.0, max_vol
    for _ in range(max_iter):
        mid = 0.5 * (lo + hi)
        value = black76_price(f, k, d, t, mid, kind)
        if abs(value - price) <= price_tol and hi - lo <= vol_tol:
            return "converged", mid
        if value < price:
            lo = mid
        else:
            hi = mid
    return "iteration_limit", 0.5 * (lo + hi)


# ---- Comparator --------------------------------------------------------------------------------------------------

def compare(producer, oracle, rel_tol, abs_tol):
    """Field-wise mismatches between two flat {name: number-or-None} maps. Empty list means agreement.

    A missing key, a None on one side only, a non-finite value or a difference beyond
    max(rel_tol * |oracle|, abs_tol) is a mismatch. The comparator never treats NaN as equal.
    """
    issues = []
    for key in sorted(set(producer) | set(oracle)):
        if key not in producer or key not in oracle:
            issues.append((key, "missing", producer.get(key), oracle.get(key)))
            continue
        a, b = producer[key], oracle[key]
        if a is None or b is None:
            if not (a is None and b is None):
                issues.append((key, "none_mismatch", a, b))
            continue
        if not (isinstance(a, (int, float)) and math.isfinite(a) and math.isfinite(b)):
            issues.append((key, "non_finite", a, b))
            continue
        if abs(a - b) > max(rel_tol * abs(b), abs_tol):
            issues.append((key, "difference", a, b))
    return issues
