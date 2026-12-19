"""Score the frozen synthetic GF-M13 review pack with its separate, hand-authored oracle."""

from collections import Counter, defaultdict
from copy import deepcopy
from decimal import Decimal
from hashlib import sha256
import json
from pathlib import Path
import platform
import statistics
import sys
import time

ROOT = Path(__file__).resolve().parent
QUANT = ROOT.parent / "services/quant-engine"
sys.path.insert(0, str(QUANT))
from gefi_quant.trade_document_review import VERSION, review_documents  # noqa: E402

PROTOCOL = ROOT / "protocols/gfm13-independent-review-v1.json"


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def digest(value):
    return sha256(canonical(value).encode()).hexdigest()


def file_digest(path):
    return sha256(path.read_bytes()).hexdigest()


def load_pack():
    protocol = json.loads(PROTOCOL.read_bytes())
    subject, population = protocol["subject"], protocol["population"]
    files = {
        ROOT / population["fixture"]: population["fixtureSha256"],
        ROOT / population["labels"]: population["labelsSha256"],
        QUANT / "gefi_quant/trade_document_review.py": subject["producerSha256"],
        QUANT / "declarations/trade-document-review-1.0.0.json": subject["declarationSha256"],
    }
    for path, expected in files.items():
        if file_digest(path) != expected:
            raise ValueError(f"Frozen GF-M13 input or dependency changed: {path.name}")
    fixture = json.loads((ROOT / population["fixture"]).read_bytes())
    labels = json.loads((ROOT / population["labels"]).read_bytes())["cases"]
    ids = [case["id"] for case in fixture["cases"]]
    if ids != population["test"] or ids != [row["id"] for row in labels] or len(set(ids)) != len(ids):
        raise ValueError("Frozen GF-M13 case inventory does not match its labels")
    return protocol, fixture, labels


def identity(fixture, case_id, kind, key):
    return sha256(f"{fixture['fixture']}:{case_id}:{kind}:{key}".encode()).hexdigest()


def materialize(fixture, case):
    """Apply only input edits. The label file never enters model input."""
    config = deepcopy(fixture["configuration"])
    docs = fixture["documents"]
    pages = {p["id"]: deepcopy(p["lines"]) for d in docs for p in d["pages"]}
    for change in case.get("lineChanges", []):
        lines = pages[change["page"]]
        index, = [i for i, row in enumerate(lines) if row["line"].split(":", 1)[0] == change["label"]]
        lines[index] = deepcopy(change["observation"])
    config.update(bundleId=f"{fixture['fixture']}-{case['id']}", documents=[])
    for d in docs:
        declared = [p["id"] for p in d["pages"]]
        received = case.get("receivedPages", {}).get(d["id"], declared)
        config["documents"].append({
            "documentId": d["id"], "documentType": d["type"], "receivedDate": d["receivedDate"],
            "artifactSha256": identity(fixture, case["id"], "document", d["id"]),
            "pageManifest": [identity(fixture, case["id"], "page", p) for p in declared],
            "labels": deepcopy(d["labels"]),
            "pages": [{"sha256": identity(fixture, case["id"], "page", p), "lines": pages[p]} for p in received],
        })
    return config


def expected_citation(fixture, case_id, expected):
    return {
        "documentId": expected["document"], "field": expected["field"],
        "declaredArtifactSha256": identity(fixture, case_id, "document", expected["document"]),
        "declaredPageSha256": identity(fixture, case_id, "page", expected["page"]),
        "receivedPage": expected["received"], "manifestPage": expected["manifest"],
        "bbox": [f"{Decimal(point):.8f}" for point in expected["bbox"]],
    }


