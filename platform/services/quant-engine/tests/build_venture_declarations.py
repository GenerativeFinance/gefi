"""Write the GF-M34 cap table, GF-M37 follow-on and GF-M41 capital budgeting declarations and their worked examples (#147, #150, #153).

Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_venture_declarations.py
"""
from copy import deepcopy

from build_deal_model_declarations import (CURRENCY, DATE, DECLARATIONS, DIGITS, DRAFT, IRR, ITEM_ID, NONNEGATIVE, NULL, OWNER, POSITIVE, PPM,
                                           REPRESENTATION, SHARED, SIGNED, ZERO, closure, meta, pin, ratio, record, text)
from gefi_quant.cap_table import cap_table
from gefi_quant.capital_budgeting_101 import capital_budget
from gefi_quant.follow_on import follow_on

STUDIES = "services/quant-engine/tests/reference_studies"
BOOLEAN = {"type": "boolean"}
SECURITIES = "single_common_class_whole_shares_no_treasury"
PRICING = "known_fully_diluted_including_unallocated"
ROUND_POLICY, OBJECTIVE = "common_fixed_round_total_fractional_simulation", "weighted_incremental_net_proceeds_no_discount"
PAYBACK = "first_nonnegative_observation_after_investment"


def whole(low, high):
    return {"type": "integer", "minimum": low, "maximum": high}


def rows(item, low, high):
    return {"type": "array", "minItems": low, "maxItems": high, "items": item}


def either(*schemas):
    return {"oneOf": list(schemas)}


# --- GF-M34 cap table ----------------------------------------------------------------------------------------------
AWARD = record({"id": ITEM_ID, "holder": ITEM_ID, "shares": NONNEGATIVE, "vestedShares": NONNEGATIVE, "exercisePriceMinorPerShare": NONNEGATIVE})
PAYLOADS = {
    "transfer": {"from": ITEM_ID, "to": ITEM_ID, "shares": NONNEGATIVE},
    "grant": AWARD["properties"],
    "vest": {"awardId": ITEM_ID, "shares": NONNEGATIVE},
    "exercise": {"awardId": ITEM_ID, "shares": NONNEGATIVE},
    "cancel": {"awardId": ITEM_ID, "shares": NONNEGATIVE, "vestedShares": NONNEGATIVE, "returnToPool": BOOLEAN},
    "split": {"numerator": whole(1, 1000), "denominator": whole(1, 1000)},
    "round": {"investor": ITEM_ID, "preMoneyMinor": POSITIVE, "investmentMinor": POSITIVE, "poolTopupShares": NONNEGATIVE,
              "poolTiming": {"enum": ["pre_money", "post_money"]}, "pricingBasis": {"const": PRICING}},
}
CAP_TABLE_IN = record({
    "currency": CURRENCY, "minorDigits": DIGITS, "openingDate": DATE, "asOfDate": DATE, "securityPolicy": {"const": SECURITIES},
    "positions": rows(record({"holder": ITEM_ID, "shares": NONNEGATIVE}), 0, 1000), "awards": rows(AWARD, 0, 1000),
    "unallocatedPoolShares": NONNEGATIVE, "unresolvedInstruments": rows(record({"id": ITEM_ID, "kind": ITEM_ID}), 0, 1000),
    "events": rows(either(*(record({"id": ITEM_ID, "date": DATE, "type": {"const": kind}, "payload": record(payload)}) for kind, payload in PAYLOADS.items())), 0, 1000),
})


def step(kinds, **more):
    return record({"id": ITEM_ID, "date": DATE, "type": {"enum": kinds}, "status": {"const": "applied"},
                   **{key: NONNEGATIVE for key in ("outstandingBefore", "outstandingAfter", "knownFullyDilutedBefore", "knownFullyDilutedAfter")},
                   "outstandingResidualShares": ZERO, "fullyDilutedResidualShares": ZERO, **more})


