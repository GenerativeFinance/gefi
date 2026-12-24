"""GF-M79 limits met exactly, sign changes, input limits and unrounded values, worked out by hand."""
import copy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.scenario_comparison import scenario_comparison
from gefi_quant.scenario_comparison_bound import LIMITATION, scenario_comparison_bound


def run(name, results, currency="USD", **change):
    return {"runId": name, "status": "completed", "numericalSemanticsId": "s1", "scenarioManifestId": f"{name}-m",
            "period": {"start": "2026-01-01", "end": "2026-12-31"}, "horizonMonths": 12, "currency": currency,
            "results": [{"metric": m, "unit": u, "value": v} for m, u, v in results], "contributors": None, "thresholds": [], **change}


def request(before="10", after="8", unit="ratio", metric=None, places=2, base=None, **scenario):
    return {"requestedAssurance": "none", "comparisonId": "c", "attributionMetric": metric, "places": places,
            "baseline": run("base", [("x", unit, before)], **(base or {})), "scenario": run("down", [("x", unit, after)], **scenario)}


def limit(name="t", metric="x", comparison="max", value="10"):
    return {"id": name, "metric": metric, "comparison": comparison, "limit": value}


def parts(*values):
    return [{"id": f"p{i}", "contribution": v} for i, v in enumerate(values)]


class ScenarioComparisonLimitTests(unittest.TestCase):
    def refused(self, code, body):
        with self.assertRaises(NumericalError) as raised:
            scenario_comparison(body)
        self.assertEqual(raised.exception.code, code)

    def both(self, results, currency="USD"):
        c = request()
        c["baseline"], c["scenario"] = run("base", results, currency), run("down", results, currency)
        return c

    def test_runs(self):
        self.refused("RUN_STATUS", request(status="running"))
        self.refused("INVALID_CURRENCY", self.both([("x", "ratio", "1")], "usd"))
        self.assertEqual(len(scenario_comparison(self.both([(f"m{i}", "ratio", "1") for i in range(64)]))["deltas"]), 64)
        self.refused("RESULT_LIMIT", self.both([(f"m{i}", "ratio", "1") for i in range(65)]))
        self.refused("RESULT_TERMS", self.both([("x", "ratio", "1")] * 2))
        self.refused("RESULT_TERMS", self.both([("x", "bps", "1")]))
        self.refused("CURRENCY_REQUIRED", self.both([("x", "currency_amount", "1")], None))

    def test_only_the_scenario_has_limits_and_parts(self):
        for base in ({"contributors": parts("1")}, {"thresholds": [limit()]}):
            self.refused("BASELINE_ATTRIBUTION_UNSUPPORTED", request(base=base))

    def test_one_unfinished_run_stops_the_comparison(self):
        r = scenario_comparison(request(base={"status": "failed"}))
        self.assertEqual((r["computationStatus"], r["code"], r["incompleteRunIds"]), ("blocked", "INCOMPLETE_RUN", ["base"]))

    def test_sign_changes(self):
        for before, after, reversal, reason in (("-5", "5", True, "sign_change_or_negative_baseline"),
                                                ("5", "-5", True, "sign_change_or_negative_baseline"),
                                                ("-10", "-5", False, "sign_change_or_negative_baseline"),
                                                ("0", "5", False, "zero_baseline"), ("10", "8", False, None)):
            with self.subTest(before=before, after=after):
                d = scenario_comparison(request(before, after))["deltas"][0]
                self.assertEqual((d["signReversal"], d["relativePercentReason"]), (reversal, reason))

    def test_limits_met_exactly(self):
        # Baseline 10 and scenario 8, against limits of 10 and 8.
        rows = [limit("a", value="10"), limit("b", value="8"), limit("c", comparison="min", value="8"),
                limit("d", comparison="min", value="10"), limit("e", value="7")]
        self.assertEqual([x["status"] for x in scenario_comparison(request(thresholds=rows))["thresholds"]],
                         ["within_both", "restored_in_scenario", "within_both", "breached_in_scenario", "breached_in_both"])

    def test_limit_terms(self):
        self.assertEqual(len(scenario_comparison(request(thresholds=[limit(f"t{i}") for i in range(32)]))["thresholds"]), 32)
        self.refused("THRESHOLD_LIMIT", request(thresholds=[limit(f"t{i}") for i in range(33)]))
        self.refused("THRESHOLD_TERMS", request(thresholds=[limit(metric="y")]))
        self.refused("THRESHOLD_TERMS", request(thresholds=[limit(comparison="about")]))

    def test_parts(self):
        r = scenario_comparison(request("0", "64", metric="x", contributors=parts(*["1"] * 64)))
        self.assertEqual(r["attribution"]["status"], "reconciled")
        self.refused("ATTRIBUTION_TERMS", request("0", "65", metric="x", contributors=parts(*["1"] * 65)))
        self.refused("DUPLICATE_CONTRIBUTOR", request(metric="x", contributors=parts("-1") * 2))
        self.refused("ATTRIBUTION_TERMS", request(metric="x"))

    def test_bound_version_keeps_every_decimal(self):
        # 1.5 - 1.2345 = 0.2655, of which the part explains 0.2644 and leaves 0.0011.
        c = request("1.2345", "1.5", "percent", metric="x", contributors=parts("0.2644"))
        before = copy.deepcopy(c)
        r = scenario_comparison_bound(c)
        self.assertEqual(c, before)
        facts = {f["id"]: f for f in r["scenarioPayload"]["facts"]}
        for name, value in (("x-delta-percentage-point", "0.2655"), ("contributor-p0", "0.2644"), ("attribution-residual", "0.0011")):
            with self.subTest(name):
                self.assertEqual(facts[name]["value"], value)
                self.assertIn("source_precision_preserved", facts[name]["qualifiers"])
                self.assertNotIn("rounded_half_even_2dp", facts[name]["qualifiers"])
        for name in ("baselinePayload", "scenarioPayload"):
            self.assertIn(LIMITATION, r[name]["limitations"])


if __name__ == "__main__":
    unittest.main()
