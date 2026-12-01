"""GF-M36 explicitly parameterized conversion; no inference of legal clauses."""

from __future__ import annotations

from fractions import Fraction

from .cash import NumericalError, checked, day, format_money, integer, round_even
from .cap_table import _id
from .debt import _fields, _nonnegative, year_fraction
from .discounting import ratio


def convert_instruments(config: dict) -> dict:
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "conversionDate",
            "baseCapitalizationShares",
            "roundPriceExactMinorPerShare",
            "newInvestmentMinor",
            "sharePolicy",
            "instruments",
        },
        "conversion",
    )
    format_money("0", config["currency"], config["minorDigits"])
    conversion = day(config["conversionDate"], "conversionDate")
    base = _nonnegative(config["baseCapitalizationShares"], "baseCapitalizationShares")
    if (
        base == 0
        or config["sharePolicy"] != "exact_fractional_simulation_not_ledger_commit"
    ):
        raise NumericalError("CONVERSION_SHARE_POLICY", "sharePolicy")
    price_input = config["roundPriceExactMinorPerShare"]
    _fields(price_input, {"numerator", "denominator"}, "roundPrice")
    numerator = _nonnegative(price_input["numerator"], "numerator")
    denominator = _nonnegative(price_input["denominator"], "denominator")
    if not numerator or not denominator:
        raise NumericalError("POSITIVE_PRICE_REQUIRED", "roundPrice")
    round_price = Fraction(numerator, denominator)
    investment = _nonnegative(config["newInvestmentMinor"], "newInvestmentMinor")
    if (
        not isinstance(config["instruments"], list)
        or not 1 <= len(config["instruments"]) <= 10
    ):
        raise NumericalError("INSTRUMENT_LIMIT", "instruments")
    rows, seen, post_indices = [], set(), []
    for f in config["instruments"]:
        _fields(
            f,
            {
                "id",
                "kind",
                "principalMinor",
                "capMinor",
                "discountPpm",
                "issuedOn",
                "annualInterestPpm",
                "dayCount",
                "maturityDate",
                "interestTreatment",
                "capitalizationPolicy",
                "conversionRule",
                "qualifiedFinancingMinimumMinor",
            },
            "instrument",
        )
        identity = _id(f["id"])
        if identity in seen:
            raise NumericalError("DUPLICATE_INSTRUMENT", identity)
        seen.add(identity)
        issued = day(f["issuedOn"], "issuedOn")
        if conversion < issued:
            raise NumericalError("CONVERSION_DATE_ORDER", identity)
        principal = _nonnegative(f["principalMinor"], "principalMinor")
        if principal == 0:
            raise NumericalError("POSITIVE_PRINCIPAL_REQUIRED", identity)
        discount = integer(f["discountPpm"], 0, 999_999, "discountPpm")
        cap = None if f["capMinor"] is None else _nonnegative(f["capMinor"], "capMinor")
        if cap == 0:
            raise NumericalError("POSITIVE_CAP_REQUIRED", identity)
        if investment < _nonnegative(
            f["qualifiedFinancingMinimumMinor"], "qualifiedFinancingMinimumMinor"
        ):
            raise NumericalError("QUALIFIED_FINANCING_NOT_MET", identity)
        if f["conversionRule"] != "lower_of_cap_and_discounted_round":
            raise NumericalError("UNRESOLVED_CONVERSION_CLAUSE", identity)
        kind, interest = f["kind"], 0
        if kind in ("pre_money_safe", "post_money_safe"):
            if (
                f["annualInterestPpm"] != 0
                or type(f["annualInterestPpm"]) is not int
                or f["dayCount"] != "not_applicable"
                or f["maturityDate"] is not None
                or f["interestTreatment"] != "none"
            ):
                raise NumericalError("UNRESOLVED_SAFE_CLAUSE", identity)
        elif kind == "note_pre_money":
            rate = integer(f["annualInterestPpm"], 0, 1_000_000, "annualInterestPpm")
            if (
                f["interestTreatment"] != "simple_same_conversion_price"
                or f["maturityDate"] is None
            ):
                raise NumericalError("UNRESOLVED_NOTE_CLAUSE", identity)
            maturity = day(f["maturityDate"], "maturityDate")
            if conversion > maturity or maturity < issued:
                raise NumericalError("MATURITY_CONVERSION_TERMS_REQUIRED", identity)
            raw = Fraction(principal * rate, 1_000_000) * year_fraction(
                issued.isoformat(), conversion.isoformat(), f["dayCount"]
            )
            interest = checked(round_even(raw.numerator, raw.denominator))
        else:
            raise NumericalError("UNSUPPORTED_INSTRUMENT_RULE", identity)
        post = kind == "post_money_safe"
        if f["capitalizationPolicy"] != (
            "base_plus_all_conversions_excludes_new_money"
            if post
            else "base_excludes_all_conversions"
        ):
            raise NumericalError("UNRESOLVED_CAPITALIZATION_OR_CUSTOM_CYCLE", identity)
        amount = checked(principal + interest)
        discounted = round_price * Fraction(1_000_000 - discount, 1_000_000)
        fixed_cap_price = Fraction(cap, base) if cap is not None else None
        fixed_price = (
            min(discounted, fixed_cap_price)
            if fixed_cap_price is not None and not post
            else discounted
        )
        rows.append(
            {
                "id": identity,
                "kind": kind,
                "accruedInterestMinor": str(interest),
                "conversionAmountMinor": str(amount),
                "_amount": amount,
                "_cap": cap,
                "_discounted": discounted,
                "_fixed": fixed_price,
                "_post": post,
            }
        )
        if post and cap is not None:
            post_indices.append(len(rows) - 1)
    candidates = []
    for mask in range(1 << len(post_indices)):
        active = {i for j, i in enumerate(post_indices) if mask & (1 << j)}
        alpha = sum(
            (
                Fraction(r["_amount"], r["_cap"])
                for i, r in enumerate(rows)
                if i in active
            ),
            Fraction(0),
        )
        fixed = sum(
            (
                Fraction(r["_amount"]) / r["_fixed"]
                for i, r in enumerate(rows)
                if i not in active
            ),
            Fraction(0),
        )
        if alpha >= 1:
            continue
        total = (alpha * base + fixed) / (1 - alpha)
        prices, valid = [], True
        for i, r in enumerate(rows):
            cap_price = (
                Fraction(r["_cap"], base + total)
                if r["_post"] and r["_cap"] is not None
                else Fraction(r["_cap"], base) if r["_cap"] is not None else None
            )
            expected = (
                min(r["_discounted"], cap_price)
                if cap_price is not None
                else r["_discounted"]
            )
            assumed = cap_price if i in active else r["_fixed"]
            if expected != assumed:
                valid = False
                break
            prices.append(expected)
        if valid and not any(
            previous[0] == total and previous[1] == prices for previous in candidates
        ):
            candidates.append((total, prices))
    if len(candidates) != 1:
        raise NumericalError(
            "CIRCULAR_CONVERSION_NO_UNIQUE_FINITE_SOLUTION", "instruments"
        )
    total, prices = candidates[0]
    new_shares = Fraction(investment) / round_price
    final_denominator = base + total + new_shares
    results = []
    for row, price in zip(rows, prices):
        shares = Fraction(row["_amount"]) / price
        results.append(
            {k: v for k, v in row.items() if not k.startswith("_")}
            | {
                "conversionPriceExactMinorPerShare": ratio(price),
                "conversionShares": ratio(shares),
                "bindingRule": (
                    "cap"
                    if row["_cap"] is not None and price < row["_discounted"]
                    else (
                        "cap_discount_tie"
                        if row["_cap"] is not None
                        and price
                        == (
                            Fraction(row["_cap"], base + total)
                            if row["_post"]
                            else Fraction(row["_cap"], base)
                        )
                        else "discounted_round"
                    )
                ),
                "postFinancingOwnership": ratio(shares / final_denominator),
                "amountResidualExactMinor": ratio(row["_amount"] - shares * price),
            }
        )
    return {
        "model": "GF-M36",
        "modelVersion": "conversion-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "instruments": results,
        "unresolvedClauseCount": 0,
        "totalConversionShares": ratio(total),
        "newMoneyShares": ratio(new_shares),
        "postFinancingShares": ratio(final_denominator),
        "baseOwnership": ratio(Fraction(base) / final_denominator),
        "newMoneyOwnership": ratio(new_shares / final_denominator),
        "shareResidual": ratio(
            final_denominator
            - base
            - new_shares
            - sum(
                (
                    Fraction(
                        int(r["conversionShares"]["numerator"]),
                        int(r["conversionShares"]["denominator"]),
                    )
                    for r in results
                ),
                Fraction(0),
            )
        ),
        "circularityMethod": "exact_active_set_shared_post_money_denominator",
    }
