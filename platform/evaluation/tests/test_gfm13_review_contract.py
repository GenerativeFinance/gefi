"""GF-M13 trade-document-review-1.0.0: declared schema vs producer on draft and refusal paths.

Synthetic mutations of the declared example only. This is a contract check: it
does not measure OCR accuracy, reviewer outcomes or representative performance,
and it changes no producer, declaration or adapter.
"""
import copy
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
QUANT = ROOT / "services/quant-engine"
sys.path.insert(0, str(QUANT))
from gefi_quant.reference_common import NumericalError  # noqa: E402
from gefi_quant.trade_document_review import VERSION, review_documents  # noqa: E402

DECLARATION = json.loads((QUANT / "declarations" / f"{VERSION}.json").read_bytes())
EXAMPLE = json.loads((QUANT / "declarations" / f"{VERSION}-example.json").read_bytes())
INPUT = Draft202012Validator(DECLARATION["inputSchema"])
OUTPUT = Draft202012Validator(DECLARATION["outputSchema"])
HEX = "a" * 64


def _page(c, index):
    return c["documents"][index]["pages"][0]


def _type(c, document_type):
    return next(d for d in c["documents"] if d["documentType"] == document_type)


# Admitted variants: each must produce a schema-valid review draft.
DRAFTS = {
    "threshold_one": lambda c: c.update(minConfidence="1"),
    "low_line_confidence": lambda c: _page(c, 0)["lines"][0].update(confidence="0.5"),
    "missing_line_confidence": lambda c: _page(c, 0)["lines"][0].pop("confidence"),
    "missing_value_box": lambda c: _page(c, 0)["lines"][0].pop("valueBox"),
    "no_lines": lambda c: _page(c, 0).update(lines=[]),
    "foreign_page": lambda c: _page(c, 0).update(sha256=HEX),
    "future_bill_of_lading": lambda c: _type(c, "bill_of_lading").update(receivedDate="2099-01-01"),
    "missing_inspection": lambda c: c["documents"].remove(_type(c, "inspection_certificate")),
    "quantity_conflict": lambda c: _type(c, "bill_of_lading")["pages"][0]["lines"][0].update(line="QUANTITY: 990 KG"),
    "amount_conflict": lambda c: _type(c, "commercial_invoice")["pages"][0]["lines"][0].update(line="AMOUNT: USD 101.00"),
    "currency_conflict": lambda c: _type(c, "commercial_invoice")["pages"][0]["lines"][0].update(line="AMOUNT: EUR 100.00"),
}

# Refusals: (declared input schema admits it?, exact producer code).
REFUSALS = {
    "proof_required": (False, "INPUT_FIELDS: tradeDocumentReview", lambda c: c.update(requestedAssurance="proof_required")),
    "extra_document_field": (False, "INPUT_FIELDS: document", lambda c: c["documents"][0].update(url="https://example.invalid")),
    "five_documents": (False, "DOCUMENT_COUNT: documents", lambda c: c["documents"].append(copy.deepcopy(c["documents"][0]))),
    "manifest_33_pages": (False, "PAGE_MANIFEST: pageManifest", lambda c: c["documents"][0].update(pageManifest=[HEX] * 33)),
    "pages_33": (False, "PAGE_COUNT: pages", lambda c: c["documents"][0].update(pages=[copy.deepcopy(_page(c, 0))] * 33)),
    "bad_page_digest": (False, "PAGE_DIGEST: sha256", lambda c: _page(c, 0).update(sha256="x")),
    "uppercase_artifact_digest": (False, "ARTIFACT_DIGEST: artifactSha256", lambda c: c["documents"][0].update(artifactSha256="A" * 64)),
    "empty_bundle_id": (False, "INVALID_ID: bundleId", lambda c: c.update(bundleId="")),
    "threshold_zero": (True, "CONFIDENCE_THRESHOLD_RANGE: minConfidence", lambda c: c.update(minConfidence="0")),
    "threshold_above_one": (True, "CONFIDENCE_THRESHOLD_RANGE: minConfidence", lambda c: c.update(minConfidence="1.5")),
    "no_documents": (True, "DOCUMENT_COUNT: documents", lambda c: c.update(documents=[])),
    "empty_manifest": (True, "PAGE_MANIFEST: pageManifest", lambda c: c["documents"][0].update(pageManifest=[])),
    "no_pages": (True, "PAGE_COUNT: pages", lambda c: c["documents"][0].update(pages=[])),
    "impossible_cutoff": (True, "INVALID_DATE: informationCutoff", lambda c: c.update(informationCutoff="2026-02-30")),
    "slash_received_date": (True, "INVALID_DATE: receivedDate", lambda c: c["documents"][0].update(receivedDate="11/03/2026")),
}

# The declared input schema is wider than the producer here; the producer refuses.
# Tightening it is a new declaration version for the owner (its sha is pinned by the API adapter).
SCHEMA_WIDER = {"threshold_zero", "threshold_above_one", "no_documents", "empty_manifest", "no_pages",
                "impossible_cutoff", "slash_received_date"}


def _variant(mutate):
    config = copy.deepcopy(EXAMPLE["input"])
    mutate(config)
    return config


