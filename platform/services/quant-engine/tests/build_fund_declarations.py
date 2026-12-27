"""Write the GF-M33 venture portfolio declaration and its worked example, and pin GF-M40's registered experiment (#146, #152).

The rules, schemas and owner of fund-performance-1.0.1 were approved in #1247 and stay as they are.
Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_fund_declarations.py
"""
from copy import deepcopy
import json

from build_deal_model_declarations import CURRENCY, DATE, DECLARATIONS, DIGITS, DRAFT, ITEM_ID, NONNEGATIVE, NULL, POSITIVE, SIGNED, ZERO, meta, pin, ratio, record, text
from build_venture_declarations import BOOLEAN, MONEY, STUDIES, declared, either, rows, whole
from gefi_quant.fund_performance_101 import fund_performance
from gefi_quant.vc_portfolio import vc_portfolio

ACCOUNTING = "whole_as_converted_units_no_fund_fees"
NUMBER = {"type": "number", "exclusiveMinimum": -1}
DECIMAL = {"type": "string", "pattern": "^-?[0-9]+(\\.[0-9]+)?(E[+-]?[0-9]+)?$", "maxLength": 200}
VINTAGE = whole(1900, 9999)
MARK_AGE = whole(0, 3660)
STALE = {"enum": ["block", "allow_with_warning"]}


def by_name(names, item):
    return {"type": "object", "propertyNames": names, "additionalProperties": item}


# --- Yearly returns of dated money ---------------------------------------------------------------------------------
GRID = {"method": {"const": "all_roots_exact_sparse_day_polynomial"}, "dayCount": {"const": "ACT/365F"}, "gridDays": whole(1, 3652058), "polynomialDegree": whole(2, 3652058),
        "signChanges": whole(2, 1000), "distinctRoots": {"const": True}, "annualRateUnit": {"const": "annual_ratio"}, "domain": {"const": "all_finite_real_rates_greater_than_minus_one"}}
SINGLE = {"method": {"const": "single_sign_change_ACT_365F"}}
ROOT = record({
    "annualRate": either(NUMBER, NULL), "annualRateApproxDecimal": either(DECIMAL, NULL), "logOnePlusAnnualRateApprox": DECIMAL,
    "rateDisplayEncoding": {"enum": ["json_number_and_decimal", "decimal_only"]}, "annualLowerApproxDecimal": DECIMAL, "annualUpperApproxDecimal": DECIMAL,
    "annualRangeWidthApprox": DECIMAL, "annualizationPrecisionDigits": {"const": 80}, "annualizationIsNumericalApproximation": {"const": True},
    "gridRateLowerExact": ratio("signed"), "gridRateUpperExact": ratio("signed"), "npvResidualExactMinor": ratio("signed"),
    "precisionStatus": {"enum": ["within_declared_limits", "inconclusive"]}})
SOLVED = {**GRID, "gridRateBracketTolerance": {"const": "0." + "0" * 35 + "1"}, "annualRangeWidthLimit": {"const": "1e-10"}, "npvResidualAbsoluteLimitMinor": {"const": "1e-8"}}
RETURN = either(
    record({"status": {"const": "unique"}, "annualRate": NUMBER, "dayCount": {"const": "ACT/365F"}, "lowerAnnualRate": DECIMAL, "upperAnnualRate": DECIMAL, "npvResidualMinor": DECIMAL,
            "iterations": whole(1, 256), "rateAbsoluteTolerance": {"const": "1e-12"}, "npvAbsoluteToleranceMinor": {"const": "1e-8"},
            "logOnePlusRateBounds": {"const": ["-32", "32"]}, **SINGLE}),
    record({"status": {"const": "undefined"}, "reason": {"enum": ["identically_zero_cashflows", "no_opposite_sign_cashflows"]}, "annualRate": NULL, **SINGLE}),
    record({"status": {"const": "inconclusive"}, "reason": {"enum": ["root_outside_declared_log_rate_bounds", "iteration_or_residual_limit"]}, "annualRate": NULL, **SINGLE}),
    record({**SOLVED, "status": {"const": "unique"}, "reason": NULL, "annualRate": either(NUMBER, NULL), "roots": rows(ROOT, 1, 1), "exactDistinctRootCount": {"const": 1}}),
    record({**SOLVED, "status": {"const": "multiple"}, "reason": NULL, "annualRate": NULL, "roots": rows(ROOT, 2, 12), "exactDistinctRootCount": whole(2, 12)}),
    record({**SOLVED, "status": {"const": "none"}, "reason": {"const": "no_finite_real_irr"}, "annualRate": NULL, "roots": rows(ROOT, 0, 0), "exactDistinctRootCount": {"const": 0}}),
    record({**SOLVED, "status": {"const": "inconclusive"}, "reason": {"const": "annualization_or_residual_precision_limit"}, "annualRate": NULL, "roots": rows(ROOT, 1, 12), "exactDistinctRootCount": whole(1, 12)}),
    record({**GRID, "status": {"const": "inconclusive"}, "reason": {"const": "exact_root_isolation_limit"}, "annualRate": NULL, "roots": rows(ROOT, 0, 0)}),
    record({**GRID, "status": {"const": "unavailable"}, "reason": {"const": "sparse_day_polynomial_degree_limit"}, "annualRate": NULL, "roots": rows(ROOT, 0, 0)}))
