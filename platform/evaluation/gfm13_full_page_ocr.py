"""Run the frozen full-page GF-M13 synthetic protocol using the local Vision driver."""

import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import platform
from statistics import median
import subprocess
import tempfile
import time

from gefi_quant.trade_doc_bundle import check_bundle_with_extraction_confidence
from gefi_quant.trade_doc_ocr import VERSION, capture_fields

ROOT = Path(__file__).resolve().parent
PROTOCOL = ROOT / "protocols/gfm13-synthetic-full-page-ocr-v1.json"


def _sha(path):
    return sha256(Path(path).read_bytes()).hexdigest()


def _text(value):
    return " ".join(value.split())


def intersection_over_union(first, second):
    x0, y0, x1, y1 = map(float, first)
    a0, b0, a1, b1 = map(float, second)
    intersection = max(0, min(x1, a1) - max(x0, a0)) * max(0, min(y1, b1) - max(y0, b0))
    union = (x1 - x0) * (y1 - y0) + (a1 - a0) * (b1 - b0) - intersection
    return intersection / union if union else 0


def score_page(expected, fields, statuses, boxes, policy):
    captured = {f["field"]: f for f in fields}
    observations = []
    for name, target in expected.items():
        candidate = captured.get(name)
        located = candidate is not None
        raw = candidate["rawValue"] if located else None
        overlap = intersection_over_union(candidate["source"]["bbox"], boxes[name]) if located and target else None
        exact = bool(target and located and _text(target) == _text(raw))
        correct = bool(exact and overlap is not None and overlap >= float(policy["minLocationIoU"]))
        passed_gate = statuses.get(name) == "source_verified"
        outcome = "exact_accepted" if passed_gate and correct else "wrong_accepted" if passed_gate else "abstained"
        observations.append({
            "field": name, "expected": target, "expectedRegion": boxes.get(name),
            "ocr": candidate, "exactText": exact, "intersectionOverUnion": overlap,
            "baselineOutcome": "exact_accepted" if correct else "wrong_accepted" if located else "abstained",
            "outcome": outcome,
        })
    return observations


def _driver(driver, command, image, seconds, page=None):
    result = subprocess.run([str(driver), command, str(image)], input=json.dumps(page) if page else None,
                            text=True, capture_output=True, timeout=seconds, check=True)
    return json.loads(result.stdout)


def _one_page(driver, directory, protocol, document, condition):
    template = document["fields"]
    visible_fields = [{**item, "value": None if condition == "erased_first_value" and index == 0 else item["value"]}
                      for index, item in enumerate(template)]
    expected = {item["field"]: item["value"] for item in visible_fields}
    page = {**protocol["page"], "heading": document["heading"], "footer": document["footer"],
            "condition": condition, "fields": visible_fields}
    image = directory / f'{document["id"]}-{condition}.png'
    seconds = protocol["resources"]["secondsPerOCRProcess"]
    ground = _driver(driver, "render", image, seconds, page)
    started = time.monotonic_ns()
    recognized = _driver(driver, "read", image, seconds)
    elapsed = time.monotonic_ns() - started
    fields, unresolved = capture_fields(recognized, {item["label"]: item["field"] for item in template}, 1)
    fingerprint = f"sha256:{_sha(image)}"
    bundle = check_bundle_with_extraction_confidence({
        "bundleId": f'{document["id"]}-{condition}', "informationCutoff": "2026-12-06",
        "partySuffixes": [],
        "transliterationTable": {"tableId": "synthetic-empty-transliteration", "version": "1", "entries": []},
        "screeningRegistry": {"registryId": "synthetic-empty-registry", "version": "1", "sources": []},
        "screeningReferences": [],
        "partyChecks": [], "requestedAssurance": "none", "minConfidence": protocol["minConfidence"],
        "documents": [{"documentId": document["id"], "documentType": document["documentType"],
                       "receivedDate": "2026-12-06", "pageManifest": [fingerprint],
                       "receivedPages": [fingerprint], "fields": fields}],
    })
    statuses = {item["field"]: item["status"] for item in bundle["fields"]}
    return {"documentId": document["id"], "documentType": document["documentType"], "condition": condition,
            "pageFingerprint": fingerprint, "ocrWallNanoseconds": elapsed, "recognizedLines": recognized,
            "unresolved": unresolved, "bundleFieldStates": bundle["fields"],
            "observations": score_page(expected, fields, statuses, ground, protocol)}


def summarize(pages, protocol):
    observations = [row for page in pages for row in page["observations"]]
    counts = Counter(row["outcome"] for row in observations)
    baseline = Counter(row["baselineOutcome"] for row in observations)
    clean = sum(row["outcome"] == "exact_accepted" for page in pages if page["condition"] == "clean"
                for row in page["observations"])
    erased = sum(row["expected"] is None and row["outcome"] == "abstained" for row in observations)
    grouped = []
    for page in pages:
        grouped.append({"documentType": page["documentType"], "condition": page["condition"],
                        "present": sum(row["expected"] is not None for row in page["observations"]),
                        "counts": dict(Counter(row["outcome"] for row in page["observations"]))})
    thresholds = protocol["comparisons"]["thresholds"]
    criteria = {"cleanLocatedExactCount": clean >= thresholds["minimumCleanLocatedExactCount"],
                "wrongAcceptedCount": counts["wrong_accepted"] <= thresholds["maximumWrongAcceptedCount"],
                "erasedAbstentions": erased == thresholds["requiredErasedAbstentions"]}
    present = sum(row["expected"] is not None for row in observations)
    accepted = counts["exact_accepted"] + counts["wrong_accepted"]
    return {
        "status": "passed" if all(criteria.values()) else "failed", "criteria": criteria,
        "expectedPresentFields": present,
        "expectedAbsentFields": sum(row["expected"] is None for row in observations),
        "exactAcceptancePrecision": {"numerator": counts["exact_accepted"], "denominator": accepted} if accepted else None,
        "exactFieldRecall": {"numerator": counts["exact_accepted"], "denominator": present} if present else None,
        "counts": dict(counts), "baselineCounts": dict(baseline), "erasedAbstentions": erased,
        "cleanLocatedExactCount": clean, "byDocumentTypeAndCondition": grouped,
        "medianOcrWallNanoseconds": {
            condition: int(median(page["ocrWallNanoseconds"] for page in pages if page["condition"] == condition))
            for condition in protocol["conditions"]
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--driver", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.out.exists() or not args.driver.is_file():
        parser.error("Use a local Vision driver and a fresh attempt path")
    driver = args.driver.resolve()
    protocol = json.loads(PROTOCOL.read_bytes())
    with tempfile.TemporaryDirectory(prefix="gfm13-full-pages-") as temporary:
        pages = [_one_page(driver, Path(temporary), protocol, document, condition)
                 for document in protocol["documents"] for condition in protocol["conditions"]]
    report = {
        "protocolId": protocol["protocolId"], "protocolSha256": _sha(PROTOCOL), "scope": protocol["scope"],
        "sourceRevision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
        "provider": protocol["engine"], "extractorVersion": VERSION, "driverSha256": _sha(driver),
        "environment": {"python": platform.python_version(), "osBuild": platform.platform(),
                        "macOSProductVersion": platform.mac_ver()[0]},
        **summarize(pages, protocol), "pages": pages,
    }
    with args.out.open("x") as handle:
        json.dump(report, handle, indent=2, allow_nan=False)
        handle.write("\n")


if __name__ == "__main__":
    main()
