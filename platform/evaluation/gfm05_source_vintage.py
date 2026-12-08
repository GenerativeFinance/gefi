"""Offline qualification probes for source vintages entering the observed-flow interface."""

from datetime import date, timedelta
from decimal import Decimal
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import platform
import sys

ROOT = Path(__file__).resolve().parent
QUANT = ROOT.parent / "services/quant-engine"
sys.path.insert(0, str(QUANT))
from gefi_quant.commodity_flow_interface import estimate_observed_flows  # noqa: E402
from gefi_quant.commodity_flows import week_of  # noqa: E402
from gefi_quant.forecast_common import text, utc  # noqa: E402

PROTOCOL = ROOT / "protocols/gfm05-source-vintage-v1.json"


def load_pack():
    raw = PROTOCOL.read_bytes()
    protocol = json.loads(raw)
    population = protocol["population"]
    fixture_path = ROOT / population["fixture"]
    expected_files = {
        fixture_path: population["fixtureSha256"],
        QUANT / "gefi_quant/commodity_flow_interface.py": protocol["sourceInterface"]["producerSha256"],
        QUANT / "declarations/commodity-flow-interface-1.0.0.json": protocol["sourceInterface"]["declarationSha256"],
        ROOT / "results/gfm05-missing-quantity/development-attempt-1.json": protocol["priorSyntheticStudy"]["developmentSha256"],
        ROOT / "results/gfm05-missing-quantity/final-attempt-1.json": protocol["priorSyntheticStudy"]["finalSha256"],
    }
    for path, expected in expected_files.items():
        if sha256(path.read_bytes()).hexdigest() != expected:
            raise ValueError(f"Frozen source, fixture or historical result changed: {path.name}")
    fixture = json.loads(fixture_path.read_bytes())
    validate_partitions(fixture["partitions"])
    return protocol, sha256(raw).hexdigest(), fixture


def validate_partitions(partitions):
    calibration, candidate = (partitions[role] for role in ("calibration", "candidate_holdout"))
    if calibration["dischargePort"] == candidate["dischargePort"] or calibration["week"] >= candidate["week"]:
        raise ValueError("require a different discharge port and later ISO week for the candidate holdout")


def permitted(source, kind, cutoff, check):
    if source is None or source["recordKind"] != kind:
        return False
    start = utc(source["validFrom"], "validFrom")
    end = utc(source["expiresAt"], "expiresAt")
    return (start <= cutoff < end and check["use"] in source["permittedUses"]
            and check["output"] in source["permittedOutputs"])


def choose_vintages(fixture, sources, partition, cutoff, check):
    """Keep original receipt times alongside separately evidenced availability."""
    selected, withheld, seen = {}, {}, set()
    for vintage in fixture["vintages"]:
        record = vintage["observation"]
        arrival = utc(record["arrivedAt"], "arrivedAt")
        if (record["loadPort"], record["dischargePort"], week_of(arrival)) != (
                partition["loadPort"], partition["dischargePort"], partition["week"]):
            continue
        key = record["recordId"]
        if key in seen:
            raise ValueError("duplicate source record identity")
        seen.add(key)
        source = sources.get(record["sourceId"])
        receipt = utc(record["receivedAt"], "receivedAt")
        if not permitted(source, "voyage", cutoff, check):
            withheld[key] = "source_use_denied"
        elif vintage["availableAt"] is None:
            withheld[key] = "availability_unknown"
        elif max(receipt, utc(vintage["availableAt"], "availableAt")) > cutoff:
            withheld[key] = "after_cutoff"
        else:
            selected[key] = vintage
    # Pull children only when the complete chain remains visible from the same source.
    ordered = sorted(selected.items(), key=lambda item: utc(item[1]["observation"]["receivedAt"], "receivedAt"))
    admitted = {}
    for key, vintage in ordered:
        record = vintage["observation"]
        parent_id = record["revisionOf"]
        if parent_id is not None:
            parent = admitted.get(parent_id)
            if parent is None or parent["observation"]["sourceId"] != record["sourceId"]:
                withheld[key] = "revision_parent_unavailable"
                continue
        admitted[key] = vintage
    return admitted, withheld


