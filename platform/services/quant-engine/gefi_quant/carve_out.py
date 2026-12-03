"""GF-M26 supplied ledger perimeter; no inferred missing cost base."""

from .cash import NumericalError, checked
from .debt import _fields, _nonnegative
from .cap_table import _id
from .spin_off import spin_off


def carve_out(c):
    _fields(
        c, {"separation", "ledgerLines", "dependencies", "unmappedPolicy"}, "carveOut"
    )
    if c["unmappedPolicy"] != "block_reconstruction":
        raise NumericalError("UNMAPPED_POLICY", "unmappedPolicy")
    separation = spin_off(c["separation"])
    lines = c["ledgerLines"]
    dependencies = c["dependencies"]
    if (
        not isinstance(lines, list)
        or not 1 <= len(lines) <= 10000
        or not isinstance(dependencies, list)
        or len(dependencies) > 1000
    ):
        raise NumericalError("CARVE_OUT_LIMIT", "records")
    sums = {
        ("parent", "revenue"): 0,
        ("spin", "revenue"): 0,
        ("parent", "cost"): 0,
        ("spin", "cost"): 0,
    }
    pools = {x["id"]: 0 for x in c["separation"]["pools"]}
    seen = set()
    unmapped = []
    for line in lines:
        _fields(
            line, {"id", "kind", "perimeter", "poolId", "amountMinor"}, "ledgerLine"
        )
        identity = _id(line["id"])
        value = _nonnegative(line["amountMinor"], "amountMinor")
        if identity in seen:
            raise NumericalError("DUPLICATE_LEDGER_LINE", "id")
        seen.add(identity)
        if line["kind"] not in ("revenue", "cost") or line["perimeter"] not in (
            "parent",
            "spin",
            "shared",
            "unmapped",
        ):
            raise NumericalError("LEDGER_CLASSIFICATION", "ledgerLine")
        if line["perimeter"] == "unmapped":
            if line["poolId"] is not None:
                raise NumericalError("UNMAPPED_POOL", "poolId")
            unmapped.append(identity)
        elif line["perimeter"] == "shared":
            if (
                line["kind"] != "cost"
                or not isinstance(line["poolId"], str)
                or line["poolId"] not in pools
            ):
                raise NumericalError("SHARED_LEDGER_POOL", "poolId")
            pools[line["poolId"]] = checked(pools[line["poolId"]] + value)
        else:
            if line["poolId"] is not None:
                raise NumericalError("DIRECT_LINE_SHARED_POOL", "poolId")
            key = (line["perimeter"], line["kind"])
            sums[key] = checked(sums[key] + value)
    unresolved = []
    seen = set()
    for d in dependencies:
        _fields(d, {"id", "kind", "status"}, "dependency")
        identity = _id(d["id"])
        if (
            identity in seen
            or d["kind"] not in ("system", "staff", "contract")
            or d["status"] not in ("resolved", "unresolved")
        ):
            raise NumericalError("DEPENDENCY_STATUS", "dependency")
        seen.add(identity)
        if d["status"] == "unresolved":
            unresolved.append(identity)
    meta = {
        "model": "GF-M26",
        "modelVersion": "carve-out-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": separation["currency"],
        "minorDigits": separation["minorDigits"],
        "unmappedLedgerIds": sorted(unmapped),
        "unresolvedDependencyIds": sorted(unresolved),
        "unresolvedDiligenceCount": len(unmapped) + len(unresolved),
    }
    if unmapped:
        return {
            **meta,
            "computationStatus": "blocked_unmapped_ledger",
            "columns": None,
            "separation": None,
        }
    history = c["separation"]["history"]
    for entity in ("parent", "spin"):
        for kind, suffix in [("revenue", "RevenueMinor"), ("cost", "DirectCostMinor")]:
            if sums[(entity, kind)] != int(history[entity + suffix]):
                raise NumericalError("LEDGER_PERIMETER_RECONCILIATION", "history")
    if any(pools[x["id"]] != int(x["costMinor"]) for x in c["separation"]["pools"]):
        raise NumericalError("LEDGER_POOL_RECONCILIATION", "pools")
    allocated = sum(
        int(x["spinAllocatedMinor"]) for x in separation["historicalAllocations"]
    )
    direct = sums[("spin", "revenue")] - sums[("spin", "cost")]
    return {
        **meta,
        "computationStatus": (
            separation["computationStatus"]
            if separation["computationStatus"] != "computed"
            else ("computed_with_diligence_gaps" if unresolved else "computed")
        ),
        "ledgerResidualMinor": "0",
        "columns": {
            "reportedHistory": {
                "revenueMinor": str(sums[("spin", "revenue")]),
                "directCostMinor": str(sums[("spin", "cost")]),
                "directContributionMinor": str(direct),
            },
            "allocatedHistory": {
                "allocatedSharedCostMinor": str(allocated),
                "allocatedContributionMinor": str(checked(direct - allocated)),
            },
            "standaloneForecast": [
                {
                    "endExclusive": x["endExclusive"],
                    "operatingCashMinor": x["spinOperatingCashMinor"],
                    "closingCashMinor": x["spinClosingCashMinor"],
                    "transitionFeeMinor": x["transitionFeeMinor"],
                }
                for x in separation["periods"]
            ],
        },
        "separation": separation,
    }