CAP_TABLE_OUT = record({
    **meta("GF-M34", "cap-table-1.0.0"), "positions": {"type": "object", "propertyNames": ITEM_ID, "additionalProperties": NONNEGATIVE}, "awards": rows(AWARD, 0, 2000),
    **{key: NONNEGATIVE for key in ("unallocatedPoolShares", "outstandingShares", "issuedShares", "knownFullyDilutedShares")},
    "fullyDilutedStatus": {"enum": ["complete_for_supported_policy", "unavailable_unresolved_instruments"]}, "unresolvedInstrumentCount": whole(0, 1000),
    "ownership": {"type": "array", "items": record({"holder": ITEM_ID, "outstandingShares": NONNEGATIVE, "optionShares": NONNEGATIVE,
                                                    "outstandingOwnership": either(NULL, ratio("nonnegative")), "knownFullyDilutedOwnership": either(NULL, ratio("nonnegative"))})},
    "unallocatedPoolOwnership": either(NULL, ratio("nonnegative")), "ownershipResidualShares": ZERO, "cashRaisedAndExerciseMinor": NONNEGATIVE,
    "trace": rows(either(
        record({"id": ITEM_ID, "status": {"const": "duplicate_ignored"}}),
        step(["transfer", "grant", "vest", "cancel", "split"]),
        step(["exercise"], exerciseCashMinor=NONNEGATIVE),
        step(["round"], priceExactMinorPerShare=ratio("positive"), newShares=NONNEGATIVE, postMoneyMinor=POSITIVE, poolTiming={"enum": ["pre_money", "post_money"]})), 0, 1000),
    "openingOutstandingShares": NONNEGATIVE, "openingKnownFullyDilutedShares": NONNEGATIVE,
})

# --- GF-M37 follow-on ----------------------------------------------------------------------------------------------
CHOICE = {"enum": ["none", "half", "full"]}
FOLLOW_ON_IN = record({
    "currency": CURRENCY, "minorDigits": DIGITS, "decisionDate": DATE, "reservesMinor": NONNEGATIVE, "fundNavMinor": NONNEGATIVE,
    "maxPositionNavPpm": PPM, "roundPolicy": {"const": ROUND_POLICY}, "objective": {"const": OBJECTIVE},
    "scenarios": rows(record({"id": ITEM_ID, "exitDate": DATE, "objectiveWeightPpm": PPM}), 1, 5),
    "companies": rows(record({
        "id": ITEM_ID, "heldUnits": NONNEGATIVE, "preRoundUnits": POSITIVE, "preMoneyMinor": POSITIVE, "roundTotalMinor": NONNEGATIVE,
        "maxParticipationMinor": NONNEGATIVE, "currentMarkMinor": NONNEGATIVE, "exitEquityByScenarioMinor": rows(NONNEGATIVE, 1, 5)}), 1, 8),
})
FOLLOW_ON_OUT = record({
    **meta("GF-M37", "follow-on-1.0.0"),
    "comparisons": rows(record({"companyId": ITEM_ID, "options": rows(record({
        "choice": CHOICE, "spendMinor": NONNEGATIVE, "ownership": ratio("nonnegative"), "concentration": either(NULL, ratio("nonnegative")), "eligible": BOOLEAN,
        "scenarios": rows(record({"scenarioId": ITEM_ID, "totalProceedsExactMinor": ratio("nonnegative"), "incrementalNetExactMinor": ratio("signed"),
                                  "incrementalMoic": either(NULL, ratio("nonnegative")), "incrementalIrr": IRR}), 1, 5)}), 3, 3)}), 1, 8),
    "selectedChoices": rows(record({"companyId": ITEM_ID, "choice": CHOICE}), 1, 8),
    "committedReserveMinor": NONNEGATIVE, "remainingReserveMinor": NONNEGATIVE, "budgetResidualMinor": ZERO, "objectiveExactMinor": ratio("nonnegative"),
    "scenarioRegretExactMinor": rows(record({"scenarioId": ITEM_ID, **ratio("nonnegative")["properties"]}), 1, 5),
    "feasibleAllocations": whole(1, 6561), "objectiveWeightsAreProbabilities": {"const": False},
    "decisionStatus": {"const": "scenario_comparison_not_approved_investment"}, "concentrationBasis": {"const": "carried_mark_plus_cost_over_unchanged_fund_nav"},
})

