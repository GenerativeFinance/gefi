"""Project retained GF-M14 quote-decision cases into a display-only quote recovery journey.

Reads the retained attempt-1 conformance result only. Nothing is recomputed,
registered or written beside it. The start is the retained selection whose
only quote expired at the request time; each reply is another retained case
for the same synthetic payment that the workspace can read in its place:
a fresh quote on the same route, a fallback route, and the two typed input
refusals. Every case is fixed synthetic conformance input, never a live
quote, and none of them can initiate a payment. Run from platform/:

    PYTHONPATH=evaluation python -m gfm14_quote_recovery_fixture apps/web/src/lib/m8
"""
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ATTEMPT = ROOT / "results" / "gfm14-quote-decision" / "attempt-1"
RESULT_FILE_SHA256 = "34a18d5bb11cf5be589dee328780a1e8f6fc817d1d597f6dd9ad1517ca181936"
RECEIPT_FILE_SHA256 = "7b2c5a8a1fbba763942ffdf4e1c7a9c0bde65e2e52a4cd79b0f60f1b47527d3d"
SOURCE_COMMIT = "b95e13346ea72ddfff326a00c03911298be273d8"
MODEL_VERSION = "payment-quote-decision-1.0.0"
MINOR_DIGITS = {"EUR": 2, "USD": 2}
SELECTION_FILE = "payment-quote-recovery-selection.json"
REPLIES_FILE = "payment-quote-recovery-replies.json"

START = "quote-expiry-at-request"
# (reply id, retained case, label shown before it is read)
REPLIES = (
    ("fresh-quote", "quote-valid-one-second", "Fresh quote on the same route"),
    ("fallback-route", "stale-expired-fx", "Fallback route while the direct quote stays expired"),
    ("refused-direction", "invalid-quote-direction", "Reply with a quote in the wrong currency direction"),
    ("refused-tier-table", "unsupported-tier-table", "Reply with an unsupported fee tier table"),
)


class RetainedEvidenceMismatch(ValueError):
    pass


def _canonical_sha256(value):
    encoded = json.dumps(value, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()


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
    if result["dataKind"] != "synthetic":
        raise RetainedEvidenceMismatch("retained result is not synthetic")
    return result, receipt


def _route(route):
    return {
        "routeId": route["routeId"],
        "hops": [
            {
                "hopId": hop["hopId"],
                "provider": hop["provider"],
                "fromCurrency": hop["fromCurrency"],
                "toCurrency": hop["toCurrency"],
                "quoteId": hop["quote"]["quoteId"],
                "quotedAt": hop["quote"]["quotedAt"],
                "expiresAt": hop["quote"]["expiresAt"],
                "startTime": hop["startTime"],
            }
            for hop in route["hops"]
        ],
        "rejections": [reason["reason"] for reason in route.get("rejectionReasons", [])],
    }


def _decision(case_id, row):
    observed = row["observed"]
    if "error" in observed:
        error = observed["error"]
        if set(error) != {"code", "field"}:
            raise RetainedEvidenceMismatch(f"{case_id} refusal is not a typed error")
        return {"kind": "refused", "caseId": case_id, "inputSha256": row["inputSha256"], "code": error["code"], "field": error["field"]}
    if observed.get("modelVersion") != MODEL_VERSION:
        raise RetainedEvidenceMismatch(f"{case_id} is not a {MODEL_VERSION} decision")
    if observed["paymentInitiation"] != "not_supported_recommendation_only" or observed["executionStatus"] != "not_requested":
        raise RetainedEvidenceMismatch(f"{case_id} does not state that it is recommendation only")
    if {observed["sourceCurrency"], observed["destinationCurrency"]} - MINOR_DIGITS.keys():
        raise RetainedEvidenceMismatch(f"{case_id} uses a currency without declared display digits")
    recommended = observed["recommendedRoute"]
    return {
        "kind": "decision",
        "caseId": case_id,
        "inputSha256": row["inputSha256"],
        "result": observed["result"],
        "paymentId": observed["paymentId"],
        "decisionAt": observed["decisionAt"],
        "requestTime": observed["requestTime"],
        "sourceCurrency": observed["sourceCurrency"],
        "destinationCurrency": observed["destinationCurrency"],
        "amountMinor": observed["amountMinor"],
        "minorDigits": {"source": MINOR_DIGITS[observed["sourceCurrency"]], "destination": MINOR_DIGITS[observed["destinationCurrency"]]},
        "paymentInitiation": observed["paymentInitiation"],
        "executionStatus": observed["executionStatus"],
        "fxStalenessPolicy": observed["fxStalenessPolicy"],
        "recommendedRoute": None if recommended is None else {
            **_route(recommended),
            "landedAmountMinor": recommended["landedAmountMinor"],
            "arrivalTime": recommended["arrivalTime"],
        },
        "rejectedRoutes": [_route(route) for route in observed["rejectedRoutes"]],
        "limitations": observed["limitations"][:2],
    }


def build_fixture(attempt=ATTEMPT):
    result, receipt = load_retained(attempt)
    rows = {row["caseId"]: row for row in result["rows"]}
    start = _decision(START, rows[START])
    if start["kind"] != "decision" or start["result"] != "no_feasible_route" or \
            [route["rejections"] for route in start["rejectedRoutes"]] != [["expired_quote"]]:
        raise RetainedEvidenceMismatch("the retained start is not a single route with an expired quote")
    replies = []
    for reply_id, case_id, label in REPLIES:
        decision = _decision(case_id, rows[case_id])
        if decision["kind"] == "decision" and (decision["paymentId"], decision["amountMinor"], decision["sourceCurrency"], decision["destinationCurrency"]) != \
                (start["paymentId"], start["amountMinor"], start["sourceCurrency"], start["destinationCurrency"]):
            raise RetainedEvidenceMismatch(f"{case_id} is not a reply for the same synthetic payment")
        replies.append({"id": reply_id, "label": label, **decision})
    source = {
        "revision": receipt["sourceCommit"],
        "protocolRevision": receipt["protocolCommit"],
        "profile": result["profile"],
        "modelVersion": MODEL_VERSION,
        "result": "platform/evaluation/results/gfm14-quote-decision/attempt-1/result.json",
        "resultSha256": RESULT_FILE_SHA256,
        "resultCanonicalSha256": receipt["resultCanonicalSha256"],
    }
    selection = {
        "dataKind": "synthetic",
        "source": source,
        "selection": start,
        "replies": [{"id": reply["id"], "label": reply["label"], "caseId": reply["caseId"]} for reply in replies],
    }
    return selection, {"dataKind": "synthetic", "resultCanonicalSha256": source["resultCanonicalSha256"], "replies": replies}


def write(directory):
    selection, replies = build_fixture()
    for name, value in ((SELECTION_FILE, selection), (REPLIES_FILE, replies)):
        (Path(directory) / name).write_text(json.dumps(value, indent=2) + "\n")


if __name__ == "__main__":
    write(sys.argv[1])
