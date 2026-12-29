"""Write the GF-M21 merger, GF-M22 accretion/dilution and GF-M23 LBO declarations and their worked examples (#134, #135, #136).

The nested allocation and debt schedule use the schemas of the declarations on main, so the parts cannot drift from the models
they come from. Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_deal_model_declarations.py
"""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys

from gefi_quant.accretion_dilution import accretion_dilution
from gefi_quant.lbo import lbo
from gefi_quant.merger import merger

PLATFORM = Path(__file__).resolve().parents[3]
QUANT = PLATFORM / "services/quant-engine"
DECLARATIONS = QUANT / "declarations"
DRAFT = "https://json-schema.org/draft/2020-12/schema"

SIGNED = {"type": "string", "pattern": "^(0|-?[1-9][0-9]{0,18})$"}
NONNEGATIVE = {"type": "string", "pattern": "^(0|[1-9][0-9]{0,18})$"}
POSITIVE = {"type": "string", "pattern": "^[1-9][0-9]{0,18}$"}
CURRENCY = {"type": "string", "pattern": "^[A-Z]{3}$"}
DIGITS = {"type": "integer", "minimum": 0, "maximum": 6}
DATE = {"type": "string", "format": "date", "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"}
PPM = {"type": "integer", "minimum": 0, "maximum": 1000000}
NULL = {"type": "null"}
ITEM_ID = {"type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$"}
ZERO = {"const": "0"}

SHARED = ["AMOUNT_RANGE", "INPUT_FIELDS", "INVALID_AMOUNT", "INVALID_CURRENCY", "INVALID_DATE", "INVALID_INTEGER", "NEGATIVE_DOMAIN"]
REPRESENTATION = ("Raised NumericalError(code, field); the authorized execution layer maps it to the shared failure envelope, "
                  "not a computed result.")
OWNER = "unassigned: no accountable owner is recorded until the #1255 model-owner decision"


def record(properties):
    return {"type": "object", "additionalProperties": False, "required": list(properties), "properties": properties}


def ratio(sign):
    numerator = {"signed": "^(0|-?[1-9][0-9]*)$", "nonnegative": "^(0|[1-9][0-9]*)$", "positive": "^[1-9][0-9]*$"}[sign]
    return record({"numerator": {"type": "string", "pattern": numerator}, "denominator": {"type": "string", "pattern": "^[1-9][0-9]*$"}})


def published(name, key):
    schema = deepcopy(json.loads((DECLARATIONS / f"{name}.json").read_text())[key])
    schema.pop("$schema", None)
    return schema


def meta(experiment, tag):
    return {"model": {"const": experiment}, "modelVersion": {"const": tag}, "experimentStatus": {"const": "not_run"},
            "assurance": {"const": "unsupported_complete_workload"}, "currency": CURRENCY, "minorDigits": DIGITS}


# --- GF-M21 merger -------------------------------------------------------------------------------------------------
ALLOCATION_IN = published("purchase-allocation-1.0.0", "inputSchema")
# A stake held by others, or held before the deal, is refused by the merger bridge.
for held in ("noncontrollingFairValueMinor", "previousInterestFairValueMinor"):
    ALLOCATION_IN["properties"][held] = ZERO
ALLOCATION_OUT = published("purchase-allocation-1.0.0", "outputSchema")


def allocation_with(status):
    return {"allOf": [ALLOCATION_OUT, {"properties": {"computationStatus": status}}]}


PROVISIONAL = allocation_with({"const": "computed_provisional"})
REVIEW = allocation_with({"enum": ["bargain_review_required", "blocked_unresolved_valuations"]})