# --- GF-M41 capital budgeting --------------------------------------------------------------------------------------
PROJECT_ID = {"type": "string", "pattern": "^[A-Za-z0-9_-]{1,64}$"}
PROJECT = {"id": PROJECT_ID, "capitalCommitmentMinor": NONNEGATIVE, "requires": {**rows(PROJECT_ID, 0, 15), "uniqueItems": True}, "exclusionGroup": either(NULL, PROJECT_ID)}
BUDGET_IN = record({
    "currency": CURRENCY, "minorDigits": DIGITS, "valuationDate": DATE, "periodDays": whole(1, 366), "discountRatePpmPerPeriod": whole(-999_999, 10_000_000),
    "cashFlowBasis": {"enum": ["nominal_after_tax", "real_after_tax"]}, "paybackConvention": {"const": PAYBACK}, "capitalBudgetMinor": NONNEGATIVE,
    "projects": rows(record({**PROJECT, "cashFlows": rows(record({"date": DATE, "amountMinor": SIGNED}), 1, 13)}), 1, 16),
})
SOLVER = {"domain": {"const": "all_finite_real_rates_greater_than_minus_one"}, "rateUnit": {"const": "ratio_per_period"}, "distinctRoots": {"const": True},
          "rateBracketTolerance": {"const": "0.000000000001"}}
NO_ROOT = {"status": {"const": "none"}, "reason": {"const": "no_finite_real_irr"}, "roots": {"const": []}}


def found(status, low, high):
    return record({"status": {"const": status}, "reason": NULL, "roots": rows(record({
        "ratePerPeriod": {"type": "number"}, "lowerRate": ratio("signed"), "upperRate": ratio("signed"), "npvResidualMinorAtMidpoint": ratio("signed")}), low, high), **SOLVER})


PERIOD_IRR = either(record({"status": {"const": "undefined"}, "reason": {"const": "identically_zero_npv"}, "roots": {"const": []}}),
                    record(NO_ROOT), record({**NO_ROOT, **SOLVER}), found("unique", 1, 1), found("multiple", 2, 12))
BUDGET_OUT = record({
    **meta("GF-M41", "capital-budgeting-1.0.1"), "rateUnit": {"const": "ratio_per_explicit_period"},
    "projects": rows(record({
        **PROJECT, "npvExactMinor": ratio("signed"), "npvMinor": SIGNED,
        "profitabilityIndex": either(record({"status": {"const": "finite"}, **ratio("nonnegative")["properties"]}),
                                     record({"status": {"const": "undefined"}, "reason": {"const": "no_discounted_cost"}})),
        "payback": either(record({"status": {"const": "observed"}, "periodIndex": whole(1, 12)}), record({"status": {"enum": ["not_reached", "undefined"]}, "periodIndex": NULL})),
        "irr": PERIOD_IRR}), 1, 16),
    "selectedProjectIds": {**rows(PROJECT_ID, 0, 16), "uniqueItems": True}, "selectedNpvExactMinor": ratio("nonnegative"),
    "committedCapitalMinor": NONNEGATIVE, "unusedCapitalMinor": NONNEGATIVE, "capitalResidualMinor": ZERO,
    "selectionMethod": {"const": "exhaustive_exact_npv_maximum_lexicographic_tie"}, "feasibleSubsetsEvaluated": whole(1, 65536),
})


def declared(name, experiment, issue, definition, module, entry, study, meaning, inputs, outputs, codes, **words):
    path = f"gefi_quant/{module}.py"
    return {
        "declaration": "model-version-declaration", "modelDefinitionId": definition, "experimentId": experiment, "issue": issue, "owner": OWNER,
        "producer": {"version": name, "modelVersionId": name.replace(".", "_"), "module": f"gefi_quant.{module}", "entry": f"gefi_quant.{module}.{entry}",
                     **pin(f"services/quant-engine/{path}"), "dependencies": [pin(item) for item in closure(path)]},
        "evidence": {"registered": {
            "version": "v1", "profile": study, "protocol": pin(f"evaluation/gfm_protocols/{experiment}.json"),
            "inputs": pin(f"{STUDIES}/{study}-inputs.json"), "observations": pin(f"{STUDIES}/{study}-observed.json"),
            "outcome": "passed", "outcomeMeaning": meaning,
            "execution": "Retained registered result is separate from per-call experimentStatus:not_run; replays do not register new attempts."}},
        "capability": "deterministic", "dataRequirement": "none", **words, "proof": "unsupported_complete_workload",
        "errors": {"representation": REPRESENTATION, "sharedCodes": SHARED, "modelCodes": codes},
        "inputSchema": {"$schema": DRAFT, **inputs}, "outputSchema": {"$schema": DRAFT, **outputs},
    }