class TradeReviewContract(unittest.TestCase):
    def assert_draft(self, result):
        self.assertEqual(list(OUTPUT.iter_errors(result)), [])
        self.assertEqual((result["model"], result["modelVersion"]), ("GF-M13", VERSION))
        self.assertEqual((result["reviewState"], result["exportApproval"]), ("draft", "not_recorded"))
        self.assertEqual((result["experimentStatus"], result["ocrExecution"]), ("not_run", "not_run"))

    def test_declared_example_is_the_only_clear_draft(self):
        result = review_documents(copy.deepcopy(EXAMPLE["input"]))
        self.assert_draft(result)
        self.assertEqual(result, EXAMPLE["output"])
        self.assertEqual(result["documentStatus"], "no_discrepancy_detected")
        self.assertEqual((result["unresolvedFields"], result["findings"], result["withheldAfterCutoff"]), ([], [], []))

    def test_admitted_variants_are_schema_valid_review_drafts(self):
        for name, mutate in DRAFTS.items():
            with self.subTest(name):
                config = _variant(mutate)
                self.assertTrue(INPUT.is_valid(config))
                result = review_documents(config)
                self.assert_draft(result)
                # Any withheld, unresolved or found item keeps the draft out of "no discrepancy".
                self.assertTrue(result["findings"] or result["unresolvedFields"] or result["withheldAfterCutoff"])
                self.assertEqual(result["documentStatus"], "review_required")

    def test_hand_derived_quantity_conflict_cites_both_sources(self):
        # Invoice 1000 KG vs bill of lading 990 KG: unequal under the declared equality rule.
        config = _variant(DRAFTS["quantity_conflict"])
        result = review_documents(config)
        ids = {d["documentType"]: d["documentId"] for d in config["documents"]}
        quantity = [f for f in result["findings"] if f["ruleId"] == "QUANTITY"]
        self.assertEqual(len(quantity), 1)
        self.assertEqual(quantity[0]["status"], "discrepancy")
        self.assertEqual(quantity[0]["reasons"], ["values_differ"])
        self.assertTrue(quantity[0]["ruleCitation"].endswith("#QUANTITY"))
        cited = {s["documentId"] for s in quantity[0]["sources"]}
        self.assertTrue({ids["commercial_invoice"], ids["bill_of_lading"]} <= cited)

    def test_currency_mismatch_is_a_discrepancy_not_a_conversion(self):
        result = review_documents(_variant(DRAFTS["currency_conflict"]))
        amount = [f for f in result["findings"] if f["ruleId"] == "AMOUNT"]
        self.assertEqual([(f["status"], f["reasons"]) for f in amount], [("discrepancy", ["values_differ"])])

    def test_future_document_is_withheld_from_evidence(self):
        config = _variant(DRAFTS["future_bill_of_lading"])
        withheld = _type(config, "bill_of_lading")["documentId"]
        result = review_documents(config)
        self.assertEqual(result["withheldAfterCutoff"], [withheld])
        self.assertNotIn(withheld, {e["documentId"] for e in result["fieldEvidence"]})
        for finding in result["findings"]:
            self.assertNotIn(withheld, {s["documentId"] for s in finding["sources"]})

    def test_low_confidence_value_is_routed_to_review_not_arithmetic(self):
        config = _variant(DRAFTS["low_line_confidence"])
        document = config["documents"][0]["documentId"]
        result = review_documents(config)
        low = [e for e in result["fieldEvidence"] if e["documentId"] == document and e["sourceConfidence"] == "0.5"]
        self.assertEqual(len(low), 1)
        self.assertEqual(low[0]["reviewStatus"], "review_required")
        self.assertIn("confidence_below_threshold", low[0]["reviewReasons"])
        for finding in result["findings"]:
            if finding["status"] == "discrepancy":
                self.assertNotIn((document, low[0]["field"]), {(s["documentId"], s["field"]) for s in finding["sources"]})

    def test_refusals_have_exact_codes_and_the_schema_wider_set_is_pinned(self):
        wider = set()
        for name, (schema_admits, code, mutate) in REFUSALS.items():
            with self.subTest(name):
                config = _variant(mutate)
                self.assertEqual(INPUT.is_valid(config), schema_admits)
                with self.assertRaises(NumericalError) as raised:
                    review_documents(config)
                self.assertEqual(str(raised.exception), code)
                if schema_admits:
                    wider.add(name)
        self.assertEqual(wider, SCHEMA_WIDER)

    def test_no_schema_rejected_input_is_accepted_by_the_producer(self):
        # The unsafe direction: every refusal case the schema rejects is also refused by the producer,
        # and every admitted draft case is schema-valid (checked above).
        for name, (schema_admits, _code, mutate) in REFUSALS.items():
            if schema_admits:
                continue
            with self.subTest(name):
                self.assertFalse(INPUT.is_valid(_variant(mutate)))
                self.assertRaises(NumericalError, review_documents, _variant(mutate))

    def test_proof_required_is_not_expressible_in_this_version(self):
        # The issue requires proof_required to return blocked/UNSUPPORTED_CAPABILITY when unavailable.
        # 1.0.0 has no requestedAssurance input, so the request is refused as an unknown field instead.
        self.assertNotIn("requestedAssurance", DECLARATION["inputSchema"]["properties"])
        self.assertNotIn("blocked", json.dumps(DECLARATION["outputSchema"]))
        self.assertEqual(REFUSALS["proof_required"][:2], (False, "INPUT_FIELDS: tradeDocumentReview"))


if __name__ == "__main__":
    unittest.main()