MERGER_IN = record({
    "currency": CURRENCY, "minorDigits": DIGITS, "periodStart": DATE, "periodEndExclusive": DATE, "closingDate": DATE,
    "transactionPolicy": {"const": "new_100pct_acquisition_all_fees_expensed_no_tax_inference"},
    "buyer": record({"cashMinor": NONNEGATIVE, "otherAssetsMinor": NONNEGATIVE, "debtMinor": NONNEGATIVE,
                     "otherLiabilitiesMinor": NONNEGATIVE, "equityMinor": SIGNED, "units": POSITIVE, "unitPriceNumerator": POSITIVE,
                     "unitPriceDenominator": POSITIVE, "fullPeriodNetIncomeMinor": SIGNED,
                     "fullPeriodOperatingCashFlowMinor": SIGNED}),
    "target": record({"bookAssetsMinor": NONNEGATIVE, "bookLiabilitiesMinor": NONNEGATIVE, "bookEquityMinor": SIGNED,
                      "fullPeriodNetIncomeMinor": SIGNED, "fullPeriodOperatingCashFlowMinor": SIGNED}),
    "allocation": ALLOCATION_IN,
    "cashAssetIds": {"type": "array", "maxItems": 100, "uniqueItems": True, "items": ITEM_ID},
    "debtLiabilityIds": {"type": "array", "maxItems": 100, "uniqueItems": True, "items": ITEM_ID},
    "newDebtMinor": NONNEGATIVE, "existingCashUseMinor": NONNEGATIVE, "financingFeesMinor": NONNEGATIVE,
    "afterTaxInterestRatePpmPerPeriod": PPM, "afterTaxCashYieldPpmPerPeriod": PPM,
    "fullPeriodAfterTaxSynergyMinor": SIGNED, "fullPeriodAfterTaxStepupAmortizationMinor": NONNEGATIVE,
})
MERGER_META = {**meta("GF-M21", "merger-1.0.0"), "ownedPeriodFraction": ratio("positive")}
MERGER_COMPUTED = record({
    **MERGER_META, "purchaseAllocation": PROVISIONAL, "computationStatus": {"const": "computed_provisional"}, "fundingGapMinor": ZERO,
    "sourcesMinor": NONNEGATIVE, "cashUsesMinor": NONNEGATIVE, "retainedFinancingCashMinor": NONNEGATIVE,
    "sourcesUsesResidualMinor": ZERO,
    "closingBalanceSheet": record({"cashMinor": NONNEGATIVE, "otherAssetsMinor": NONNEGATIVE, "debtMinor": NONNEGATIVE,
                                   "otherLiabilitiesMinor": NONNEGATIVE, "equityMinor": SIGNED, "residualMinor": ZERO}),
    "newUnitsExact": ratio("nonnegative"), "closingUnitsExact": ratio("positive"), "weightedAverageUnitsExact": ratio("positive"),
    "proFormaNetIncomeExactMinor": ratio("signed"), "proFormaNetIncomeMinor": SIGNED,
    "proFormaOperatingCashFlowExactMinor": ratio("signed"), "netIncomeToOperatingCashBridgeMinor": ratio("signed"),
    "periodFinancingExpenseExactMinor": ratio("nonnegative"),
    "assumptionsStatus": {"const": "synergies_and_policy_inputs_not_observed_outcomes"},
})
MERGER_REVIEW = record({**MERGER_META, "purchaseAllocation": REVIEW,
                        "computationStatus": {"const": "blocked_purchase_accounting_review"}, "closingBalanceSheet": NULL})
MERGER_UNFUNDED = record({**MERGER_META, "purchaseAllocation": PROVISIONAL,
                          "computationStatus": {"const": "blocked_insufficient_funding"}, "fundingGapMinor": POSITIVE,
                          "closingBalanceSheet": NULL})
MERGER_CODES = ["ALLOCATION_CONTEXT", "ALLOCATION_ITEM_CLASSIFICATION", "BUYER_UNITS_PRICE", "EXISTING_CASH_EXCEEDED",
                "MERGER_PERIOD_POLICY", "STANDALONE_BALANCE_SHEET", "UNSUPPORTED_PREVIOUS_OR_NCI"]
ALLOCATION_CODES = ["DUPLICATE_ALLOCATION_ITEM", "PPA_ITEM_LIMIT", "PPA_POLICY_DATE", "UNRESOLVED_USEFUL_LIFE_POLICY"]