MONEY = "Money is a whole number of minor units of one currency, written as text. minorDigits is 2 for dollars and cents."


def cap_table_declaration():
    return declared(
        "cap-table-1.0.0", "GF-M34", 147, "model-cap-table-manager", "cap_table", "cap_table", "cap-table-s04-2026-12-04",
        "The registered experiment recomputed made-up share ledgers by another exact method and got the same holdings, totals and ownership. It did not compare a result with a real share register.",
        CAP_TABLE_IN, CAP_TABLE_OUT,
        ["DATE_ORDER", "DUPLICATE_AWARD", "DUPLICATE_HOLDER", "DUPLICATE_INSTRUMENT", "EMPTY_PRICING_DENOMINATOR", "EVENT_DATE_ORDER", "EVENT_ID_CONFLICT",
         "FRACTIONAL_SHARE_OR_STRIKE_UNSUPPORTED", "INSUFFICIENT_SHARES", "INVALID_CANCELLATION", "LEDGER_ID", "LEDGER_LIMIT", "POOL_EXHAUSTED",
         "ROUND_TERMS_REQUIRED", "UNKNOWN_AWARD", "UNSUPPORTED_LEDGER_EVENT", "UNSUPPORTED_SECURITY_RIGHTS", "UNVESTED_EXERCISE", "VESTING_EXCEEDS_AWARD"],
        units={
            "money": MONEY,
            "shares": "Shares and options are whole numbers, written as text. An option counts as one share.",
            "sharePrice": "exercisePriceMinorPerShare is a whole number of minor units per share. The price of a round is an exact fraction of minor units per share.",
            "ownership": "Ownership is an exact fraction from 0 to 1.",
            "counts": "unresolvedInstrumentCount, numerator and denominator of a split are whole numbers."},
        horizon="From openingDate to asOfDate. Events apply in the order of the list, and their dates may not go back.",
        rounding="Nothing is rounded. A split, a strike or a round that would leave a part of a share or of a minor unit is refused.",
        missingValues="Every field is required. Contracts that are not converted yet go into unresolvedInstruments. The fully diluted total then leaves them out and says so, and a priced round is refused.",
        permittedUse=["Work out who holds which shares and options after supplied events, for planning and review."],
        prohibitedUses=["Issuing, moving or cancelling shares, or keeping the legal share register, from this result.", "Reading the result as proof that an event is valid or approved."],
        limitations=[
            "The holders and events are typed in. Nobody checked them against a share register or an approval.",
            "One class of common shares only. Preferred rights, warrants and contracts that convert are not supported.",
            "A round is priced on all known shares, options and the pool.",
            "Tax, voting, dividends and share buybacks are not modelled.",
            "The ids of holders are stored with the run. Use codes and not the names of people."])


