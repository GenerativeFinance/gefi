"""Conformance checks for the full-page OCR boundary, using invented observations."""

import json
from pathlib import Path
import sys
import unittest

QUANT = Path(__file__).resolve().parents[2] / "services/quant-engine"
sys.path.insert(0, str(QUANT))

from gfm13_full_page_ocr import PROTOCOL, intersection_over_union, score_page  # noqa: E402
from gefi_quant.trade_doc_ocr import capture_fields  # noqa: E402


BOX = [0.3, 0.1, 0.7, 0.2]


class FullPageOcrTests(unittest.TestCase):
    def test_captures_value_box_and_keeps_confidence(self):
        rows = [{"line": "INVOICE TOTAL: USD 150.00", "confidence": 0.84, "valueBox": BOX},
                {"line": "INVOICE", "confidence": 1, "valueBox": None}]
        fields, unresolved = capture_fields(rows, {"INVOICE TOTAL": "amount"}, 2)
        self.assertEqual(unresolved, {})
        self.assertEqual(fields, [{"field": "amount", "rawValue": "USD 150.00", "confidence": "0.84000000",
                                   "source": {"page": 2, "bbox": ["0.30000000", "0.10000000", "0.70000000", "0.20000000"]}}])

    def test_ambiguous_missing_and_out_of_range_values_abstain(self):
        rows = [{"line": "AMOUNT: USD 150", "confidence": 0.99, "valueBox": BOX},
                {"line": "AMOUNT: USD 501", "confidence": 0.99, "valueBox": BOX},
                {"line": "SHIPPER: EXAMPLE", "confidence": 0.99, "valueBox": [0, 0, 1.5, 1]},
                {"line": "QUANTITY: ", "confidence": 0.99, "valueBox": None}]
        fields, unresolved = capture_fields(rows, {"AMOUNT": "amount", "SHIPPER": "shipper",
                                                   "QUANTITY": "quantity", "INVOICE DATE": "invoiceDate"}, 1)
        self.assertEqual(fields, [])
        self.assertEqual(unresolved, {"amount": "label_ambiguous", "shipper": "value_box_unavailable",
                                      "quantity": "empty_value", "invoiceDate": "label_not_located"})

    def test_missing_confidence_and_bad_geometry_cannot_supply_exact_evidence(self):
        fields, _ = capture_fields([{"line": "AMOUNT: USD 150", "confidence": None, "valueBox": BOX}],
                                   {"AMOUNT": "amount"}, 1)
        self.assertIsNone(fields[0]["confidence"])
        far = [0.05, 0.05, 0.10, 0.10]
        self.assertEqual(intersection_over_union(BOX, far), 0)
        protocol = json.loads(PROTOCOL.read_text())
        evidence, = score_page({"amount": "USD 150"}, fields, {"amount": "review"}, {"amount": far}, protocol)
        self.assertTrue(evidence["exactText"])
        self.assertEqual((evidence["baselineOutcome"], evidence["outcome"]), ("wrong_accepted", "abstained"))

    def test_protocol_bounds_populations_and_negative_controls(self):
        protocol = json.loads(PROTOCOL.read_text())
        pages = len(protocol["documents"]) * len(protocol["conditions"])
        self.assertEqual(pages, protocol["resources"]["maximumPages"])
        self.assertEqual(protocol["comparisons"]["thresholds"]["requiredErasedAbstentions"], len(protocol["documents"]))
        for doc in protocol["documents"]:
            self.assertEqual(len(doc["fields"]), protocol["resources"]["maximumFieldsPerPage"])