# --- GF-M22 accretion / dilution -----------------------------------------------------------------------------------
EPS = {"oneOf": [record({"unit": {"const": "currency_minor_per_weighted_share"}, "standalone": ratio(sign), "proForma": ratio("signed"),
                         "absoluteChange": ratio("signed"), "relativeChange": relative, "relativeChangeStatus": {"const": status}})
                 for sign, relative, status in (("positive", ratio("signed"), "defined"),
                                                ("signed", NULL, "undefined_zero_baseline"),
                                                ("signed", NULL, "undefined_negative_baseline"))]}
EPS["oneOf"][1]["properties"]["standalone"] = {"const": {"numerator": "0", "denominator": "1"}}
EPS["oneOf"][2]["properties"]["standalone"]["properties"]["numerator"] = {"type": "string", "pattern": "^-[1-9][0-9]*$"}
ACCRETION_META = meta("GF-M22", "accretion-dilution-1.0.0")
ACCRETION_COMPUTED = record({
    **ACCRETION_META, "merger": MERGER_COMPUTED, "computationStatus": {"const": "computed_provisional"}, "eps": EPS,
    "breakEvenFullPeriodAfterTaxSynergyMinor": ratio("signed"),
    "breakEvenEpsResidual": {"const": {"numerator": "0", "denominator": "1"}},
    "interpretation": {"const": "arithmetic_eps_comparison_not_economic_value"},
})
ACCRETION_BLOCKED = [record({**ACCRETION_META, "merger": bridge, "computationStatus": bridge["properties"]["computationStatus"], "eps": NULL})
                     for bridge in (MERGER_REVIEW, MERGER_UNFUNDED)]

# --- GF-M23 LBO ----------------------------------------------------------------------------------------------------
DEBT_IN = published("debt-1.0.0", "inputSchema")
# Unpaid interest or fees at entry are refused: the entry price has no term for them.
for arrears in ("openingUnpaidInterestMinor", "openingUnpaidFeesMinor"):
    DEBT_IN["properties"]["facilities"]["items"]["properties"][arrears] = ZERO
DEBT_OUT = published("debt-1.0.0", "outputSchema")
COVERED = {"allOf": [DEBT_OUT, {"properties": {"fundingStatus": {"const": "covered"}, "computationStatus": {"const": "computed"}}}]}
SHORTFALL = {"allOf": [DEBT_OUT, {"properties": {"fundingStatus": {"const": "shortfall"}}}]}
IRR = published("growth-equity-1.0.0", "outputSchema")["$defs"]["irr"]
LBO_IN = record({
    "debt": DEBT_IN, "entryEnterpriseValueMinor": NONNEGATIVE, "entryFeesMinor": NONNEGATIVE, "equityInvestmentMinor": NONNEGATIVE,
    "exitPeriodCount": {"type": "integer", "minimum": 1, "maximum": 120}, "exitEnterpriseValueMinor": NONNEGATIVE,
    "exitFeesMinor": NONNEGATIVE, "exitPrepaymentFeesMinor": NONNEGATIVE,
    "transactionPolicy": {"const": "cash_free_debt_free_no_interim_equity_flows"},
})


def lbo_meta(residual, schedule):
    return {**meta("GF-M23", "lbo-1.0.0"), "sourcesMinor": NONNEGATIVE, "usesMinor": SIGNED,
            "entryFundingResidualMinor": residual, "debtSchedule": schedule}


LBO_COMPUTED = record({
    **lbo_meta(ZERO, COVERED), "computationStatus": {"const": "computed"}, "exitDate": DATE,
    "exitAvailableMinor": NONNEGATIVE, "exitCostsPaidMinor": NONNEGATIVE, "creditorPayoutMinor": NONNEGATIVE,
    "unpaidCreditorMinor": NONNEGATIVE, "unpaidExitCostsMinor": NONNEGATIVE, "equityProceedsMinor": NONNEGATIVE,
    "exitResidualMinor": ZERO, "solvencyStatus": {"enum": ["covered", "insolvent"]},
    "sponsorCashFlows": {"type": "array", "minItems": 2, "maxItems": 2, "items": record({"date": DATE, "amountMinor": SIGNED})},
    "moic": {"anyOf": [ratio("nonnegative"), NULL]}, "irr": IRR,
    "debtServiceCoverage": {"type": "array", "minItems": 1, "maxItems": 120, "items": {"anyOf": [ratio("signed"), NULL]}},
    "returnInterpretation": {"const": "unobserved_scenario_not_investment_utility"},
})
NONZERO = {"type": "string", "pattern": "^-?[1-9][0-9]{0,18}$"}
LBO_BLOCKED = [record({**lbo_meta(residual, schedule), "computationStatus": {"const": status}, "equityProceedsMinor": NULL, "irr": NULL})
               for residual, schedule, status in ((NONZERO, DEBT_OUT, "blocked_entry_funding"), (ZERO, SHORTFALL, "blocked_debt_funding"))]
