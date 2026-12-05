"""Exact independent NMD references and deliberate wrong-answer detection."""
import copy
from fractions import Fraction as F
import importlib
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from irrbb_nmd_reference import PROFILE, book, build, numerical_reference, schedule
from reference_study import execute, replay

SPEC = json.loads((Path(__file__).with_name("reference_studies") / (PROFILE + "-inputs.json")).read_text())


class IrrbbNmdStressTests(unittest.TestCase):
    def test_frozen_inputs_regenerate_without_producer(self):
        self.assertEqual(build(), SPEC)

    def test_independent_references_and_input_immutability(self):
        before = copy.deepcopy(SPEC)
        self.assertEqual(len(execute(SPEC)), 33)
        self.assertEqual(SPEC, before)

    def test_literal_nonparallel_anchors(self):
        # Hand-derived closed cash flows: [2600,2575,5050] and [2700,2650,5100].
        results = numerical_reference(book())["results"]
        self.assertEqual(results[0]["eve"], {"numerator": "-10225", "denominator": "1"})
        long_pv = -(2600 + F(2575) / F("1.02") ** 2 + F(5050) / F("1.04") ** 3)
        self.assertEqual(results[1]["eve"], {"numerator": str(long_pv.numerator), "denominator": str(long_pv.denominator)})
        self.assertEqual(results[1]["niiMinor"], "-225")
        self.assertEqual(results[1]["deltaNiiMinor"], "0")
        self.assertEqual(results[2]["eve"], {"numerator": "-176750", "denominator": "17"})
        self.assertEqual(results[2]["deltaNiiMinor"], "-225")

    def test_constant_balance_and_monthly_literal_anchors(self):
        def reference(name):
            return numerical_reference(next(c["input"] for c in SPEC["cases"] if c["id"] == name))
        runoff, constant = reference("nonparallel-runoff"), reference("nonparallel-constant")
        self.assertEqual([r["eve"] for r in runoff["results"]], [r["eve"] for r in constant["results"]])
        self.assertEqual([r["niiMinor"] for r in constant["results"]], ["-300", "-300", "-600"])
        monthly = reference("periodic-12-run_off")["results"]
        self.assertEqual(monthly[0]["nii"], {"numerator": "-175", "denominator": "12"})
        self.assertEqual(monthly[1]["nii"], {"numerator": "-175", "denominator": "8"})
        self.assertEqual(monthly[1]["deltaNiiMinor"], "-7")

    def test_principal_conservation_and_floors(self):
        for case in SPEC["cases"][:21]:
            for instrument in case["input"]["instruments"]:
                principal, opening = schedule(instrument)
                self.assertEqual(sum(principal), int(instrument["notionalMinor"]))
                self.assertEqual(opening, [sum(principal[t:]) for t in range(len(principal))])
        c = next(c["input"] for c in SPEC["cases"] if c["id"] == "raw-shock-before-discount-floor")
        result = numerical_reference(c)["results"][1]
        self.assertEqual(result["shockedCurvePpm"], [0, 0, 0])
        # Raw -200bp x .1 reduces 50bp deposit rate to 30bp even though the
        # discount curve only moved -100bp before hitting its independent floor.
        self.assertEqual(result["nii"], {"numerator": "-135", "denominator": "2"})

    def test_half_even_and_exact_delta_before_posting(self):
        c = next(c["input"] for c in SPEC["cases"] if c["id"] == "half-even-100")
        result = numerical_reference(c)["results"]
        self.assertEqual([r["niiMinor"] for r in result], ["0", "0", "-2"])
        self.assertEqual(result[2]["deltaNiiMinor"], "-1")
        c = next(c["input"] for c in SPEC["cases"] if c["id"] == "half-even-300")
        self.assertEqual(numerical_reference(c)["results"][0]["niiMinor"], "-2")

    def test_wrong_eve_nii_and_contractual_sensitivity_are_rejected(self):
        module = importlib.import_module("gefi_quant.irrbb")
        original = module.irrbb
        for section, field in (("results", "eveMinor"), ("results", "niiMinor"),
                               ("behaviouralSensitivity", "deltaEveContractualMinor")):
            def wrong(c):
                observed = original(c)
                observed[section][1][field] = str(int(observed[section][1][field]) + 1)
                return observed
            with self.subTest(field=field), patch.object(module, "irrbb", wrong):
                with self.assertRaises(AssertionError):
                    execute({**SPEC, "cases": SPEC["cases"][:1]})

    def test_complete_frozen_observations_replay(self):
        self.assertEqual(len(replay(PROFILE)), 33)


if __name__ == "__main__":
    unittest.main()