MULTIPLE = either(record({"status": {"const": "finite"}, **ratio("nonnegative")["properties"]}), record({"status": {"const": "undefined"}, "reason": {"const": "zero_paid_in"}}))
METRICS = record({"dpi": MULTIPLE, "rvpi": MULTIPLE, "tvpi": MULTIPLE, "irr": RETURN,
                  "tvpiResidual": either(record({"numerator": ZERO, "denominator": {"const": "1"}}), NULL)})

# --- GF-M33 venture portfolio --------------------------------------------------------------------------------------
MOVE = record({"id": ITEM_ID, "date": DATE, "amountMinor": NONNEGATIVE})
PORTFOLIO_IN = record({
    "currency": CURRENCY, "minorDigits": DIGITS, "startDate": DATE, "asOfDate": DATE, "openingCashMinor": NONNEGATIVE,
    "fundingEvents": rows(MOVE, 0, 1000), "lpDistributions": rows(MOVE, 0, 1000), "maxMarkAgeDays": MARK_AGE, "stalePolicy": STALE, "accountingPolicy": {"const": ACCOUNTING},
    "positions": rows(record({
        "id": ITEM_ID, "currency": CURRENCY, "minorDigits": DIGITS, "sector": ITEM_ID, "vintage": VINTAGE,
        "events": rows(record({"id": ITEM_ID, "date": DATE, "kind": {"enum": ["invest", "sell", "dividend", "write_off"]}, "shares": NONNEGATIVE, "amountMinor": NONNEGATIVE}), 0, 1000),
        "mark": record({"id": ITEM_ID, "date": DATE, "valueMinor": NONNEGATIVE, "companyFullyDilutedUnits": NONNEGATIVE})}), 0, 500),
    "fxQuotes": rows(record({"id": ITEM_ID, "currency": CURRENCY, "date": DATE, "baseMinorPerForeignMinorNumerator": POSITIVE, "baseMinorPerForeignMinorDenominator": POSITIVE}), 0, 2000),
})
PORTFOLIO_OUT = record({
    **meta("GF-M33", "vc-portfolio-1.0.0"),
    "positions": rows(record({
        "id": ITEM_ID, "sector": ITEM_ID, "vintage": VINTAGE, "units": NONNEGATIVE, "ownership": either(ratio("nonnegative"), NULL), "markId": ITEM_ID, "markAgeDays": {"type": "integer", "minimum": 0},
        "stale": BOOLEAN, "navMinor": NONNEGATIVE, "paidInMinor": NONNEGATIVE, "distributedMinor": NONNEGATIVE, "metrics": METRICS,
        "trace": rows(record({"eventId": ITEM_ID, "date": DATE, "closingUnits": NONNEGATIVE, "baseAmountMinor": NONNEGATIVE}), 0, 1000)}), 0, 500),
    "holdingNavMinor": NONNEGATIVE, "fundCashMinor": SIGNED, "fundNavMinor": NONNEGATIVE, "fundMetrics": METRICS,
    "cashPoints": rows(record({"date": DATE, "kind": {"enum": ["opening", "posting"]}, "cashMinor": SIGNED}), 1, 502001),
    "fundingStatus": {"enum": ["funded", "unfunded"]}, "cashResidualMinor": ZERO, "navResidualMinor": ZERO, "staleHoldingNavShare": either(ratio("nonnegative"), NULL),
    "sectorNavMinor": by_name(ITEM_ID, NONNEGATIVE), "fxQuoteIdsUsed": {**rows(ITEM_ID, 0, 2000), "uniqueItems": True},
    "vintageNavMinor": by_name({"pattern": "^[0-9]{4}$"}, NONNEGATIVE), "metricBasis": {"const": "gross_no_fund_fees_net_metrics_unavailable"},
    "benchmark": {"const": {"status": "unavailable", "reason": "no_approved_cohort"}},
})


