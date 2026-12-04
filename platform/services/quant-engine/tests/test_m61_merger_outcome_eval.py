"""GF-M61 second slice: completion-forecast scoring without outcome look-ahead."""
from copy import deepcopy
import math
import unittest

from gefi_quant.merger_outcome_eval import merger_outcome_eval
from reference_study import execute


def deal(i, forecast_date, p, entry, done, fail, resolved, outcome):
    return {"dealId": i, "forecastDate": forecast_date, "forecast": p, "entryPrice": entry, "completionValue": done,
            "failureValue": fail, "resolutionDate": resolved, "outcome": outcome, "sourceId": "synthetic-" + i}


def base():
    return {"forecastSource": "gf-m61-breakeven-level", "bins": 2, "baseRatePrior": {"completions": "1", "terminations": "1"},
            "deals": [deal("D1", "2026-01-01", "0.8", "9", "10", "6", "2026-04-01", "completed"),
                      deal("D2", "2026-02-01", "0.6", "8", "10", "5", "2026-03-02", "completed"),
                      deal("D3", "2026-05-01", "0.9", "19", "20", "15", "2026-07-30", "completed"),
                      deal("D4", "2026-06-01", "0.3", "4", "5", "3", "2026-08-30", "terminated")],
            "requestedAssurance": "none"}


def f(n, d=1):
    return {"numerator": str(n), "denominator": str(d)}


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": [{"path": p, "expected": e} for p, e in checks]})
    add("reference-scores", base(),
        "Brier (0.04+0.16+0.01+0.09)/4 = 3/40. Baseline: D1, D2 see no resolved deal => 1/2; D3, D4 see D1, D2 (both completed) => (1+2)/(2+2) = 3/4; "
        "baseline Brier (1/4+1/4+1/16+9/16)/4 = 9/32; skill 1-(3/40)/(9/32) = 11/15. Bins [0,.5): D4 (0.3, obs 0); [.5,1]: mean 2.3/3, obs 1. "
        "Reliability (0.09+3(0.7/3)^2)/4 = 19/300; resolution (0.75^2+3*0.25^2)/4 = 3/16 = uncertainty; within-bin 3/40-19/300 = 7/600. "
        "Realised D1 10/9-1 = 1/9; expected (0.8*10+0.2*6)/9-1 = 1/45; D2 1/4 over 29 days => 365/116 annualised.",
        ("brierScore.exact", f(3, 40)), ("baselineBrierScore.exact", f(9, 32)), ("brierSkillScore.exact", f(11, 15)),
        ("deals.0.baselineForecast.exact", f(1, 2)), ("deals.2.baselineForecast.exact", f(3, 4)), ("deals.2.baselineHistoryCount", 2),
        ("murphyDecomposition.reliability.exact", f(19, 300)), ("murphyDecomposition.resolution.exact", f(3, 16)),
        ("murphyDecomposition.uncertainty.exact", f(3, 16)), ("murphyDecomposition.withinBinVariance.exact", f(7, 600)),
        ("reliabilityTable.0.count", 1), ("reliabilityTable.1.observedFrequency.exact", f(1)),
        ("deals.0.realisedReturn.exact", f(1, 9)), ("deals.0.forecastImpliedExpectedReturn.exact", f(1, 45)),
        ("deals.1.realisedReturnAnnualisedAct365.exact", f(365, 116)), ("deals.3.realisedReturn.exact", f(-1, 4)),
        ("completionRate.exact", f(3, 4)), ("experimentStatus", "not_run"))
    c = base(); c["deals"][0]["resolutionDate"] = "2026-01-01"
    add("label-not-after-forecast", c, "An outcome resolved on the forecast date is rejected.", ("errorCode", "LABEL_NOT_AFTER_FORECAST"))
    c = base(); c["deals"][1]["forecast"] = "1.5"
    add("forecast-domain", c, "Forecasts are in [0, 1].", ("errorCode", "FORECAST_DOMAIN"))
    c = base(); c["deals"][1]["dealId"] = "D1"
    add("duplicate-deal", c, "Deal ids are unique.", ("errorCode", "DUPLICATE_ID"))
    c = base(); c["requestedAssurance"] = "proof_required"
    add("proof-blocked", c, "Complete-workload proofs are unsupported.", ("computationStatus", "blocked"), ("code", "UNSUPPORTED_CAPABILITY"))
    return rows


class MergerOutcomeEvalTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "merger_outcome_eval", "entry": "merger_outcome_eval", "cases": cases()})), 5)

    def test_baseline_never_sees_later_resolutions(self):
        flipped = base(); flipped["deals"][2]["outcome"] = "terminated"  # D3 resolves after D4's forecast date
        a, b = merger_outcome_eval(base()), merger_outcome_eval(flipped)
        self.assertEqual([d["baselineForecast"] for d in a["deals"]], [d["baselineForecast"] for d in b["deals"]])
        self.assertNotEqual(a["brierScore"], b["brierScore"])

    def test_log_loss_and_decomposition_identity(self):
        r = merger_outcome_eval(base())
        expected = -(math.log(0.8) + math.log(0.6) + math.log(0.9) + math.log(0.7)) / 4
        self.assertAlmostEqual(r["logLoss"], expected, places=12)
        m = r["murphyDecomposition"]
        total = sum(m[k]["value"] * s for k, s in (("reliability", 1), ("resolution", -1), ("uncertainty", 1), ("withinBinVariance", 1)))
        self.assertAlmostEqual(total, r["brierScore"]["value"], places=15)

    def test_order_independent(self):
        c = base(); c["deals"] = list(reversed(c["deals"]))
        a, b = merger_outcome_eval(base()), merger_outcome_eval(c)
        self.assertEqual(a["deals"], b["deals"])
        self.assertEqual(deepcopy(a["brierScore"]), b["brierScore"])


if __name__ == "__main__":
    unittest.main()
