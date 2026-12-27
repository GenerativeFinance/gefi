"""Take the two recorded registry corrections for the KYB Graph model page (GF-M15). Synthetic records only; not a KYB check.

Nothing is calculated again here. The retained result must be the exact file its index names and the file pinned below.
From each case this keeps the source versions, record groups, direct ownership claims, the share of S with no attributed
owner, the earlier note, the correction and the review status. Regenerate from `platform/`:
  python evaluation/kyb_correction_view.py --output apps/web/src/lib/m8/kyb-correction-observed.json
"""
from hashlib import sha256
import json
from pathlib import Path

PLATFORM = Path(__file__).resolve().parents[1]
ATTEMPT = PLATFORM / "evaluation/results/kyb-registry-corrections-v1/attempt-1"
STORED = PLATFORM / "apps/web/src/lib/m8/kyb-correction-observed.json"
RESULT_SHA256 = "12960486cb44808d5201ce7353d71fd0675668e971f1e54ac82f3304c74f85e1"
SUBJECT = "S"


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def blob(value):
    raw = encode(value)
    return {"json": raw, "sha256": sha256(raw.encode()).hexdigest()}


def retained(attempt=ATTEMPT):
    """The result is read only when its bytes match both the pin above and the attempt's own index."""
    raw = (attempt / "result.json").read_bytes()
    index = json.loads((attempt / "index.json").read_bytes())
    found = sha256(raw).hexdigest()
    if found != RESULT_SHA256 or index["files"]["result.json"]["sha256"] != RESULT_SHA256:
        raise ValueError("The retained registry correction result changed. Nothing is taken from it.")
    return json.loads(raw)


def version(snapshot):
    """What one source version says about S. Owners with no declared owner of their own explain the unattributed share."""
    packet, source = snapshot["packet"], snapshot["sourceVersion"]
    if packet["subjectRecordId"] != SUBJECT:
        raise ValueError("The recorded subject is not S.")
    members = {row["entityId"]: row["memberRecordIds"] for row in packet["relevantEntities"]}
    without_owner = {row["entityId"] for row in packet["unresolvedNodes"] if row["reason"] == "no_declared_owners"}
    return {
        "source": {key: source[key] for key in ("id", "revision", "effectiveFrom", "availableOn")},
        "asOfDate": packet["asOfDate"],
        "groups": [members[key] for key in sorted(members)],
        "claims": [{"entityId": edge["owner"], "members": members[edge["owner"]], "status": edge["status"], "share": edge["share"],
                    "declaredShares": edge["declaredShares"], "noOwnerNamed": edge["owner"] in without_owner}
                   for edge in packet["consolidatedEdges"] if edge["owned"] == SUBJECT],
        "unattributedShare": packet["arithmeticUnattributedShare"],
        "numericCoverageStatus": packet["numericCoverageStatus"],
        "reviewCoverageStatus": packet["reviewCoverageStatus"],
        "reviewStatus": packet["reviewStatus"],
        "overallKYBAssessment": packet["overallKYBAssessment"],
    }


def correction(case, refusals):
    if case["originalReadback"] != case["reopenedReadback"]:
        raise ValueError("The earlier version did not read back unchanged.")
    comparison = case["comparison"]
    return {
        "before": version(case["before"]), "after": version(case["after"]),
        "correction": comparison["correction"],
        "membershipChanges": comparison["recordMembershipChanges"],
        "note": {key: case["annotation"][key] for key in ("recordedOn", "scope", "finding", "sourceVersionId")},
        "earlierVersionReadBack": "unchanged",
        "earlierReferenceApplicability": comparison["earlierReferenceApplicability"],
        "newVersionReviewStatus": comparison["newVersionReviewStatus"],
        "requiresIndependentNewReview": comparison["requiresIndependentNewReview"],
        "refusals": [{"stage": row["stage"], "reason": row["reason"]} for row in refusals if row["case"] == case["id"]],
    }


def build(attempt=ATTEMPT):
    result = retained(attempt)
    return {
        "schema": "gefi.kyb-correction-view.v1", "scope": result["scope"], "modelVersion": result["modelVersion"],
        "source": {"path": str((ATTEMPT / "result.json").relative_to(PLATFORM)), "sha256": RESULT_SHA256},
        "cases": [{"id": case["id"], "record": blob(correction(case, result["executedRefusals"]))} for case in result["cases"]],
    }


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=STORED)
    parser.parse_args().output.write_text(encode(build()))
