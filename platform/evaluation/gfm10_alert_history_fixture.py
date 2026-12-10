"""Project retained GF-M10 development-trace cases into read-only alert decision histories.

Reads the retained development-trace attempt only; nothing is rescored. Each history
shows what one synthetic alert's decision could use at its cutoff and what a later
cutoff shows, without rewriting the decision:

* T_H with a device bridge to a training account admitted before, exactly at and one
  second after the 09:00 decision (identity separation at decision and at 09:30);
* T_B whose only adjudication is admitted exactly at evaluation end, so it stays
  unknown for evaluation.

It refuses changed result or receipt bytes and a canonical digest that differs from
the receipt. Run from platform/:

    PYTHONPATH=evaluation python -m gfm10_alert_history_fixture > \
        apps/web/src/lib/m8/fraud-alert-history-fixture.json
"""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ATTEMPT = ROOT / "results" / "gfm10-development-trace" / "attempt-1"
RESULT_FILE_SHA256 = "0ff742f08a8508fd7600bc3bb70c8b339515ad9776f10a6765783222077e80fb"
RECEIPT_FILE_SHA256 = "9173d27187520d97028500b93809c3eca588dfa5c70e27d21cdbf214dc07edb3"
SOURCE_COMMIT = "d1820673c207b4b050499e1a0a456c20ce104f07"
BRIDGE_CASES = (
    ("bridge-before", "identity-bridge-before", "Bridge admitted one second before the decision"),
    ("bridge-at-decision", "identity-bridge-equal", "Bridge recorded exactly at the decision time"),
    ("bridge-after", "identity-bridge-after", "Bridge recorded one second after the decision"),
)
LATE_LABEL = ("late-label", "late-label-at-evaluation-end", "Adjudication admitted exactly at evaluation end")
BRIDGE_EDGE = "TRAIN_BRIDGE"


class RetainedEvidenceMismatch(ValueError):
    pass


