"""GF-M13 review draft for one shipment, composed from the typed-refusal rules in `trade_doc_110`.

Input is OCR observations, not pixels. Every result is a draft for human review. `trade_document_review` (1.0.0) is
pinned by its declaration, its API adapter and a retained independent review, so it is unchanged. This version differs
from it in three ways:

- it calls the 1.1.0 rules, so a malformed name is refused with a code instead of raising TypeError;
- a shipment date whose presentation period cannot be represented goes to review instead of raising OverflowError;
- `requestedAssurance` is an input, so `proof_required` returns a blocked result instead of an input error.
"""
from collections import Counter
import copy
import json
import re

from .cash import day
from .reference_common import NumericalError, blocked, decimal, fields, identity, metadata
from .trade_doc_ocr_recovery import capture_review_packet
from .trade_doc_110 import (BUNDLE_NAMES, RECON_NAMES, check_bundle_with_extraction_confidence, check_presentation,
                            reconcile_documents, require_names)
from .trade_doc_recon import DOCUMENT_TYPES

VERSION = "trade-document-review-1.1.0"
MAX_INPUT_BYTES = 2 * 1024 * 1024
TOP = "bundleId informationCutoff minConfidence normalization integrity presentation documents requestedAssurance"
NORMALIZATION = "currencyMinorDigits quantityUnits partySuffixes requiredDocuments ruleSet"
INTEGRITY = "transliterationTable screeningRegistry screeningReferences partyChecks"
PRESENTATION = "calendar credit ruleSet requiredPerShipment"
# Document fields are captured from OCR lines here, so only the caller-declared names can be malformed.
REVIEW_NAMES = (("documents * documentType", "DOCUMENT_TYPE"),
                *((f"{part} {path}", code) for part, names in (("normalization", RECON_NAMES), ("integrity", BUNDLE_NAMES))
                  for path, code in names if not path.startswith("documents")))


def _error(code, field):
    raise NumericalError(code, field)


