"""GF-M66 second slice: exponential Hawkes MLE, Poisson comparison and time-rescaling residuals."""
import math
import unittest

from gefi_quant.hawkes_fit import hawkes_fit, rescaled_gaps, simulate_hawkes
from gefi_quant.hft_signal import hawkes
from reference_study import execute


def config(times, end):
    return {"seriesId": "synthetic-trades", "clockSource": "simulated", "windowStart": "0", "windowEnd": str(end),
            "eventTimes": [f"{t:.9f}" for t in times], "maxIterations": 2000, "requestedAssurance": "none"}


EXCITED = config(simulate_hawkes(0.5, 0.8, 1.6, 2000.0, 7), 2000)
POISSON = config(simulate_hawkes(1.0, 0.0, 1.0, 1000.0, 3), 1000)


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": list(checks)})
    tol = lambda p, v, t: {"path": p, "expected": v, "absoluteTolerance": t}
    eq = lambda p, v: {"path": p, "expected": v}
    add("recover-excited", EXCITED, "Seeded Ogata path with mu=0.5, alpha=0.8, beta=1.6 (branching 0.5) on [0, 2000]; estimates within ~3 SE.",
        tol("estimate.mu", 0.5, 0.08), tol("estimate.alpha", 0.8, 0.19), tol("estimate.beta", 1.6, 0.4), tol("estimate.branchingRatio", 0.5, 0.06),
        eq("optimizer.converged", True), eq("optimizer.parameterBoundary", "interior"), eq("standardErrorStatus", "inverse_observed_information"))
    add("poisson-data", POISSON, "Homogeneous rate-1 path: branching ratio near zero, intensity ~1 and a small likelihood-ratio statistic.",
        tol("estimate.stationaryIntensity", 1.0, 0.1), tol("estimate.branchingRatio", 0.0, 0.05), tol("likelihoodRatioStatistic", 0.0, 6.0))
    c = dict(EXCITED, eventTimes=EXCITED["eventTimes"][:5] + [EXCITED["eventTimes"][4]] + EXCITED["eventTimes"][5:])
    add("tied-times", c, "Simultaneous events must be resolved before fitting.", eq("errorCode", "EVENT_TIMES_NOT_STRICTLY_INCREASING"))
    c = dict(EXCITED, windowEnd="100")
    add("outside-window", c, "Events after windowEnd.", eq("errorCode", "EVENT_OUTSIDE_WINDOW"))
    c = dict(EXCITED, eventTimes=EXCITED["eventTimes"][:9])
    add("too-few-events", c, "At least 10 events.", eq("errorCode", "EVENT_LIMIT"))
    return rows


class HawkesFitTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "hawkes_fit", "entry": "hawkes_fit", "cases": cases()})), 5)

    def test_estimate_is_a_likelihood_maximum(self):
        r = hawkes_fit(EXCITED)
        times = [float(t) for t in EXCITED["eventTimes"]]
        e = r["estimate"]
        self.assertGreaterEqual(r["logLikelihood"], hawkes(times, 2000.0, 0.5, 0.8, 1.6))
        for dm, da, db in ((1.01, 1, 1), (0.99, 1, 1), (1, 1.01, 1), (1, 0.99, 1), (1, 1, 1.01), (1, 1, 0.99)):
            self.assertGreaterEqual(r["logLikelihood"], hawkes(times, 2000.0, e["mu"] * dm, e["alpha"] * da, e["beta"] * db))
        self.assertEqual(r["optimizer"]["startsAgreeingOnOptimum"], 6)
        self.assertLess(r["timeRescaling"]["ksStatistic"], r["timeRescaling"]["asymptoticFivePercentReference"])
        self.assertGreater(r["likelihoodRatioStatistic"], 100)

    def test_rescaled_gaps_closed_form(self):
        gaps = rescaled_gaps([1.0, 2.0], 1.0, 0.5, 1.0)
        self.assertAlmostEqual(gaps[0], 1.0, places=15)
        self.assertAlmostEqual(gaps[1], 1.0 + 0.5 * (1 - math.exp(-1.0)), places=15)
        times = simulate_hawkes(0.5, 0.8, 1.6, 50.0, 1)
        lam = sum(rescaled_gaps(times, 0.5, 0.8, 1.6))
        compensator = 0.5 * times[-1] + 0.5 * sum(1 - math.exp(-1.6 * (times[-1] - t)) for t in times)
        self.assertAlmostEqual(lam, compensator, places=9)

    def test_simulator_is_seeded(self):
        self.assertEqual(simulate_hawkes(0.5, 0.8, 1.6, 100.0, 9), simulate_hawkes(0.5, 0.8, 1.6, 100.0, 9))
        self.assertNotEqual(simulate_hawkes(0.5, 0.8, 1.6, 100.0, 9), simulate_hawkes(0.5, 0.8, 1.6, 100.0, 10))


if __name__ == "__main__":
    unittest.main()