def follow_on_declaration():
    return declared(
        "follow-on-1.0.0", "GF-M37", 150, "model-follow-on-advisor", "follow_on", "follow_on", "follow-on-s04-2026-12-04",
        "The registered experiment recomputed made-up follow-on rounds by another exact method and got the same ownership, gains and choices. It did not compare a result with a completed exit.",
        FOLLOW_ON_IN, FOLLOW_ON_OUT,
        ["COMPANY_LIMIT", "EXIT_SCENARIO_ALIGNMENT", "FUND_NAV_CASH_MARK_RECONCILIATION", "LEDGER_ID", "OBJECTIVE_WEIGHTS_SUM", "ROUND_UNITS_RIGHTS",
         "SCENARIO_ID_DATE", "SCENARIO_LIMIT", "UNSUPPORTED_PREFERENCE_OR_OBJECTIVE"],
        units={
            "money": MONEY,
            "exactMoney": "Fields with ExactMinor in the name are exact fractions in minor units.",
            "ratios": "ownership, concentration and incrementalMoic are exact fractions. An incrementalMoic of 2 means that the new money doubles.",
            "weights": "objectiveWeightPpm and maxPositionNavPpm are in millionths: 1000000 is the whole. The weights are chosen by the user and are not probabilities.",
            "returns": "incrementalIrr.annualRate is a decimal rate per year on ACT/365F, with the interval that holds it.",
            "shares": "heldUnits and preRoundUnits are whole numbers of shares.",
            "counts": "feasibleAllocations is a whole number."},
        horizon="One decision date and one exit date per scenario. Nothing happens between them.",
        rounding="Half of a right rounds half to even to one minor unit. Ownership and gains stay exact. Only the yearly return uses proceeds in whole minor units.",
        missingValues="Every field is required. concentration is null when the fund has no value, and incrementalMoic is null when nothing is spent. A term that is not supported is refused, and never guessed.",
        permittedUse=["Compare putting nothing, half or all of a supplied right into each company, under supplied exit values, for review."],
        prohibitedUses=["Making an investment decision, or advising an investor, from this result.", "Reading the weights as probabilities, or the exit values as forecasts."],
        limitations=[
            "The exit values and weights are typed in. Nobody checked whether they are likely.",
            "Common shares only. Preferred rights would change who gets the exit proceeds.",
            "The round is filled in full, also when the fund takes no part. Later rounds, fees and tax are not modelled.",
            "The three choices are nothing, half and all. Amounts in between are not compared.",
            "Gains are not discounted, so a late exit counts as much as an early one. The yearly return shows the difference.",
            "When two sets of choices are equal, the one that spends later in the list of companies is shown."])


def capital_budget_declaration():
    return declared(
        "capital-budgeting-1.0.1", "GF-M41", 153, "model-capital-budgeting-engine", "capital_budgeting_101", "capital_budget", "capital-budgeting-101-2026-12-15",
        "The registered experiment recomputed made-up projects by another exact method and got the same values, returns and selections. It did not compare a result with a completed project.",
        BUDGET_IN, BUDGET_OUT,
        ["APPRAISAL_POLICY", "CASH_FLOW_LIMIT", "DATE_RANGE", "EXCLUSION_GROUP", "IRR_ISOLATION_LIMIT", "PROJECT_DEPENDENCY", "PROJECT_ID", "PROJECT_LIMIT", "REGULAR_DATE_GRID_REQUIRED"],
        units={
            "money": MONEY,
            "exactMoney": "npvExactMinor and selectedNpvExactMinor are exact fractions in minor units. npvMinor is the same value in whole minor units.",
            "rates": "discountRatePpmPerPeriod is in millionths per period: 100000 is 10 percent per period, not per year. ratePerPeriod is a decimal rate per period.",
            "ratios": "profitabilityIndex is an exact fraction: the present value of the money coming in over that of the money going out.",
            "counts": "periodDays, periodIndex and feasibleSubsetsEvaluated are whole numbers. Period 0 is the valuation date."},
        horizon="Up to 13 cash flows per project, at equal periods from the valuation date.",
        rounding="Values stay exact. Only npvMinor is rounded, half to even, to one minor unit. Each return is found inside an interval no wider than 0.000000000001.",
        missingValues="Every field is required, and a period without money needs a cash flow of 0. exclusionGroup null means that the project excludes no other. The index has no value without costs, and the payback has none when the money never comes back.",
        permittedUse=["Compare supplied projects, and find the set with the highest net present value within a supplied budget, for planning and review."],
        prohibitedUses=["Approving or funding a project from this result.", "Reading the result as proof that a cash flow or a discount rate is realistic."],
        limitations=[
            "The cash flows, the discount rate and the budget are typed in. Nobody checked them.",
            "Tax, inflation and exchange rates must already be in the cash flows.",
            "The money committed to a project is separate from its cash flows. The budget limits only the commitment.",
            "A project may have several returns or none. The choice uses only the net present value.",
            "The payback is the first period at which the money is back. The project can lose money again after it.",
            "When two sets are worth the same, the one whose names come first in the alphabet is shown. It can hold a project that adds no value."])


