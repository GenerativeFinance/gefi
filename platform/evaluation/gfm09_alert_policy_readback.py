"""Project two synthetic alert records using the exact authorized #821 fixture.

A fixed teaching revision changes only the review threshold and rule version.
The later assessment admits an incident already present in the same frozen
fixture. No policy fitting, incident study replay, or reviewer action occurs.
"""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path

from gfm09_reviewer_case_evidence import canonical_digest, frozen_inputs, read_assessment

ROOT = Path(__file__).parent / "results/gfm09-reviewer-case"
REVISION = "e48df393146410b74c2c88ef9d692d7fa728ef09"
ATTEMPT_DIGEST = "810528f0034ad81ef417326c4a43271a87ac2f960dae263d2bf8e5cb7250bb69"
VENDOR = "aurora-main"


def alert(configuration, sources):
    citations = {}
    output, row, change, incidents = read_assessment(configuration, VENDOR, sources, citations)
    rule = configuration["ruleSet"]
    roles = {
        VENDOR: "vendor identity and spend",
        f"prior-{VENDOR}": "held score from prior assessment",
        **{fresh["evidenceId"]: (f"{component} evidence used" if fresh["status"] == "current"
                                else f"{component} evidence expired and excluded")
           for component, fresh in row["evidenceFreshness"].items() if fresh["evidenceId"] is not None},
        **{incident: "incident known at assessment" for incident in incidents},
    }
    return {
        "caseId": change["caseId"], "asOf": output["asOf"], "status": change["status"],
        "ruleVersion": rule["version"], "reviewThreshold": rule["reviewThreshold"],
        "policySha256": canonical_digest(rule), "assessmentSha256": canonical_digest(output),
        "proposedScore": row["compositeScore"], "publishedScore": row["publishedScore"],
        "scoreState": row["scoreState"], "reasons": change["reasons"],
        "riskReview": "risk_review" in row["actions"], "incidentSourceIds": incidents,
        "evidence": [{"recordId": key, "use": roles[key], **item} for key, item in sorted(citations.items())],
    }


def build():
    raw = (ROOT / "attempt-1.json").read_bytes()
    if sha256(raw).hexdigest() != ATTEMPT_DIGEST:
        raise ValueError("Archived #821 reviewer attempt differs from the tested bytes")
    retained = json.loads(raw)
    authorized = json.loads((ROOT / "authorized-readback.json").read_bytes())
    _, _, fixture = frozen_inputs()
    initial = fixture["assessments"]["portfolio"]
    old = alert(initial, fixture["sources"])
    archived = retained["observation"]["portfolio"]
    if (old["caseId"], old["assessmentSha256"], old["incidentSourceIds"]) != (
        archived["caseId"], retained["observation"]["producerOutputs"]["portfolio"]["outputSha256"],
        archived["incidentSourceIds"],
    ):
        raise ValueError("Original alert no longer matches the retained assessment")
    old_digest = canonical_digest(old)
    later = deepcopy(initial)
    later["ruleSet"].update(version="review-rule-4-example", reviewThreshold="0.5")
    threshold_only = alert(later, fixture["sources"])
    later["asOf"] = "2026-11-21"
    new = alert(later, fixture["sources"])
    if not (
        old["riskReview"] and not threshold_only["riskReview"] and new["riskReview"]
        and old["proposedScore"] == threshold_only["proposedScore"]
        and old["proposedScore"] == {"numerator": "9", "denominator": "20"}
        and new["proposedScore"] == {"numerator": "13", "denominator": "20"}
        and new["incidentSourceIds"] == ["main-material", "late-reported"]
        and new["status"] == old["status"] == "open" and new["caseId"] != old["caseId"]
        and new["publishedScore"] == old["publishedScore"] == {"numerator": "3", "denominator": "20"}
        and canonical_digest(old) == old_digest and new["policySha256"] != old["policySha256"]
    ):
        raise ValueError("Unexpected policy revision or alert lifecycle readback")
    return {
        "vendorId": VENDOR,
        "source": {"revision": REVISION, "studyStatus": retained["status"], "attemptSha256": ATTEMPT_DIGEST,
                   "referenceReceiptId": authorized["receipt"]["id"],
                   "originalIncidentStudy": retained["observation"]["historical"]},
        "policyRevision": {"effectiveOn": later["asOf"], "from": old["ruleVersion"], "to": new["ruleVersion"],
                           "previousThreshold": old["reviewThreshold"], "reviewThreshold": new["reviewThreshold"],
                           "sameOldObservationWouldTriggerRiskReview": threshold_only["riskReview"]},
        "alerts": [old, new],
    }


if __name__ == "__main__":
    print(json.dumps(build(), indent=2))
