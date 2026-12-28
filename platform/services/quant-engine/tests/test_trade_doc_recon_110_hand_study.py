"""The frozen hand study of trade-doc-recon-1.1.0, and two rules that hold for any documents (#126)."""
import copy
import json
import random
import unittest
from pathlib import Path

from gefi_quant.trade_doc_110 import reconcile_documents
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/trade-doc-recon-110-2026-12-28-inputs.json").read_text())
BASE = SPEC["cases"][0]["input"]


class TradeDocumentHandStudy(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 23)

    def test_the_way_a_value_is_written_does_not_matter(self):
        usual = [row["canonical"] for row in reconcile_documents(BASE)["fields"]]
        for texts in (("105000.0 usd", "acme-exports ltd", "20 MT", "20,100KG", "20260615", "C N S H A", "USD100,000.00", " Acme  Exports GmbH", "15-Jun-2026", "CNSHA"),):
            data, texts = copy.deepcopy(BASE), iter(texts)
            for document in data["documents"]:
                for field in document["fields"]:
                    field["rawValue"] = next(texts)
            self.assertEqual([row["canonical"] for row in reconcile_documents(data)["fields"]], usual)

    def test_a_higher_demand_never_accepts_more(self):
        rng = random.Random(126)
        for _ in range(100):
            data = copy.deepcopy(BASE)
            for document in data["documents"]:
                for field in document["fields"]:
                    field["confidence"] = f"0.{rng.randint(1, 99):02d}"
            low, high = sorted(rng.sample(range(1, 100), 2))
            loose, strict = (reconcile_documents({**data, "minConfidence": f"0.{level:02d}"}) for level in (low, high))
            accepted = lambda out: {(r["documentId"], r["field"]) for r in out["fields"] if r["status"] == "accepted"}
            self.assertLessEqual(accepted(strict), accepted(loose))
            self.assertLessEqual(strict["counts"]["consistent"], loose["counts"]["consistent"])


if __name__ == "__main__":
    unittest.main()
