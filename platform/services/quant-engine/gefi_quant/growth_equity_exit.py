"""GF-M29 dated growth, enterprise-to-equity bridges, and conditional returns."""

from bisect import bisect_right
from fractions import Fraction
from itertools import accumulate
from random import Random

from .cash import NumericalError, checked, day, integer
from .growth_equity import growth_equity
from .reference_common import blocked, decimal, fields, metadata, nonnegative, posted, ratio


VERSION = "growth-equity-exit-1.0.0"
LABELS = ("base", "upside", "downside")
PPM = 1_000_000
LIMITATIONS = [
    "Growth, margin, exit multiples, balance adjustments and weights are caller assumptions.",
    "Negative EBITDA has no indicated value under this multiple method. Debt recovery requires a separate model.",
    "The original waterfall supplies the definitive ownership and return mechanics for the stated security terms.",
]


def _exit_case(entry, starting_revenue, scenario):
    fields(scenario, "weightPpm revenueSteps ebitdaMarginPpm exitMultiple availableCashMinor grossDebtMinor "
           "otherDebtLikeClaimsMinor exitFeesMinor", "exit_case")
    steps = scenario["revenueSteps"]
    if not isinstance(steps, list) or not 1 <= len(steps) <= 60:
        raise NumericalError("OPERATING_STEP_LIMIT", "revenueSteps")
    date = day(entry.get("entryDate"), "entryDate")
    revenue = starting_revenue
    projection = []
    for step in steps:
        fields(step, "asOfDate growthPerStepPpm", "revenueStep")
        next_date = day(step["asOfDate"], "asOfDate")
        if next_date <= date:
            raise NumericalError("OPERATING_DATE_ORDER", "asOfDate")
        growth = integer(step["growthPerStepPpm"], -PPM, PPM, "growthPerStepPpm")
        revenue = posted(Fraction(revenue * (PPM + growth), PPM))
        date = next_date
        projection.append({**step, "revenueMinor": str(revenue)})

    margin = Fraction(integer(scenario["ebitdaMarginPpm"], -PPM, PPM, "ebitdaMarginPpm"), PPM)
    multiple = decimal(scenario["exitMultiple"], "exitMultiple")
    if not 0 <= multiple <= 100:
        raise NumericalError("EXIT_MULTIPLE_RANGE", "exitMultiple")
    cash, debt, claims, fees = (nonnegative(scenario[key], key) for key in
                               ("availableCashMinor", "grossDebtMinor", "otherDebtLikeClaimsMinor", "exitFeesMinor"))
    ebitda = revenue * margin
    bridge = None
    if ebitda >= 0:
        enterprise = posted(ebitda * multiple)
        signed_equity = checked(enterprise + cash - debt - claims - fees, "signedEquityMinor")
        bridge = {"enterpriseValueMinor": str(enterprise), "availableCashMinor": str(cash), "grossDebtMinor": str(debt),
                  "otherDebtLikeClaimsMinor": str(claims), "exitFeesMinor": str(fees), "signedEquityMinor": str(signed_equity),
                  "distributableEquityMinor": str(max(0, signed_equity)),
                  "uncoveredSeniorClaimsMinor": str(checked(max(0, -signed_equity)))}

    # Use the original producer for entry validation in every case. For an unavailable
    # valuation the zero-proceeds validation result never supplies an investor return.
    transaction = growth_equity({**entry, "exitDate": date.isoformat(),
                                 "exitEquityProceedsMinor": bridge["distributableEquityMinor"] if bridge else "0"})
    funded = transaction["computationStatus"] == "computed"
    state = "blocked_issuer_funding" if not funded else "unavailable_negative_ebitda" if bridge is None else "computed"
    return {"projection": projection, "exitDate": date.isoformat(), "exitEbitdaMinorExact": ratio(ebitda),
            "exitMultiple": scenario["exitMultiple"], "bridge": bridge, "status": state,
            "issuerFundingGapMinor": transaction["issuerFundingGapMinor"],
            "transaction": transaction if state == "computed" else None}


def growth_equity_exit_scenarios(config):
    fields(config, "entry openingRevenueMinor cases seed draws requestedAssurance", "growth_equity_exit")
    meta = metadata(config, "GF-M29", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)
    entry, cases = config["entry"], config["cases"]
    if not isinstance(entry, dict) or {"exitDate", "exitEquityProceedsMinor"} & entry.keys():
        raise NumericalError("EXIT_ASSUMPTIONS_MUST_BE_SCOPED_TO_CASE", "entry")
    if not isinstance(cases, dict) or set(cases) != set(LABELS) or any(not isinstance(case, dict) for case in cases.values()):
        raise NumericalError("VALUATION_CASES_REQUIRED", "cases")
    seed = integer(config["seed"], 0, 2**32 - 1, "seed")
    draws = integer(config["draws"], 1, 10_000, "draws")
    revenue = nonnegative(config["openingRevenueMinor"], "openingRevenueMinor")
    weights = [integer(cases[label].get("weightPpm"), 1, PPM, "weightPpm") for label in LABELS]
    bounds = list(accumulate(weights))
    if bounds[-1] != PPM:
        raise NumericalError("JOINT_WEIGHT_TOTAL", "cases.weightPpm")

    rng = Random(seed)
    counts = [0] * len(LABELS)
    for _ in range(draws):
        counts[bisect_right(bounds, rng.randrange(PPM))] += 1
    scenarios = {label: {**_exit_case(entry, revenue, cases[label]), "weightPpm": weight, "drawCount": count}
                 for label, weight, count in zip(LABELS, weights, counts)}
    unavailable = [case for case in scenarios.values() if case["transaction"] is None]
    losses = [case for case in scenarios.values() if case["transaction"] is not None and
              int(case["transaction"]["investorMoic"]["numerator"]) < int(case["transaction"]["investorMoic"]["denominator"])]
    return {**meta, "currency": entry["currency"], "minorDigits": entry["minorDigits"],
            "computationStatus": "computed_provisional", "seed": seed, "draws": draws, "cases": scenarios,
            "samplingMethod": "mt19937_uniform_ppm_in_base_upside_downside_order",
            "knownLossWeightPpm": sum(case["weightPpm"] for case in losses),
            "knownLossDraws": sum(case["drawCount"] for case in losses),
            "unavailableWeightPpm": sum(case["weightPpm"] for case in unavailable),
            "unavailableDraws": sum(case["drawCount"] for case in unavailable),
            "permittedUse": "caller_supplied_conditional_valuation_sensitivity", "limitations": LIMITATIONS}
