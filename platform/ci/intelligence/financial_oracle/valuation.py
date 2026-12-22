"""Independent valuation, runway and working-capital oracle: ``gefi.financial-oracle.valuation.v1``.

Standard library only; builds on ``money.v1`` for amounts and rounding. Every result is an exact
``Fraction`` (or an interval of exact rationals for irrational IRRs) with an explicit status; an
undefined quantity is a tagged status, never 0, -1, NaN or infinity.

Conventions (all explicit inputs, no defaults):

* Cash flows are integer minor units at the end of equally spaced periods 0..n; flow 0 is at the
  valuation date and is not discounted. Rates are exact ratios per period (use ``money.rate``).
* A discount rate must be greater than -1. A zero rate is valid and discounts nothing.
* IRR: every distinct real rate r > -1 with NPV(r) = 0. The polynomial in x = 1/(1+r) is reduced
  to its square-free part and its positive roots are isolated with Descartes' rule of signs on
  Mobius-transformed intervals (Vincent-Collins-Akritas), then refined by exact bisection.
  This is a different algorithm from the Sturm-sequence kernel it is compared with.
* WACC = E/(D+E)*re + D/(D+E)*rd*(1-t), market values, tax rate in [0, 1].
* Gordon terminal value at N = FCF_N*(1+g)/(r-g); refused unless g < r.
* Static runway = cash / (payments - receipts) months, when the burn is positive.
* Working capital uses average balances: days = (open+close)/2 * periodDays / flow.
"""

from __future__ import annotations

from fractions import Fraction

from .money import OracleError

CONTRACT = "gefi.financial-oracle.valuation.v1"
MAX_PERIODS = 400


def _exact(value: object, field: str) -> Fraction:
    if type(value) is int:
        return Fraction(value)
    if type(value) is Fraction:
        return value
    raise OracleError("NOT_EXACT", field)


def _flows(flows: object) -> list[int]:
    if not isinstance(flows, list) or not 1 <= len(flows) <= MAX_PERIODS:
        raise OracleError("FLOWS", "flows")
    for c in flows:
        if type(c) is not int:
            raise OracleError("NOT_INTEGER", "flows")
    return flows  # type: ignore[return-value]


def _rate(rate: object, field: str = "rate") -> Fraction:
    r = _exact(rate, field)
    if r <= -1:
        raise OracleError("RATE_DOMAIN", field)
    return r


def npv(flows: list[int], rate: Fraction | int) -> Fraction:
    """Backward recursion v_k = c_k + v_{k+1}/(1+r); no power of (1+r) is formed."""
    flows, r = _flows(flows), _rate(rate)
    value = Fraction(0)
    for c in reversed(flows):
        value = c + value / (1 + r)
    return value


def discount_factor(rate: Fraction | int, periods: int) -> Fraction:
    if type(periods) is not int or periods < 0:
        raise OracleError("PERIODS", "periods")
    return 1 / (1 + _rate(rate)) ** periods


# ---- IRR: polynomial helpers on lists of Fractions, lowest degree first -------------------------


def _strip(p: list[Fraction]) -> list[Fraction]:
    p = list(p)
    while p and p[-1] == 0:
        p.pop()
    return p


def _divmod(a: list[Fraction], b: list[Fraction]) -> tuple[list[Fraction], list[Fraction]]:
    a, b = _strip(a), _strip(b)
    if not b:
        raise ZeroDivisionError
    q = [Fraction(0)] * max(0, len(a) - len(b) + 1)
    while len(a) >= len(b) and a:
        k, s = a[-1] / b[-1], len(a) - len(b)
        q[s] = k
        a = _strip([a[i] - k * b[i - s] if i >= s else a[i] for i in range(len(a))])
    return q, a


def _gcd(a: list[Fraction], b: list[Fraction]) -> list[Fraction]:
    a, b = _strip(a), _strip(b)
    while b:
        a, b = b, _divmod(a, b)[1]
    return [c / a[-1] for c in a]  # monic


def _evaluate(p: list[Fraction], x: Fraction) -> Fraction:
    total = Fraction(0)
    for c in reversed(p):
        total = total * x + c
    return total


