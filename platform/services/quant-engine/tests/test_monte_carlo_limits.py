"""GF-M88 input limits and one path worked out from the published PCG32 numbers."""
import copy
import math
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.monte_carlo import monte_carlo


def state(name="index", level=100, drift=50000, volatility=200000):
    return {"id": name, "initialLevel": level, "annualDriftPpm": drift, "annualVolatilityPpm": volatility}


def request(count=1, **change):
    return {"process": "correlated_geometric_index", "currency": None, "stateUnit": "dimensionless_index_level",
            "timeBasis": "ACT/365F", "startDate": "2026-01-01", "stepDays": 73, "steps": 1, "paths": 1,
            "rng": "pcg32-xsh-rr-64-32-box-muller-v1", "seed": "42", "stream": "54", "driftConvention": "arithmetic_sde_drift",
            "states": [state(f"s{i}") for i in range(count)],
            "correlation": [[int(i == j) for j in range(count)] for i in range(count)], "samplePaths": 0, **change}


class MonteCarloLimitTests(unittest.TestCase):
    def refused(self, code, body):
        with self.assertRaises(NumericalError) as raised:
            monte_carlo(copy.deepcopy(body))
        self.assertEqual(raised.exception.code, code)

    def accepted(self, body):
        return monte_carlo(copy.deepcopy(body))

    def test_one_path_from_the_published_numbers(self):
        # The PCG32 demo prints these two numbers first for seed 42 and stream 54. 73 days are a fifth of a year.
        u, v = ((x + 0.5) / 2**32 for x in (0xA15C02B7, 0x7B47F409))
        z = math.sqrt(-2 * math.log(u)) * math.cos(2 * math.pi * v)
        r = self.accepted(request())["terminal"][0]
        self.assertAlmostEqual(r["terminalMean"], 100 * math.exp(0.03 / 5 + 0.2 * math.sqrt(0.2) * z), places=10)
        self.assertEqual((r["terminalSampleVariance"], r["meanStandardError"]), (None, None))

    def test_end_date_after_all_steps(self):
        self.assertEqual(self.accepted(request(stepDays=10, steps=3))["endDate"], "2026-01-31")

    def test_seed_has_one_form_and_64_bits(self):
        self.assertEqual(self.accepted(request(seed=str(2**64 - 1)))["paths"], 1)
        for seed in (str(2**64), "042"):
            self.refused("INVALID_RNG_INTEGER", request(seed=seed))
        self.refused("INVALID_RNG_INTEGER", request(stream=str(2**63)))

    def test_correlation_entries(self):
        self.refused("INVALID_CORRELATION", request(2, correlation=[[1, 1.5], [1.5, 1]]))
        self.refused("INVALID_CORRELATION", request(correlation=[[0.5]]))
        # The first two series are the same, so they cannot differ in how they follow the third.
        self.refused("CORRELATION_NOT_PSD", request(3, correlation=[[1, 1, 0], [1, 1, 0.5], [0, 0.5, 1]]))

    def test_unknown_policies(self):
        for change in ({"driftConvention": "drift"}, {"rng": "mt19937"}, {"timeBasis": "ACT/360"}):
            with self.subTest(change):
                self.refused("UNSUPPORTED_SIMULATION_POLICY", request(**change))

    def test_size_limits(self):
        self.assertEqual(self.accepted(request(stepDays=1, steps=120))["steps"], 120)
        self.refused("INVALID_INTEGER", request(stepDays=1, steps=121))
        self.assertEqual(len(self.accepted(request(paths=10, samplePaths=5))["samplePaths"]), 5)
        self.refused("INVALID_INTEGER", request(paths=10, samplePaths=6))
        self.assertEqual(len(self.accepted(request(8))["terminal"]), 8)
        self.refused("STATE_LIMIT", request(9))
        # 20,000 x 7 steps is within the limit of 250,000 for one series, but not for two.
        self.refused("SIMULATION_RESOURCE_LIMIT", request(2, paths=20000, steps=7))

    def test_series_names_and_levels(self):
        self.refused("DUPLICATE_STATE", request(2, states=[state("a"), state("a")]))
        self.assertEqual(self.accepted(request(states=[state(level=1e12)]))["paths"], 1)
        for level in (0, 1.1e12):
            self.refused("INITIAL_INDEX_DOMAIN", request(states=[state(level=level)]))

    def test_expected_square_stays_in_range(self):
        # 2 ln(1e12) = 55.3, plus 6 for each year: 595.3 after 90 years and 601.3 after 91.
        def years(n):
            return request(stepDays=365, steps=n, states=[state(level=1e12, drift=1000000, volatility=2000000)])
        self.assertEqual(self.accepted(years(90))["steps"], 90)
        self.refused("ANALYTIC_MOMENT_RANGE", years(91))


if __name__ == "__main__":
    unittest.main()
