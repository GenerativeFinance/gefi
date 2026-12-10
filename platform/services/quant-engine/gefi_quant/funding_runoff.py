"""Compare supplied deposit runoff stresses using the deterministic GF-M07 ladder."""

from .liquidity_stress import liquidity_stress
from .reference_common import (
    NumericalError, blocked, day, decimal, fields, identity, metadata,
    nonnegative, posted,
)

VERSION = "liquidity-funding-runoff-1.0.0"


def funding_runoff_sensitivity(config):
    """Preserve the contractual ladder and compare up to sixteen runoff profiles."""
    fields(config, "ladder cohorts profiles baselineId requestedAssurance", "fundingRunoff")
    meta = metadata(config, "GF-M07", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)

    ladder = config["ladder"]
    if not isinstance(ladder, dict) or ladder.get("requestedAssurance") != "none":
        raise NumericalError("ASSURANCE_POLICY", "ladder.requestedAssurance")
    contractual = liquidity_stress(ladder)
    scenario = contractual["scenario"]
    multiplier = decimal(scenario["outflowMultiplier"], "scenario.outflowMultiplier")
    start = day(ladder["asOfDate"], "asOfDate")
    end = day(ladder["horizonEndExclusive"], "horizonEndExclusive")

    cohorts = config["cohorts"]
    profiles = config["profiles"]
    if (not isinstance(cohorts, list) or not 1 <= len(cohorts) <= 100
            or len(ladder["flows"]) + len(cohorts) > 1000):
        raise NumericalError("COHORT_LIMIT", "cohorts")
    if not isinstance(profiles, list) or not 2 <= len(profiles) <= 16:
        raise NumericalError("PROFILE_LIMIT", "profiles")

    event_ids = {row["id"] for row in ladder["flows"] + ladder["collateral"]}
    source_ids = {row["sourceId"] for row in ladder["flows"]}
    source_ids.update(row["fundingSourceId"] for row in ladder["collateral"])
    exposures = {}
    for cohort in cohorts:
        fields(cohort, "id sourceId settlementDate openingBalanceMinor", "cohort")
        cohort_id = identity(cohort["id"], "cohort.id")
        source_id = identity(cohort["sourceId"], "cohort.sourceId")
        if cohort_id in exposures or cohort_id in event_ids or source_id in source_ids:
            raise NumericalError("DUPLICATE_FUNDING_CAPACITY", "cohorts")
        source_ids.add(source_id)
        when = day(cohort["settlementDate"], "cohort.settlementDate")
        if not start <= when < end:
            raise NumericalError("OUTSIDE_LADDER_HORIZON", "cohort.settlementDate")
        exposures[cohort_id] = nonnegative(cohort["openingBalanceMinor"], "cohort.openingBalanceMinor")

    # The ladder's global multiplier applies only to contractual outflows.
    # Pre-post them once, then pass explicit runoff cash at its supplied rate.
    flows = [
        {**flow, "amountMinor": str(posted(nonnegative(flow["amountMinor"], "amountMinor") * multiplier))}
        if flow["kind"] == "outflow" else flow
        for flow in ladder["flows"]
    ]
    normalized = {**ladder, "scenario": {**scenario, "outflowMultiplier": "1"}}

    baseline_id = identity(config["baselineId"], "baselineId")
    results = {}
    for profile in profiles:
        fields(profile, "id ownerId sourceId effectiveDate rates", "profile")
        profile_id = identity(profile["id"], "profile.id")
        if profile_id in results:
            raise NumericalError("DUPLICATE_RUNOFF_PROFILE", "profile.id")
        identity(profile["ownerId"], "profile.ownerId")
        identity(profile["sourceId"], "profile.sourceId")
        if day(profile["effectiveDate"], "profile.effectiveDate") > start:
            raise NumericalError("FUTURE_POLICY", "profile.effectiveDate")
        rates = profile["rates"]
        if not isinstance(rates, dict) or rates.keys() != exposures.keys():
            raise NumericalError("RUNOFF_COHORT_COVERAGE", "profile.rates")

        withdrawals = []
        for cohort in cohorts:
            cohort_id = cohort["id"]
            rate = decimal(rates[cohort_id], "profile.rates")
            if not 0 <= rate <= 1:
                raise NumericalError("RUNOFF_RATE_RANGE", "profile.rates")
            withdrawals.append({
                "id": cohort_id,
                "sourceId": cohort["sourceId"],
                "settlementDate": cohort["settlementDate"],
                "currency": ladder["currency"],
                "kind": "outflow",
                "account": "free",
                "amountMinor": str(posted(exposures[cohort_id] * rate)),
                "collateralId": None,
            })
        result = liquidity_stress({**normalized, "flows": flows + withdrawals})
        results[profile_id] = {
            "profile": {**profile, "rates": dict(rates)},
            "scheduledRunoff": withdrawals,
            "ladder": result,
        }

    if baseline_id not in results:
        raise NumericalError("UNKNOWN_RUNOFF_BASELINE", "baselineId")
    baseline_days = results[baseline_id]["ladder"]["daysCovered"]
    return {
        **meta,
        "currency": ladder["currency"],
        "minorDigits": ladder["minorDigits"],
        "baselineId": baseline_id,
        "contractualLadder": contractual,
        "profiles": [
            {**item, "coveredDaysChangeFromBaseline": item["ladder"]["daysCovered"] - baseline_days}
            for item in results.values()
        ],
    }
