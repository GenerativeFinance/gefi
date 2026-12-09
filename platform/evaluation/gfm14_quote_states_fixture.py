"""Project retained GF-M14 quote-decision cases into display-only workspace states.

Reads the retained attempt-1 conformance result only. Nothing is recomputed,
registered or written beside it. The output is a synthetic fixture for the
workspace's expired-quote, unavailable-route and truncated-search states.
It refuses if the retained bytes, the canonical result or the source pin differ
from the receipt. Run from platform/:

    PYTHONPATH=evaluation python -m gfm14_quote_states_fixture > \
        apps/web/src/lib/m8/payment-quote-states-fixture.json
"""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ATTEMPT = ROOT / "results" / "gfm14-quote-decision" / "attempt-1"
RESULT_FILE_SHA256 = "34a18d5bb11cf5be589dee328780a1e8f6fc817d1d597f6dd9ad1517ca181936"
RECEIPT_FILE_SHA256 = "7b2c5a8a1fbba763942ffdf4e1c7a9c0bde65e2e52a4cd79b0f60f1b47527d3d"
SOURCE_COMMIT = "b95e13346ea72ddfff326a00c03911298be273d8"
MODEL_VERSION = "payment-quote-decision-1.0.0"
# Display digits for the retained cases' currencies; any other currency is refused.
MINOR_DIGITS = {"EUR": 2, "USD": 2}

# Retained cases shown in the workspace, in display order. Each is fixed
# synthetic conformance input, never a live quote.
CASES = (
    ("expired-fallback", "stale-expired-fx"),
    ("expired-at-request", "quote-expiry-at-request"),
    ("all-unavailable", "all-routes-out"),
    ("search-truncated", "truncated-no-survivor"),
)


class RetainedEvidenceMismatch(ValueError):
    pass


def _canonical_sha256(value):
    encoded = json.dumps(value, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()


def _route(route):
    return {
        "routeId": route["routeId"],
        "hops": [
            {
                "hopId": hop["hopId"],
                "provider": hop["provider"],
                "quoteId": hop["quote"]["quoteId"],
                "quotedAt": hop["quote"]["quotedAt"],
                "expiresAt": hop["quote"]["expiresAt"],
                "startTime": hop["startTime"],
            }
            for hop in route["hops"]
        ],
        "rejections": [
            {key: value for key, value in reason.items() if key in ("hopId", "reason", "outageId")}
            for reason in route.get("rejectionReasons", [])
        ],
    }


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
    rows = {row["caseId"]: row for row in result["rows"]}
    states = []
    for state_id, case_id in CASES:
        observed = rows[case_id]["observed"]
        if observed.get("modelVersion") != MODEL_VERSION or result["dataKind"] != "synthetic":
            raise RetainedEvidenceMismatch(f"{case_id} is not a synthetic {MODEL_VERSION} decision")
        if {observed["sourceCurrency"], observed["destinationCurrency"]} - MINOR_DIGITS.keys():
            raise RetainedEvidenceMismatch(f"{case_id} uses a currency without declared display digits")
        recommended = observed["recommendedRoute"]
        states.append({
            "id": state_id,
            "caseId": case_id,
            "inputSha256": rows[case_id]["inputSha256"],
            "result": observed["result"],
            "paymentInitiation": observed["paymentInitiation"],
            "requestTime": observed["requestTime"],
            "sourceCurrency": observed["sourceCurrency"],
            "destinationCurrency": observed["destinationCurrency"],
            "amountMinor": observed["amountMinor"],
            "minorDigits": {
                "source": MINOR_DIGITS[observed["sourceCurrency"]],
                "destination": MINOR_DIGITS[observed["destinationCurrency"]],
            },
            "search": observed["search"],
            "recommendedRoute": None if recommended is None else {
                **_route(recommended),
                "landedAmountMinor": recommended["landedAmountMinor"],
                "arrivalTime": recommended["arrivalTime"],
            },
            "rejectedRoutes": [_route(route) for route in observed["rejectedRoutes"]],
        })
    return {
        "dataKind": "synthetic",
        "source": {
            "revision": receipt["sourceCommit"],
            "protocolRevision": receipt["protocolCommit"],
            "profile": result["profile"],
            "modelVersion": MODEL_VERSION,
            "result": "platform/evaluation/results/gfm14-quote-decision/attempt-1/result.json",
            "resultSha256": RESULT_FILE_SHA256,
            "resultCanonicalSha256": receipt["resultCanonicalSha256"],
        },
        "states": states,
    }


if __name__ == "__main__":
    print(json.dumps(build_fixture(), indent=2))
