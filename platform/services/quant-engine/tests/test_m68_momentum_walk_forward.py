"""GF-M68 second slice: walk-forward over price-only, surprise-only and combined momentum rankings."""
import math
import unittest

from gefi_quant.ranking_walk_forward import momentum_walk_forward
from reference_study import execute
from test_m68_momentum_screener import base as screen_input

RETURNS = {"A": "0.03", "D": "0.02", "C": "0.01", "B": "0"}


def period(pid, as_of, start, end):
    c = screen_input(); c["asOfDate"] = as_of
    return {"id": pid, "config": c, "forwardReturns": RETURNS, "outcomeStartDate": start, "outcomeEndDate": end}


def base():
    return {"periods": [period("p1", "2027-03-01", "2027-03-02", "2027-03-02"), period("p2", "2027-03-02", "2027-03-03", "2027-03-31")],
            "buckets": 2, "roundTripCost": "0", "requestedAssurance": "none"}


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": list(checks)})
    tol = lambda p, v: {"path": p, "expected": v, "absoluteTolerance": 1e-12}
    eq = lambda p, v: {"path": p, "expected": v}
    add("two-rebalances", base(),
        "p1 (2027-03-01): price D>A>C>B against returns A>D>C>B gives Spearman 1-6*2/60 = 0.8; combined has A=D tied at 5/6, giving "
        "4.5/sqrt(4.5*5) = 3/sqrt10. p2 (2027-03-02): the skip window ends 2027-02-02, so A's momentum is 1 and price ranks A>D>C>B (IC 1); "
        "combined A 1, D 2/3 (IC 1). Top bucket {A,D} in both periods => turnover 0. The bear-market lookback flag is raised in both.",
        tol("rankings.priceOnly.periods.0.rankInformationCoefficient", 0.8), tol("rankings.priceOnly.periods.1.rankInformationCoefficient", 1.0),
        tol("rankings.combined.periods.0.rankInformationCoefficient", 3 / math.sqrt(10)),
        tol("rankings.combined.periods.1.rankInformationCoefficient", 1.0), tol("rankings.combined.periods.1.topTurnover", 0.0),
        tol("rankings.combined.summary.icHitRate", 1.0), tol("rankings.surpriseOnly.periods.0.rankInformationCoefficient", 1.0),
        eq("crashRegimeFlaggedPeriods", 2), eq("rankings.combined.periods.0.crashRegimeFlag", "elevated_momentum_crash_exposure_post_bear_market"),
        tol("rankings.combined.periods.0.topMinusBottom", 0.02))
    c = base(); c["periods"][1]["config"]["asOfDate"] = "2027-03-01"
    add("duplicate-rebalance-date", c, "Rebalance dates must strictly increase.", eq("errorCode", "PERIOD_ORDER"))
    c = base(); c["periods"] = c["periods"][:1]
    add("single-period", c, "Walk-forward needs at least two periods.", eq("errorCode", "PERIOD_LIMIT"))
    c = base(); c["requestedAssurance"] = "proof_required"
    add("proof-blocked", c, "Proofs unsupported.", eq("computationStatus", "blocked"), eq("code", "UNSUPPORTED_CAPABILITY"))
    return rows


class MomentumWalkForwardTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "ranking_walk_forward", "entry": "momentum_walk_forward", "cases": cases()})), 4)

    def test_later_period_cannot_change_earlier_period(self):
        a = momentum_walk_forward(base())
        c = base(); c["periods"][1]["forwardReturns"] = {"A": "-0.5", "D": "0.5", "C": "0", "B": "0.1"}
        b = momentum_walk_forward(c)
        for name in ("priceOnly", "surpriseOnly", "combined"):
            self.assertEqual(a["rankings"][name]["periods"][0], b["rankings"][name]["periods"][0])


if __name__ == "__main__":
    unittest.main()