def coverage(fixture, sources, partition, cutoff, check):
    """A separately published roster supplies the denominator for equal-duration segments."""
    empty = {"status": "roster_unavailable", "visibleSegments": [], "missingSegments": []}
    if not check["withRoster"]:
        return [], empty
    rosters = [r for r in fixture["coverageRosters"] if (r["corridorId"], r["week"]) ==
               (partition["corridorId"], partition["week"])]
    if not rosters:
        return [], empty
    roster, = rosters
    source = sources.get(roster["sourceId"])
    if not permitted(source, "coverage", cutoff, check) or utc(roster["publishedAt"], "publishedAt") > cutoff:
        return [], empty
    segments = roster["segments"]
    if not segments or len({s["id"] for s in segments}) != len(segments):
        raise ValueError("coverage roster must contain distinct expected segments")
    previous_end, durations, visible = None, set(), []
    week_start = date.fromisocalendar(int(partition["week"][:4]), int(partition["week"][6:]), 1)
    for segment in segments:
        start = utc(segment["start"], "segment.start")
        end = utc(segment["endExclusive"], "segment.endExclusive")
        received = utc(segment["receivedAt"], "segment.receivedAt") if segment["receivedAt"] else None
        if (start >= end or (previous_end is not None and start < previous_end) or (received is not None and received < end)
                or not week_start <= start.date() < week_start + timedelta(days=7)
                or end > utc((week_start + timedelta(days=7)).isoformat() + "T00:00:00Z", "week.end")):
            raise ValueError("invalid expected receiver segment or receipt ordering")
        durations.add(end - start)
        previous_end = end
        if received is not None and received <= cutoff:
            visible.append(segment["id"])
    if len(durations) != 1:
        raise ValueError("segment-count coverage requires equal-duration receiver segments")
    measured = Fraction(len(visible), len(segments))
    return [{"corridorId": roster["corridorId"], "week": roster["week"], "fraction": text(measured)}], {
        "status": "roster_available", "sourceId": roster["sourceId"], "policyVersion": source["policyVersion"],
        "rosterVersion": roster["rosterVersion"], "publishedAt": roster["publishedAt"], "expectedSegments": len(segments),
        "visibleSegments": visible, "missingSegments": [s["id"] for s in segments if s["id"] not in visible],
    }


def normalized(value):
    if value is None:
        return None
    encoded = format(Decimal(value), "f")
    return encoded.rstrip("0").rstrip(".") if "." in encoded else encoded


def probe(fixture, check):
    sources = {row["sourceId"]: row for row in fixture["sources"]}
    partition = fixture["partitions"][check["partition"]]
    cutoff = utc(check["asOf"], "asOf")
    admitted, withheld = choose_vintages(fixture, sources, partition, cutoff, check)
    if (check["use"], check["output"]) != ("evaluation", "aggregate_metrics"):
        if admitted:
            raise ValueError("this fixture runner only publishes aggregate evaluation observations")
        return {"id": check["id"], "asOf": check["asOf"], "partition": partition,
                "observed": {"status": "use_denied"}, "withheld": withheld, "producer": None}
    coverage_input, coverage_evidence = coverage(fixture, sources, partition, cutoff, check)
    rows = [item["observation"] for item in admitted.values()]
    result = estimate_observed_flows({
        "asOf": check["asOf"], "canonicalUnits": fixture["canonicalUnits"], "conversions": fixture["conversions"],
        "corridors": [{"id": partition["corridorId"], "loadPorts": [partition["loadPort"]],
                       "dischargePorts": [partition["dischargePort"]]}],
        "weeks": [partition["week"]], "observations": rows, "coverage": coverage_input,
        "minCoverage": fixture["minCoverage"], "overlapToleranceHours": fixture["overlapToleranceHours"],
        "requestedAssurance": "none",
    })
    cell, = result["cells"]
    selected = sorted(([v["voyageId"], v["quantity"], v["conversion"]] for v in result["voyages"]), key=lambda v: v[0])
    return {
        "id": check["id"], "asOf": check["asOf"], "partition": partition, "withheld": withheld,
        "admitted": [{"recordId": record_id, "vintageId": vintage["vintageId"],
                      "sourceId": vintage["observation"]["sourceId"], "revisionOf": vintage["observation"]["revisionOf"],
                      "policyVersion": sources[vintage["observation"]["sourceId"]]["policyVersion"],
                      "availableAt": vintage["availableAt"], "receivedAt": vintage["observation"]["receivedAt"]}
                     for record_id, vintage in admitted.items()],
        "observed": {"status": "qualified_fixture", "observedBarrels": normalized(cell["observedQuantity"]),
                     "estimateBarrels": normalized(cell["estimate"]), "selectedVoyages": selected,
                     "mergedDuplicates": result["counts"]["mergedDuplicates"],
                     "supersededRevisions": result["counts"]["supersededRevisions"],
                     "coverage": normalized(cell["coverage"]), "coverageFlag": cell["coverageFlag"],
                     "visibleSegments": coverage_evidence["visibleSegments"]},
        "coverageEvidence": coverage_evidence,
        "producer": {"version": result["modelVersion"], "configurationSha256": result["configurationSha256"],
                     "cell": cell, "counts": result["counts"], "voyages": result["voyages"],
                     "priceImpact": result["priceImpact"], "experimentStatus": result["experimentStatus"]},
    }


