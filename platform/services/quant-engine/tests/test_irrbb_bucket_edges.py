"""#194: incomplete or invalid maturity buckets are refused or carried in the explicit open bucket, never
silently zeroed, and a signed shock moves the curve and EVE in its own direction."""
import copy, json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.irrbb import irrbb

QE = Path(__file__).resolve().parents[1]
BOOK = json.loads((QE / "tests/irrbb-fixtures.json").read_text())["cases"][0]["input"]


class IrrbbBucketEdges(unittest.TestCase):
    def test_invalid_bucket_edges_are_refused_with_gap_codes(self):
        n = len(BOOK["baseCurvePpm"])
        for buckets, code in (([], "GAP_BUCKETS"), ([1, 1], "GAP_BUCKETS"), ([2, 1], "GAP_BUCKETS"),
                              ([1, n + 1], "INVALID_INTEGER"), ([0, 1], "INVALID_INTEGER")):
            c = copy.deepcopy(BOOK); c["gapBucketsPeriods"] = buckets
            with self.assertRaises(NumericalError, msg=str(buckets)) as raised:
                irrbb(c)
            self.assertEqual((raised.exception.code, raised.exception.field), (code, "gapBucketsPeriods"), buckets)

    def test_edges_short_of_maturity_put_principal_in_explicit_open_bucket(self):
        c = copy.deepcopy(BOOK); c["gapBucketsPeriods"] = [1]
        gap = irrbb(c)["repricingGap"]
        self.assertEqual([g["upToPeriod"] for g in gap], [1, None])
        assets = sum(int(i["notionalMinor"]) for i in c["instruments"] if i["side"] == "asset")
        liabilities = sum(int(i["notionalMinor"]) for i in c["instruments"] if i["side"] == "liability")
        self.assertEqual(sum(int(g["assetsMinor"]) for g in gap), assets)
        self.assertEqual(sum(int(g["liabilitiesMinor"]) for g in gap), liabilities)
        self.assertEqual(gap[-1]["cumulativeGapMinor"], str(assets - liabilities))
        self.assertNotEqual(gap[-1]["assetsMinor"], "0")  # beyond-edge principal is not dropped

    def test_instrument_beyond_curve_grid_is_refused_not_truncated(self):
        c = copy.deepcopy(BOOK); c["instruments"][0]["maturityPeriods"] = len(c["baseCurvePpm"]) + 1
        with self.assertRaises(NumericalError):
            irrbb(c)

    def test_signed_shock_direction_is_carried_to_curve_and_eve(self):
        c = copy.deepcopy(BOOK)
        c["instruments"] = [i for i in c["instruments"] if i["side"] == "asset" and i["kind"] == "fixed"]
        n = len(c["baseCurvePpm"])
        c["shocks"] = [{"id": "up100", "kind": "parallel", "bps": 100}, {"id": "down100", "kind": "parallel", "bps": -100},
                       {"id": "twist", "kind": "tenor", "bps": [-50] + [0] * (n - 2) + [50]}]
        r = {x["shockId"]: x for x in irrbb(c)["results"]}
        base = c["baseCurvePpm"]
        self.assertEqual(r["up100"]["shockedCurvePpm"], [z + 10000 for z in base])
        self.assertEqual(r["down100"]["shockedCurvePpm"], [z - 10000 for z in base])
        self.assertEqual(r["twist"]["shockedCurvePpm"], [base[0] - 5000] + base[1:-1] + [base[-1] + 5000])
        self.assertLess(int(r["up100"]["deltaEveMinor"]), 0)   # fixed asset loses value when rates rise
        self.assertGreater(int(r["down100"]["deltaEveMinor"]), 0)


if __name__ == "__main__":
    unittest.main()
