"""Exact aggregate RWA and CET1 buffer headroom on supplied research inputs."""

from fractions import Fraction

from .reference_common import (
    NumericalError, blocked, day, decimal, fields, format_money, identity,
    metadata, nonnegative, ratio,
)

VERSION = "aggregate-capital-1.0.0"
RISK_CLASSES = ("credit", "market", "operational", "cva", "other")
CAPITAL_TIERS = ("cet1", "tier1", "total")


def aggregate_capital_sensitivity(config):
    fields(config, "currency minorDigits reportingDate riskComponents capital policy requestedAssurance",
           "aggregateCapital")
    meta = metadata(config, "GF-M84", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)
    format_money("0", config["currency"], config["minorDigits"])
    as_of = day(config["reportingDate"], "reportingDate")

    policy = config["policy"]
    fields(policy, "id version jurisdiction sourceId effectiveFrom effectiveUntil floorFactor minimumRates buffers",
           "policy")
    for key in ("id", "version", "jurisdiction", "sourceId"):
        identity(policy[key], f"policy.{key}")
    if not (day(policy["effectiveFrom"], "policy.effectiveFrom") <= as_of
            < day(policy["effectiveUntil"], "policy.effectiveUntil")):
        raise NumericalError("POLICY_OUTSIDE_EFFECTIVE_DATES", "policy")

    floor_factor = decimal(policy["floorFactor"], "policy.floorFactor")
    if not 0 <= floor_factor <= 1:
        raise NumericalError("FLOOR_FACTOR_RANGE", "policy.floorFactor")
    fields(policy["minimumRates"], " ".join(CAPITAL_TIERS), "policy.minimumRates")
    minimum = [decimal(policy["minimumRates"][tier], f"policy.minimumRates.{tier}") for tier in CAPITAL_TIERS]
    if not 0 <= minimum[0] <= minimum[1] <= minimum[2] <= 1:
        raise NumericalError("CAPITAL_MINIMUM_ORDER", "policy.minimumRates")

    buffers = policy["buffers"]
    if not isinstance(buffers, list) or len(buffers) > 16:
        raise NumericalError("BUFFER_LIMIT", "policy.buffers")
    buffer_rates = {}
    buffer_sources = {}
    for buffer in buffers:
        fields(buffer, "id sourceId rate", "policy.buffers")
        buffer_id = identity(buffer["id"], "buffer.id")
        source_id = identity(buffer["sourceId"], "buffer.sourceId")
        if buffer_id in buffer_rates:
            raise NumericalError("DUPLICATE_BUFFER", "policy.buffers")
        rate = decimal(buffer["rate"], "buffer.rate")
        if not 0 <= rate <= 1:
            raise NumericalError("BUFFER_RATE_RANGE", "buffer.rate")
        buffer_rates[buffer_id] = rate
        buffer_sources[buffer_id] = source_id
    buffer_total = sum(buffer_rates.values(), Fraction(0))
    if minimum[-1] + buffer_total > 1:
        raise NumericalError("COMBINED_REQUIREMENT_RANGE", "policy.buffers")

    components = config["riskComponents"]
    fields(components, " ".join(RISK_CLASSES), "riskComponents")
    pre_floor = standardized = 0
    for name in RISK_CLASSES:
        item = components[name]
        fields(item, "sourceId preFloorMinor standardizedMinor", f"riskComponents.{name}")
        identity(item["sourceId"], f"riskComponents.{name}.sourceId")
        pre_floor += nonnegative(item["preFloorMinor"], f"riskComponents.{name}.preFloorMinor")
        standardized += nonnegative(item["standardizedMinor"], f"riskComponents.{name}.standardizedMinor")
    floor = standardized * floor_factor
    denominator = max(pre_floor, floor)

    capital_input = config["capital"]
    fields(capital_input, "cet1Minor at1Minor tier2Minor", "capital")
    cet1, at1, tier2 = [nonnegative(capital_input[key], f"capital.{key}")
                       for key in ("cet1Minor", "at1Minor", "tier2Minor")]
    balances = (cet1, cet1 + at1, cet1 + at1 + tier2)
    # Each capital tier must cover its minimum plus the same fully CET1-funded stack.
    # The tightest tier governs how much CET1 is left or missing at that stack.
    headrooms = [
        balance - denominator * (required + buffer_total)
        for balance, required in zip(balances, minimum)
    ]
    tightest = min(headrooms)
    return {
        **meta,
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "reportingDate": config["reportingDate"],
        "regulatoryStatus": "research_assumptions_unreviewed",
        "policyIdentity": {key: policy[key] for key in (
            "id", "version", "jurisdiction", "sourceId", "effectiveFrom", "effectiveUntil",
        )},
        "riskSourceIds": {name: components[name]["sourceId"] for name in RISK_CLASSES},
        "preFloorRwaMinor": str(pre_floor),
        "standardizedRwaMinor": str(standardized),
        "floorFactor": ratio(floor_factor),
        "floorRwaMinor": ratio(floor),
        "rwaDenominatorMinor": ratio(denominator),
        "floorUpliftMinor": ratio(denominator - pre_floor),
        "bufferAssumptions": {
            name: {"rate": ratio(value), "sourceId": buffer_sources[name]}
            for name, value in buffer_rates.items()
        },
        "combinedBufferRate": ratio(buffer_total),
        "capitalTiers": {
            tier: {
                "eligibleCapitalMinor": str(balance),
                "capitalRatio": ratio(Fraction(balance) / denominator) if denominator else None,
                "minimumRate": ratio(required),
                "minimumPlusBuffersRate": ratio(required + buffer_total),
                "headroomMinor": ratio(headroom),
            }
            for tier, balance, required, headroom in zip(CAPITAL_TIERS, balances, minimum, headrooms)
        },
        "ratioStatus": "calculated" if denominator else "unavailable_zero_rwa",
        "bindingBufferTiers": [tier for tier, value in zip(CAPITAL_TIERS, headrooms) if value == tightest],
        "bufferHeadroomMinor": ratio(tightest),
    }
