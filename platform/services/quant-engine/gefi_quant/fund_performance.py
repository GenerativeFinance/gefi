"""GF-M40 explicit gross/net records; no inferred fee waterfall or benchmarks."""

from __future__ import annotations

from fractions import Fraction

from .cash import NumericalError, checked, day, format_money, integer
from .cap_table import _id
from .debt import _fields, _nonnegative
from .discounting import ratio
from .dated_returns import dated_irr


def fund_performance(config: dict) -> dict:
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "asOfDate",
            "maxMarkAgeDays",
            "stalePolicy",
            "markPolicy",
            "gross",
            "net",
        },
        "fundPerformance",
    )
    format_money("0", config["currency"], config["minorDigits"])
    asof = day(config["asOfDate"], "asOfDate")
    max_age = integer(config["maxMarkAgeDays"], 0, 3660, "maxMarkAgeDays")
    if (
        config["stalePolicy"] not in ("block", "allow_with_warning")
        or config["markPolicy"] != "carry_mark_to_asof_with_age"
    ):
        raise NumericalError("PERFORMANCE_POLICY", "policy")
    outputs = {}
    for name, basis in [
        ("gross", "portfolio_before_fund_fees_expenses_carry"),
        ("net", "investor_after_all_fees_expenses_carry"),
    ]:
        series = config[name]
        _fields(series, {"basis", "residualValueMinor", "markDate", "flows"}, name)
        if series["basis"] != basis:
            raise NumericalError("GROSS_NET_BASIS", name)
        nav = _nonnegative(series["residualValueMinor"], "residualValueMinor")
        mark = day(series["markDate"], "markDate")
        age = (asof - mark).days
        if age < 0:
            raise NumericalError("FUTURE_MARK", "markDate")
        if age > max_age and config["stalePolicy"] == "block":
            raise NumericalError("STALE_MARK", name)
        if not isinstance(series["flows"], list) or len(series["flows"]) > 1000:
            raise NumericalError("FLOW_LIMIT", name)
        cash, seen, paid, distributed = {}, set(), 0, 0
        for flow in series["flows"]:
            _fields(
                flow,
                {"id", "date", "contributionMinor", "distributionMinor", "currency"},
                "flow",
            )
            identity = _id(flow["id"])
            if identity in seen:
                raise NumericalError("DUPLICATE_FLOW", identity)
            seen.add(identity)
            when = day(flow["date"], "date")
            if when > asof:
                raise NumericalError("FUTURE_CASHFLOW", identity)
            if flow["currency"] != config["currency"]:
                raise NumericalError("FX_REQUIRED", identity)
            contribution = _nonnegative(flow["contributionMinor"], "contributionMinor")
            distribution = _nonnegative(flow["distributionMinor"], "distributionMinor")
            paid = checked(paid + contribution)
            distributed = checked(distributed + distribution)
            cash[when] = checked(cash.get(when, 0) + distribution - contribution)
        cash[asof] = checked(cash.get(asof, 0) + nav)
        ratios = {
            key: (
                {"status": "finite", **ratio(Fraction(value, paid))}
                if paid
                else {
                    "status": "undefined",
                    "reason": "zero_paid_in",
                    "numerator": None,
                    "denominator": None,
                }
            )
            for key, value in [
                ("dpi", distributed),
                ("rvpi", nav),
                ("tvpi", checked(distributed + nav)),
            ]
        }
        residual = (
            Fraction(distributed, paid)
            + Fraction(nav, paid)
            - Fraction(distributed + nav, paid)
            if paid
            else None
        )
        outputs[name] = {
            "basis": basis,
            "paidInMinor": str(paid),
            "distributedMinor": str(distributed),
            "residualValueMinor": str(nav),
            **ratios,
            "moic": ratios["tvpi"],
            "multipleConvention": "(cash_distributed_plus_residual)/all_paid_in",
            "tvpiIdentityResidual": ratio(residual) if residual is not None else None,
            "irr": dated_irr(cash),
            "markFreshness": {
                "markDate": mark.isoformat(),
                "ageDays": age,
                "status": "stale" if age > max_age else "fresh",
            },
            "cashDates": [
                {"date": d.isoformat(), "netAmountMinor": str(c)}
                for d, c in sorted(cash.items())
            ],
            "sourceFlowIds": sorted(seen),
        }
    gross_dates = {r["date"] for r in outputs["gross"]["cashDates"]}
    net_dates = {r["date"] for r in outputs["net"]["cashDates"]}
    return {
        "model": "GF-M40",
        "modelVersion": "fund-performance-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "asOfDate": asof.isoformat(),
        **outputs,
        "periodAlignment": {
            "status": (
                "same_dates"
                if gross_dates == net_dates
                else "different_gross_net_dates"
            ),
            "grossOnly": sorted(gross_dates - net_dates),
            "netOnly": sorted(net_dates - gross_dates),
        },
        "benchmark": {
            "status": "unavailable",
            "coverage": None,
            "reason": "no_authorized_benchmark_series",
        },
    }
