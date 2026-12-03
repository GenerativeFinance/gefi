import copy, json, math, unittest
from pathlib import Path
from gefi_quant.real_options import real_options
from gefi_quant.cash import NumericalError
from record_model_evidence import assert_subset

CASES = json.loads(Path(__file__).with_name("real-options-fixtures.json").read_text())[
    "cases"
]
PROTOCOL = json.loads(
    Path(__file__)
    .parents[1]
    .joinpath("real-options-reference-protocol.json")
    .read_text()
)


class OptionTests(unittest.TestCase):
    def test_hand_known_decisions_and_zero_volatility(self):
        for c in CASES:
            assert_subset(c["expected"], real_options(c["input"]), 1e-10)
        c = copy.deepcopy(CASES[0]["input"])
        c.update(
            assetValueMinor="100",
            annualRiskFreeRatePpm=50000,
            exercisePolicy="terminal_only",
        )
        self.assertAlmostEqual(
            real_options(c)["optionValueMinor"], 100 - 100 * math.exp(-0.05), places=10
        )

    def test_frozen_analytic_convergence_and_repeatability(self):
        c = copy.deepcopy(CASES[0]["input"])
        c.update(
            assetValueMinor="100",
            annualRiskFreeRatePpm=50000,
            annualVolatilityPpm=200000,
            exercisePolicy="terminal_only",
        )
        previous = math.inf
        # Independent European closed-form oracle (normal CDF, no lattice).
        normal = lambda z: (1 + math.erf(z / math.sqrt(2))) / 2
        oracle = 100 * normal(0.35) - 100 * math.exp(-0.05) * normal(0.15)
        self.assertAlmostEqual(
            oracle, PROTOCOL["analyticCall"]["independentClosedFormMinor"], places=12
        )
        for steps, limit in PROTOCOL["analyticCall"][
            "stepAbsoluteErrorLimitsMinor"
        ].items():
            c["steps"] = int(steps)
            r = real_options(c)
            error = abs(r["optionValueMinor"] - oracle)
            self.assertLess(error, limit)
            self.assertLess(error, previous)
            previous = error
            self.assertEqual(r, real_options(c))

    def test_frozen_abandon_boundary_and_no_flexibility_restrictions(self):
        c = copy.deepcopy(CASES[2]["input"])
        c.update(
            assetValueMinor="100",
            salvageMinor="100",
            annualRiskFreeRatePpm=50000,
            annualVolatilityPpm=200000,
        )
        bounds = []
        for steps in [128, 256, 512]:
            c["steps"] = steps
            r = real_options(c)
            self.assertGreaterEqual(
                r["flexiblePolicyValueMinor"], r["restrictedPolicyValueMinor"]
            )
            bounds.append(r["decisionBoundary"][1]["maximumExerciseStateMinor"])
        self.assertLess(
            max(bounds) - min(bounds),
            PROTOCOL["abandonBoundary"][
                "maximumPairwiseExerciseBoundaryDifferenceMinor"
            ],
        )
        c.update(assetValueMinor="40", salvageMinor="50")
        self.assertEqual(real_options(c)["rootAction"], "abandon")

    def test_invalid_pricing_grid_and_incompatible_actions(self):
        c = copy.deepcopy(CASES[0]["input"])
        c.update(annualRiskFreeRatePpm=1000000, annualVolatilityPpm=10000, steps=1)
        with self.assertRaisesRegex(NumericalError, "NO_ARBITRAGE"):
            real_options(c)
        c = copy.deepcopy(CASES[0]["input"])
        c["salvageMinor"] = "1"
        with self.assertRaises(NumericalError):
            real_options(c)