def cap_table_example():
    """A made-up company from its first shares to a seed round."""
    def event(name, when, kind, **payload):
        return {"id": name, "date": when, "type": kind, "payload": payload}
    return {
        "currency": "USD", "minorDigits": 2, "openingDate": "2026-01-01", "asOfDate": "2026-12-31", "securityPolicy": SECURITIES,
        "positions": [{"holder": "founder-a", "shares": "4000000"}, {"holder": "founder-b", "shares": "4000000"}], "awards": [],
        "unallocatedPoolShares": "1000000", "unresolvedInstruments": [],
        "events": [
            event("grant-1", "2026-02-01", "grant", id="options-1", holder="employee-1", shares="200000", vestedShares="0", exercisePriceMinorPerShare="20"),
            event("seed", "2026-04-01", "round", investor="seed-fund", preMoneyMinor="900000000", investmentMinor="150000000", poolTopupShares="0",
                  poolTiming="post_money", pricingBasis=PRICING),
            event("vest-1", "2026-08-01", "vest", awardId="options-1", shares="50000"),
            event("exercise-1", "2026-09-01", "exercise", awardId="options-1", shares="20000")],
    }


def follow_on_example():
    """Two made-up companies that raise money, and a fund that can pay for one right and half of the other."""
    def company(name, held, units, pre, raised, right, mark, *exits):
        return {"id": name, "heldUnits": held, "preRoundUnits": units, "preMoneyMinor": pre, "roundTotalMinor": raised, "maxParticipationMinor": right,
                "currentMarkMinor": mark, "exitEquityByScenarioMinor": list(exits)}
    return {
        "currency": "USD", "minorDigits": 2, "decisionDate": "2027-01-01", "reservesMinor": "70000000", "fundNavMinor": "1000000000", "maxPositionNavPpm": 250000,
        "roundPolicy": ROUND_POLICY, "objective": OBJECTIVE,
        "scenarios": [{"id": "low", "exitDate": "2030-01-01", "objectiveWeightPpm": 600000}, {"id": "high", "exitDate": "2032-01-01", "objectiveWeightPpm": 400000}],
        "companies": [company("company-a", "1000000", "10000000", "2000000000", "500000000", "50000000", "200000000", "1500000000", "8000000000"),
                      company("company-b", "500000", "5000000", "1000000000", "250000000", "40000000", "100000000", "0", "4000000000")],
    }


def capital_budget_example():
    """Three made-up projects. Two of them cannot be done together."""
    def project(name, commitment, group, *amounts):
        return {"id": name, "capitalCommitmentMinor": commitment, "requires": [], "exclusionGroup": group,
                "cashFlows": [{"date": day, "amountMinor": amount} for day, amount in zip(("2027-01-01", "2028-01-01", "2028-12-31"), amounts)]}
    return {
        "currency": "USD", "minorDigits": 2, "valuationDate": "2027-01-01", "periodDays": 365, "discountRatePpmPerPeriod": 100000,
        "cashFlowBasis": "nominal_after_tax", "paybackConvention": PAYBACK, "capitalBudgetMinor": "100000000",
        "projects": [project("line-upgrade", "60000000", "site", "-60000000", "33000000", "48400000"),
                     project("software", "40000000", None, "-40000000", "22000000", "30250000"),
                     project("warehouse", "50000000", "site", "-50000000", "27500000", "48400000")],
    }


VERSIONS = {"cap-table-1.0.0": (cap_table_declaration, cap_table_example, cap_table), "follow-on-1.0.0": (follow_on_declaration, follow_on_example, follow_on),
            "capital-budgeting-1.0.1": (capital_budget_declaration, capital_budget_example, capital_budget)}


def documents():
    for name, (declaration, example, engine) in VERSIONS.items():
        yield f"{name}.json", declaration()
        yield f"{name}-example.json", {"input": example(), "output": engine(deepcopy(example()))}


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(text(document))
