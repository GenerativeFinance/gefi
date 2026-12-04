"""GF-M67 second slice: walk-forward IC, turnover, net spread and sector exposure."""
import math
import unittest

from gefi_quant.ranking_walk_forward import multifactor_walk_forward
from reference_study import execute
from test_m67_multifactor_ranking import base as ranking_input


def period(pid, as_of, returns, start, end):
    c = ranking_input(); c["asOfDate"] = as_of
    return {"id": pid, "config": c, "forwardReturns": returns, "outcomeStartDate": start, "outcomeEndDate": end}


def base():
    up = {"E": "0.05", "D": "0.04", "C": "0.03", "B": "0.02", "A": "0.01"}
    down = {"E": "0.01", "D": "0.02", "C": "0.03", "B": "0.04", "A": "0.05"}
    return {"periods": [period("p1", "2027-03-01", up, "2027-03-02", "2027-04-15"),
                        period("p2", "2027-04-01", down, "2027-04-02", "2027-04-30")],
            "buckets": 2, "roundTripCost": "0.001", "requestedAssurance": "none"}


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": list(checks)})
    tol = lambda p, v: {"path": p, "expected": v, "absoluteTolerance": 1e-12}
    eq = lambda p, v: {"path": p, "expected": v}
    add("two-period-reversal", base(),
        "Both periods rank E,D,C,B,A. p1 returns rise with score: IC 1; top {E,D,C} mean 0.04, bottom {B,A} 0.015, spread 0.025, first build "
        "turnover 1+1 => net 0.023. p2 reversed: IC -1, spread -0.025, turnover 0. Mean IC 0, sd sqrt2, t 0; hit rate 1/2; mean net -0.001. "
        "Top bucket is all energy (3/5 of universe): active +0.4. p1's outcome window ends after p2's as-of.",
        tol("periods.0.rankInformationCoefficient", 1.0), tol("periods.0.topMinusBottom", 0.025), tol("periods.0.topMinusBottomNet", 0.023),
        eq("periods.0.bucketSizes", [3, 2]), tol("periods.1.rankInformationCoefficient", -1.0), tol("periods.1.topTurnover", 0.0),
        tol("periods.1.topMinusBottomNet", -0.025), tol("summary.meanIc", 0.0), tol("summary.icStandardDeviation", math.sqrt(2)),
        tol("summary.icTStatistic", 0.0), tol("summary.icHitRate", 0.5), tol("summary.meanTopMinusBottomNet", -0.001),
        tol("periods.0.topBucketActiveSectorShare.energy", 0.4), tol("periods.0.maxAbsActiveSectorShare", 0.4),
        eq("periods.0.outcomeOverlapsNextRebalance", True), eq("periods.1.outcomeOverlapsNextRebalance", False),
        eq("status", "walk_forward_diagnostic_not_preregistered_study"))
    c = base(); c["periods"].reverse()
    add("period-order", c, "Rebalance dates must increase.", eq("errorCode", "PERIOD_ORDER"))
    c = base(); c["periods"][0]["outcomeStartDate"] = "2027-03-01"
    add("outcome-look-ahead", c, "Outcomes must start after the as-of date.", eq("errorCode", "OUTCOME_NOT_AFTER_AS_OF"))
    c = base(); c["periods"][0]["config"]["evaluation"] = {"forwardReturns": {}, "buckets": 2, "roundTripCost": "0", "outcomeStartDate": "2027-03-02"}
    add("producer-evaluation-forbidden", c, "Outcomes are supplied to the harness, never inside the producer config.", eq("errorCode", "PERIOD_CONFIG"))
    c = base(); c["periods"][1]["forwardReturns"] = {"E": "0.01", "D": "0.02"}
    add("insufficient-outcomes", c, "Fewer than three evaluated names.", eq("errorCode", "INSUFFICIENT_OUTCOMES"))
    return rows


class MultifactorWalkForwardTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "ranking_walk_forward", "entry": "multifactor_walk_forward", "cases": cases()})), 5)

    def test_producer_digest_matches_direct_run(self):
        from gefi_quant.multifactor_ranking import multifactor_ranking
        c = base()
        r = multifactor_walk_forward(c)
        self.assertEqual(r["periods"][0]["producerConfigurationSha256"], multifactor_ranking(c["periods"][0]["config"])["configurationSha256"])

    def test_turnover_after_membership_change(self):
        c = base()
        # p2: A's value jumps above every other name, so A enters the top bucket and C leaves it.
        c["periods"][1]["config"]["observations"].append(
            {"securityId": "A", "factor": "value", "value": "50", "periodEnd": "2027-03-15", "publishedDate": "2027-03-20", "sourceId": "restated-A"})
        r = multifactor_walk_forward(c)
        self.assertAlmostEqual(r["periods"][1]["topTurnover"], 1 / 3)


if __name__ == "__main__":
    unittest.main()
