"""GF-M67 invariants: contribution sums, ties, missing factors, outliers and no report look-ahead."""
from copy import deepcopy
import math
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.multifactor_ranking import multifactor_ranking
from gefi_quant.ranking_eval import average_ranks, spearman
from reference_study import execute

R2 = math.sqrt(2)


def obs(sec, factor, value, published="2027-02-15", period="2026-12-31"):
    return {"securityId": sec, "factor": factor, "value": value, "periodEnd": period, "publishedDate": published, "sourceId": f"filing-{sec}-{factor}"}


def base():
    secs = "ABCDE"
    return {"asOfDate": "2027-03-01",
            "universe": [{"id": s, "sector": "tech" if s in "AB" else "energy", "eligibleFrom": "2020-01-01", "eligibleTo": None} for s in secs],
            "factors": [{"id": "value", "direction": "higher_better", "weight": "0.5"}, {"id": "momentum", "direction": "lower_better", "weight": "0.5"}],
            "weightsApprovedBy": "research-committee-2027-02",
            "policy": {"winsorizeLowerQuantile": "0", "winsorizeUpperQuantile": "1", "standardization": "population_zscore", "sectorNeutral": False,
                       "minimumFactorCoverage": 1, "missingPolicy": "renormalize_available_weights", "maxObservationAgeDays": 365},
            "observations": [obs(s, "value", str(i + 1)) for i, s in enumerate(secs)] + [obs(s, "momentum", str(5 - i)) for i, s in enumerate(secs)],
            "evaluation": None, "requestedAssurance": "none"}


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": list(checks)})
    tol = lambda p, v: {"path": p, "expected": v, "absoluteTolerance": 1e-12}
    eq = lambda p, v: {"path": p, "expected": v}
    add("aligned-factors", base(), "value 1..5 and momentum 5..1 (lower better) give identical z = (i-3)/sqrt2; score equals z; E first.",
        eq("rankedOrder", ["E", "D", "C", "B", "A"]), tol("ranking.0.score", R2), tol("ranking.0.contributions.value", R2 / 2), tol("ranking.4.score", -R2))
    c = base(); c["factors"][1]["direction"] = "higher_better"
    add("offsetting-factors-all-tied", c, "Opposite z values cancel: every score 0, competition rank 1 for all, ordered by id.",
        eq("rankedOrder", ["A", "B", "C", "D", "E"]), eq("tieGroups", [["A", "B", "C", "D", "E"]]), eq("ranking.4.rank", 1))
    c = base(); c["observations"].append(obs("A", "value", "100", published="2027-03-02"))
    add("report-look-ahead-excluded", c, "Restated A value published after as-of is ignored.",
        eq("coverage.lookAheadObservationsExcluded", 1), eq("rankedOrder", ["E", "D", "C", "B", "A"]))
    c = base(); c["observations"] = [o for o in c["observations"] if not (o["securityId"] == "B" and o["factor"] == "momentum")]
    add("missing-factor-renormalised", c, "B keeps only value: effective weight 1 on value; momentum z over A,C,D,E (5,3,2,1) is lower-better.",
        eq("ranking.3.id", "B"), eq("ranking.3.effectiveWeights", {"value": {"numerator": "1", "denominator": "1"}}),
        eq("ranking.3.coverage", {"available": 1, "required": 2}))
    c = deepcopy(c); c["policy"]["missingPolicy"] = "exclude_security"
    add("missing-factor-excluded", c, "exclude_security drops B.", eq("excluded.0.id", "B"), eq("coverage.ranked", 4))
    c = base(); c["observations"][4]["value"] = "1000"; c["policy"]["winsorizeUpperQuantile"] = "0.75"
    add("outlier-winsorised", c, "Sorted [1,2,3,4,1000]: type-7 q0.75 = 4, so E clipped to 4 and ties D on value.",
        eq("normalisation.1.clippedCount", 1), tol("normalisation.1.upperClip", 4.0))
    c = base(); c["policy"]["sectorNeutral"] = True
    add("sector-neutral", c, "tech A,B: value z -1,+1; energy C,D,E: z -sqrt1.5,0,+sqrt1.5.",
        tol("ranking.0.score", math.sqrt(1.5)), eq("ranking.0.id", "E"), eq("ranking.1.rank", 2), eq("ranking.1.id", "B"))
    c = base(); c["observations"][0]["publishedDate"] = "2026-12-30"
    add("published-before-period-end", c, "Impossible publication date.", eq("errorCode", "PUBLISHED_BEFORE_PERIOD_END"))
    c = base(); c["factors"][0]["weight"] = "0.6"
    add("weights-not-normalised", c, "0.6+0.5 != 1.", eq("errorCode", "WEIGHTS_NOT_NORMALISED"))
    return rows


class MultifactorTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "multifactor_ranking", "entry": "multifactor_ranking", "cases": cases()})), 9)

    def test_contributions_sum_to_score(self):
        for case in cases():
            if case["input"].get("factors", [{}])[0].get("weight") == "0.6" or case["id"] == "published-before-period-end":
                continue
            for r in multifactor_ranking(case["input"])["ranking"]:
                self.assertEqual(math.fsum(r["contributions"].values()), r["score"])

    def test_weight_change_reorders(self):
        c = base(); c["factors"] = [{"id": "value", "direction": "higher_better", "weight": "0.8"}, {"id": "momentum", "direction": "higher_better", "weight": "0.2"}]
        self.assertEqual(multifactor_ranking(c)["rankedOrder"], ["E", "D", "C", "B", "A"])
        c["factors"][0]["weight"], c["factors"][1]["weight"] = "0.2", "0.8"
        self.assertEqual(multifactor_ranking(c)["rankedOrder"], ["A", "B", "C", "D", "E"])

    def test_evaluation_metrics(self):
        c = base(); c["evaluation"] = {"forwardReturns": {"A": "-0.02", "B": "-0.01", "C": "0", "D": "0.01", "E": "0.02"}, "buckets": 2,
                                       "roundTripCost": "0.001", "outcomeStartDate": "2027-03-02"}
        e = multifactor_ranking(c)["evaluation"]
        self.assertAlmostEqual(e["rankInformationCoefficient"], 1.0)
        self.assertAlmostEqual(e["quantiles"]["topMinusBottom"], 0.01 - (-0.015))  # top {E,D,C} mean 0.01, bottom {B,A} mean -0.015
        self.assertAlmostEqual(e["quantiles"]["topMinusBottomAfterCost"], 0.024)
        c["evaluation"]["outcomeStartDate"] = "2027-03-01"
        with self.assertRaises(NumericalError):
            multifactor_ranking(c)

    def test_rank_helpers(self):
        self.assertEqual(average_ranks([3, 1, 3, 2]), [3.5, 1, 3.5, 2])
        self.assertAlmostEqual(spearman([1, 2, 3, 4], [4, 3, 2, 1]), -1.0)
        c = base(); c["requestedAssurance"] = "proof_required"
        self.assertEqual(multifactor_ranking(c)["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
