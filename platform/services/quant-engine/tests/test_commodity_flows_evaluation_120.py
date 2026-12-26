"""GF-M05 commodity-flows-evaluation-1.2.0: no cargo-class pooling and no repeated cells (#118). Synthetic rows."""
from copy import deepcopy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.commodity_flows_evaluation_110 import evaluate_flows as previous
from gefi_quant.commodity_flows_evaluation_120 import EVALUATION_VERSION, evaluate_flows
from test_commodity_flows import evaluation


def request():
    c = evaluation()
    for row in c["rows"]:
        row["cargoClass"] = "crude"
    return c


def without_class(c):
    return {**c, "rows": [{k: v for k, v in r.items() if k != "cargoClass"} for r in c["rows"]]}


class CommodityEvaluationTests(unittest.TestCase):
    def refuse(self, c, code, field):
        with self.assertRaises(NumericalError) as caught:
            evaluate_flows(c)
        self.assertEqual((caught.exception.code, caught.exception.field), (code, field))

    def test_one_commodity_keeps_the_1_1_0_scores(self):
        c = request()
        before = deepcopy(c)
        result, old = evaluate_flows(c), previous(evaluation())
        self.assertEqual(c, before)
        self.assertEqual((result["evaluationVersion"], result["experimentStatus"]), (EVALUATION_VERSION, "not_run"))
        self.assertEqual(result["byCargoClass"], {"crude": {k: old[k] for k in ("overall", "byCorridor")}})

    def test_commodities_are_scored_apart(self):
        c = request()
        c["rows"].append(dict(c["rows"][0], cargoClass="fuel-oil", estimate="0", actual="100", previousEstimate=None))
        c["rows"].append(dict(c["rows"][3], cargoClass="naphtha"))
        self.assertEqual(previous(without_class(c))["overall"]["volumeMae"], "40.000000000000")  # (10 + 10 + 100)/3
        result = evaluate_flows(c)
        self.assertEqual({k: v["overall"]["volumeMae"] for k, v in result["byCargoClass"].items()},
                         {"crude": "10.000000000000", "fuel-oil": "100.000000000000"})
        self.assertEqual(result["cargoClassesWithoutHoldout"], ["naphtha"])
        self.assertNotIn("overall", result)

    def test_a_repeated_cell_is_refused(self):
        c = request()
        c["rows"].append(dict(c["rows"][0], estimate="110"))
        self.assertEqual(previous(without_class(c))["overall"]["cells"], 4)
        self.refuse(c, "DUPLICATE_CELL", "rows.4")

    def test_earlier_refusals_keep_their_row_index(self):
        c = request()
        c["rows"][3]["port"] = "ningbo"
        self.refuse(c, "HOLDOUT_LEAKAGE", "rows.3")
        c = request()
        c["registration"]["informationCutoff"] = "2024-03-04T00:00:00Z"
        self.refuse(c, "TIME_HOLDOUT_BEFORE_CUTOFF", "holdout.fromWeek")
        c = request()
        c["rows"][1]["cargoClass"] = None
        self.refuse(c, "INVALID_ID", "rows.1.cargoClass")
        self.refuse(evaluation(), "INPUT_FIELDS", "rows.0")


if __name__ == "__main__":
    unittest.main()
