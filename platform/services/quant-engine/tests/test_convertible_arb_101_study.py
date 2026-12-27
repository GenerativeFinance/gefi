"""The frozen study of convertible-arb-1.0.1, and how it differs from 1.0.0 (#171)."""
import copy
import json
import math
import unittest
from pathlib import Path

from gefi_quant.cash import NumericalError
from gefi_quant.convertible_arb import convertible_arb as earlier
from gefi_quant.convertible_arb_101 import MAX_STEPS, convertible_arb
from reference_study import execute

STUDY = "convertible-arb-101-2026-12-27"
SPEC = json.loads((Path(__file__).parent / f"reference_studies/{STUDY}-inputs.json").read_text())
CASES = {case["id"]: case["input"] for case in SPEC["cases"]}


def at_par(volatility, spot="100"):
    data = copy.deepcopy(CASES["zero_coupon_zero_spread_black_scholes_limit"])
    data["market"].update(spot=spot, volatility=volatility, creditSpread="0.02")
    data["model"]["steps"] = 60
    data["scenarios"] = data["scenarios"][:1]
    return data


def numbers(value, path=()):
    if isinstance(value, dict):
        return [row for k in value for row in numbers(value[k], (*path, k))]
    if isinstance(value, list):
        return [row for k, v in enumerate(value) for row in numbers(v, (*path, k))]
    return [(path, value)] if type(value) is float else []


class ConvertibleArb101Study(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 11)

    def test_conversion_worth_par_does_not_depend_on_the_last_digit(self):
        # A share that is a trillionth cheaper must be worth the same. In 1.0.0 the discounting of the middle node flips.
        jumps = {earlier: 0, convertible_arb: 0}
        for percent in range(20, 45):
            for engine in jumps:
                values = [engine(at_par(f"0.{percent}", spot))["value"] for spot in ("99.999999999999", "100", "100.000000000001")]
                jumps[engine] += max(values) - min(values) > 1e-6
        self.assertEqual(jumps[convertible_arb], 0)
        self.assertGreater(jumps[earlier], 5)  # 1.0.0 is kept, with this fault

    def test_away_from_equal_amounts_only_the_named_fields_differ(self):
        for spot in ("63.7", "81.3", "118.9"):
            data = copy.deepcopy(CASES["zero_conversion_straight_bond"])
            data["bond"].update(conversionRatio="1.13", call={"price": "131.7", "fromYears": "2.1"}, put={"price": "93.3", "fromYears": "1.7"})
            data["market"].update(spot=spot, dividendYield="0.011")
            kept = copy.deepcopy(data)
            before, after = earlier(data), convertible_arb(data)
            self.assertEqual(data, kept)
            self.assertEqual(set(before) - set(after), {"hedgeRatioShares"})
            self.assertEqual(set(after) - set(before), {"hedgeSharesPerBond", "exerciseTiming"})
            self.assertAlmostEqual(after["hedgeSharesPerBond"], before["hedgeRatioShares"] * 1.13, places=9)
            del before["hedgeRatioShares"], after["hedgeSharesPerBond"]
            for (path, a), (other, b) in zip(sorted(numbers(before), key=lambda r: str(r[0])), sorted(numbers(after), key=lambda r: str(r[0]))):
                self.assertEqual(path, other)
                self.assertTrue(math.isclose(a, b, rel_tol=1e-8, abs_tol=1e-8), (spot, path, a, b))

    def test_rounding_is_not_reported_as_an_inconsistency(self):
        failed = {earlier: 0, convertible_arb: 0}
        for spot in ("50", "7.3", "2.9"):
            for steps in (50, 60, 70):
                data = copy.deepcopy(CASES["low_share_price_and_many_shares"])
                data["market"]["spot"] = spot
                data["model"]["steps"] = steps
                for engine in failed:
                    failed[engine] += not all(engine(data)["checks"][k] for k in ("deltaConsistent", "gammaConsistent", "continuity"))
        self.assertEqual(failed[convertible_arb], 0)
        self.assertGreater(failed[earlier], 0)

    def test_size_limit(self):
        data = at_par("0.3")
        data["model"]["steps"] = MAX_STEPS
        self.assertEqual(convertible_arb(data)["steps"], [300, 301])
        data["model"]["steps"] = MAX_STEPS + 1
        with self.assertRaisesRegex(NumericalError, "INVALID_INTEGER"):
            convertible_arb(data)


if __name__ == "__main__":
    unittest.main()
