"""Collected mechanics gates; no pre-registration holdout scoring or fitting."""
import copy
from fractions import Fraction
import json
import math
from pathlib import Path
import re
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import gfm64_svi_calibration_experiment as study


DECIMAL = re.compile(r"-?[0-9]+\.[0-9]{12}")


def inputs_last_digit_differences(case, got, want, path="$"):
    """Exact structural equality, except a 12-decimal string may differ from the archive by at most 1e-12."""
    found = []
    if isinstance(want, dict):
        case.assertIsInstance(got, dict, path)
        case.assertEqual(sorted(got), sorted(want), path)
        for k in want:
            found += inputs_last_digit_differences(case, got[k], want[k], f"{path}.{k}")
    elif isinstance(want, list):
        case.assertIsInstance(got, list, path)
        case.assertEqual(len(got), len(want), path)
        for i, (g, w) in enumerate(zip(got, want)):
            found += inputs_last_digit_differences(case, g, w, f"{path}[{i}]")
    elif isinstance(want, str) and isinstance(got, str) and got != want and DECIMAL.fullmatch(want) and DECIMAL.fullmatch(got):
        case.assertLessEqual(abs(Fraction(got) - Fraction(want)), Fraction(1, 10**12), f"{path}: {got} vs {want}")
        found.append({"path": path, "archived": want, "regenerated": got})
    else:
        case.assertEqual(got, want, path)
    return found


class SyntheticCalibrationStudyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol = json.loads(study.PROTOCOL.read_bytes())
        cls.data = study.generate(cls.protocol)

    def test_registered_sources_unchanged(self):
        study.verify_pins(self.protocol)
        self.assertEqual(self.protocol["registration"], "registered")
        self.assertEqual(self.data["protocolSha256"], study.digest(study.PROTOCOL.read_bytes()))

    def test_changed_implementation_identity_is_rejected(self):
        changed = copy.deepcopy(self.protocol)
        changed["sourcePins"][next(iter(changed["sourcePins"]))] = "0"*64
        with self.assertRaisesRegex(ValueError, "source pin mismatch"):
            study.verify_pins(changed)

    def test_inputs_deterministic_counts_and_partition(self):
        self.assertEqual(study.encoded(self.data), study.encoded(study.generate(self.protocol)))
        p = self.protocol["partitions"]
        self.assertFalse(set(p["calibrationStrikes"]) & set(p["holdoutStrikes"]))
        self.assertEqual(len(self.data["profiles"]), 5)
        for profile in self.data["profiles"]:
            self.assertEqual(len(profile["rows"]), 48)
            self.assertEqual(sum(study.eligible(r, self.protocol) is not None for r in profile["rows"]), 6)
            for expiry in profile["truth"]:
                rows = [r for r in profile["rows"] if r["quote"]["expiryDate"] == expiry and not study.eligible(r, self.protocol)]
                self.assertEqual(sum(r["role"] == "calibration" for r in rows), 9)
                self.assertEqual(sum(r["role"] == "holdout" for r in rows), 5)

    def test_cutoff_includes_boundary_and_excludes_future(self):
        row = copy.deepcopy(self.data["profiles"][0]["rows"][0])
        for stamp, expected in (("2026-12-08T11:59:00Z", None), ("2026-12-08T11:58:59Z", "stale_quote"),
                                ("2026-12-08T12:00:00Z", None), ("2026-12-08T12:00:01Z", "future_quote")):
            row["timestamp"] = stamp
            self.assertEqual(study.eligible(row, self.protocol), expected)

    def test_fitter_cannot_see_holdout_or_stale_metadata(self):
        def fake_invert(rows, protocol):
            self.assertEqual(len(rows), 27)
            self.assertTrue(all(r["role"] == "calibration" and not study.eligible(r, protocol) for r in rows))
            return {r["quote"]["id"]: {"impliedVolatility": .3} for r in rows}
        original = self.data["profiles"][0]
        with patch.object(study, "invert", side_effect=fake_invert):
            config, _ = study.calibration_config(original, self.protocol, "a"*64)
            changed = copy.deepcopy(original)
            for row in changed["rows"]:
                if row["role"] == "holdout" or study.eligible(row, self.protocol):
                    row["quote"]["bid"] = "999"
                    row["quote"]["ask"] = "1000"
                    row["truthVol"] = 4.
            after, _ = study.calibration_config(changed, self.protocol, "a"*64)
        self.assertEqual(config, after)
        self.assertNotIn("truth", json.dumps(config))
        self.assertTrue(all(q["role"] == "calibration" for e in config["expiries"] for q in e["quotes"]))

    def test_existing_quote_iv_accepts_calibration_and_rejects_crossed(self):
        # Inversion is input validation only; this does not run a fit/holdout score.
        profile = self.data["profiles"][0]
        config, inversion = study.calibration_config(profile, self.protocol, "a"*64)
        self.assertEqual(len(inversion), 27)
        self.assertEqual(len(config["expiries"]), 3)
        row = copy.deepcopy(profile["rows"][0])
        row["quote"]["bid"], row["quote"]["ask"] = "20", "10"
        with self.assertRaisesRegex(ValueError, "inversion failed"):
            study.invert([row], self.protocol)

    def test_paper_cost_identity_both_directions_and_boundary(self):
        costs = self.protocol["paperCosts"]
        for model in (8, 10, 12):
            r = study.paper_edge(model, 9.9, 10.1, costs)
            self.assertEqual(r["arithmeticFailure"], 0)
            self.assertAlmostEqual(r["fundingReserve"], .05*100*5/365)
            self.assertAlmostEqual(r["netEdgePerContract"], 100*r["netEdgePerUnit"])
        self.assertFalse(study.paper_edge(10, 9.9, 10.1, costs)["postCostCandidate"])
        self.assertTrue(study.paper_edge(12, 9.9, 10.1, costs)["postCostCandidate"])

    def test_inconsistent_surface_control_without_fitting(self):
        profile = next(p for p in self.data["profiles"] if p["id"] == "inconsistent-calendar")
        es = list(profile["truth"])
        fit = {"expiries": [{"id": e, "parameters": profile["truth"][e]} for e in es]}
        fresh = [r for r in profile["rows"] if not study.eligible(r, self.protocol)]
        diagnostics = study.diagnostics(fit, fresh, self.protocol)
        self.assertEqual(diagnostics["fittedCalendar"][-1]["violationCount"], 201)
        self.assertEqual(diagnostics["observedCalendar"][-1]["violationCount"], 14)

    def test_replay_detects_substitution_not_resource_variation(self):
        x = {"profiles": [{"n": 2.0}], "parameterStability": [], "contract": {"metrics": [
            {"id": "clean-vol-rmse", "value": .1}, {"id": "wall-seconds", "value": 1}]}}
        y = copy.deepcopy(x)
        y["contract"]["metrics"][-1]["value"] = 999
        study.compare_replay(x, y, 1e-8)
        y["profiles"][0]["n"] = 3
        with self.assertRaisesRegex(ValueError, "replay number"):
            study.compare_replay(x, y, 1e-8)

    def test_shared_contract_retains_failed_threshold(self):
        c = self.protocol["criteria"][1]
        metric = {"value": c["threshold"]*2, "unit": c["unit"], "interval": None, "id": c["metricId"]}
        self.assertEqual(study.criterion_outcome(c, metric), "failed")
        self.assertEqual(study.contract_status([c], [metric]), "failed")

    def test_archived_artifacts_and_contract_bind_the_actual_inputs(self):
        report = json.loads((study.RESULTS / "final-attempt-1.json").read_bytes())
        self.assertEqual(report["artifacts"]["inputsSha256"], study.digest(study.INPUTS.read_bytes()))
        self.assertEqual(report["protocolSha256"], study.digest(study.PROTOCOL.read_bytes()))
        self.assertEqual(report["artifacts"]["runnerSha256"], study.digest(Path(study.__file__).read_bytes()))
        self.assertEqual(report["contract"]["criteria"], self.protocol["criteria"])
        self.assertEqual(report["contract"]["states"]["computation"],
                         study.contract_status(report["contract"]["criteria"], report["contract"]["metrics"]))
        self.assertEqual(len(report["contract"]["metrics"]), 14)
        # The archive stays as committed. A regenerated 12-decimal value may differ from it in the last digit, because a
        # raw float within an ulp or two of a rounding boundary formats differently between platform math libraries
        # (one bid, 6.431921270344 archived vs 6.431921270345). Repo-owner decision, 10 Dec: accept at most 1e-12 and
        # record every such difference.
        last_digit = inputs_last_digit_differences(self, self.data, json.loads(study.INPUTS.read_bytes()))
        self.assertLessEqual(len(last_digit), 1, last_digit)

    def test_archived_stale_exclusion_fit_roles_and_signal_cost_recalculation(self):
        report = json.loads((study.RESULTS / "final-attempt-1.json").read_bytes())
        for profile in report["profiles"]:
            self.assertEqual(len(profile["excluded"]), 6)
            self.assertEqual(len(profile["holdouts"]), 15)
            self.assertEqual({r["reason"] for r in profile["excluded"]}, {"stale_quote", "future_quote"})
            for expiry in profile["fit"]["input"]["expiries"]:
                self.assertEqual(len(expiry["quotes"]), 9)
                self.assertTrue(all(r["role"] == "calibration" for r in expiry["quotes"]))
            for row in profile["holdouts"]:
                p = row["paper"]
                self.assertAlmostEqual(p["netEdgePerUnit"], abs(row["priceError"])-p["roundTripSpread"]-p["roundTripFees"]-p["fundingReserve"])
                self.assertEqual(p["admittedCandidate"], p["postCostCandidate"] and profile["diagnostics"]["fittedViolationCount"] == 0)
                self.assertEqual(len(row["fixedContextHedgeScenariosPerContract"]), 2)
                for shock in row["fixedContextHedgeScenariosPerContract"]:
                    self.assertAlmostEqual(shock["hedgedNetPnl"], shock["positionOptionPnl"]+shock["fixedInitialPvDeltaHedgePnl"]-shock["transactionCost"])

    def test_archived_optimizer_failure_and_surface_warnings_remain_visible(self):
        report = json.loads((study.RESULTS / "final-attempt-1.json").read_bytes())
        profiles = {p["id"]: p for p in report["profiles"]}
        capped = [e for p in report["profiles"] for e in p["fit"]["expiries"] if not e["optimizer"]["converged"]]
        self.assertEqual(len(capped), 1)
        self.assertEqual(capped[0]["optimizer"]["iterations"], 2000)
        self.assertEqual(sum(x["convexityViolations"] for x in profiles["dislocated-holdout"]["diagnostics"]["observedCalls"]), 3)
        self.assertEqual(sum(x["violationCount"] for x in profiles["inconsistent-calendar"]["diagnostics"]["fittedCalendar"]), 201)
        self.assertEqual(profiles["inconsistent-calendar"]["signals"]["admitted"], 0)


if __name__ == "__main__":
    unittest.main()
