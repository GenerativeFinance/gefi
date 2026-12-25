"""multifactor-walk-forward-1.1.0: no t-statistic for a constant rank correlation (#179)."""
from copy import deepcopy
from datetime import date, timedelta
import unittest

from gefi_quant import ranking_walk_forward as old
from gefi_quant.multifactor_ranking_110 import multifactor_ranking
from gefi_quant.multifactor_walk_forward_110 import multifactor_walk_forward, summary
from test_m67_multifactor_walk_forward import base, cases, period

# The base companies rank E, D, C, B, A. These returns rank E, D, C, A, B, so the
# rank differences are 0, 0, 0, 1, 1 and the correlation is 1 - 6 * 2 / 120 = 0.9.
SWAPPED = {"E": "0.05", "D": "0.04", "C": "0.03", "B": "0.01", "A": "0.02"}


def request(returns):
    rows = []
    for i, r in enumerate(returns):
        day = date(2027, 3, 1) + timedelta(days=7 * i)
        rows.append(period(f"p{i}", day.isoformat(), r, str(day + timedelta(days=1)), str(day + timedelta(days=6))))
    return {**base(), "periods": rows}


class WalkForward110Tests(unittest.TestCase):
    def test_same_correlation_in_every_period_has_no_t_statistic(self):
        for n in range(2, 13):
            with self.subTest(periods=n):
                s = multifactor_walk_forward(request([SWAPPED] * n))["summary"]
                self.assertEqual((s["meanIc"], s["icStandardDeviation"], s["icTStatistic"]), (0.9, 0.0, None))
                self.assertEqual((s["periodsWithIc"], s["icHitRate"]), (n, 1.0))

    def test_every_possible_correlation_of_five_names(self):
        # Five untied names have correlations 1, 0.9, 0.8 and so on down to -1.
        broken = 0
        for k in range(21):
            for n in range(2, 60):
                row = {"rankInformationCoefficient": (10 - k) / 10, "topMinusBottom": 0.0, "topMinusBottomNet": 0.0, "topTurnover": 0.0}
                self.assertIsNone(summary([row] * n)["icTStatistic"])
                broken += bool(old._summary([row] * n)["icTStatistic"])
        self.assertGreater(broken, 0)  # version 1.0.0 keeps the defect on record

    def test_missing_correlations_do_not_count(self):
        flat = {k: "0.01" for k in SWAPPED}  # equal returns have no rank correlation
        s = multifactor_walk_forward(request([SWAPPED, flat, SWAPPED]))["summary"]
        self.assertEqual((s["periodsWithIc"], s["icStandardDeviation"], s["icTStatistic"]), (2, 0.0, None))
        s = multifactor_walk_forward(request([SWAPPED, flat]))["summary"]
        self.assertEqual((s["periodsWithIc"], s["icStandardDeviation"], s["icTStatistic"]), (1, None, None))

    def test_a_real_difference_keeps_its_t_statistic(self):
        up = {"E": "0.05", "D": "0.04", "C": "0.03", "B": "0.02", "A": "0.01"}
        # Correlations 0.9 and 1: mean 0.95, deviation 0.1 / sqrt(2), so t = 0.95 / 0.05 = 19.
        s = multifactor_walk_forward(request([SWAPPED, up]))["summary"]
        self.assertAlmostEqual(s["meanIc"], 0.95, places=12)
        self.assertAlmostEqual(s["icTStatistic"], 19, places=9)

    def test_reference_cases_change_only_in_version_and_ranking_digest(self):
        def outcome(run, supplied):
            try:
                result = deepcopy(run(supplied))
            except ValueError as error:
                return error.code
            versions = result.pop("modelVersion"), result.pop("producerVersion")
            digests = [p.pop("producerConfigurationSha256") for p in result["periods"]]
            return result, versions, digests
        compared = 0
        for case in cases():
            before, after = outcome(old.multifactor_walk_forward, case["input"]), outcome(multifactor_walk_forward, case["input"])
            if isinstance(before, str):
                self.assertEqual(after, before, case["id"])
                continue
            compared += 1
            self.assertEqual(after[0], before[0], case["id"])
            self.assertEqual(after[1], ("multifactor-walk-forward-1.1.0", "multifactor-ranking-1.1.0"))
            self.assertEqual(after[2], [multifactor_ranking(p["config"])["configurationSha256"] for p in case["input"]["periods"]])
        self.assertEqual(compared, 1)


if __name__ == "__main__":
    unittest.main()