def review_documents(config):
    fields(config, TOP, "tradeDocumentReview")
    try:
        if len(json.dumps(config, allow_nan=False).encode()) > MAX_INPUT_BYTES:
            _error("INPUT_SIZE", "documents")
    except (TypeError, ValueError) as error:
        raise NumericalError("INVALID_JSON_INPUT", "config") from error
    meta = metadata(config, "GF-M13", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)
    require_names(config, REVIEW_NAMES)
    c = copy.deepcopy(config)
    identity(c["bundleId"], "bundleId")
    cutoff = day(c["informationCutoff"], "informationCutoff")
    threshold = decimal(c["minConfidence"], "minConfidence")
    if not 0 < threshold <= 1:
        _error("CONFIDENCE_THRESHOLD_RANGE", "minConfidence")
    fields(c["normalization"], NORMALIZATION, "normalization")
    fields(c["integrity"], INTEGRITY, "integrity")
    fields(c["presentation"], PRESENTATION, "presentation")
    # One LC and at most one invoice/BL/inspection, assigned to one shipment.
    docs = c["documents"]
    if not isinstance(docs, list) or not 1 <= len(docs) <= 4:
        _error("DOCUMENT_COUNT", "documents")
    ids, types, parsed, evidence, unresolved, citations = set(), set(), [], [], [], {}
    withheld = []
    for d in docs:
        fields(d, "documentId documentType receivedDate artifactSha256 pageManifest labels pages", "document")
        did = identity(d["documentId"], "documentId")
        if did in ids or d["documentType"] in types:
            _error("DUPLICATE_DOCUMENT", "documents")
        ids.add(did)
        types.add(d["documentType"])
        if d["documentType"] not in DOCUMENT_TYPES:
            _error("DOCUMENT_TYPE", "documentType")
        if not isinstance(d["artifactSha256"], str) or not re.fullmatch(r"[0-9a-f]{64}", d["artifactSha256"]):
            _error("ARTIFACT_DIGEST", "artifactSha256")
        manifest = d["pageManifest"]
        if (not isinstance(manifest, list) or not 1 <= len(manifest) <= 32
                or any(not isinstance(v, str) or not re.fullmatch(r"[0-9a-f]{64}", v) for v in manifest)):
            _error("PAGE_MANIFEST", "pageManifest")
        if not isinstance(d["pages"], list) or not 1 <= len(d["pages"]) <= 32:
            _error("PAGE_COUNT", "pages")
        # Validate received date before reading text; future content never enters reports.
        future = day(d["receivedDate"], "receivedDate") > cutoff
        received, candidates, problems = [], [], {}
        for position, p in enumerate(d["pages"], 1):
            fields(p, "sha256 lines", "page")
            if not isinstance(p["sha256"], str) or not re.fullmatch(r"[0-9a-f]{64}", p["sha256"]):
                _error("PAGE_DIGEST", "sha256")
            received.append(p["sha256"])
            capture = capture_review_packet({"lines": p["lines"], "labels": d["labels"], "page": position,
                                             "minConfidence": c["minConfidence"], "requestedAssurance": "none"})
            if future:
                continue
            for f in capture["fields"]:
                candidates.append(f)
            for name, reason in capture["unresolved"].items():
                if reason != "label_not_located":
                    problems.setdefault(name, []).append({"receivedPage": position, "reason": reason})
        selected = []
        counts = Counter(f["field"] for f in candidates)
        if future:
            withheld.append(did)
        else:
            for name in d["labels"].values():
                if counts[name] != 1 or name in problems:
                    unresolved.append({"documentId": did, "field": name, "status": "review_required",
                                       "reason": "multiple_field_candidates" if counts[name] > 1 else
                                       "unresolved_field" if name in problems else "field_not_located",
                                       "locations": problems.get(name, [])})
            for f in candidates:
                name = f["field"]
                if counts[name] != 1 or name in problems:
                    continue
                selected.append({k: f[k] for k in ("field", "rawValue", "source", "confidence")})
                page = received[f["source"]["page"] - 1]
                citation = {"documentId": did, "field": name, "declaredArtifactSha256": d["artifactSha256"],
                            "declaredPageSha256": page, "receivedPage": f["source"]["page"],
                            "manifestPage": manifest.index(page) + 1 if page in manifest else None,
                            "bbox": f["source"]["bbox"]}
                citations[did, name] = citation
                evidence.append({"documentId": did, "documentType": d["documentType"], **f,
                                 "citation": citation})
        parsed.append({"documentId": did, "documentType": d["documentType"], "receivedDate": d["receivedDate"],
                       "pageManifest": manifest, "receivedPages": received, "fields": selected})
    shared = {"bundleId": c["bundleId"], "informationCutoff": c["informationCutoff"],
              "minConfidence": c["minConfidence"], "requestedAssurance": "none"}
    integrity = check_bundle_with_extraction_confidence({**shared, **c["integrity"],
                "partySuffixes": c["normalization"]["partySuffixes"], "documents": parsed})
    defective = {f["documentId"] for f in integrity["pageFindings"]}
    states = {(r["documentId"], r["field"]): r for r in integrity["fields"]}
    allowed = set()
    for e in evidence:
        row = states[e["documentId"], e["field"]]
        reasons = list(row["reviewReasons"])
        if e["documentId"] in defective:
            reasons.append("document_page_integrity_requires_review")
        if e["reviewStatus"] != "confidence_gate_passed":
            reasons.extend(e["reviewReasons"])
        e["status"] = "review_required" if reasons else "eligible_for_reconciliation"
        e["reviewReasons"] = sorted(set(reasons))
        if not reasons:
            allowed.add((e["documentId"], e["field"]))
    financial_docs = [{"documentId": d["documentId"], "documentType": d["documentType"],
                       "receivedDate": d["receivedDate"], "pageCount": len(d["receivedPages"]),
                       "fields": [f for f in d["fields"] if (d["documentId"], f["field"]) in allowed]}
                      for d in parsed]
    financial = reconcile_documents({**shared, **c["normalization"], "documents": financial_docs})
    presentation_docs = [{**d, "shipmentId": None if d["documentType"] == "letter_of_credit" else "shipment-1"}
                         for d in financial_docs]
    presentation = check_presentation({**{k: v for k, v in shared.items() if k != "bundleId"},
                    "presentationId": c["bundleId"], **{k: c["normalization"][k] for k in
                    ("currencyMinorDigits", "quantityUnits", "partySuffixes")}, **c["presentation"],
                    "shipments": ["shipment-1"], "documents": presentation_docs})
    # A normalization failure also abstains; page/confidence eligibility is not acceptance.
    normal = {(r["documentId"], r["field"]): r for r in financial["fields"]}
    presented = {(r["documentId"], r["field"]): r for r in presentation["fields"]}
    for e in evidence:
        r = normal.get((e["documentId"], e["field"]))
        e["normalised"] = r["normalised"] if r else None
        for row in (r, presented.get((e["documentId"], e["field"]))):
            if row and row["status"] != "accepted":
                e["status"] = "review_required"
                e["reviewReasons"] = sorted(set(e["reviewReasons"] + row["reviewReasons"]))
    # All facts in the draft are values/decisions returned by the existing rules.
    by_type = {d["documentType"]: d["documentId"] for d in financial_docs}
    findings = []
    for stage, result in (("reconciliation", financial), ("presentation", presentation)):
        for check in result["checks"]:
            if check["status"] == "consistent":
                continue
            refs = []
            if stage == "reconciliation":
                for side in (check.get("left"), check.get("right")):
                    if side:
                        did = side.get("documentId")
                        ref = citations.get((did, side.get("field")))
                        if ref:
                            refs.append(ref)
            else:
                dependencies = {
                    "aggregateAmount": [("letter_of_credit", "amount"), ("commercial_invoice", "amount")],
                    "aggregateQuantity": [("letter_of_credit", "quantity"), (c["presentation"]["credit"]["quantitySource"], "quantity")],
                    "latestShipment": [("bill_of_lading", "shipmentDate"), ("letter_of_credit", "latestShipmentDate")],
                    "presentationPeriod": [("bill_of_lading", "shipmentDate")],
                    "expiry": [("letter_of_credit", "expiryDate")],
                }
                refs = [citations[by_type[t], f] for t, f in dependencies.get(check["check"], [])
                        if (by_type.get(t), f) in citations]
            findings.append({"stage": stage, "ruleId": check["ruleId"], "status": check["status"],
                             "ruleCitation": check["citation"], "reasons": check["reasons"], "sources": refs,
                             "receivedDateInputs": [{"documentId": d["documentId"], "receivedDate": d["receivedDate"]}
                                 for d in financial_docs if d["documentType"] != "letter_of_credit" and
                                 d["documentId"] not in withheld] if stage == "presentation" and
                                 check["check"] in ("presentationPeriod", "expiry") else []})
    needs_review = bool(unresolved or defective or findings or integrity["bundleStatus"] != "no_integrity_issue_detected" or
                        any(e["status"] == "review_required" for e in evidence))
    # Missing required documents are separate existing rule findings, not invented field citations.
    needs_review = needs_review or bool(financial["missingDocuments"])
    return {"model": "GF-M13", "modelVersion": VERSION, "configurationSha256": meta["configurationSha256"],
            "experimentStatus": "not_run", "documentStatus": "review_required" if needs_review else "no_discrepancy_detected",
            "reviewState": "draft", "exportApproval": "not_recorded", "ocrExecution": "not_run",
            "sourceIdentity": "caller_declared_ocr_and_page_metadata", "withheldAfterCutoff": sorted(withheld),
            "fieldEvidence": evidence, "unresolvedFields": unresolved, "findings": findings,
            "pageIntegrity": {k: integrity[k] for k in ("pageFindings", "crossDocumentSwaps", "partyChecks", "screeningReferences")},
            "reconciliation": {k: financial[k] for k in ("bundleStatus", "missingDocuments", "fields", "checks", "discrepancies", "reviewQueue")},
            "presentation": {k: presentation[k] for k in ("presentationStatus", "fields", "checks", "discrepancies", "reviewQueue")},
            "componentVersions": ["trade-doc-ocr-recovery-1.0.0", "trade-doc-bundle-confidence-1.1.0",
                                  "trade-doc-recon-1.1.0", "trade-doc-presentation-1.1.0"],
            "limitations": ["Consumes OCR observations; no OCR engine or new OCR accuracy is measured.",
                            "One shipment; at most one document per supported type. No prior drawings are tracked.",
                            "Page/image identities are declared metadata; source permission and byte verification belong to the service boundary.",
                            "Rule citations are configured rules, not legal findings, sanctions screening or goods classification.",
                            "Draft discrepancies require human resolution; no operational export approval is recorded."]}
