"""Project the retained GF-M10 delayed-label trace into an investigator review queue.

Reads the retained development-trace attempt only; nothing is rescored. The
output is a synthetic, display-only fixture for the workspace alert review:
ranked alerts, their rule reasons and pre-cutoff source edges, label availability
at evaluation end, and the retained reviewer-workload ledger. It refuses changed
result/receipt bytes or a canonical digest that differs from the receipt. From platform/:

    PYTHONPATH=evaluation python -m gfm10_alert_review_fixture > \
        apps/web/src/lib/m8/fraud-alert-review-fixture.json
"""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ATTEMPT = ROOT / "results" / "gfm10-development-trace" / "attempt-1"
RESULT_FILE_SHA256 = "0ff742f08a8508fd7600bc3bb70c8b339515ad9776f10a6765783222077e80fb"
RECEIPT_FILE_SHA256 = "9173d27187520d97028500b93809c3eca588dfa5c70e27d21cdbf214dc07edb3"
SOURCE_COMMIT = "d1820673c207b4b050499e1a0a456c20ce104f07"
CASE_ID = "late-label-at-evaluation-end"
REVIEW_BUDGET = 3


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
    return result, receipt


def build_fixture(attempt=ATTEMPT):
    result, receipt = load_retained(attempt)
    row = next(r for r in result["rows"] if r["caseId"] == CASE_ID)
    observed = row["observed"]
    if observed["riskEstimate"] != "not_supported_uncalibrated_rule_points_only" \
            or observed["escalation"] != "not_supported_research_only":
        raise RetainedEvidenceMismatch("retained trace no longer declares uncalibrated, non-escalating output")
    evidence = {item["transactionId"]: item for item in observed["evidence"]}
    late = {lab["transactionId"]: lab for lab in row["mechanicalIntervention"]["changedLabels"]}
    ledger = next(point for point in observed["precisionRecallCurve"] if point["budget"] == REVIEW_BUDGET)
    alerts = []
    for ranked in observed["ranking"]:
        if ranked["rank"] > REVIEW_BUDGET:
            continue
        item = evidence.get(ranked["transactionId"], {"reasons": [], "evidenceSubgraph": None})
        delayed = late.get(ranked["transactionId"])
        alerts.append({
            "transactionId": ranked["transactionId"],
            "rank": ranked["rank"],
            "ruleScore": ranked["ruleScore"],
            "payerHistory": ranked["payerHistory"],
            "amountMinor": ranked["amountMinor"],
            "labelAtEvaluationEnd": ranked["label"],
            "delayedLabel": None if delayed is None else {"label": delayed["label"], "labelledAt": delayed["labelledAt"]},
            "reasons": [
                {"reasonCode": reason["reasonCode"], "supportingEdgeIds": reason["supportingEdgeIds"], "note": reason["note"]}
                for reason in item["reasons"]
            ],
            "subgraphEdgeIds": (item["evidenceSubgraph"] or {}).get("edgeIds", []),
        })
    return {
        "dataKind": result["dataKind"],
        "stage": result["stage"],
        "caseId": CASE_ID,
        "tenantId": observed["tenantId"],
        "currency": observed["currency"],
        "minorDigits": observed["minorDigits"],
        "splitAt": observed["splitAt"],
        "evaluationEnd": observed["evaluationEnd"],
        "riskEstimate": observed["riskEstimate"],
        "escalation": observed["escalation"],
        "reviewBudget": REVIEW_BUDGET,
        "retainedLedger": {key: ledger[key] for key in
                           ("effectiveAlerts", "truePositives", "falsePositiveReviewVolume", "alertedUnlabelled")},
        "alerts": alerts,
        "source": {
            "revision": receipt["sourceCommit"],
            "protocolRevision": receipt["protocolCommit"],
            "profile": result["profile"],
            "modelVersion": observed["modelVersion"],
            "resultSha256": RESULT_FILE_SHA256,
            "resultCanonicalSha256": receipt["resultCanonicalSha256"],
        },
    }


if __name__ == "__main__":
    print(json.dumps(build_fixture(), indent=2))