def evaluate():
    protocol, protocol_hash, fixture = load_pack()
    by_case = {row["id"]: probe(fixture, row) for row in fixture["checks"]}
    scoring = protocol["scoring"]
    if list(by_case) != [row["id"] for row in scoring["expected"]] or len(by_case) != scoring["denominator"]:
        raise ValueError("source-vintage case inventory differs from preregistration")
    for expected in scoring["expected"]:
        row = by_case[expected["id"]]
        row["expected"] = expected["expected"]
        row["matches"] = row["observed"] == expected["expected"]
    early = by_case["just-before-first-customs"]
    first = by_case["first-customs-at-cutoff"]
    late = by_case["revision-and-late-segment-at-cutoff"]
    # The naïve comparator keeps both reports at the first customs cutoff.
    first_ids = {row["recordId"] for row in first["admitted"]}
    factors = {"barrels": Fraction(1), "m3": Fraction(1) / Fraction("0.158987294928")}
    naive = sum((Fraction(row["observation"]["quantity"]) * factors[row["observation"]["unit"]]
                 for row in fixture["vintages"] if row["observation"]["recordId"] in first_ids), Fraction(0))
    interval = late["producer"]["cell"]["interval"]
    auxiliary = {
        "retrospectiveDifferenceBarrels": str(Fraction(late["observed"]["observedBarrels"]) - Fraction(early["observed"]["observedBarrels"])),
        "unreconciledFirstCustomsBarrels": str(naive),
        "sourceErrorBoundsAtRevision": [normalized(interval["lower"]), normalized(interval["upper"])] if interval else None,
        "deniedSource": next((key for key, reason in late["withheld"].items() if reason == "source_use_denied"), None),
        "unknownReceipt": next((key for key, reason in late["withheld"].items() if reason == "availability_unknown"), None),
        "missingCoverageSegment": next(iter(late["coverageEvidence"]["missingSegments"]), None),
    }
    matched = sum(row["matches"] for row in by_case.values())
    return {"protocol": protocol["protocol"], "protocolSha256": protocol_hash, "population": protocol["population"],
            "status": "passed" if matched == scoring["threshold"] and auxiliary == scoring["auxiliaryExpected"] else "failed",
            "matched": matched, "scored": len(by_case), "auxiliary": auxiliary,
            "auxiliaryExpected": scoring["auxiliaryExpected"], "cases": list(by_case.values()),
            "scope": "synthetic source qualification; no empirical holdout or forecast scored",
            "empiricalFlowVolumeMAE": "not_measured", "empiricalCoverageCalibration": "not_measured",
            "priceImpactError": "not_measured", "historicalStudy": protocol["priorSyntheticStudy"],
            "environment": {"python": platform.python_version(), "os": platform.system(), "machine": platform.machine()}}


if __name__ == "__main__":
    print(json.dumps(evaluate(), indent=2))
