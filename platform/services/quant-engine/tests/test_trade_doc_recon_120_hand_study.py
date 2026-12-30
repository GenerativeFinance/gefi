"""The frozen hand study of trade-doc-recon-1.2.0, and what it keeps from version 1.1.0 (#126)."""
import copy
import json
import unittest
from pathlib import Path

from gefi_quant.trade_doc_110 import reconcile_documents as reconcile_documents_110
from gefi_quant.trade_doc_120 import reconcile_documents
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/trade-doc-recon-120-2026-12-28-inputs.json").read_text())
BASE = SPEC["cases"][0]["input"]


class TradeDocumentHandStudy(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 25)

    def test_other_numbers_give_the_answer_of_1_1_0(self):
        for case in SPEC["cases"]:
            if case["id"] == "a_comma_after_zero" or "errorCode" in {check["path"] for check in case["checks"]}:
                continue
            old, new = reconcile_documents_110(case["input"]), reconcile_documents(case["input"])
            with self.subTest(case=case["id"]):
                self.assertLessEqual({key for key in old if old[key] != new[key]}, {"modelVersion", "rules"})

    def test_which_numbers_are_left_to_a_person(self):
        for text, value in (("0,500 KG", None), ("00,500 KG", None), ("0,500.5 KG", None), ("012,345 KG", None), ("1,500 KG", "1500"), ("0.500 KG", "0.5"), ("0500 KG", "500"), ("10,500 KG", "10500"), ("1,000,500 KG", "1000500"), ("0 KG", "0")):
            data = copy.deepcopy(BASE)
            data["documents"][0]["fields"][2]["rawValue"] = text
            row = next(r for r in reconcile_documents(data)["fields"] if r["rawValue"] == text)
            with self.subTest(text=text):
                self.assertEqual((row["canonical"], row["status"]), (value, "accepted" if value else "review"))

    def test_only_numbers_are_changed(self):
        data = copy.deepcopy(BASE)
        data["documents"][0]["fields"][1]["rawValue"] = "0,5 Exports"
        self.assertEqual(reconcile_documents(data)["fields"][1]["canonical"], "0 5 EXPORTS")


if __name__ == "__main__":
    unittest.main()
