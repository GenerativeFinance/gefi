"""Project the retained GF-M12 development trace into per-claim screening states for the workspace.

Reads the retained attempt-2 development trace only; nothing is regenerated or rescored.
At the exact-pHash rule (threshold 0) every synthetic claim is in exactly one state:

* ``referred``: a cross-claim pair was detected; referral is for human review only;
* ``screening_unavailable``: the image has no supplied hash and no supplied or encoded
  EXIF, so the rule abstains. This is not an adverse reason and not a clearance;
* ``no_rule_triggered``: hash available, no rule met. This is not a clearance.

Detected pairs are listed only where the retained direct source-pair trace has them; the
full sibling pair table is not retained per claim. Authored development labels are not
projected per claim. The refusal checks keep the
display from implying more than the trace shows. Run from platform/:

    PYTHONPATH=evaluation python -m gfm12_screening_states_fixture > \
        apps/web/src/lib/m8/claim-screening-states-fixture.json
"""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ATTEMPT = ROOT / "results" / "gfm12-development-trace" / "attempt-2"
RESULT_FILE_SHA256 = "d3d964a024618a992e629d1e4c76484796237bc5f66a9f57ebaeedfa5dcba965"
RECEIPT_FILE_SHA256 = "fcfb4f2e9ba483947f1af9570d872ed99769912157f1fffc9550223b9bf0af56"
SOURCE_COMMIT = "7d2dc98c681b31125d9079956ab24f406149c47e"
THRESHOLD = 0
ACTION = "refer_for_human_review_not_fraud_finding"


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
        raise RetainedEvidenceMismatch("retained result is not a synthetic development trace")
    return result, receipt


def build_fixture(attempt=ATTEMPT):
    result, receipt = load_retained(attempt)
    diagnostics = [item for item in result["thresholdDiagnostics"] if item["threshold"] == THRESHOLD]
    if len(diagnostics) != 1:
        raise RetainedEvidenceMismatch("the retained trace has no single threshold-0 diagnostic")
    diagnostic = diagnostics[0]
    if diagnostic["action"] != ACTION or diagnostic["automatedDenial"] != "not_supported":
        raise RetainedEvidenceMismatch("the retained referral is not human-review only")
    referred = set(diagnostic["referralClaimIds"])
    claims = {}
    for image in result["images"]:
        claims.setdefault(image["claimId"], []).append(image)
    detected = [pair for pair in diagnostic["sourcePairTrace"] if pair["detected"] and pair["crossClaim"]]
    projected = []
    for claim_id in sorted(claims):
        images = claims[claim_id]
        unavailable = [image for image in images if image["suppliedHash"] is None]
        for image in unavailable:
            if image["suppliedExifPresent"] or image["encodedExifPresent"]:
                raise RetainedEvidenceMismatch(f"{image['imageId']} lacks a hash but has metadata; state is ambiguous")
        if unavailable and claim_id in referred:
            raise RetainedEvidenceMismatch(f"{claim_id} abstained but was referred")
        state = "referred" if claim_id in referred else "screening_unavailable" if unavailable else "no_rule_triggered"
        ids = {image["imageId"] for image in images}
        pairs = [
            {"imageId": pair["imageId"], "sourceImageId": pair["sourceImageId"], "distance": pair["distance"], "byteEqual": pair["byteEqual"]}
            for pair in detected if pair["imageId"] in ids or pair["sourceImageId"] in ids
        ] if state == "referred" else []
        if state != "referred" and any(pair["imageId"] in ids for pair in detected):
            raise RetainedEvidenceMismatch(f"{claim_id} has a detected cross-claim pair but was not referred")
        projected.append({
            "claimId": claim_id,
            "state": state,
            "images": [{
                "imageId": image["imageId"],
                "fileName": image["fileName"],
                "payloadSha256": image["payloadSha256"],
                "byteSize": image["byteSize"],
                "hashSupplied": image["suppliedHash"] is not None,
                "suppliedExifPresent": image["suppliedExifPresent"],
                "encodedExifPresent": image["encodedExifPresent"],
                "metadataOrigin": image["metadataOrigin"],
                "asOf": image["asOf"],
            } for image in images],
            "detectedPairs": pairs,
        })
    unavailable_claims = [claim["claimId"] for claim in projected if claim["state"] == "screening_unavailable"]
    unavailable_reuse = sum(1 for image in result["images"] if image["claimId"] in unavailable_claims and image["contentReuse"])
    return {
        "dataKind": result["dataKind"],
        "stage": result["stage"],
        "source": {
            "revision": receipt["sourceCommit"],
            "profile": result["profile"],
            "result": "platform/evaluation/results/gfm12-development-trace/attempt-2/result.json",
            "resultSha256": RESULT_FILE_SHA256,
            "resultCanonicalSha256": receipt["resultCanonicalSha256"],
        },
        "rule": {"threshold": THRESHOLD, "method": diagnostic["method"], "action": diagnostic["action"], "automatedDenial": diagnostic["automatedDenial"]},
        "abstentionCounts": diagnostic["abstentionCounts"],
        # Aggregate only: how many unavailable claims the trace authored as content reuse.
        "unavailableAuthoredAsReuse": {"claims": len(unavailable_claims), "contentReuseImages": unavailable_reuse},
        "limitations": result["contract"]["limitations"][:3],
        "claims": projected,
    }


if __name__ == "__main__":
    print(json.dumps(build_fixture(), indent=2))
