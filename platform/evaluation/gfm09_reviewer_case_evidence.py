"""Produce a synthetic readback of the existing GF-M09 reviewer evidence."""

from datetime import date, timedelta
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import platform
import sys

ROOT = Path(__file__).resolve().parent
QUANT = ROOT.parent / "services/quant-engine"
sys.path.insert(0, str(QUANT))
from gefi_quant.vendor_identity_eval import replay_alias_incidents  # noqa: E402
from gefi_quant.vendor_identity_review import build_identity_review  # noqa: E402
from gefi_quant.vendor_risk import assess_vendors  # noqa: E402

PROTOCOL = ROOT / "protocols/gfm09-reviewer-case-v1.json"
HISTORICAL = ROOT / "results/gfm09-vendor-incident-replay/final-attempt-1.json"


def canonical_digest(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":"),
                             allow_nan=False).encode()).hexdigest()


def frozen_inputs(raw=None):
    protocol_bytes = PROTOCOL.read_bytes()
    protocol = json.loads(protocol_bytes)
    if raw is None:
        raw = (ROOT / protocol["population"]["fixture"]).read_bytes()
    if sha256(raw).hexdigest() != protocol["population"]["sha256"]:
        raise ValueError("fixture snapshot bytes differ from the preregistered population")
    for path, expected in protocol["sources"].items():
        if sha256((QUANT / path).read_bytes()).hexdigest() != expected:
            raise ValueError(f"pinned reviewer dependency differs: {path}")
    return protocol, sha256(protocol_bytes).hexdigest(), json.loads(raw)