def _variations(p: list[Fraction]) -> int:
    signs = [c > 0 for c in p if c != 0]
    return sum(a != b for a, b in zip(signs, signs[1:]))


def _interval_variations(p: list[Fraction], lo: Fraction, hi: Fraction) -> int:
    """Descartes count for roots of p in (lo, hi): variations of (1+t)^n p((lo + hi t)/(1+t))."""
    n = len(p) - 1
    # q(t) = sum_i p_i (lo + hi t)^i (1+t)^(n-i), expanded exactly.
    q = [Fraction(0)] * (n + 1)
    for i, c in enumerate(p):
        if c == 0:
            continue
        term = [Fraction(1)]
        for _ in range(i):
            term = _mul(term, [lo, hi])
        for _ in range(n - i):
            term = _mul(term, [Fraction(1), Fraction(1)])
        for k, v in enumerate(term):
            q[k] += c * v
    return _variations(q)


def _mul(a: list[Fraction], b: list[Fraction]) -> list[Fraction]:
    out = [Fraction(0)] * (len(a) + len(b) - 1)
    for i, x in enumerate(a):
        for j, y in enumerate(b):
            out[i + j] += x * y
    return out


def irr(flows: list[int], tolerance: Fraction = Fraction(1, 10**12)) -> dict:
    """All distinct real IRRs r > -1, each exact or bracketed within ``tolerance`` in rate."""
    flows = _flows(flows)
    tolerance = _exact(tolerance, "tolerance")
    if tolerance <= 0:
        raise OracleError("TOLERANCE", "tolerance")
    p = _strip([Fraction(c) for c in flows])
    if not p:
        return {"status": "undefined", "reason": "npv_identically_zero", "roots": []}
    while p[0] == 0:  # x = 0 is r = +infinity, not a finite rate
        p = p[1:]
    if len(p) == 1:
        return {"status": "none", "reason": "no_sign_change", "roots": []}
    derivative = [i * p[i] for i in range(1, len(p))]
    square_free = _divmod(p, _gcd(p, derivative))[0]
    bound = 1 + max(abs(c / square_free[-1]) for c in square_free[:-1])  # Cauchy: every root < bound
    found: list[tuple[Fraction, Fraction]] = []
    stack = [(Fraction(0), bound)]
    steps = 0
    while stack:
        lo, hi = stack.pop()
        steps += 1
        if steps > 100_000:
            raise OracleError("IRR_ISOLATION_LIMIT", "flows")
        count = _interval_variations(square_free, lo, hi)
        if count == 0:
            continue
        if count == 1:
            found.append((lo, hi))
            continue
        mid = (lo + hi) / 2
        if _evaluate(square_free, mid) == 0:
            found.append((mid, mid))
        stack.extend([(lo, mid), (mid, hi)])
    roots = []
    for lo, hi in found:
        roots.append(_refine(square_free, lo, hi, tolerance))
    roots.sort(key=lambda row: row["lower"])
    return {"status": "unique" if len(roots) == 1 else "multiple" if roots else "none",
            "reason": None if roots else "no_real_rate_above_minus_one", "roots": roots}


def _inner(p: list[Fraction], lo: Fraction, hi: Fraction, from_low: bool) -> Fraction:
    step = hi - lo
    for _ in range(4096):
        step /= 2
        point = lo + step if from_low else hi - step
        inside = (point, hi) if from_low else (lo, point)
        if _evaluate(p, point) != 0 and _interval_variations(p, *inside) == 1:
            return point
    raise OracleError("IRR_ISOLATION", "flows")  # pragma: no cover - unreachable for a simple interior root


