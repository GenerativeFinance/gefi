"""Read existing GF-M42 results against supplied inputs; no producer execution.

Reuses the admitted independent arithmetic measurements. This research readback
is not an interest repricer, authorization boundary or lender-policy approval.
"""
from copy import deepcopy
from fractions import Fraction
import json

import gfm_experiments  # Establish the existing quant-engine import path.
from gefi_quant.cash import amount
from gfm_s03_project import (operating_cfads, paid_total, unpaid_total, pf_cash,
                            pf_flows, pf_coverage, pf_reserve, roll_forward_residual)

VERSION = "project-finance-readback-1.0.0"


def _coverage(value, threshold, phase, principal):
    """Absence never supplies a numeric zero or a covenant pass."""
    if phase == "construction":
        assessment = "not_tested_construction"
    elif value["status"] != "finite":
        assessment = "not_applicable_no_debt" if principal == 0 else "unavailable"
    else:
        ratio = Fraction(int(value["numerator"]), int(value["denominator"]))
        assessment = "breach" if ratio < Fraction(threshold, 1_000_000) else "meets_declared_minimum"
    return {"value": deepcopy(value) if value["status"] == "finite" else None,
            "sourceStatus": value["status"], "reason": value.get("reason"),
            "minimumPpm": threshold, "assessment": assessment}