DEBT_CODES = json.loads((DECLARATIONS / "debt-1.0.0.json").read_text())["errors"]["modelCodes"]

RATES = "Integer parts per million, 0 to 1,000,000"
ONE_CURRENCY = "One caller-supplied currency with 0-6 minor digits, as canonical integer minor-unit strings within signed 64-bit range. No FX conversion."
RESEARCH = "on synthetic or permitted research data."
NO_ACTIVATION = "This declaration activates no registry version, catalogue availability, project grant, dataset binding or authorized execution."
DEAL_PROHIBITED = ["Presenting synergies, financing terms or fair values as observed or expected outcomes.",
                   "Accounting, tax, fairness or transaction advice on the basis of a result.",
                   "Use in a production or automated workflow without separate authorization."]
MERGER_HORIZON = ("One period of 1 to 366 days, start-inclusive and end-exclusive, with the closing date inside it. The target's results, "
                  "synergies, financing cost and new shares count for the days from closing to the period end, over the days of the period.")
MERGER_MISSING = ("Every input key is required and none defaults. A null fair value leaves the allocation unresolved and the result is "
                  "blocked_purchase_accounting_review with a null closing balance sheet. A funding gap is reported as fundingGapMinor "
                  "and never closed with an assumed source.")
SCHEMA_NOTE = "JSON Schema validates structure. The producer also enforces {}."

