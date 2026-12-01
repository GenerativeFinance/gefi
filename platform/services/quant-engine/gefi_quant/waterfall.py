"""GF-M35 reviewed-rule preference waterfall; exact elections and conservation."""

from __future__ import annotations

from fractions import Fraction

from .cash import NumericalError, checked, format_money, integer, round_even
from .cap_table import _id
from .debt import _fields, _nonnegative
from .discounting import ratio


def largest_remainder(values: dict[str, Fraction], total: int) -> dict[str, int]:
    if any(value < 0 for value in values.values()) or sum(values.values()) != total:
        raise NumericalError("ALLOCATION_CONSERVATION", "payouts")
    rounded = {
        key: value.numerator // value.denominator for key, value in values.items()
    }
    remaining = total - sum(rounded.values())
    order = sorted(values, key=lambda key: (-(values[key] - rounded[key]), key))
    for key in order[:remaining]:
        rounded[key] += 1
    return rounded


def _profile(classes, proceeds, converted):
    payout = {c["id"]: Fraction(0) for c in classes}
    remaining = Fraction(proceeds)
    preferred = [
        c for c in classes if c["kind"] != "common" and c["id"] not in converted
    ]
    for rank in sorted({c["seniority"] for c in preferred}):
        tier = [c for c in preferred if c["seniority"] == rank]
        claim = sum(c["_claim"] for c in tier)
        available = min(remaining, claim)
        if claim:
            for c in tier:
                payout[c["id"]] += available * Fraction(c["_claim"], claim)
        remaining -= available
    participants = {
        c["id"]: c
        for c in classes
        if c["kind"] == "common" or c["id"] in converted or c["kind"] == "participating"
    }
    while remaining:
        active = {
            key: c
            for key, c in participants.items()
            if c["_cap"] is None or key in converted or payout[key] < c["_cap"]
        }
        shares = sum(c["_shares"] for c in active.values())
        if not shares:
            raise NumericalError("UNALLOCATED_PROCEEDS_TERMS_REQUIRED", "classes")
        capped = {
            key: c
            for key, c in active.items()
            if c["_cap"] is not None
            and key not in converted
            and remaining * Fraction(c["_shares"], shares) >= c["_cap"] - payout[key]
        }
        if capped:
            for key, c in capped.items():
                allocation = c["_cap"] - payout[key]
                payout[key] += allocation
                remaining -= allocation
            continue
        for key, c in active.items():
            payout[key] += remaining * Fraction(c["_shares"], shares)
        remaining = Fraction(0)
    return payout


def distribute_waterfall(config: dict) -> dict:
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "proceedsMinor",
            "electionPolicy",
            "roundingPolicy",
            "classes",
        },
        "waterfall",
    )
    format_money("0", config["currency"], config["minorDigits"])
    proceeds = _nonnegative(config["proceedsMinor"], "proceedsMinor")
    if (
        config["electionPolicy"] != "class_best_response_preference_on_tie"
        or config["roundingPolicy"] != "largest_remainder_id_tie"
    ):
        raise NumericalError("WATERFALL_POLICY", "policy")
    if not isinstance(config["classes"], list) or not 1 <= len(config["classes"]) <= 10:
        raise NumericalError("CLASS_LIMIT", "classes")
    classes, seen, eligible = [], set(), []
    for row in config["classes"]:
        _fields(
            row,
            {
                "id",
                "kind",
                "seniority",
                "asConvertedShares",
                "investedMinor",
                "preferenceMultiplePpm",
                "participationCapMultiplePpm",
                "conversionRight",
            },
            "class",
        )
        identity = _id(row["id"])
        if identity in seen:
            raise NumericalError("DUPLICATE_CLASS", identity)
        seen.add(identity)
        shares = _nonnegative(row["asConvertedShares"], "asConvertedShares")
        if not shares:
            raise NumericalError("POSITIVE_CLASS_SHARES", identity)
        rank = integer(row["seniority"], 0, 100, "seniority")
        invested = _nonnegative(row["investedMinor"], "investedMinor")
        multiple = integer(
            row["preferenceMultiplePpm"], 0, 10_000_000, "preferenceMultiplePpm"
        )
        cap = row["participationCapMultiplePpm"]
        if cap is not None:
            integer(cap, multiple, 100_000_000, "participationCapMultiplePpm")
        if row["kind"] == "common":
            if (
                invested
                or multiple
                or cap is not None
                or row["conversionRight"] != "already_common"
            ):
                raise NumericalError("COMMON_CLASS_TERMS", identity)
        elif row["kind"] in ("non_participating", "participating"):
            if row["conversionRight"] not in ("elect_common", "never") or (
                row["kind"] == "non_participating" and cap is not None
            ):
                raise NumericalError("UNRESOLVED_PREFERENCE_CLAUSE", identity)
            if row["conversionRight"] == "elect_common":
                eligible.append(identity)
        else:
            raise NumericalError("UNSUPPORTED_PREFERENCE_KIND", identity)
        classes.append(
            {
                **row,
                "_shares": shares,
                "_claim": checked(round_even(invested * multiple, 1_000_000)),
                "_cap": (
                    checked(round_even(invested * cap, 1_000_000))
                    if cap is not None
                    else None
                ),
            }
        )
    if not any(c["kind"] == "common" for c in classes):
        raise NumericalError("COMMON_RESIDUAL_CLASS_REQUIRED", "classes")
    profiles = {}
    for mask in range(1 << len(eligible)):
        converted = {key for i, key in enumerate(eligible) if mask & (1 << i)}
        profiles[mask] = _profile(classes, proceeds, converted)
    stable = []
    for mask, payout in profiles.items():
        for i, key in enumerate(eligible):
            alternate = profiles[mask ^ (1 << i)][key]
            if (mask & (1 << i) and payout[key] <= alternate) or (
                not mask & (1 << i) and alternate > payout[key]
            ):
                break
        else:
            stable.append(mask)
    if not stable or any(profiles[mask] != profiles[stable[0]] for mask in stable):
        raise NumericalError("NO_UNIQUE_STABLE_ELECTION_PAYOUT", "classes")
    chosen = min(stable)
    payout = profiles[chosen]
    rounded = largest_remainder(payout, proceeds)
    rows = []
    for c in sorted(classes, key=lambda c: c["id"]):
        key = c["id"]
        converted = key in eligible and bool(chosen & (1 << eligible.index(key)))
        rows.append(
            {
                "classId": key,
                "payoutExactMinor": ratio(payout[key]),
                "payoutMinor": str(rounded[key]),
                "election": (
                    "converted_common"
                    if converted
                    else "common" if c["kind"] == "common" else "preference"
                ),
                "preferenceClaimMinor": str(c["_claim"]),
                "participationCapMinor": (
                    str(c["_cap"]) if c["_cap"] is not None else None
                ),
            }
        )
    return {
        "model": "GF-M35",
        "modelVersion": "waterfall-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "proceedsMinor": str(proceeds),
        "classes": rows,
        "conservationResidualMinor": str(proceeds - sum(rounded.values())),
        "exactConservationResidualMinor": ratio(
            Fraction(proceeds) - sum(payout.values())
        ),
        "electionProfilesEvaluated": len(profiles),
        "unresolvedClauseCount": 0,
    }