def readback(config, result):
    """Fail on invalid/inconsistent result, otherwise return dated review facts.

    Expected input must be obtained independently. Validated cash movements use
    reported paid obligations; interest accrual is not independently repriced.
    Reserve movements are NET designations within cash, not extra cash flows.
    A legacy aggregate covenant label is retained but never substitutes for the
    separate ratio assessments, especially in a drawn-loan grace period.
    """
    checks, trace, warnings = [], [], []

    def check(name, actual, expected):
        checks.append({"id": name, "actual": actual, "expected": expected,
                       "matches": type(actual) is type(expected) and actual == expected})

    try:
        if len(json.dumps(result, allow_nan=False)) > 8_388_608:
            raise ValueError("result exceeds research readback size limit")
        for key, expected in (
            ("cfadsDefinition", "revenue_minus_cash_opex_tax_wc_maintenance_capex"),
            ("dscrDefinition", "cfads_over_due_interest_and_mandatory_principal_excludes_fees_sweep"),
            ("llcrDefinition", "portfolio_operation_cfads_to_latest_current_loan_maturity_over_drawn_principal"),
            ("reservePolicy", "available_for_mandatory_service_refill_before_distributions"),
        ):
            check(key, config[key], expected)
        for key, expected in (("model", "GF-M42"), ("modelVersion", "project-finance-1.0.0"),
                              ("currency", config["currency"]), ("minorDigits", config["minorDigits"])):
            check(key, result[key], expected)
        periods = result["periods"]
        if not isinstance(periods, list) or not 1 <= len(periods) <= len(config["periods"]) <= 120:
            raise ValueError("invalid output period count")
        cfads = [operating_cfads(p) for p in config["periods"]]
        loans = {f["id"]: f for f in config["facilities"]}
        previous_cash, target = amount(config["openingCashMinor"]), amount(config["reserveCashMinor"])
        for index, period in enumerate(periods):
            source, debt = config["periods"][index], period["debt"]
            rows = debt["facilities"]
            prefix = f"period.{index}."
            check(prefix+"facilityRoster", sorted(f["facilityId"] for f in rows), sorted(loans))
            for key in ("startDate", "endExclusive", "phase"):
                check(prefix+key, period[key], source[key])
            for key in ("startDate", "endExclusive"):
                check(prefix+"debt."+key, debt[key], source[key])
            check(prefix+"cfads", amount(period["cfadsMinor"]), cfads[index])
            draws = sum(amount(f["drawMinor"]) for f in rows)
            paid = sum(paid_total(f) for f in rows)
            service = sum(amount(f["interestDueMinor"])+amount(f["mandatoryPrincipalDueMinor"]) for f in rows)
            principal = sum(amount(f["principalBeforePaymentMinor"]) for f in rows)
            unpaid = unpaid_total(rows)
            closing, distribution = amount(period["closingCashMinor"]), amount(period["sponsorDistributionMinor"])
            for f in rows:
                check(prefix+f["facilityId"]+".maturity", f["maturityDate"], loans[f["facilityId"]]["maturityDate"])
                check(prefix+f["facilityId"]+".principalBeforePayment", amount(f["principalBeforePaymentMinor"]), amount(f["openingPrincipalMinor"])+amount(f["drawMinor"]))
                for due, paid_key, remaining in (("interestDueMinor", "interestPaidMinor", "unpaidInterestMinor"),
                                                ("feesDueMinor", "feesPaidMinor", "unpaidFeesMinor")):
                    check(prefix+f["facilityId"]+remaining, amount(f[remaining]), amount(f[due])-amount(f[paid_key]))
            for key, expected in (("openingCashMinor", previous_cash), ("drawsMinor", draws), ("cashPaidMinor", paid),
                                  ("closingCashMinor", closing+distribution), ("unpaidMandatoryMinor", unpaid),
                                  ("operatingCashFlowMinor", cfads[index]-amount(source["constructionCapexMinor"])+amount(source["equityContributionMinor"]))):
                check(prefix+"debt."+key, amount(debt[key]), expected)
            check(prefix+"cashTrap", period["cashTrap"], period["covenantStatus"] in ("breach", "unavailable", "not_tested_construction") or amount(period["fundingShortfallMinor"]) > 0)
            if service == 0:
                check(prefix+"undefinedDscr", period["dscr"], {"status": "undefined", "reason": "zero_debt_service"})
            if principal == 0:
                check(prefix+"undefinedLlcr", period["llcr"], {"status": "undefined", "reason": "zero_drawn_principal"})
            cover = {key: _coverage(period[key], config[key+"MinimumPpm"], source["phase"], principal) for key in ("dscr", "llcr")}
            assessment = ("not_tested_construction" if source["phase"] == "construction" else
                          "breach" if any(v["assessment"] == "breach" for v in cover.values()) else
                          "unavailable" if any(v["assessment"] == "unavailable" for v in cover.values()) else
                          "not_applicable_no_debt" if principal == 0 and service == 0 else "meets_declared_minima")
            if assessment == "unavailable" and period["covenantStatus"] == "compliant_with_declared_definitions":
                warnings.append({"date": source["endExclusive"], "code": "legacy_undefined_coverage_compliance",
                                 "dependency": "Reviewed zero-service/grace covenant applicability and distribution terms; raw kernel label is not a complete coverage pass."})
            opening_reserve, closing_reserve = min(target, max(0, previous_cash)), amount(period["closingReserveMinor"])
            trace.append({"startDate": source["startDate"], "endExclusive": source["endExclusive"], "phase": source["phase"],
                          "openingCashMinor": str(previous_cash), "cfadsMinor": str(cfads[index]),
                          "constructionCapexMinor": source["constructionCapexMinor"], "equityContributionMinor": source["equityContributionMinor"],
                          "drawsMinor": str(draws), "interestPaidMinor": str(sum(amount(f["interestPaidMinor"]) for f in rows)),
                          "feesPaidMinor": str(sum(amount(f["feesPaidMinor"]) for f in rows)),
                          "principalPaidMinor": str(sum(amount(f["mandatoryPrincipalPaidMinor"])+amount(f["sweepPrincipalPaidMinor"]) for f in rows)),
                          "unpaidServiceMinor": str(unpaid), "reserveDeficitMinor": period["reserveShortfallMinor"],
                          "fundingShortfallMinor": period["fundingShortfallMinor"], "openingReserveMinor": str(opening_reserve),
                          "closingReserveMinor": str(closing_reserve), "reserveNetChangeMinor": str(closing_reserve-opening_reserve),
                          "sponsorDistributionMinor": str(distribution), "closingCashMinor": str(closing),
                          "closingPrincipalMinor": str(sum(amount(f["closingPrincipalMinor"]) for f in rows)),
                          "coverage": cover, "coverageAssessment": assessment, "kernelCovenantStatus": period["covenantStatus"]})
            previous_cash = closing
        for name, actual in (("cashWaterfallResidual", pf_cash(config, result, cfads)),
                             ("datedFlowResidual", pf_flows(config, result, cfads)),
                             ("coverageViolations", pf_coverage(config, result, cfads)),
                             ("reserveViolations", pf_reserve(config, result)),
                             ("principalResidual", roll_forward_residual(periods, config["periods"], config["facilities"], result["debtTailMinor"])[0])):
            check(name, actual, 0)
        for index, p in enumerate(periods[:-1]):
            check(f"period.{index}.continuedWithoutMissedMandatory", unpaid_total(p["debt"]["facilities"]), 0)
        reached = len(periods) == len(config["periods"])
        check("computationStatus", result["computationStatus"], "computed" if reached else "blocked_default_terms_required")
        if not reached:
            check("stopHasUnpaidMandatory", unpaid_total(periods[-1]["debt"]["facilities"]) > 0, True)
            for key in ("projectIrr", "sponsorIrr"):
                check(key, result[key], {"status": "unavailable", "reason": "incomplete_default_path"})
        tail = amount(result["debtTailMinor"])
        horizon = {"requestedEndExclusive": config["periods"][-1]["endExclusive"], "observedEndExclusive": periods[-1]["endExclusive"],
                   "reached": reached, "remainingPrincipalAtObservedEndMinor": str(tail),
                   "remainingPrincipalAtHorizonMinor": str(tail) if reached else None,
                   "unpaidMandatoryAtObservedEndMinor": str(unpaid_total(periods[-1]["debt"]["facilities"])),
                   "unexecutedPeriods": len(config["periods"])-len(periods)}
    except (KeyError, ValueError, TypeError, IndexError, ZeroDivisionError, OverflowError, RecursionError) as error:
        check("readableBoundedResult", type(error).__name__, "valid result")
        horizon = None
    failed = [c["id"] for c in checks if not c["matches"]]
    return {"version": VERSION, "validationStatus": "failed" if failed else "passed", "checks": checks, "failedChecks": failed,
            "currency": config.get("currency"), "minorDigits": config.get("minorDigits"),
            "trace": [] if failed else trace, "horizon": None if failed else horizon, "policyWarnings": warnings,
            "reviewReadiness": "blocked_invalid_result" if failed else "blocked_policy_review" if warnings else "numerical_readback_only",
            "limitations": ["Public synthetic research readback; passing arithmetic supplies no authorized run or lender approval.",
                            "Reserve changes are net cash designations, not gross intraperiod liquidity or additional assets.",
                            "Reported debt payment obligations are reconciled, not independently repriced from every accrual term.",
                            "Legacy kernel covenant and distribution decisions are preserved; incomplete coverage is not a pass."]}