def fraction(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


def ratio(value):
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def subset(row, keys):
    return {key: row[key] for key in keys.split()}


def read_source(sources, record_id, cutoff, *, source_id=None, observed_on=None, available_on=None):
    """Check the fixture provenance attached to a citation at the assessment cutoff."""
    item = sources[record_id]
    observed = date.fromisoformat(item["observedOn"])
    available = date.fromisoformat(item["availableOn"])
    if (not item["sourceVersion"] or observed > available or available > cutoff
            or (source_id is not None and source_id != item["sourceId"])
            or (observed_on is not None and observed_on != item["observedOn"])
            or (available_on is not None and available_on != item["availableOn"])):
        raise ValueError(f"invalid point-in-time source metadata for {record_id}")
    return item


def read_assessment(configuration, vendor_id, sources, citations):
    output = assess_vendors(configuration)
    row, = (r for r in output["vendors"] if r["vendorId"] == vendor_id)
    change, = (c for c in output["materialChangeCases"] if c["vendorId"] == vendor_id)
    cutoff = date.fromisoformat(output["asOf"])

    citations[vendor_id] = read_source(sources, vendor_id, cutoff)
    prior_id = f"prior-{vendor_id}"
    citations[prior_id] = read_source(sources, prior_id, cutoff, observed_on=change["priorAsOf"])
    for freshness in row["evidenceFreshness"].values():
        if freshness["evidenceId"] is not None:
            record_id = freshness["evidenceId"]
            # This fixture supplies same-day evidence availability, matching the producer's observedOn input.
            citations[record_id] = read_source(sources, record_id, cutoff, source_id=freshness["source"],
                                               observed_on=freshness["observedOn"], available_on=freshness["observedOn"])
    lower = cutoff - timedelta(days=configuration["ruleSet"]["incidentLookbackDays"])
    incident_sources = []
    for incident in configuration["incidents"]:
        if (incident["vendorId"] == vendor_id and lower < date.fromisoformat(incident["occurredOn"]) <= cutoff
                and date.fromisoformat(incident["reportedOn"]) <= cutoff):
            incident_id = incident["id"]
            citations[incident_id] = read_source(sources, incident_id, cutoff, observed_on=incident["occurredOn"],
                                                  available_on=incident["reportedOn"])
            incident_sources.append(incident_id)

    return output, row, change, incident_sources


def observe(fixture):
    portfolio, unscored = (fixture["assessments"][name] for name in ("portfolio", "no-current-weight"))
    sources, citations = fixture["sources"], {}
    inventory = build_identity_review({"vendors": portfolio["vendors"], **fixture["identity"]})
    proposals = inventory["policies"]["slice1_candidate_groups"]
    baseline = inventory["policies"]["exact_normalised_name_baseline"]
    labels = {tuple(sorted(row["vendorIds"])): row["id"] for row in fixture["identity"]["labelledPairs"]}
    cutoff = date.fromisoformat(portfolio["asOf"])
    identity = {}
    for proposal in proposals["suggestions"]:
        ids = proposal["vendorIds"]
        for record_id in [*ids, labels[tuple(ids)]]:
            citations[record_id] = read_source(sources, record_id, cutoff)
        identity["__".join(ids)] = subset(proposal, "label matchedOn conflicts reviewState mergeAction")

    alias_inputs = subset(portfolio, "currency minorDigits ruleSet vendors evidence incidents requestedAssurance")
    alias = replay_alias_incidents({
        **alias_inputs, **fixture["attributionReplay"], "labelledPairs": fixture["identity"]["labelledPairs"],
    })
    moved, = alias["aliasIncidents"]
    recorded, confirmed = (alias["scenarios"][scenario] for scenario in
                           ("as_recorded", "confirmed_slice1_candidate_merges"))
    event, = (e for e in portfolio["incidents"] if e["id"] == moved["incidentId"])
    citations[event["id"]] = read_source(sources, event["id"], cutoff, observed_on=event["occurredOn"],
                                         available_on=event["reportedOn"])

    full, current, change, incidents = read_assessment(portfolio, "aurora-main", sources, citations)
    blank, unavailable, blocked_change, _ = read_assessment(unscored, "boreal-cache", sources, citations)
    freshness = current["evidenceFreshness"]
    components = current["components"]
    contributions = {k: v["contribution"] for k, v in components.items()}
    checked_case_fields = "status reasons openedOn priorAsOf priorRuleVersion ruleVersion priorScore proposedScore delta"
    current_weight = sum((fraction(c["weight"]) for c in unavailable["components"].values()
                          if c["status"] == "current"), Fraction(0))
    with HISTORICAL.open("rb") as stream:
        history_bytes = stream.read()
    return {
        "identity": {
            "suggestions": identity,
            "counts": {"candidates": proposals["candidateReviewCount"], "labelled": proposals["labelledCandidateCount"],
                       **subset(inventory, "mergesApplied casesRecorded")},
            "nameBaselinePairs": [row["vendorIds"] for row in baseline["suggestions"]],
            "counterfactual": {"confirmedPairs": confirmed["confirmedPairs"],
                               "originalReattribution": recorded["reattributedIncidentIds"],
                               "confirmedReattribution": confirmed["reattributedIncidentIds"],
                               **subset(moved, "recordedVendorId canonicalVendorId")},
        },
        "portfolio": {
            **subset(full, "excludedNotApprovedVendors approvedSpendMinor withheld"),
            "case": subset(change, checked_case_fields),
            "caseId": change["caseId"],
            "incidentSourceIds": incidents,
            "selectedFinancial": subset(freshness["financial"], "status evidenceId source observedOn ageDays"),
            "staleCyber": {**subset(freshness["cyber"], "status ageDays observedOn evidenceId"),
                           **subset(components["cyber"], "score contribution")},
            "coverageAndBounds": {"coverage": current["weightCoverage"], **current["compositeBounds"]},
            "contributions": contributions,
            "contributionSum": ratio(sum((fraction(value) for value in contributions.values() if value is not None), Fraction(0))),
            "held": subset(current, "scoreState publishedScore"),
            **subset(current, "compositeScore incidentCounts actions"),
        },
        "unscored": {
            "case": subset(blocked_change, checked_case_fields),
            "caseId": blocked_change["caseId"],
            "explanation": {
                "reason": "no_current_positive_weight" if current_weight == 0 and unavailable["compositeScore"] is None else None,
                "currentWeight": ratio(current_weight), "candidateScore": unavailable["compositeScore"],
                **subset(unavailable, "publishedScore nonCurrentComponents"),
            },
        },
        "sources": citations, "sourceRecordIds": sorted(citations),
        "historical": {"sha256": sha256(history_bytes).hexdigest(), "status": json.loads(history_bytes)["contract"]["states"]["computation"]},
        "producerOutputs": {
            "identity": {"version": inventory["modelVersion"], "configurationSha256": inventory["configurationSha256"],
                         "outputSha256": canonical_digest(inventory)},
            "portfolio": {"version": full["modelVersion"], "configurationSha256": full["configurationSha256"],
                          "outputSha256": canonical_digest(full)},
            "unscored": {"version": blank["modelVersion"], "configurationSha256": blank["configurationSha256"],
                         "outputSha256": canonical_digest(blank)},
            "aliasReplay": {"version": alias["modelVersion"], "configurationSha256": alias["configurationSha256"],
                            "outputSha256": canonical_digest(alias)},
        },
    }


def lookup(values, path):
    for key in path:
        if not isinstance(values, dict) or key not in values:
            return {"status": "absent_path"}
        values = values[key]
    return values


def evaluate(raw=None):
    protocol, protocol_hash, fixture = frozen_inputs(raw)
    observation = observe(fixture)
    checks = []
    for expected in protocol["scoring"]["checks"]:
        observed = lookup(observation, expected["path"])
        checks.append({**expected, "observed": observed, "matches": observed == expected["expected"]})
    matched = sum(check["matches"] for check in checks)
    scoring = protocol["scoring"]
    if len(checks) != scoring["denominator"]:
        raise ValueError("registered check denominator differs from the scored population")
    return {
        "protocol": protocol["protocol"], "protocolSha256": protocol_hash, "dependencyHead": protocol["dependencyHead"],
        "status": "passed" if matched == scoring["threshold"] else "failed",
        "fixtureSha256": protocol["population"]["sha256"], "checksMatched": matched, "checksScored": len(checks),
        "observation": observation, "checks": checks,
        "environment": {"python": platform.python_version(), "platform": platform.system(), "machine": platform.machine()},
        "unavailable": protocol["unavailable"],
    }


if __name__ == "__main__":
    payload = sys.stdin.buffer.read() if "--fixture-stdin" in sys.argv[1:] else None
    print(json.dumps(evaluate(payload), indent=2))