def _canonical_sha256(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


def load_retained(attempt=ATTEMPT):
    result_bytes = (attempt / "result.json").read_bytes()
    receipt_bytes = (attempt / "receipt.json").read_bytes()
    if hashlib.sha256(result_bytes).hexdigest() != RESULT_FILE_SHA256:
        raise RetainedEvidenceMismatch("retained result bytes differ from the pinned digest")
    if hashlib.sha256(receipt_bytes).hexdigest() != RECEIPT_FILE_SHA256:
        raise RetainedEvidenceMismatch("retained receipt bytes differ from the pinned digest")
    result, receipt = json.loads(result_bytes), json.loads(receipt_bytes)
    if receipt["sourceCommit"] != SOURCE_COMMIT or receipt["status"] != "passed":
        raise RetainedEvidenceMismatch("receipt does not name the qualifying passed source")
    if _canonical_sha256(result) != receipt["resultCanonicalSha256"]:
        raise RetainedEvidenceMismatch("retained result does not match the receipt's canonical digest")
    if result["dataKind"] != "synthetic_development":
        raise RetainedEvidenceMismatch("retained result is not synthetic")
    return result, receipt


def _target(row, transaction_id):
    matches = [target for target in row["targets"] if target["transactionId"] == transaction_id]
    if len(matches) != 1:
        raise RetainedEvidenceMismatch(f"{row['caseId']} does not retain exactly one {transaction_id} target")
    return matches[0]


def _decision(row, target):
    observed = row["observed"]
    ranked = {entry["transactionId"]: entry for entry in observed["ranking"]}[target["transactionId"]]
    return {
        "at": target["at"],
        "rank": ranked["rank"],
        "ruleScore": target["score"],
        "payerHistory": target["payerHistory"],
        "amountMinor": target["amountMinor"],
        "points": [
            {"rule": point["rule"], "points": point["points"], "supportingEdgeIds": point["supportingEdgeIds"]}
            for point in target["pointContributions"] if point["met"]
        ],
        "label": ranked["label"],
        "labelAvailable": target["labelAvailable"],
    }


def _separation(probe):
    path = next((violation for violation in probe["violations"] if violation["holdoutEntity"] == "account:H"), None)
    withheld = next((item for item in probe["connectedOnlyViaWithheldEdges"] if item["holdoutEntity"] == "account:H"), None)
    return {
        "cutoff": probe["admissionCutoff"],
        "status": probe["status"],
        "pathEntities": path["pathEntities"] if path else None,
        "pathEdgeIds": path["pathEdgeIds"] if path else None,
        "withheldPathEdgeIds": withheld["pathEdgeIds"] if withheld else None,
    }


def build_fixture(attempt=ATTEMPT):
    result, receipt = load_retained(attempt)
    rows = {row["caseId"]: row for row in result["rows"]}
    histories = []
    for history_id, case_id, label in BRIDGE_CASES:
        row = rows[case_id]
        bridge = [edge for edge in row["mechanicalIntervention"]["changedEdges"] if edge["edgeId"] == BRIDGE_EDGE]
        if len(bridge) != 1 or row["probeScope"] != "explicit structural development fixture; not a newly scored holdout":
            raise RetainedEvidenceMismatch(f"{case_id} is not the retained structural bridge probe")
        decision = _decision(row, _target(row, "T_H"))
        at_decision, later = _separation(row["identitySeparationProbe"]), _separation(row["laterIdentityProbe"])
        if at_decision["cutoff"] != decision["at"] or later["cutoff"] != row["observed"]["evaluationEnd"]:
            raise RetainedEvidenceMismatch(f"{case_id} probes are not at the decision and evaluation-end cutoffs")
        histories.append({
            "id": history_id, "label": label, "caseId": case_id, "inputSha256": row["inputConfigurationSha256"],
            "transactionId": "T_H", "payer": "account:H",
            "splitAt": row["observed"]["splitAt"], "evaluationEnd": row["observed"]["evaluationEnd"],
            "bridge": {"edgeId": BRIDGE_EDGE, "at": bridge[0]["after"]["at"], "from": bridge[0]["after"]["from"], "to": bridge[0]["after"]["to"]},
            "decision": decision,
            "separationAtDecision": at_decision,
            "separationLater": later,
            "lateLabel": None,
        })
    history_id, case_id, label = LATE_LABEL
    row = rows[case_id]
    late = [change for change in row["mechanicalIntervention"]["changedLabels"] if change["transactionId"] == "T_B"]
    decision = _decision(row, _target(row, "T_B"))
    if len(late) != 1 or late[0]["labelledAt"] != row["observed"]["evaluationEnd"] or decision["labelAvailable"]:
        raise RetainedEvidenceMismatch(f"{case_id} is not a label admitted exactly at evaluation end")
    histories.append({
        "id": history_id, "label": label, "caseId": case_id, "inputSha256": row["inputConfigurationSha256"],
        "transactionId": "T_B", "payer": "account:B",
        "splitAt": row["observed"]["splitAt"], "evaluationEnd": row["observed"]["evaluationEnd"],
        "bridge": None, "decision": decision, "separationAtDecision": None, "separationLater": None,
        "lateLabel": {"label": late[0]["label"], "labelledAt": late[0]["labelledAt"]},
    })
    return {
        "dataKind": result["dataKind"],
        "stage": result["stage"],
        "source": {
            "revision": receipt["sourceCommit"],
            "profile": result["profile"],
            "result": "platform/evaluation/results/gfm10-development-trace/attempt-1/result.json",
            "resultSha256": RESULT_FILE_SHA256,
            "resultCanonicalSha256": receipt["resultCanonicalSha256"],
        },
        "currency": rows[case_id]["observed"]["currency"],
        "minorDigits": rows[case_id]["observed"]["minorDigits"],
        "histories": histories,
    }


if __name__ == "__main__":
    print(json.dumps(build_fixture(), indent=2))
