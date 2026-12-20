"""#141: independent identities for purchase-allocation-1.0.0 over the declared worked example and the fixtures.

Arithmetic over the producer's own input and output only; no producer, declaration or fixture change. Synthetic
values; not an accounting review, an activation or an authorised run (those stay open on #141).
"""
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.purchase_allocation import purchase_allocation

QE = Path(__file__).resolve().parents[1]
EXAMPLE = json.loads((QE / "declarations/purchase-allocation-1.0.0-example.json").read_text())
FIXTURES = json.loads((QE / "tests/purchase-allocation-fixtures.json").read_text())["cases"]
INPUTS = [("declared-example", EXAMPLE["input"])] + [(c["id"], c["input"]) for c in FIXTURES]
i = int


def half_even(x: Fraction) -> int:
    q, r = divmod(x.numerator, x.denominator)
    return q + (1 if 2 * r > x.denominator or (2 * r == x.denominator and q % 2) else 0)


class PurchaseAllocationIdentities(unittest.TestCase):
    def test_declared_example_is_what_the_pinned_producer_returns(self):
        self.assertEqual(purchase_allocation(EXAMPLE["input"]), EXAMPLE["output"])

    def test_consideration_measurement_and_residual_identities(self):
        for name, c in INPUTS:
            out = purchase_allocation(c)
            with self.subTest(name):
                consideration = i(c["cashConsiderationMinor"]) + i(c["stockFairValueMinor"]) + i(c["contingentFairValueMinor"])
                self.assertEqual(i(out["considerationMinor"]), consideration)
                # Transaction expense is reported separately and never enters consideration.
                self.assertEqual(out["transactionExpenseExcludedFromConsiderationMinor"], c["transactionExpenseMinor"])
                if out["unresolvedValuationIds"]:
                    # An unresolved fair value blocks the allocation; goodwill is never a plug for it.
                    missing = [a["id"] for a in c["assets"] + c["liabilities"] if a["fairValueMinor"] is None]
                    self.assertEqual(sorted(out["unresolvedValuationIds"]), sorted(missing))
                    self.assertEqual(out["computationStatus"], "blocked_unresolved_valuations")
                    self.assertIsNone(out["goodwillMinor"]); self.assertIsNone(out["allocationResidualMinor"])
                    continue
                total = consideration + i(c["noncontrollingFairValueMinor"]) + i(c["previousInterestFairValueMinor"])
                net = (sum(i(a["fairValueMinor"]) for a in c["assets"]) - sum(i(l["fairValueMinor"]) for l in c["liabilities"])
                       - i(c["deferredTaxLiabilityMinor"]))
                residual = total - net
                self.assertEqual((i(out["measurementTotalMinor"]), i(out["netIdentifiableAssetsMinor"]), i(out["signedResidualMinor"])),
                                 (total, net, residual))
                # Measurement total = allocated net assets + goodwill - bargain amount, exactly.
                self.assertEqual(net + i(out["goodwillMinor"]) - i(out["bargainAmountRequiringReviewMinor"]), total)
                self.assertEqual((i(out["goodwillMinor"]), i(out["bargainAmountRequiringReviewMinor"])), (max(residual, 0), max(-residual, 0)))
                self.assertEqual(out["allocationResidualMinor"], "0")
                if residual < 0:
                    self.assertEqual(out["computationStatus"], "bargain_review_required")

    def test_schedules_follow_declared_useful_lives(self):
        checked = 0
        for name, c in INPUTS:
            out = purchase_allocation(c)
            if out["unresolvedValuationIds"]:
                continue
            declared = {a["id"]: a for a in c["assets"]}
            monthly = [0] * c["horizonMonths"]
            for asset in out["assets"]:
                spec, fv = declared[asset["id"]], i(asset["fairValueMinor"])
                with self.subTest(name, asset=asset["id"]):
                    self.assertEqual(len(asset["schedule"]), c["horizonMonths"])
                    life = spec["usefulLifeMonths"] if spec["amortizationPolicy"] != "none" else None
                    for k, row in enumerate(asset["schedule"], start=1):
                        # Straight line, cumulative charge rounded half to even, nothing after the declared life.
                        cumulative = 0 if life is None else half_even(Fraction(fv * min(k, life), life))
                        self.assertEqual(i(row["closingBookMinor"]), fv - cumulative)
                        monthly[k - 1] += i(row["chargeMinor"])
                        if life is not None and k > life:
                            self.assertEqual(row["chargeMinor"], "0")
                        checked += 1
                    self.assertEqual(sum(i(r["chargeMinor"]) for r in asset["schedule"])
                                     + i(asset["schedule"][-1]["closingBookMinor"]), fv)
                    self.assertEqual(asset["amortizationResidualMinor"], "0")
            self.assertEqual([i(x) for x in out["amortizationByMonthMinor"]], monthly, name)
        self.assertGreater(checked, 0)


if __name__ == "__main__":
    unittest.main()
