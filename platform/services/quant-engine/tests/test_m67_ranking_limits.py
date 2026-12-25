"""GF-M67 outliers, dates, missing factors and input limits, worked out by hand."""
import math
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.multifactor_ranking import multifactor_ranking

R2 = math.sqrt(2)


def observe(security, factor, value, published="2027-02-15", period="2026-12-31"):
    return {"securityId": security, "factor": factor, "value": str(value), "periodEnd": period,
            "publishedDate": published, "sourceId": "s"}


def factor(name, weight="0.5", direction="higher_better"):
    return {"id": name, "direction": direction, "weight": weight}


def security(name, sector="x", start="2020-01-01", end=None):
    return {"id": name, "sector": sector, "eligibleFrom": start, "eligibleTo": end}


ROWS = [observe(s, f, i + 1) for f in ("v", "m") for i, s in enumerate("ABCDE")]


def request(rows=None, policy=None, **change):
    return {"asOfDate": "2027-03-01", "universe": [security(s, "tech" if s in "AB" else "oil") for s in "ABCDE"],
            "factors": [factor("v"), factor("m")], "weightsApprovedBy": "committee",
            "policy": {"winsorizeLowerQuantile": "0", "winsorizeUpperQuantile": "1", "standardization": "population_zscore",
                       "sectorNeutral": False, "minimumFactorCoverage": 1, "missingPolicy": "renormalize_available_weights",
                       "maxObservationAgeDays": 365, **(policy or {})},
            "observations": ROWS if rows is None else rows, "evaluation": None, "requestedAssurance": "none", **change}


def without(name, factor_name):
    return [o for o in ROWS if (o["securityId"], o["factor"]) != (name, factor_name)]


class RankingLimitTests(unittest.TestCase):
    def refused(self, code, body):
        with self.assertRaises(NumericalError) as raised:
            multifactor_ranking(body)
        self.assertEqual(raised.exception.code, code)

    def by_id(self, result):
        return {r["id"]: r for r in result["ranking"]}

    def test_outliers_are_cut_between_values(self):
        # Of 1 to 5, a tenth of the way is 1.4 and nine tenths is 4.6.
        n = multifactor_ranking(request(policy={"winsorizeLowerQuantile": "0.1", "winsorizeUpperQuantile": "0.9"}))["normalisation"][0]
        self.assertAlmostEqual(n["lowerClip"], 1.4)
        self.assertAlmostEqual(n["upperClip"], 4.6)
        # With 1.4, 2, 3, 4 and 4.6 the mean square distance from 3 is (2.56 + 1 + 0 + 1 + 2.56) / 5.
        self.assertAlmostEqual(n["standardDeviation"], math.sqrt(1.424))
        self.assertEqual(n["clippedCount"], 2)

    def test_equal_values_score_zero(self):
        r = multifactor_ranking(request([observe(s, f, 7) for f in "vm" for s in "ABCDE"]))
        self.assertEqual({x["score"] for x in r["ranking"]}, {0.0})

    def test_missing_factor(self):
        r = multifactor_ranking(request(without("B", "m")))
        # B keeps only v, with the full weight: (2 - 3) / sqrt 2.
        self.assertAlmostEqual(self.by_id(r)["B"]["score"], -1 / R2)
        # Contributions of v: -1/sqrt 2 for A and B, 0 for C, half of 1/sqrt 2 for D, 1/sqrt 2 for E. The sum over five.
        self.assertAlmostEqual(r["meanFactorContribution"]["v"], -1 / (2 * R2) / 5)
        r = multifactor_ranking(request(without("B", "m"), {"minimumFactorCoverage": 2}))
        self.assertEqual(r["excluded"], [{"id": "B", "reason": "insufficient_factor_coverage", "availableFactors": ["v"]}])
        r = multifactor_ranking(request(without("B", "v"), factors=[factor("v", "1"), factor("m", "0")]))
        self.assertEqual(r["excluded"], [{"id": "B", "reason": "zero_weight_on_available_factors"}])
        self.refused("INSUFFICIENT_RANKED_SECURITIES", request([observe("A", "v", 1)]))

    def test_no_ties_and_sector_average(self):
        r = multifactor_ranking(request())
        self.assertEqual(r["tieGroups"], [])
        # A scores -2 / sqrt 2 and B -1 / sqrt 2.
        self.assertAlmostEqual(r["sectorMeanScore"]["tech"], -1.5 / R2)

    def test_first_and_last_day_in_the_universe(self):
        rows = [security(s) for s in "ABC"] + [security("D", start="2027-03-01"), security("E", end="2027-03-01")]
        r = multifactor_ranking(request(universe=rows))
        self.assertEqual(sorted(self.by_id(r)), ["A", "B", "C", "D"])

    def test_publication_dates(self):
        def coverage(published):
            r = multifactor_ranking(request([*without("A", "v"), observe("A", "v", 1, published, "2025-12-31")]))
            return self.by_id(r)["A"]["coverage"]["available"], r["coverage"]["staleObservationsExcluded"]
        self.assertEqual(coverage("2027-03-01"), (2, 0))
        # 1 March 2026 is exactly 365 days before.
        self.assertEqual(coverage("2026-03-01"), (2, 0))
        self.assertEqual(coverage("2026-02-28"), (1, 1))
        self.refused("AMBIGUOUS_OBSERVATION", request([*ROWS, observe("A", "v", 9)]))

    def test_missing_result_is_left_out(self):
        evaluation = {"forwardReturns": {"A": "0.01", "C": "0.02", "D": "0.03", "E": "0.04"}, "buckets": 2,
                      "roundTripCost": "0", "outcomeStartDate": "2027-03-02"}
        self.assertEqual(multifactor_ranking(request(evaluation=evaluation))["evaluation"]["outcomeCoverage"], 4)

    def test_input_limits(self):
        for policy in ({"winsorizeLowerQuantile": "0.5", "winsorizeUpperQuantile": "0.5"}, {"standardization": "rank"},
                       {"missingPolicy": "zero"}):
            self.refused("POLICY_DOMAIN", request(policy=policy))
        self.refused("FACTOR_LIMIT", request(factors=[factor(f"f{i}", "0") for i in range(17)]))
        for rows in ([factor("v"), factor("v")], [factor("v"), factor("m", direction="sideways")], [factor("v", "1.5"), factor("m", "-0.5")]):
            self.refused("FACTOR_DOMAIN", request(factors=rows))
        self.refused("DUPLICATE_ID", request(universe=[security("A"), security("A")]))
        self.refused("UNKNOWN_FACTOR", request([*ROWS, observe("A", "z", 1)]))


if __name__ == "__main__":
    unittest.main()
