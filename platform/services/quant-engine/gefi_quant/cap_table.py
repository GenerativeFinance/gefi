"""GF-M34 immutable-input, whole-share common/option simulation ledger."""

from __future__ import annotations

from copy import deepcopy
from fractions import Fraction
import json
import re

from .cash import NumericalError, checked, day, format_money, integer
from .debt import _fields, _nonnegative
from .discounting import ratio


def _id(value):
    if not isinstance(value, str) or not re.fullmatch(
        r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}", value
    ):
        raise NumericalError("LEDGER_ID", "id")
    return value


def _whole(value: Fraction) -> int:
    if value.denominator != 1:
        raise NumericalError("FRACTIONAL_SHARE_OR_STRIKE_UNSUPPORTED", "event")
    return checked(value.numerator)


def cap_table(config: dict) -> dict:
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "openingDate",
            "asOfDate",
            "securityPolicy",
            "positions",
            "awards",
            "unallocatedPoolShares",
            "unresolvedInstruments",
            "events",
        },
        "capTable",
    )
    format_money("0", config["currency"], config["minorDigits"])
    if config["securityPolicy"] != "single_common_class_whole_shares_no_treasury":
        raise NumericalError("UNSUPPORTED_SECURITY_RIGHTS", "securityPolicy")
    opening, end = day(config["openingDate"], "openingDate"), day(
        config["asOfDate"], "asOfDate"
    )
    if end < opening:
        raise NumericalError("DATE_ORDER", "asOfDate")
    for key, limit in [
        ("positions", 1000),
        ("awards", 1000),
        ("events", 1000),
        ("unresolvedInstruments", 1000),
    ]:
        if not isinstance(config[key], list) or len(config[key]) > limit:
            raise NumericalError("LEDGER_LIMIT", key)
    positions, awards, unresolved = {}, {}, set()
    for row in config["positions"]:
        _fields(row, {"holder", "shares"}, "position")
        holder = _id(row["holder"])
        if holder in positions:
            raise NumericalError("DUPLICATE_HOLDER", holder)
        positions[holder] = _nonnegative(row["shares"], "shares")
    pool = _nonnegative(config["unallocatedPoolShares"], "unallocatedPoolShares")

    def award_input(row):
        _fields(
            row,
            {"id", "holder", "shares", "vestedShares", "exercisePriceMinorPerShare"},
            "award",
        )
        identity = _id(row["id"])
        if identity in awards:
            raise NumericalError("DUPLICATE_AWARD", identity)
        parsed = {
            "id": identity,
            "holder": _id(row["holder"]),
            "shares": _nonnegative(row["shares"], "shares"),
            "vestedShares": _nonnegative(row["vestedShares"], "vestedShares"),
            "exercisePriceMinorPerShare": _nonnegative(
                row["exercisePriceMinorPerShare"], "exercisePriceMinorPerShare"
            ),
        }
        if parsed["vestedShares"] > parsed["shares"]:
            raise NumericalError("VESTING_EXCEEDS_AWARD", identity)
        return parsed

    for row in config["awards"]:
        parsed = award_input(row)
        awards[parsed["id"]] = parsed
    for row in config["unresolvedInstruments"]:
        _fields(row, {"id", "kind"}, "unresolvedInstrument")
        identity = _id(row["id"])
        _id(row["kind"])
        if identity in unresolved:
            raise NumericalError("DUPLICATE_INSTRUMENT", identity)
        unresolved.add(identity)

    def totals():
        outstanding = checked(sum(positions.values()), "outstandingShares")
        diluted = checked(
            outstanding + pool + sum(a["shares"] for a in awards.values()),
            "knownFullyDilutedShares",
        )
        return outstanding, diluted

    initial_outstanding, initial_fd = totals()
    seen, trace, previous, cash = {}, [], opening, 0
    for event in config["events"]:
        _fields(event, {"id", "date", "type", "payload"}, "event")
        identity = _id(event["id"])
        encoded = json.dumps(
            event, sort_keys=True, separators=(",", ":"), allow_nan=False
        )
        if identity in seen:
            if seen[identity] != encoded:
                raise NumericalError("EVENT_ID_CONFLICT", identity)
            trace.append({"id": identity, "status": "duplicate_ignored"})
            continue
        when = day(event["date"], "date")
        if not previous <= when <= end:
            raise NumericalError("EVENT_DATE_ORDER", identity)
        previous = when
        before, fd_before = totals()
        expected_out, expected_fd = before, fd_before
        p, kind, detail = event["payload"], event["type"], {}
        if kind == "transfer":
            _fields(p, {"from", "to", "shares"}, "transfer")
            sender, recipient = _id(p["from"]), _id(p["to"])
            n = _nonnegative(p["shares"], "shares")
            if n > positions.get(sender, 0):
                raise NumericalError("INSUFFICIENT_SHARES", sender)
            positions[sender] = positions.get(sender, 0) - n
            positions[recipient] = checked(positions.get(recipient, 0) + n)
        elif kind == "grant":
            parsed = award_input(p)
            n = parsed["shares"]
            if n > pool:
                raise NumericalError("POOL_EXHAUSTED", "shares")
            pool -= n
            awards[parsed["id"]] = parsed
        elif kind in ("vest", "exercise", "cancel"):
            keys = {"awardId", "shares"} | (
                {"vestedShares", "returnToPool"} if kind == "cancel" else set()
            )
            _fields(p, keys, kind)
            aid = _id(p["awardId"])
            if aid not in awards:
                raise NumericalError("UNKNOWN_AWARD", aid)
            a = awards[aid]
            n = _nonnegative(p["shares"], "shares")
            if kind == "vest":
                if n > a["shares"] - a["vestedShares"]:
                    raise NumericalError("VESTING_EXCEEDS_AWARD", aid)
                a["vestedShares"] += n
            elif kind == "exercise":
                if n > a["vestedShares"]:
                    raise NumericalError("UNVESTED_EXERCISE", aid)
                a["shares"] -= n
                a["vestedShares"] -= n
                positions[a["holder"]] = checked(positions.get(a["holder"], 0) + n)
                proceeds = checked(n * a["exercisePriceMinorPerShare"])
                cash = checked(cash + proceeds)
                expected_out += n
                detail["exerciseCashMinor"] = str(proceeds)
            else:
                vested = _nonnegative(p["vestedShares"], "vestedShares")
                if (
                    type(p["returnToPool"]) is not bool
                    or n > a["shares"]
                    or vested > min(n, a["vestedShares"])
                    or n - vested > a["shares"] - a["vestedShares"]
                ):
                    raise NumericalError("INVALID_CANCELLATION", aid)
                a["shares"] -= n
                a["vestedShares"] -= vested
                if p["returnToPool"]:
                    pool = checked(pool + n)
                else:
                    expected_fd -= n
        elif kind == "split":
            _fields(p, {"numerator", "denominator"}, "split")
            factor = Fraction(
                integer(p["numerator"], 1, 1000, "numerator"),
                integer(p["denominator"], 1, 1000, "denominator"),
            )
            positions = {h: _whole(n * factor) for h, n in positions.items()}
            pool = _whole(pool * factor)
            for a in awards.values():
                a["shares"] = _whole(a["shares"] * factor)
                a["vestedShares"] = _whole(a["vestedShares"] * factor)
                a["exercisePriceMinorPerShare"] = _whole(
                    Fraction(a["exercisePriceMinorPerShare"]) / factor
                )
            expected_out, expected_fd = _whole(before * factor), _whole(
                fd_before * factor
            )
        elif kind == "round":
            _fields(
                p,
                {
                    "investor",
                    "preMoneyMinor",
                    "investmentMinor",
                    "poolTopupShares",
                    "poolTiming",
                    "pricingBasis",
                },
                "round",
            )
            investor = _id(p["investor"])
            pre = _nonnegative(p["preMoneyMinor"], "preMoneyMinor")
            investment = _nonnegative(p["investmentMinor"], "investmentMinor")
            topup = _nonnegative(p["poolTopupShares"], "poolTopupShares")
            if (
                pre == 0
                or investment == 0
                or p["poolTiming"] not in ("pre_money", "post_money")
                or p["pricingBasis"] != "known_fully_diluted_including_unallocated"
                or unresolved
            ):
                raise NumericalError("ROUND_TERMS_REQUIRED", "round")
            denominator = fd_before + (topup if p["poolTiming"] == "pre_money" else 0)
            if denominator == 0:
                raise NumericalError("EMPTY_PRICING_DENOMINATOR", "round")
            price = Fraction(pre, denominator)
            new = _whole(Fraction(investment) / price)
            pool = checked(pool + topup)
            positions[investor] = checked(positions.get(investor, 0) + new)
            expected_out += new
            expected_fd += topup + new
            cash = checked(cash + investment)
            detail.update(
                priceExactMinorPerShare=ratio(price),
                newShares=str(new),
                postMoneyMinor=str(checked(pre + investment)),
                poolTiming=p["poolTiming"],
            )
        else:
            raise NumericalError("UNSUPPORTED_LEDGER_EVENT", "type")
        after, fd_after = totals()
        trace.append(
            {
                "id": identity,
                "date": when.isoformat(),
                "type": kind,
                "status": "applied",
                "outstandingBefore": str(before),
                "outstandingAfter": str(after),
                "knownFullyDilutedBefore": str(fd_before),
                "knownFullyDilutedAfter": str(fd_after),
                "outstandingResidualShares": str(after - expected_out),
                "fullyDilutedResidualShares": str(fd_after - expected_fd),
                **detail,
            }
        )
        seen[identity] = encoded
    outstanding, diluted = totals()
    ownership = []
    for holder in sorted(set(positions) | {a["holder"] for a in awards.values()}):
        common = positions.get(holder, 0)
        options = sum(a["shares"] for a in awards.values() if a["holder"] == holder)
        ownership.append(
            {
                "holder": holder,
                "outstandingShares": str(common),
                "optionShares": str(options),
                "outstandingOwnership": (
                    ratio(Fraction(common, outstanding)) if outstanding else None
                ),
                "knownFullyDilutedOwnership": (
                    ratio(Fraction(common + options, diluted)) if diluted else None
                ),
            }
        )
    return {
        "model": "GF-M34",
        "modelVersion": "cap-table-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "positions": {h: str(n) for h, n in sorted(positions.items())},
        "awards": [
            {k: str(v) if type(v) is int else v for k, v in a.items()}
            for a in awards.values()
        ],
        "unallocatedPoolShares": str(pool),
        "outstandingShares": str(outstanding),
        "issuedShares": str(outstanding),
        "knownFullyDilutedShares": str(diluted),
        "fullyDilutedStatus": (
            "unavailable_unresolved_instruments"
            if unresolved
            else "complete_for_supported_policy"
        ),
        "unresolvedInstrumentCount": len(unresolved),
        "ownership": ownership,
        "unallocatedPoolOwnership": ratio(Fraction(pool, diluted)) if diluted else None,
        "ownershipResidualShares": str(
            diluted
            - pool
            - sum(
                int(r["outstandingShares"]) + int(r["optionShares"]) for r in ownership
            )
        ),
        "cashRaisedAndExerciseMinor": str(cash),
        "trace": trace,
        "openingOutstandingShares": str(initial_outstanding),
        "openingKnownFullyDilutedShares": str(initial_fd),
    }