MODELS = [
    dict(name="merger-1.0.0", run=merger, experiment="GF-M21", issue=134, definition="model-merger-model", study="merger-2026-12-04",
         outcome="The supplied synthetic deals balance and reconcile under the registered exact-arithmetic criteria. No synergy, fair value, financing term or accounting treatment is validated.",
         separate=["merger-accrual-1.0.0 (gefi_quant.merger_accrual) and merger-forecast-1.0.0 (gefi_quant.merger_forecast) are separate versions; this declaration and the GF-M21 v1 result do not cover them."],
         units={"money": ONE_CURRENCY, "rates": f"{RATES}, after tax and for the whole period, not a year.",
                "shares": "The buyer's units are whole. New units are the stock consideration over the unit price, kept as an exact fraction."},
         horizon=MERGER_HORIZON,
         rounding="Results marked Exact are exact fractions as numerator/denominator strings. proFormaNetIncomeMinor is that fraction rounded once, half-even, to a minor unit. Balance-sheet amounts are exact integers. No floating point.",
         missing=MERGER_MISSING,
         use=f"Combine a buyer and a fully acquired target at closing, and report sources and uses, the closing balance sheet, share count and the period's net income and operating cash flow, {RESEARCH}",
         limits=["New acquisitions of 100% only. A noncontrolling or previously held interest is refused, not approximated.",
                 "Synergies, financing rates, step-up amortization and fair values are supplied. The step-up amortization is not taken from the allocation's schedule. All fees are expensed and no tax effect is inferred.",
                 "New units may be fractional; the model does not round a share issue.",
                 SCHEMA_NOTE.format("balanced books, dates in order, one currency and closing date in the allocation, item ids that exist in the allocation, cash use within the buyer's cash, and signed 64-bit sums"),
                 "The registered GF-M21 v1 result covers 9 frozen synthetic cases and a perturbation grid. It is not evidence on real transactions and carries no predictive or investment meaning.",
                 NO_ACTIVATION],
         codes={"modelCodes": MERGER_CODES, "allocationCodes": ALLOCATION_CODES, "sharedCodes": sorted([*SHARED, "DATE_RANGE", "LEDGER_ID"])},
         input=MERGER_IN, output={"oneOf": [MERGER_COMPUTED, MERGER_REVIEW, MERGER_UNFUNDED]}),
    dict(name="accretion-dilution-1.0.0", run=accretion_dilution, experiment="GF-M22", issue=135, definition="model-accretion-dilution",
         study="accretion-dilution-2026-12-04",
         outcome="Earnings per share of the supplied synthetic deals reconcile under the registered exact-arithmetic criteria. No synergy, forecast or value creation is validated.",
         separate=["accretion-dated-shares-1.0.0, accretion-dated-sensitivity-1.0.0, accretion-forecast-1.0.0 and accretion-sensitivity-1.0.0 are separate versions; this declaration and the GF-M22 v1 result do not cover them."],
         units={"money": ONE_CURRENCY, "earningsPerShare": "Exact minor currency units per weighted share. relativeChange is a ratio, not a percentage.",
                "rates": f"{RATES}, after tax and for the whole period, not a year."},
         horizon=MERGER_HORIZON,
         rounding="Every per-share figure and the break-even synergy is an exact fraction as numerator/denominator strings. Nothing is rounded and no floating point is used.",
         missing=MERGER_MISSING + " Then eps is null. relativeChange is null, with its status, when standalone earnings per share are zero or negative; the absolute change is still given.",
         use=f"Compare a buyer's standalone and pro-forma earnings per share for one supplied deal, with the full-period after-tax synergy at which they are equal, {RESEARCH}",
         limits=["Higher earnings per share are not value creation, and the model says so in interpretation.",
                 "It uses merger-1.0.0 and has every limit of that model: 100% acquisitions, supplied synergies, financing and fair values, all fees expensed, no tax inference.",
                 "The break-even synergy is for a full period. A deal that closes late needs a larger one, because fewer days carry it.",
                 SCHEMA_NOTE.format("the rules of merger-1.0.0"),
                 "The registered GF-M22 v1 result covers 8 frozen synthetic cases and a perturbation grid. It is not evidence on real transactions and carries no predictive or investment meaning.",
                 NO_ACTIVATION],
         codes={"modelCodes": MERGER_CODES, "allocationCodes": ALLOCATION_CODES, "sharedCodes": sorted([*SHARED, "DATE_RANGE", "LEDGER_ID"])},
         input=record({"transaction": MERGER_IN}), output={"oneOf": [ACCRETION_COMPUTED, *ACCRETION_BLOCKED]}),
    dict(name="lbo-1.0.0", run=lbo, experiment="GF-M23", issue=136, definition="model-lbo-model", study="lbo-2026-12-04",
         outcome="The supplied synthetic buyouts reconcile from entry to exit under the registered criteria. No exit value, debt term or return is validated.",
         separate=[],
         units={"money": ONE_CURRENCY, "rates": "Debt rates are integer parts per million per year, as in debt-1.0.0.",
                "returns": "moic is an exact fraction. irr.annualRate is a decimal annual rate on ACT/365F, with its bracket."},
         horizon="1-120 contiguous debt periods of 1-366 days. The exit is at the end of period exitPeriodCount, and later periods are ignored.",
         rounding="Money is exact integers after the debt engine's own rounding. moic and debtServiceCoverage are exact fractions. The IRR is found by bisection to a bracket of 1e-12 and a residual of 1e-8 minor units.",
         missing="Every input key is required and none defaults. When sources and uses differ (blocked_entry_funding) or the debt cannot be paid (blocked_debt_funding), proceeds and irr are null. moic is null without an equity investment, and coverage is null in a period without debt service. An IRR that does not exist carries its reason.",
         use=f"Follow a supplied buyout from entry funding through its debt schedule to a supplied exit value, and report exit proceeds, multiple, IRR and debt service coverage, {RESEARCH}",
         limits=["The exit value is supplied, not forecast. A return is a scenario result, not an expected one.",
                 "Two sponsor cash flows only: the investment and the exit proceeds. There are no dividends, follow-on equity or management fees.",
                 "Exit costs are paid before lenders. An exit that does not cover them or the debt is computed, with solvencyStatus insolvent. Read it before the return.",
                 "Debt terms have the limits of debt-1.0.0, and covenants are not evaluated. Unpaid interest or fees at entry are refused.",
                 SCHEMA_NOTE.format("contiguous periods, facility and rate-path rules, an exit within the supplied periods, and signed 64-bit sums. It reads debt periods only up to the exit, while the schema also checks the later ones"),
                 "The registered GF-M23 v1 result covers 7 frozen synthetic cases and a perturbation grid. It is not evidence on real transactions and carries no predictive or investment meaning.",
                 NO_ACTIVATION],
         codes={"modelCodes": ["ENTRY_DEBT_ARREARS", "EXIT_PERIOD", "LBO_POLICY"], "debtCodes": DEBT_CODES, "sharedCodes": SHARED},
         input=LBO_IN, output={"oneOf": [LBO_COMPUTED, *LBO_BLOCKED]}),
]


