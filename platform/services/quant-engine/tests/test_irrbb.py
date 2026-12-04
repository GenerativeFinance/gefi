import copy, json
from fractions import Fraction
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.irrbb import irrbb
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("irrbb-fixtures.json").read_text())["cases"]
BOOK = CASES[0]["input"]


def frac(r):
    return Fraction(int(r["numerator"]), int(r["denominator"]))


def pv(flows, rate):  # independent annual-compounding PV on a flat curve
    return sum(Fraction(f) / (1 + rate) ** t for t, f in enumerate(flows, 1))


class IrrbbTests(unittest.TestCase):
    def test_fixture_cases(self):
        self.assertEqual(len(CASES), 2)
        for case in CASES:
            assert_subset(case["expected"], irrbb(case["input"]), 0)

    def test_eve_matches_independent_cash_flow_pv(self):
        r = {x["shockId"]: x for x in irrbb(BOOK)["results"]}
        f5, f7 = Fraction(5, 100), Fraction(7, 100)
        deposits = [400000 + 8000, 240000 + 4000, 160000 + 1600]
        base = pv([60000, 60000, 1060000], f5) + pv([25000, 25000, 525000], f5) - pv(deposits, f5)
        self.assertEqual(frac(r["base"]["eve"]), base)
        # +200bp: fixed reprices nothing, FRN keeps its 5% first coupon then forwards at 7%, deposits pay 1% + 0.4 x 2%
        dep_up = [400000 + 800000 * Fraction(18, 1000), 240000 + 400000 * Fraction(18, 1000), 160000 + 160000 * Fraction(18, 1000)]
        up = pv([60000, 60000, 1060000], f7) + pv([25000, 35000, 535000], f7) - pv(dep_up, f7)
        self.assertEqual(frac(r["up200"]["eve"]), up)

    def test_zero_spread_floater_resetting_at_forward_is_worth_par(self):
        c = copy.deepcopy(BOOK)
        c["instruments"], c["shocks"] = [c["instruments"][1]], []
        self.assertEqual(frac(irrbb(c)["results"][0]["eve"]), 500000)
        # quarterly upward-sloping curve: par still holds when the first coupon equals f_1
        c = copy.deepcopy(BOOK)
        c.update(periodsPerYear=4, baseCurvePpm=[30000, 32000, 35000, 37000], shocks=[], gapBucketsPeriods=[1])
        frn = copy.deepcopy(BOOK["instruments"][1])
        frn.update(maturityPeriods=4, couponPpm=30000)
        c["instruments"] = [frn]
        self.assertEqual(frac(irrbb(c)["results"][0]["eve"]), 500000)

    def test_behavioural_switch_and_floor(self):
        r = irrbb(BOOK)
        sens = {x["shockId"]: x for x in r["behaviouralSensitivity"]}
        self.assertNotEqual(sens["up200"]["deltaEveBehaviouralMinor"], sens["up200"]["deltaEveContractualMinor"])
        c = copy.deepcopy(BOOK)
        c["floorPpm"] = 0
        c["shocks"] = [{"id": "down700", "kind": "parallel", "bps": -700}]
        down = {x["shockId"]: x for x in irrbb(c)["results"]}["down700"]
        self.assertEqual(down["shockedCurvePpm"], [0, 0, 0])

    def test_units_and_invalid_inputs_rejected(self):
        for mutate in (
            lambda c: c["shocks"].append({"id": "big", "kind": "parallel", "bps": 5000}),
            lambda c: c["shocks"].append({"id": "pct", "kind": "parallel", "bps": 0.02}),
            lambda c: c["shocks"].append({"id": "t", "kind": "tenor", "bps": [1, 2]}),
            lambda c: c["instruments"][2]["nmd"].update(runOffProfile=["0.7", "0.5", "0"]),
            lambda c: c["instruments"][2]["nmd"].update(passThroughBeta="1.5"),
            lambda c: c["instruments"][0].update(maturityPeriods=4),
            lambda c: c["instruments"][0].update(spreadPpm=100),
            lambda c: c.update(balanceSheetTreatment="dynamic"),
            lambda c: c.update(gapBucketsPeriods=[2, 1]),
        ):
            c = copy.deepcopy(BOOK)
            mutate(c)
            with self.assertRaises(NumericalError):
                irrbb(c)
        c = copy.deepcopy(BOOK)
        c["requestedAssurance"] = "proof_required"
        self.assertEqual(irrbb(c)["code"], "UNSUPPORTED_CAPABILITY")

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('irrbb-2026-12-04')), 6)
