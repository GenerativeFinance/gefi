import copy, json, math
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.monte_carlo import PCG32, monte_carlo

PROTOCOL = json.loads(
    (Path(__file__).parents[1] / "monte-carlo-reference-protocol.json").read_text()
)
BASE = dict(
    process="correlated_geometric_index",
    currency=None,
    stateUnit="dimensionless_index_level",
    timeBasis="ACT/365F",
    startDate="2026-01-01",
    stepDays=365,
    steps=1,
    paths=8192,
    rng="pcg32-xsh-rr-64-32-box-muller-v1",
    seed="42",
    stream="54",
    driftConvention="arithmetic_sde_drift",
    states=[
        dict(
            id="index",
            initialLevel=100,
            annualDriftPpm=50000,
            annualVolatilityPpm=200000,
        )
    ],
    correlation=[[1]],
    samplePaths=2,
)


class MonteCarloTests(unittest.TestCase):
    def test_official_pcg_vector_and_exact_seed_replay(self):
        rng = PCG32(42, 54)
        self.assertEqual(
            [rng.next_u32() for _ in range(6)],
            [0xA15C02B7, 0x7B47F409, 0xBA1D3330, 0x83D2F293, 0xBFA4784B, 0xCBED606E],
        )
        c = copy.deepcopy(BASE)
        c["paths"] = 256
        self.assertEqual(monte_carlo(c), monte_carlo(c))

    def test_preregistered_analytic_moments_and_prefix_convergence(self):
        self.assertEqual(PROTOCOL["paths"], BASE["paths"])
        result = monte_carlo(BASE)["terminal"][0]
        n = 8192
        first = 100 * math.exp(0.05)
        second = 10000 * math.exp(0.14)
        fourth = 100**4 * math.exp(0.44)
        self.assertLessEqual(
            abs(result["terminalMean"] - first),
            5 * math.sqrt((second - first * first) / n) + 1e-10,
        )
        self.assertLessEqual(
            abs(result["terminalSecondMoment"] - second),
            5 * math.sqrt((fourth - second * second) / n) + 1e-8,
        )
        small = copy.deepcopy(BASE)
        small["paths"] = 2048
        self.assertEqual(
            monte_carlo(small)["samplePaths"], monte_carlo(BASE)["samplePaths"]
        )
        self.assertGreater(result["meanStandardError"], 0)
        self.assertTrue(
            all(q["standardError"] is not None for q in result["quantiles"])
        )

    def test_zero_volatility_and_distinct_log_mean(self):
        c = copy.deepcopy(BASE)
        c["paths"] = 4
        c["states"][0].update(annualVolatilityPpm=0, annualDriftPpm=0)
        r = monte_carlo(c)["terminal"][0]
        self.assertEqual(r["terminalMean"], 100)
        self.assertEqual(r["terminalSampleVariance"], 0)
        c = copy.deepcopy(BASE)
        c["driftConvention"] = "log_return_mean"
        r = monte_carlo(c)["terminal"][0]
        self.assertAlmostEqual(r["analyticMean"], 100 * math.exp(0.07), places=12)

    def test_singular_correlation_and_invalid_covariance(self):
        c = copy.deepcopy(BASE)
        c["paths"] = 256
        c["states"].append({**c["states"][0], "id": "second"})
        c["correlation"] = [[1, 1], [1, 1]]
        result = monte_carlo(c)
        self.assertEqual(
            result["terminal"][0]["terminalMean"], result["terminal"][1]["terminalMean"]
        )
        for matrix in (
            [[1, 2], [2, 1]],
            [[1, 0.5], [0.4, 1]],
            [[1, "bad"], [0, 1]],
            [[1]],
        ):
            c["correlation"] = matrix
            with self.assertRaises(NumericalError):
                monte_carlo(c)
        c["states"].append({**c["states"][0], "id": "third"})
        c["correlation"] = [[1, -0.9, -0.9], [-0.9, 1, -0.9], [-0.9, -0.9, 1]]
        with self.assertRaisesRegex(NumericalError, "NOT_PSD"):
            monte_carlo(c)

    def test_resource_and_invalid_units_seed_bounds(self):
        for mutate in (
            lambda c: c.update(paths=20001),
            lambda c: c.update(paths=20000, steps=120),
            lambda c: c.update(seed="-1"),
            lambda c: c.update(currency="USD"),
            lambda c: c["states"][0].update(initialLevel=float("nan")),
        ):
            c = copy.deepcopy(BASE)
            mutate(c)
            with self.assertRaises(NumericalError):
                monte_carlo(c)