def _refine(p: list[Fraction], lo: Fraction, hi: Fraction, tolerance: Fraction) -> dict:
    """Bisect an isolating x-interval until the rate interval is narrower than ``tolerance``."""
    if lo == hi:
        r = 1 / lo - 1
        return {"exact": True, "lower": r, "upper": r}
    # An isolating interval is open, so an endpoint may itself be a neighbouring root (a bisection
    # midpoint that hit a root exactly). Replace such an endpoint by a point ever closer to it until
    # that point is not a root and the interval still holds the one root; the root is strictly
    # inside, so a close enough point always qualifies.
    if _evaluate(p, lo) == 0:
        lo = _inner(p, lo, hi, from_low=True)
    if _evaluate(p, hi) == 0:
        hi = _inner(p, lo, hi, from_low=False)
    f_lo = _evaluate(p, lo)
    while True:
        rate_width = (1 / lo - 1) - (1 / hi - 1) if lo > 0 else None
        if rate_width is not None and rate_width <= tolerance:
            # A rational root with a small denominator is reported exactly when it checks to zero.
            for bound in (10**3, 10**6, 10**9):
                candidate = ((lo + hi) / 2).limit_denominator(bound)
                if lo <= candidate <= hi and _evaluate(p, candidate) == 0:
                    r = 1 / candidate - 1
                    return {"exact": True, "lower": r, "upper": r}
            return {"exact": False, "lower": 1 / hi - 1, "upper": 1 / lo - 1}
        mid = (lo + hi) / 2 if lo > 0 else hi / 2
        f_mid = _evaluate(p, mid)
        if f_mid == 0:
            r = 1 / mid - 1
            return {"exact": True, "lower": r, "upper": r}
        if (f_mid > 0) == (f_lo > 0):
            lo, f_lo = mid, f_mid
        else:
            hi = mid


# ---- corporate valuation ------------------------------------------------------------------------


def wacc(equity_value: int, debt_value: int, cost_of_equity: Fraction, cost_of_debt: Fraction, tax_rate: Fraction) -> Fraction:
    e, d = _exact(equity_value, "equityValue"), _exact(debt_value, "debtValue")
    re_, rd, t = _exact(cost_of_equity, "costOfEquity"), _exact(cost_of_debt, "costOfDebt"), _exact(tax_rate, "taxRate")
    if e < 0 or d < 0:
        raise OracleError("NEGATIVE_DOMAIN", "capitalValue")
    if e + d == 0:
        raise OracleError("ZERO_CAPITAL", "capitalValue")
    if not 0 <= t <= 1:
        raise OracleError("TAX_DOMAIN", "taxRate")
    return e / (e + d) * re_ + d / (e + d) * rd * (1 - t)


def gordon_terminal_value(final_flow: int, rate: Fraction, growth: Fraction) -> Fraction:
    r, g = _rate(rate), _exact(growth, "growth")
    if g <= -1:
        raise OracleError("GROWTH_DOMAIN", "growth")
    if g >= r:
        raise OracleError("GROWTH_NOT_BELOW_DISCOUNT", "growth")
    return _exact(final_flow, "finalFlow") * (1 + g) / (r - g)


def dcf(free_cash_flows: list[int], rate: Fraction, growth: Fraction | None, net_debt: int) -> dict:
    """Enterprise value of FCF at periods 1..N plus an optional Gordon value at N; equity = EV - net debt."""
    flows = _flows(free_cash_flows)
    r = _rate(rate)
    explicit = npv([0, *flows], r)
    terminal = Fraction(0) if growth is None else gordon_terminal_value(flows[-1], r, growth) * discount_factor(r, len(flows))
    enterprise = explicit + terminal
    return {"explicit": explicit, "terminalPresentValue": terminal, "enterpriseValue": enterprise,
            "equityValue": enterprise - _exact(net_debt, "netDebt"),
            "terminalShare": None if enterprise == 0 else terminal / enterprise}


# ---- runway -------------------------------------------------------------------------------------


def static_runway(cash: int, monthly_receipts: int, monthly_payments: int) -> dict:
    cash, receipts, payments = (_exact(v, f) for v, f in ((cash, "cash"), (monthly_receipts, "receipts"), (monthly_payments, "payments")))
    if receipts < 0 or payments < 0:
        raise OracleError("NEGATIVE_DOMAIN", "recurring")
    burn = payments - receipts
    if cash < 0:
        return {"status": "exhausted", "months": None, "shortfall": -cash, "burn": burn}
    if burn <= 0:
        return {"status": "unbounded", "months": None, "burn": burn}
    return {"status": "finite", "months": cash / burn, "burn": burn}