def portfolio_declaration():
    return declared(
        "vc-portfolio-1.0.0", "GF-M33", 146, "model-vc-portfolio-tracker", "vc_portfolio", "vc_portfolio", "vc-portfolio-s04-2026-12-04",
        "The registered experiment recomputed made-up portfolios by another exact method and got the same balances, multiples and returns. It did not compare a result with an audited report.",
        PORTFOLIO_IN, PORTFOLIO_OUT,
        ["DATED_FX_REQUIRED", "DUPLICATE_FX_ID", "DUPLICATE_POSITION", "EVENT_LIMIT", "EXIT_UNITS_OR_WRITEOFF", "FLOW_LIMIT", "FUND_FLOW_ID_OR_DATE", "FX_LIMIT", "FX_QUOTE_DOMAIN",
         "LEDGER_ID", "MARK_UNITS_OR_DATE", "NEGATIVE_FUND_NET_ASSETS", "PORTFOLIO_POLICY", "POSITION_EVENT_ORDER", "POSITION_LIMIT", "POSITIVE_UNITS_REQUIRED", "STALE_MARK",
         "STALE_POLICY", "UNSUPPORTED_SECURITY_EVENT"],
        units={
            "money": MONEY,
            "positionMoney": "Events and marks of a position are in the minor units of the currency of that position. The results are in minor units of the currency of the fund.",
            "exchangeRate": "A rate is an exact fraction: minor units of the fund's currency for one minor unit of the other currency, on one date.",
            "multiples": "dpi, rvpi and tvpi are exact fractions of all money paid in. A tvpi of 2 means twice the money.",
            "returns": "annualRate is a decimal rate per year on ACT/365F: 0.1 is 10 percent.",
            "shares": "Shares and units are whole numbers, written as text.",
            "ownership": "Ownership and staleHoldingNavShare are exact fractions from 0 to 1.",
            "counts": "markAgeDays, maxMarkAgeDays and vintage are whole numbers of days and a year."},
        horizon="From startDate to asOfDate. A mark counts at its value on asOfDate, and its age is shown.",
        rounding="An amount in another currency rounds half to even to one minor unit of the fund's currency, record by record. Multiples and ownership stay exact.",
        missingValues="Every field is required. A rate is needed for every date with money in another currency and is never carried over from another day. Multiples have no value when nothing was paid in. A return that does not exist, or cannot be found, is null with a reason.",
        permittedUse=["Add up supplied holdings, payments and marks of a fund into cash, value, multiples and returns, for planning and review."],
        prohibitedUses=["Reporting fund performance to investors, regulators or the public without qualified human review.", "Reading the result as performance after fees, or as proof that a mark is right."],
        limitations=[
            "The holdings, payments and marks are typed in. Nobody checked them against bank or share records.",
            "Fund fees, expenses and carry are not part of the result, so it is before fees.",
            "Units count as common shares after conversion. Preferred rights must be worked out before.",
            "With several changes between money in and money out, there can be several returns or none. All are listed when the dates fit at most twelve equal steps. Otherwise none is given.",
            "The value of a sector or a year of investment adds up supplied marks. It is no measure of risk.",
            "No benchmark is supplied, so the result does not say whether the fund did well.",
            "The names of positions and sectors are stored with the run. Use codes and not the names of people."])