def example_transaction():
    """A half-year deal paid with cash and stock. The declaration test works it out by hand."""
    return {
        "currency": "EUR", "minorDigits": 2, "periodStart": "2027-01-01", "periodEndExclusive": "2027-12-27", "closingDate": "2027-06-30",
        "transactionPolicy": "new_100pct_acquisition_all_fees_expensed_no_tax_inference",
        "buyer": {"cashMinor": "9000", "otherAssetsMinor": "21000", "debtMinor": "8000", "otherLiabilitiesMinor": "2000",
                  "equityMinor": "20000", "units": "1000", "unitPriceNumerator": "25", "unitPriceDenominator": "1",
                  "fullPeriodNetIncomeMinor": "3000", "fullPeriodOperatingCashFlowMinor": "3600"},
        "target": {"bookAssetsMinor": "6000", "bookLiabilitiesMinor": "2500", "bookEquityMinor": "3500",
                   "fullPeriodNetIncomeMinor": "900", "fullPeriodOperatingCashFlowMinor": "1100"},
        "allocation": {
            "currency": "EUR", "minorDigits": 2, "valuationDate": "2027-06-30", "amortizationStartDate": "2027-07-01", "horizonMonths": 2,
            "measurementPolicy": "supplied_fair_values_and_deferred_tax_no_jurisdiction_inference",
            "cashConsiderationMinor": "5000", "stockFairValueMinor": "5000", "contingentFairValueMinor": "300",
            "noncontrollingFairValueMinor": "0", "previousInterestFairValueMinor": "0", "transactionExpenseMinor": "120",
            "deferredTaxLiabilityMinor": "200",
            "assets": [{"id": "cash", "fairValueMinor": "800", "taxBaseMinor": "800", "amortizationPolicy": "none", "usefulLifeMonths": None},
                       {"id": "brand", "fairValueMinor": "6400", "taxBaseMinor": "5200", "amortizationPolicy": "straight_line_month_end",
                        "usefulLifeMonths": 80}],
            "liabilities": [{"id": "loan", "fairValueMinor": "1500"}, {"id": "payables", "fairValueMinor": "1000"}]},
        "cashAssetIds": ["cash"], "debtLiabilityIds": ["loan"],
        "newDebtMinor": "4000", "existingCashUseMinor": "1200", "financingFeesMinor": "60",
        "afterTaxInterestRatePpmPerPeriod": 50000, "afterTaxCashYieldPpmPerPeriod": 10000,
        "fullPeriodAfterTaxSynergyMinor": "400", "fullPeriodAfterTaxStepupAmortizationMinor": "160",
    }


