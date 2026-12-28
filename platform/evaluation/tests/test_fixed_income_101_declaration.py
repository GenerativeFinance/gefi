"""fixed-income-arb-1.0.1's declaration held to its engine, frozen study, registered grid and hand arithmetic (#172). Made-up inputs only."""
from copy import deepcopy
import json
import unittest

from test_venture_declarations import DECLARATIONS, PLATFORM, Declared, exact
import build_fixed_income_101_declaration as build  # its folder is on the path since the import above
from build_deal_model_declarations import text


def rounded(value):
    """Prices are binary numbers, so two computers may differ after the sixth decimal."""
    if isinstance(value, dict):
        return {key: rounded(item) for key, item in value.items()}
    return [rounded(item) for item in value] if isinstance(value, list) else round(value, 6) + 0.0 if isinstance(value, float) else value


class FixedIncomeDeclaration(Declared, unittest.TestCase):
    NAME = "fixed-income-arb-1.0.1"
    BUILDER = build

    def test_files_pins_and_codes(self):
        documents = dict(build.documents())
        self.assertEqual((DECLARATIONS / f"{self.NAME}.json").read_text(), text(documents[f"{self.NAME}.json"]))
        self.assertEqual(rounded(self.published), rounded(json.loads(text(documents[f"{self.NAME}-example.json"]))))
        self.assertEqual(rounded(self.run_valid(self.published["input"])), rounded(self.published["output"]))
        self.check_pins()
        self.assertTrue(any(item["path"].endswith("/fixed_income_arb.py") for item in self.declaration["producer"]["dependencies"]))

    def test_the_schemas_are_those_of_the_earlier_version(self):
        earlier = json.loads((DECLARATIONS / "fixed-income-arb-1.0.0.json").read_text())
        self.assertEqual(earlier["inputSchema"], self.declaration["inputSchema"])
        self.assertEqual(json.dumps(earlier["outputSchema"]).replace("fixed-income-arb-1.0.0", self.NAME), json.dumps(self.declaration["outputSchema"]))

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        cases = json.loads((PLATFORM / self.declaration["evidence"]["registered"]["observations"]["path"]).read_text())["cases"]
        for case in cases:
            with self.subTest(case=case["id"]):
                if "errorCode" in case["observed"]:
                    self.assertEqual(self.refused(case["input"]), case["observed"]["errorCode"])
                else:
                    self.assertEqual(rounded(self.run_valid(case["input"])), rounded(case["observed"]))
        self.assertEqual(sum("errorCode" in case["observed"] for case in cases), 1)

    def test_every_registered_grid_case_conforms(self):
        self.check_registered_grid()

    def test_example_by_hand(self):
        out = self.published["output"]
        # 17 days of 180 of a half-yearly coupon of 2.25, and 107 days of 181 of one of 2.125.
        self.assertEqual([exact(out["legs"][leg]["accruedPer100"]) for leg in ("long", "short")], [2.25 * 17 / 180, 2.125 * 107 / 181])
        # Coupons to 1 June: 2.125 percent is paid on 10.2 million sold short on 15 May. The other bond pays in August.
        path = out["paths"][0]
        self.assertEqual([(flow["date"], flow["leg"], flow["amount"]) for flow in path["cashFlows"]], [("2026-05-15", "short", -216750.0)])
        # The yields start 10 basis points apart. They end 1 apart with a target of 2, then 40 apart, then as before.
        self.assertEqual([p["convergence"] for p in out["paths"][:3]], ["converged", "non_convergence_widened", "non_convergence_partial"])
        self.assertAlmostEqual(path["netOutcome"], sum(path["decomposition"].values()), 6)
        # The funding of path 3 costs more, and nothing else about its last date differs from the unchanged path.
        self.assertAlmostEqual(out["paths"][2]["decomposition"]["dirtyPriceChange"], out["paths"][5]["decomposition"]["dirtyPriceChange"], 6)

    def test_structural_refusals_agree_between_schema_and_engine(self):
        cases = {
            "extra key": lambda x: x.update(extra=1), "missing key": lambda x: x.pop("hedgeLotFace"), "day count": lambda x: x["long"].update(dayCount="ACT/360"),
            "monthly": lambda x: x["short"].update(frequency=12), "bond without name": lambda x: x["long"].update(id=""), "face as a number": lambda x: x["entry"].update(longFace=1000000),
            "percent sign": lambda x: x["entry"].update(shortYield="4.5%"), "no path": lambda x: x.update(paths=[]), "no marks": lambda x: x["paths"][0].update(marks=[]),
            "assurance": lambda x: x.update(requestedAssurance="partial"), "no such date": lambda x: x.update(settlement="2 March"),
        }
        for name, change in cases.items():
            with self.subTest(case=name):
                supplied = self.changed(change)
                self.assertFalse(self.input.is_valid(supplied))
                self.refused(deepcopy(supplied))

    def test_refusals_that_compare_two_inputs_are_declared_codes(self):
        self.check_compared({
            "SETTLEMENT_AFTER_MATURITY": lambda x: x.update(settlement="2035-11-15"), "MARK_DATES": lambda x: x["paths"][0]["marks"][0].update(date="2026-03-02"),
            "HAIRCUT_RANGE": lambda x: x["entry"].update(longHaircut="1"), "COUPON_RANGE": lambda x: x["long"].update(couponRate="0.26"), "VALUE_RANGE": lambda x: x["entry"].update(longYield="0.51"),
            "AMOUNT_RANGE": lambda x: x.update(hedgeLotFace="0"),
        })


if __name__ == "__main__":
    unittest.main()