def observation(fixture, label, config, result):
    """Keep all exact comparisons and the review evidence needed to explain each decision."""
    field_id = lambda row: (row["documentId"], row["field"])
    evidence = {field_id(row): row for row in result["fieldEvidence"]}
    unresolved = {field_id(row): row for row in result["unresolvedFields"]}
    reconciliation = result["reconciliation"]
    financial_fields = {field_id(row): row for row in reconciliation["fields"]}
    checks = {row["ruleId"]: row for row in reconciliation["checks"]}
    findings = {row["ruleId"]: row for row in result["findings"] if row["stage"] == "reconciliation"}
    integrity = result["pageIntegrity"]
    comparisons = defaultdict(list)
    def add(metric, key, wanted, actual):
        comparisons[metric].append({"key": key, "expected": wanted, "observed": actual, "matches": wanted == actual})

    for target in label["locations"]:
        key = target["document"], target["field"]
        citation = evidence.get(key, {}).get("citation")
        add("coordinatesExact", list(key), expected_citation(fixture, label["id"], target), citation)
    add("pageHandoffExact", "document page decisions",
        {"findings": sorted(label["pageFindings"], key=canonical), "swaps": label["crossDocumentSwaps"]},
        {"findings": sorted(integrity["pageFindings"], key=canonical), "swaps": integrity["crossDocumentSwaps"]})
    for rule, status in label["reconciliation"].items():
        add("reconciliationExact", rule, status, checks.get(rule, {}).get("status"))
    if set(checks) != set(label["reconciliation"]):
        raise ValueError("Observed reconciliation rule inventory differs from the preregistered inventory")
    for rule, values in label.get("quantityCanonicals", {}).items():
        add("quantityValuesExact", rule, values, [checks[rule][side]["canonical"] if checks[rule][side] else None
                                                 for side in ("left", "right")])

    for expected in label["abstentions"]:
        key = expected["document"], expected["field"]
        field, financial = evidence.get(key), financial_fields.get(key)
        observed = {
            "fieldStatus": field["status"] if field else None,
            "normalized": field["normalised"] if field else None,
            "financialStatus": financial["status"] if financial else None,
        }
        if expected["mode"] == "unlocated":
            wanted = {"fieldStatus": None, "normalized": None, "financialStatus": None,
                      "unresolvedStatus": "review_required", "resolution": "unresolved_field",
                      "locations": [{"receivedPage": expected["receivedPage"], "reason": expected["reason"]}]}
            actual = unresolved.get(key, {})
            observed.update(unresolvedStatus=actual.get("status"), resolution=actual.get("reason"), locations=actual.get("locations"))
        else:
            wanted = {"fieldStatus": "review_required", "normalized": None, "reasons": sorted(expected["reasons"]),
                      "financialStatus": "review" if expected["mode"] == "normalization-review" else None}
            observed["reasons"] = sorted(field["reviewReasons"]) if field else None
        add("abstentionExact", list(key), wanted, observed)

    handoff = {
        "documentStatus": label["documentStatus"], "reviewState": "draft", "exportApproval": "not_recorded",
        "ocrExecution": "not_run", "experimentStatus": "not_run",
        "sourceIdentity": "caller_declared_ocr_and_page_metadata",
        "configurationSha256": digest({**config, "requestedAssurance": "none"}),
    }
    add("reviewDraftExact", "review handoff", handoff, {key: result.get(key) for key in handoff})
    if "party" in label:
        rule, = config["integrity"]["partyChecks"]
        expected = {**rule, **label["party"]}
        actual = next((row for row in integrity["partyChecks"] if row["ruleId"] == rule["ruleId"]), {})
        add("partyHandoffExact", rule["ruleId"], expected, {key: actual.get(key) for key in expected})

    for expected in label.get("findings", []):
        rule = expected["rule"]
        expected_ids = [tuple(pair) for pair in expected["sources"]]
        actual = findings.get(rule, {})
        actual_refs = actual.get("sources") or []
        wanted = {"status": expected["status"], "ruleCitation": f"lantern-ledger@1#{rule}",
                  "reasons": expected["reasons"], "sources": expected["sources"],
                  "exactFieldCitations": True}
        add("ruleHandoffExact", rule, wanted, {
            "status": actual.get("status"), "ruleCitation": actual.get("ruleCitation"),
            "reasons": actual.get("reasons"), "sources": [list(field_id(row)) for row in actual_refs],
            "exactFieldCitations": len(actual_refs) == len(expected_ids) and all(
                row == evidence.get(key, {}).get("citation") for row, key in zip(actual_refs, expected_ids)
            ),
        })

    by_type = defaultdict(Counter)
    for document in config["documents"]:
        counts = by_type[document["documentType"]]
        for field in document["labels"].values():
            key = document["documentId"], field
            counts["supplied"] += 1
            counts["accepted"] += financial_fields.get(key, {}).get("status") == "accepted"
            counts["sentToReview"] += key in unresolved or evidence.get(key, {}).get("status") == "review_required"
    page_count_flag = any(len(d["pageManifest"]) != len(d["pages"]) for d in config["documents"])
    literal_flag = None
    if label["id"] in ("equivalent-units", "quantity-conflict"):
        literals = {}
        for d in config["documents"]:
            if d["documentType"] in ("commercial_invoice", "bill_of_lading"):
                quantity_label, = [raw for raw, field in d["labels"].items() if field == "quantity"]
                value, = [r["line"].split(":", 1)[1].strip() for page in d["pages"] for r in page["lines"]
                          if r["line"].split(":", 1)[0] == quantity_label]
                literals[d["documentType"]] = value
        literal_flag = literals["commercial_invoice"] != literals["bill_of_lading"]
    return {
        "caseId": label["id"], "inputSha256": digest(config), "draftSha256": digest(result),
        "comparisons": dict(comparisons), "reviewLoad": {key: dict(value) for key, value in by_type.items()},
        "baselines": {"pageCountFlag": page_count_flag, "literalTransportQuantityFlag": literal_flag},
    }