def example_buyout():
    """Two years, one term loan with a full cash sweep, sold for more than it cost."""
    def year(start, end, cash):
        return {"startDate": start, "endExclusive": end, "operatingCashFlowMinor": cash,
                "actions": [{"facilityId": "senior", "drawMinor": "0", "scheduledPrincipalMinor": "500", "fixedFeeMinor": "0"}]}
    return {
        "debt": {
            "currency": "EUR", "minorDigits": 2, "openingCashMinor": "200", "reserveCashMinor": "200", "sweepPpm": 1000000,
            "waterfall": "facility_priority_fees_interest_principal_then_sweep",
            "facilities": [{"id": "senior", "kind": "term", "priority": 0, "commitmentMinor": "6000", "openingPrincipalMinor": "6000",
                            "openingUnpaidInterestMinor": "0", "openingUnpaidFeesMinor": "0", "drawPolicy": "none", "prepayAllowed": True,
                            "maturityDate": "2032-01-01", "referenceFloorPpm": 0, "spreadPpm": 30000, "undrawnFeePpm": 0,
                            "dayCount": "ACT/365F", "ratePath": [{"effectiveDate": "2025-01-01", "referenceRatePpm": 20000}],
                            "prepaymentFeePolicy": "none", "interestCapitalization": "none", "arrearsPolicy": "stop_on_missed_mandatory"}],
            "periods": [year("2025-01-01", "2026-01-01", "1300"), year("2026-01-01", "2027-01-01", "1250")]},
        "entryEnterpriseValueMinor": "9600", "entryFeesMinor": "200", "equityInvestmentMinor": "4000", "exitPeriodCount": 2,
        "exitEnterpriseValueMinor": "11000", "exitFeesMinor": "150", "exitPrepaymentFeesMinor": "50",
        "transactionPolicy": "cash_free_debt_free_no_interim_equity_flows",
    }


EXAMPLES = {"merger-1.0.0": example_transaction, "accretion-dilution-1.0.0": lambda: {"transaction": example_transaction()},
            "lbo-1.0.0": example_buyout}


def pin(path):
    return {"path": path, "sha256": sha256((PLATFORM / path).read_bytes()).hexdigest()}


def closure(relative):
    report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(QUANT), relative], check=True,
                            capture_output=True, text=True).stdout
    return sorted(f"services/quant-engine/{path}" for path in json.loads(report)[relative])


def declaration(m):
    module = m["run"].__module__
    relative = module.replace(".", "/") + ".py"
    studies = "services/quant-engine/tests/reference_studies"
    registered = {
        "version": "v1", "profile": m["study"], "protocol": pin(f"evaluation/gfm_protocols/{m['experiment']}.json"),
        "inputs": pin(f"{studies}/{m['study']}-inputs.json"), "observations": pin(f"{studies}/{m['study']}-observed.json"),
        "outcome": "passed", "outcomeMeaning": m["outcome"],
        "execution": "Retained registered result is separate from per-call experimentStatus:not_run; replays do not register new attempts.",
        **({"separateProducers": m["separate"]} if m["separate"] else {})}
    return {
        "declaration": "model-version-declaration", "modelDefinitionId": m["definition"], "experimentId": m["experiment"], "issue": m["issue"],
        "owner": OWNER,
        "producer": {"version": m["name"], "modelVersionId": m["name"].replace(".", "_"), "module": module,
                     "entry": f"{module}.{m['run'].__name__}", **pin(f"services/quant-engine/{relative}"),
                     "dependencies": [pin(path) for path in closure(relative)]},
        "evidence": {"registered": registered}, "capability": "deterministic", "dataRequirement": "none", "units": m["units"],
        "horizon": m["horizon"], "rounding": m["rounding"], "missingValues": m["missing"], "permittedUse": [m["use"]],
        "prohibitedUses": DEAL_PROHIBITED, "limitations": m["limits"], "proof": "unsupported_complete_workload",
        "errors": {"representation": REPRESENTATION, **m["codes"]},
        "inputSchema": {"$schema": DRAFT, **m["input"]}, "outputSchema": {"$schema": DRAFT, **m["output"]},
    }


def documents():
    for m in MODELS:
        yield f"{m['name']}.json", declaration(m)
        supplied = EXAMPLES[m["name"]]()
        yield f"{m['name']}-example.json", {"input": supplied, "output": m["run"](deepcopy(supplied))}


def text(document):
    return json.dumps(document, indent=2, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(text(document))
