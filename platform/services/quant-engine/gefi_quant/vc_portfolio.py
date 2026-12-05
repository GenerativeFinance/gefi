"""GF-M33 pure whole-unit holdings/FX/cash reconciliation, no benchmark ledger."""

from __future__ import annotations

from fractions import Fraction
from .cash import NumericalError, checked, day, format_money, integer, round_even
from .debt import _fields, _nonnegative
from .cap_table import _id
from .discounting import ratio
from .sparse_dated_returns import sparse_dated_irrs


def performance(cash, paid, distributed, nav):
    metrics = {
        key: (
            {"status": "finite", **ratio(Fraction(value, paid))}
            if paid
            else {"status": "undefined", "reason": "zero_paid_in"}
        )
        for key, value in [
            ("dpi", distributed),
            ("rvpi", nav),
            ("tvpi", checked(distributed + nav)),
        ]
    }
    return {
        **metrics,
        "irr": sparse_dated_irrs(cash),
        "tvpiResidual": (
            ratio(
                Fraction(distributed, paid)
                + Fraction(nav, paid)
                - Fraction(distributed + nav, paid)
            )
            if paid
            else None
        ),
    }


def vc_portfolio(config):
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "startDate",
            "asOfDate",
            "openingCashMinor",
            "fundingEvents",
            "lpDistributions",
            "maxMarkAgeDays",
            "stalePolicy",
            "positions",
            "fxQuotes",
            "accountingPolicy",
        },
        "vcPortfolio",
    )
    format_money("0", config["currency"], config["minorDigits"])
    start = day(config["startDate"], "startDate")
    asof = day(config["asOfDate"], "asOfDate")
    if (
        asof < start
        or config["accountingPolicy"] != "whole_as_converted_units_no_fund_fees"
    ):
        raise NumericalError("PORTFOLIO_POLICY", "policy")
    age_limit = integer(config["maxMarkAgeDays"], 0, 3660, "maxMarkAgeDays")
    if config["stalePolicy"] not in ("block", "allow_with_warning"):
        raise NumericalError("STALE_POLICY", "stalePolicy")
    if not isinstance(config["fxQuotes"], list) or len(config["fxQuotes"]) > 2000:
        raise NumericalError("FX_LIMIT", "fxQuotes")
    quotes = {}
    quote_ids = set()
    for q in config["fxQuotes"]:
        _fields(
            q,
            {
                "id",
                "currency",
                "date",
                "baseMinorPerForeignMinorNumerator",
                "baseMinorPerForeignMinorDenominator",
            },
            "fxQuote",
        )
        _id(q["id"])
        format_money("0", q["currency"], 0)
        when = day(q["date"], "date")
        if q["id"] in quote_ids:
            raise NumericalError("DUPLICATE_FX_ID", "fxQuotes")
        quote_ids.add(q["id"])
        n = _nonnegative(q["baseMinorPerForeignMinorNumerator"], "numerator")
        d = _nonnegative(q["baseMinorPerForeignMinorDenominator"], "denominator")
        if not n or not d or (q["currency"], when) in quotes:
            raise NumericalError("FX_QUOTE_DOMAIN", "fxQuotes")
        quotes[q["currency"], when] = (n, d, q["id"])
    used = set()

    def convert(value, currency, when):
        if currency == config["currency"]:
            return value
        if (currency, when) not in quotes:
            raise NumericalError("DATED_FX_REQUIRED", "fxQuotes")
        n, d, identity = quotes[currency, when]
        used.add(identity)
        return checked(round_even(value * n, d), "convertedMinor")

    opening = _nonnegative(config["openingCashMinor"], "openingCashMinor")
    cash = opening
    lp_paid = opening
    lp_dist = 0
    fund_returns = {start: -opening}
    daily = {}
    for key, sign in [("fundingEvents", 1), ("lpDistributions", -1)]:
        events = config[key]
        if not isinstance(events, list) or len(events) > 1000:
            raise NumericalError("FLOW_LIMIT", key)
        ids = set()
        for e in events:
            _fields(e, {"id", "date", "amountMinor"}, key)
            identity = _id(e["id"])
            when = day(e["date"], "date")
            value = _nonnegative(e["amountMinor"], "amountMinor")
            if identity in ids or not start <= when <= asof:
                raise NumericalError("FUND_FLOW_ID_OR_DATE", identity)
            ids.add(identity)
            cash = checked(cash + sign * value)
            fund_returns[when] = checked(fund_returns.get(when, 0) - sign * value)
            daily[when] = checked(daily.get(when, 0) + sign * value)
            if sign == 1:
                lp_paid = checked(lp_paid + value)
            else:
                lp_dist = checked(lp_dist + value)
    if not isinstance(config["positions"], list) or len(config["positions"]) > 500:
        raise NumericalError("POSITION_LIMIT", "positions")
    positions = []
    seen = set()
    nav = 0
    stale_nav = 0
    sector = {}
    vintages = {}
    invested = 0
    received = 0
    for p in config["positions"]:
        _fields(
            p,
            {"id", "currency", "minorDigits", "sector", "vintage", "events", "mark"},
            "position",
        )
        identity = _id(p["id"])
        sector_id = _id(p["sector"])
        integer(p["vintage"], 1900, 9999, "vintage")
        format_money("0", p["currency"], p["minorDigits"])
        if identity in seen:
            raise NumericalError("DUPLICATE_POSITION", identity)
        seen.add(identity)
        shares = 0
        paid = 0
        distributed = 0
        previous = start
        flows = {}
        trace = []
        event_ids = set()
        if not isinstance(p["events"], list) or len(p["events"]) > 1000:
            raise NumericalError("EVENT_LIMIT", identity)
        for e in p["events"]:
            _fields(e, {"id", "date", "kind", "shares", "amountMinor"}, "positionEvent")
            eid = _id(e["id"])
            when = day(e["date"], "date")
            units = _nonnegative(e["shares"], "shares")
            foreign = _nonnegative(e["amountMinor"], "amountMinor")
            if eid in event_ids or not previous <= when <= asof:
                raise NumericalError("POSITION_EVENT_ORDER", eid)
            previous = when
            event_ids.add(eid)
            value = convert(foreign, p["currency"], when)
            if e["kind"] == "invest":
                if not units:
                    raise NumericalError("POSITIVE_UNITS_REQUIRED", eid)
                shares = checked(shares + units)
                paid = checked(paid + value)
                cash = checked(cash - value)
                flows[when] = checked(flows.get(when, 0) - value)
                daily[when] = checked(daily.get(when, 0) - value)
            elif e["kind"] in ("sell", "write_off"):
                if (
                    not units
                    or units > shares
                    or (e["kind"] == "write_off" and foreign)
                ):
                    raise NumericalError("EXIT_UNITS_OR_WRITEOFF", eid)
                shares -= units
                distributed = checked(distributed + value)
                cash = checked(cash + value)
                flows[when] = checked(flows.get(when, 0) + value)
                daily[when] = checked(daily.get(when, 0) + value)
            elif e["kind"] == "dividend" and not units:
                distributed = checked(distributed + value)
                cash = checked(cash + value)
                flows[when] = checked(flows.get(when, 0) + value)
                daily[when] = checked(daily.get(when, 0) + value)
            else:
                raise NumericalError("UNSUPPORTED_SECURITY_EVENT", eid)
            trace.append(
                {
                    "eventId": eid,
                    "date": when.isoformat(),
                    "closingUnits": str(shares),
                    "baseAmountMinor": str(value),
                }
            )
        mark = p["mark"]
        _fields(mark, {"id", "date", "valueMinor", "companyFullyDilutedUnits"}, "mark")
        _id(mark["id"])
        marked = day(mark["date"], "date")
        value = convert(
            _nonnegative(mark["valueMinor"], "valueMinor"), p["currency"], marked
        )
        denom = _nonnegative(
            mark["companyFullyDilutedUnits"], "companyFullyDilutedUnits"
        )
        if not previous <= marked <= asof or (not shares and value) or shares > denom:
            raise NumericalError("MARK_UNITS_OR_DATE", identity)
        # A position with no units left (fully exited or written off) carries a zero mark that cannot
        # go stale; only held units need a current mark.
        stale = bool(shares) and (asof - marked).days > age_limit
        if stale and config["stalePolicy"] == "block":
            raise NumericalError("STALE_MARK", identity)
        nav = checked(nav + value)
        stale_nav = checked(stale_nav + (value if stale else 0))
        sector[sector_id] = checked(sector.get(sector_id, 0) + value)
        vintages[str(p["vintage"])] = checked(
            vintages.get(str(p["vintage"]), 0) + value
        )
        invested = checked(invested + paid)
        received = checked(received + distributed)
        flows[asof] = checked(flows.get(asof, 0) + value)
        positions.append(
            {
                "id": identity,
                "sector": sector_id,
                "vintage": p["vintage"],
                "units": str(shares),
                "ownership": ratio(Fraction(shares, denom)) if denom else None,
                "markId": mark["id"],
                "markAgeDays": (asof - marked).days,
                "stale": stale,
                "navMinor": str(value),
                "paidInMinor": str(paid),
                "distributedMinor": str(distributed),
                "metrics": performance(flows, paid, distributed, value),
                "trace": trace,
            }
        )
    fund_nav = checked(nav + cash)
    if fund_nav < 0:
        raise NumericalError("NEGATIVE_FUND_NET_ASSETS", "fundNav")
    fund_returns[asof] = checked(fund_returns.get(asof, 0) + fund_nav)
    balance = opening
    points = [{"date": start.isoformat(), "kind": "opening", "cashMinor": str(opening)}]
    for when, net in sorted(daily.items()):
        balance = checked(balance + net)
        points.append(
            {"date": when.isoformat(), "kind": "posting", "cashMinor": str(balance)}
        )
    return {
        "model": "GF-M33",
        "modelVersion": "vc-portfolio-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "positions": positions,
        "holdingNavMinor": str(nav),
        "fundCashMinor": str(cash),
        "fundNavMinor": str(fund_nav),
        "fundMetrics": performance(fund_returns, lp_paid, lp_dist, fund_nav),
        "cashPoints": points,
        "fundingStatus": (
            "unfunded" if any(int(p["cashMinor"]) < 0 for p in points) else "funded"
        ),
        "cashResidualMinor": str(
            opening + lp_paid - opening - lp_dist + received - invested - cash
        ),
        "navResidualMinor": str(
            fund_nav - cash - sum(int(p["navMinor"]) for p in positions)
        ),
        "staleHoldingNavShare": ratio(Fraction(stale_nav, nav)) if nav else None,
        "sectorNavMinor": {k: str(v) for k, v in sorted(sector.items())},
        "fxQuoteIdsUsed": sorted(used),
        "vintageNavMinor": {k: str(v) for k, v in sorted(vintages.items())},
        "metricBasis": "gross_no_fund_fees_net_metrics_unavailable",
        "benchmark": {"status": "unavailable", "reason": "no_approved_cohort"},
    }