def portfolio_example():
    """A made-up fund with a dollar holding that was partly sold, a euro holding and one that was written off."""
    def move(name, day, amount):
        return {"id": name, "date": day, "amountMinor": amount}

    def event(name, day, kind, shares, amount):
        return {"id": name, "date": day, "kind": kind, "shares": shares, "amountMinor": amount}

    def position(name, currency, sector, vintage, mark, *events):
        day, value, diluted = mark
        return {"id": name, "currency": currency, "minorDigits": 2, "sector": sector, "vintage": vintage, "events": list(events),
                "mark": {"id": f"{name}-mark", "date": day, "valueMinor": value, "companyFullyDilutedUnits": diluted}}

    def rate(name, day, numerator, denominator):
        return {"id": name, "currency": "EUR", "date": day, "baseMinorPerForeignMinorNumerator": numerator, "baseMinorPerForeignMinorDenominator": denominator}
    return {
        "currency": "USD", "minorDigits": 2, "startDate": "2024-01-01", "asOfDate": "2026-12-31", "openingCashMinor": "0",
        "fundingEvents": [move("call-1", "2024-01-15", "600000000"), move("call-2", "2025-01-15", "400000000")],
        "lpDistributions": [move("payout-1", "2026-07-01", "200000000")],
        "maxMarkAgeDays": 180, "stalePolicy": "allow_with_warning", "accountingPolicy": ACCOUNTING,
        "positions": [
            position("company-a", "USD", "software", 2024, ("2026-12-31", "450000000", "10000000"),
                     event("buy", "2024-02-01", "invest", "1000000", "300000000"), event("part-sale", "2026-06-15", "sell", "400000", "240000000")),
            position("company-b", "EUR", "health", 2025, ("2026-06-30", "300000000", "8000000"), event("buy", "2025-02-01", "invest", "800000", "250000000")),
            position("company-c", "USD", "software", 2024, ("2026-03-31", "0", "5000000"),
                     event("buy", "2024-03-01", "invest", "500000", "100000000"), event("closed", "2026-03-31", "write_off", "500000", "0"))],
        "fxQuotes": [rate("eur-2025-02-01", "2025-02-01", "26", "25"), rate("eur-2026-06-30", "2026-06-30", "11", "10")],
    }


# --- GF-M40 fund performance ---------------------------------------------------------------------------------------
PERFORMANCE_STUDY = "fund-performance-101-2026-12-27"
OLD_LIMITS = {"No benchmark, currency conversion or mark validation. No API route runs this version.": "No benchmark, currency conversion or mark validation.",
              "GF-M40 has no registered experiment, and complete-workload proof is unsupported.": "Complete-workload proof is unsupported."}


def performance_declaration():
    """The approved declaration with its registered experiment. Nothing else changes, and a second run gives the same file."""
    document = json.loads((DECLARATIONS / "fund-performance-1.0.1.json").read_text())
    kept = {key: value for key, value in document["evidence"].items() if key not in ("registered", "experimentStatus")}
    document["evidence"] = {"registered": {
        "version": "v1", "profile": PERFORMANCE_STUDY, "protocol": pin("evaluation/gfm_protocols/GF-M40.json"),
        "inputs": pin(f"{STUDIES}/{PERFORMANCE_STUDY}-inputs.json"), "observations": pin(f"{STUDIES}/{PERFORMANCE_STUDY}-observed.json"), "outcome": "passed",
        "outcomeMeaning": "The registered experiment recomputed made-up fund records by another exact method and got the same multiples and returns. It did not compare a result with an audited report.",
        "execution": "Retained registered result is separate from per-call experimentStatus:not_run; replays do not register new attempts."}, **kept}
    document["limitations"] = [OLD_LIMITS.get(line, line) for line in document["limitations"]]
    return document


VERSIONS = {"vc-portfolio-1.0.0": (portfolio_declaration, portfolio_example, vc_portfolio), "fund-performance-1.0.1": (performance_declaration, None, fund_performance)}


def documents():
    yield "vc-portfolio-1.0.0.json", portfolio_declaration()
    yield "vc-portfolio-1.0.0-example.json", {"input": portfolio_example(), "output": vc_portfolio(deepcopy(portfolio_example()))}
    yield "fund-performance-1.0.1.json", performance_declaration()


def written(file, document):
    """fund-performance-1.0.1 keeps the layout of its approved file."""
    return json.dumps(document, indent=1) + "\n" if file == "fund-performance-1.0.1.json" else text(document)


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(written(file, document))