def zero_cash_month(cash: int, monthly_receipts: int, monthly_payments: int, horizon: int) -> dict:
    """First month-end k (1-based) with cash <= 0 when receipts and payments post together at month end.

    ``k = 0`` means the opening balance is already <= 0. Only the constant, undelayed, event-free case.
    """
    runway = static_runway(cash, monthly_receipts, monthly_payments)
    if type(horizon) is not int or horizon < 1:
        raise OracleError("HORIZON", "horizon")
    if cash <= 0:
        return {"status": "observed", "month": 0}
    if runway["status"] != "finite":
        return {"status": "not_reached", "month": None}
    k = -(-cash // runway["burn"])  # ceil(cash / burn): first k with cash - k*burn <= 0
    return {"status": "observed", "month": int(k)} if k <= horizon else {"status": "not_reached", "month": None}


# ---- working capital ----------------------------------------------------------------------------


def days_ratio(opening: int | None, closing: int | None, flow: int | None, period_days: int) -> dict:
    if type(period_days) is not int or not 1 <= period_days <= 366:
        raise OracleError("PERIOD_DAYS", "periodDays")
    if opening is None or closing is None or flow is None:
        return {"status": "unavailable", "days": None}
    values = [_exact(v, "balance") for v in (opening, closing, flow)]
    if min(values) < 0:
        raise OracleError("NEGATIVE_DOMAIN", "balance")
    if values[2] == 0:
        return {"status": "undefined", "days": None}
    return {"status": "finite", "days": (values[0] + values[1]) / 2 * period_days / values[2]}


def working_capital_period(opening: dict, flows: dict, period_days: int) -> dict:
    """Roll balances forward, compute DSO/DIO/DPO/CCC and prove the cash reconciliation is exact."""
    o = {k: _exact(opening[k], k) for k in ("receivables", "inventory", "payables")}
    f = {k: _exact(flows[k], k) for k in ("creditSales", "collections", "writeoffs", "purchases", "costOfSales",
                                           "writedowns", "creditPurchases", "supplierPayments")}
    if min([*o.values(), *f.values()]) < 0:
        raise OracleError("NEGATIVE_DOMAIN", "workingCapital")
    if f["creditPurchases"] > f["purchases"]:
        raise OracleError("CREDIT_PURCHASES_EXCEED_TOTAL", "creditPurchases")
    close = {"receivables": o["receivables"] + f["creditSales"] - f["collections"] - f["writeoffs"],
             "inventory": o["inventory"] + f["purchases"] - f["costOfSales"] - f["writedowns"],
             "payables": o["payables"] + f["creditPurchases"] - f["supplierPayments"]}
    if min(close.values()) < 0:
        raise OracleError("NEGATIVE_CLOSING_BALANCE", "closing")
    dso = days_ratio(o["receivables"], close["receivables"], f["creditSales"], period_days)
    dio = days_ratio(o["inventory"], close["inventory"], f["costOfSales"], period_days)
    dpo = days_ratio(o["payables"], close["payables"], f["creditPurchases"], period_days)
    ccc = ({"status": "finite", "days": dso["days"] + dio["days"] - dpo["days"]}
           if all(x["status"] == "finite" for x in (dso, dio, dpo)) else {"status": "undefined", "days": None})
    wc_open = o["receivables"] + o["inventory"] - o["payables"]
    wc_close = close["receivables"] + close["inventory"] - close["payables"]
    cash = f["collections"] - f["supplierPayments"] - (f["purchases"] - f["creditPurchases"])
    income = f["creditSales"] - f["costOfSales"] - f["writeoffs"] - f["writedowns"]
    residual = cash - (income - (wc_close - wc_open))
    if residual != 0:  # pragma: no cover - an accounting identity; a nonzero value is an oracle bug
        raise OracleError("RECONCILIATION", "workingCapital")
    return {"closing": close, "dso": dso, "dio": dio, "dpo": dpo, "ccc": ccc, "change": wc_close - wc_open,
            "cash": cash, "income": income}
