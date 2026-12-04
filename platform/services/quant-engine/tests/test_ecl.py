import copy, json
from fractions import Fraction
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.ecl import ecl
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("ecl-fixtures.json").read_text())["cases"]
IFRS9, CECL = CASES[0]["input"], CASES[1]["input"]


def frac(r):
    return Fraction(int(r["numerator"]), int(r["denominator"]))


class EclTests(unittest.TestCase):
    def test_fixture_cases(self):
        self.assertEqual(len(CASES), 3)
        for case in CASES:
            r = ecl(case["input"])
            assert_subset(case["expected"], r, 0)
            self.assertEqual(r["bridge"]["residualMinor"], "0")

    def test_twelve_month_ecl_is_lifetime_loss_of_defaults_within_twelve_months(self):
        r = ecl(IFRS9)
        a = r["exposures"][0]
        # independent: only period-1 defaults, each with its full lifetime LGD x EAD, discounted one year at 10%
        expected = (Fraction(6, 10) * Fraction(2, 100) * Fraction(4, 10) + Fraction(4, 10) * Fraction(5, 100) * Fraction(5, 10)) * 1000000 / Fraction(11, 10)
        self.assertEqual(frac(a["weightedEcl"]), expected)
        # monthly grid: twelve periods form the 12-month horizon
        c = copy.deepcopy(IFRS9)
        c["periodsPerYear"] = 12
        for e in c["exposures"]:
            e["eadMinor"] = ["100"] * 24
            e["marginalPd"] = {"base": ["0.001"] * 24, "down": ["0.002"] * 24}
            e["lgd"] = {"base": ["0.5"] * 24, "down": ["0.5"] * 24}
        self.assertEqual(ecl(c)["exposures"][0]["horizonPeriods"], 12)

    def test_scenario_weights_and_weighted_equals_mix_of_scenario_only(self):
        r = ecl(IFRS9)
        w = {"base": Fraction(6, 10), "down": Fraction(4, 10)}
        self.assertEqual(sum(w[s] * frac(v) for s, v in r["scenarioOnlyEcl"].items()), frac(r["exactWeightedEcl"]))
        c = copy.deepcopy(IFRS9)
        c["scenarios"][1]["weight"] = "0.5"
        with self.assertRaises(NumericalError):
            ecl(c)
        c = copy.deepcopy(IFRS9)
        c["scenarios"] = [{"id": "base", "weight": "1"}, {"id": "down", "weight": "0"}]
        down_off = ecl(c)
        self.assertLess(int(down_off["allowanceMinor"]), int(ecl(IFRS9)["allowanceMinor"]))

    def test_dpd_backstop_and_supplied_stages(self):
        c = copy.deepcopy(IFRS9)
        c["exposures"][0]["daysPastDue"] = 31
        a = ecl(c)["exposures"][0]
        self.assertEqual((a["stage"], a["stageReasons"]), (2, ["days_past_due_backstop"]))
        c = copy.deepcopy(IFRS9)
        c["policy"]["stageAssignment"] = "supplied"
        for e, s in zip(c["exposures"], (1, 1, 3)):
            e.update(stage=s, originationLifetimePd=None)
        self.assertEqual([x["stage"] for x in ecl(c)["exposures"]], [1, 1, 3])
        c["exposures"][2]["stage"] = 2  # credit-impaired must be stage 3
        with self.assertRaises(NumericalError):
            ecl(c)

    def test_cecl_reversion_and_discounting_independent(self):
        rates = [Fraction(2, 100), Fraction(2, 100) - Fraction(1, 100) / 3, Fraction(2, 100) - Fraction(2, 100) / 3, Fraction(1, 100)]
        ead = [1000000, 750000, 500000, 250000]
        self.assertEqual(frac(ecl(CECL)["exactWeightedEcl"]), sum(r * e for r, e in zip(rates, ead)))
        c = copy.deepcopy(CECL)
        c["policy"]["discounting"] = "eir"
        df = [Fraction(20, 21) ** k for k in range(1, 5)]
        self.assertEqual(frac(ecl(c)["exactWeightedEcl"]), sum(r * e * d for r, e, d in zip(rates, ead, df)))
        c = copy.deepcopy(CECL)
        c["policy"]["forecastPeriods"] = 4
        self.assertEqual(ecl(c)["allowanceMinor"], "50000")  # 0.02 x 2,500,000; no reversion inside forecast

    def test_framework_crossover_and_invalid_inputs_rejected(self):
        for base, mutate in (
            (IFRS9, lambda c: c.update(framework="cecl")),
            (CECL, lambda c: c.update(framework="ifrs9")),
            (CECL, lambda c: c["exposures"][0].update(stage=1)),
            (CECL, lambda c: c["priorAllowances"][0].update(stage=1)),
            (CECL, lambda c: c["policy"].update(reversion="immediate")),
            (IFRS9, lambda c: c["exposures"][0]["marginalPd"].update(base=["0.7", "0.4"])),
            (IFRS9, lambda c: c["exposures"][0]["lgd"].update(base=["1.1", "0.4"])),
            (IFRS9, lambda c: c["exposures"][0]["marginalPd"].pop("down")),
            (IFRS9, lambda c: c["exposures"][0].update(eadMinor=["1000000"])),
            (IFRS9, lambda c: c["policy"].update(sicrLifetimePdRatio="1")),
        ):
            c = copy.deepcopy(base)
            mutate(c)
            with self.assertRaises(NumericalError):
                ecl(c)
        c = copy.deepcopy(IFRS9)
        c["requestedAssurance"] = "proof_required"
        self.assertEqual(ecl(c)["code"], "UNSUPPORTED_CAPABILITY")

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('ecl-2026-12-04')), 8)