def score(protocol, observations):
    counts = defaultdict(lambda: [0, 0])
    baselines = {"pageCountOnly": Counter(), "literalQuantity": Counter()}
    for case in observations:
        for metric, checks in case["comparisons"].items():
            counts[metric][0] += sum(row["matches"] for row in checks)
            counts[metric][1] += len(checks)
        for check in case["comparisons"]["reconciliationExact"]:
            metric = "trueDiscrepanciesDetected" if check["expected"] == "discrepancy" else "falseDiscrepancies"
            counts[metric][0] += check["observed"] == "discrepancy"
            counts[metric][1] += 1

        page_truth = bool(case["comparisons"]["pageHandoffExact"][0]["expected"]["findings"])
        flags = [("pageCountOnly", page_truth, case["baselines"]["pageCountFlag"])]
        literal = case["baselines"]["literalTransportQuantityFlag"]
        if literal is not None:
            quantity_truth = next(row["expected"] == "discrepancy" for row in case["comparisons"]["reconciliationExact"]
                                  if row["key"] == "MATCH-TRANSPORT-MASS")
            flags.append(("literalQuantity", quantity_truth, literal))
        for baseline, truth, flag in flags:
            baselines[baseline][("t" if flag == truth else "f") + ("p" if flag else "n")] += 1
    thresholds = protocol["thresholds"]["values"]
    if set(thresholds) != set(counts):
        raise ValueError("Score inventory differs from the registered metrics")
    metrics = {key: {"observed": counts[key], "required": required, "passed": counts[key] == required}
               for key, required in thresholds.items()}
    return metrics, {key: {name: counts[name] for name in ("tp", "fp", "fn", "tn")} for key, counts in baselines.items()}


def evaluate():
    protocol, fixture, labels = load_pack()
    observations, wall_ns = [], []
    for case, label in zip(fixture["cases"], labels, strict=True):
        config = materialize(fixture, case)
        before = time.perf_counter_ns()
        result = review_documents(config)
        wall_ns.append(time.perf_counter_ns() - before)
        observations.append(observation(fixture, label, config, result))
    metrics, baseline = score(protocol, observations)
    return {
        "protocol": protocol["protocol"], "protocolSha256": file_digest(PROTOCOL),
        "subject": protocol["subject"], "producerVersionObserved": VERSION,
        "population": protocol["population"], "status": "passed" if all(row["passed"] for row in metrics.values()) else "failed",
        "scope": "Deterministic review of public synthetic OCR observations. The full GF-M13 experiment stays separate.",
        "catalogueExperimentStatus": "not_run", "criteria": metrics, "baselines": baseline,
        "observations": observations,
        "runtime": {"python": platform.python_version(), "os": platform.system(), "arch": platform.machine(),
                    "compositionWallNanoseconds": wall_ns, "medianCompositionWallNanoseconds": int(statistics.median(wall_ns))},
        "unavailable": {"ocrAccuracy": "not_measured", "extractionLatency": "not_measured",
                        "qualifiedReviewerOutcomes": "not_measured", "representativeDocumentPerformance": "not_measured"},
    }


if __name__ == "__main__":
    print(json.dumps(evaluate(), indent=2, ensure_ascii=False))
