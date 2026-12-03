"""GF-M29 primary preferred issuance and secondary common transfer."""

from fractions import Fraction
from .cash import NumericalError, checked, day, format_money
from .debt import _fields, _nonnegative
from .discounting import ratio
from .waterfall import distribute_waterfall
from .sparse_dated_returns import sparse_dated_irrs


def growth_equity(c):
    _fields(
        c,
        {
            "currency",
            "minorDigits",
            "entryDate",
            "exitDate",
            "preRoundCommonUnits",
            "primaryUnits",
            "secondaryUnits",
            "priceMinorPerUnit",
            "issuerOpeningCashMinor",
            "issuerFeesMinor",
            "investorFeesMinor",
            "primaryPreference",
            "exitEquityProceedsMinor",
            "capitalizationBasis",
        },
        "growthEquity",
    )
    format_money("0", c["currency"], c["minorDigits"])
    a = day(c["entryDate"], "entryDate")
    b = day(c["exitDate"], "exitDate")
    if (
        b <= a
        or (b - a).days > 36600
        or c["capitalizationBasis"]
        != "supplied_post_conversion_common_secondary_keeps_common_rights"
    ):
        raise NumericalError("GROWTH_PERIOD_BASIS", "capitalizationBasis")
    pre = _nonnegative(c["preRoundCommonUnits"], "preRoundCommonUnits")
    primary = _nonnegative(c["primaryUnits"], "primaryUnits")
    secondary = _nonnegative(c["secondaryUnits"], "secondaryUnits")
    price = _nonnegative(c["priceMinorPerUnit"], "priceMinorPerUnit")
    if not pre or not price or primary + secondary == 0 or secondary >= pre:
        raise NumericalError("GROWTH_SHARE_DOMAIN", "units")
    pref = c["primaryPreference"]
    _fields(
        pref,
        {
            "kind",
            "preferenceMultiplePpm",
            "participationCapMultiplePpm",
            "conversionRight",
        },
        "primaryPreference",
    )
    raised = checked(primary * price)
    seller = checked(secondary * price)
    opening = _nonnegative(c["issuerOpeningCashMinor"], "issuerOpeningCashMinor")
    fees = _nonnegative(c["issuerFeesMinor"], "issuerFeesMinor")
    investorfee = _nonnegative(c["investorFeesMinor"], "investorFeesMinor")
    investment = checked(raised + seller + investorfee)
    exitvalue = _nonnegative(c["exitEquityProceedsMinor"], "exitEquityProceedsMinor")

    def common(identity, units):
        return {
            "id": identity,
            "kind": "common",
            "seniority": 100,
            "asConvertedShares": str(units),
            "investedMinor": "0",
            "preferenceMultiplePpm": 0,
            "participationCapMultiplePpm": None,
            "conversionRight": "already_common",
        }

    classes = [common("remainingCommon", pre - secondary)]
    if secondary:
        classes.append(common("investorSecondary", secondary))
    if primary:
        classes.append(
            {
                "id": "investorPrimary",
                "seniority": 0,
                "asConvertedShares": str(primary),
                "investedMinor": str(raised),
                **pref,
            }
        )
    elif pref != {
        "kind": "none",
        "preferenceMultiplePpm": 0,
        "participationCapMultiplePpm": None,
        "conversionRight": "not_applicable",
    }:
        raise NumericalError("NO_PRIMARY_PREFERENCE", "primaryPreference")
    waterfall = distribute_waterfall(
        {
            "currency": c["currency"],
            "minorDigits": c["minorDigits"],
            "proceedsMinor": str(exitvalue),
            "electionPolicy": "class_best_response_preference_on_tie",
            "roundingPolicy": "largest_remainder_id_tie",
            "classes": classes,
        }
    )
    proceeds = sum(
        int(x["payoutMinor"])
        for x in waterfall["classes"]
        if x["classId"].startswith("investor")
    )
    return {
        "model": "GF-M29",
        "modelVersion": "growth-equity-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": c["currency"],
        "minorDigits": c["minorDigits"],
        "computationStatus": (
            "computed" if opening + raised >= fees else "blocked_issuer_funding"
        ),
        "issuerGrossPrimaryMinor": str(raised),
        "secondarySellerProceedsMinor": str(seller),
        "issuerClosingCashMinor": str(checked(opening + raised - fees)),
        "issuerFundingGapMinor": str(max(0, fees - opening - raised)),
        "fundingResidualMinor": str(investment - raised - seller - investorfee),
        "postRoundUnits": str(checked(pre + primary)),
        "investorAsConvertedOwnership": ratio(
            Fraction(primary + secondary, pre + primary)
        ),
        "remainingCommonDilutionFraction": ratio(Fraction(primary, pre + primary)),
        "exitWaterfall": waterfall if opening + raised >= fees else None,
        "investorExitProceedsMinor": (
            str(proceeds) if opening + raised >= fees else None
        ),
        "investorMoic": (
            ratio(Fraction(proceeds, investment)) if opening + raised >= fees else None
        ),
        "investorIrr": (
            sparse_dated_irrs({a: -investment, b: proceeds})
            if opening + raised >= fees
            else None
        ),
        "scenarioStatus": "supplied_exit_not_predictive_forecast",
    }
