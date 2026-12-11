from copy import deepcopy
from fractions import Fraction
import unittest

from stat_arb_selection_study import (audit_freeze, audit_ledger, canonical, formation, freeze, generate_panel,
                                      ledger, protocol, score, selections, statistic, verify_retained_projection)


class StatArbSelectionStudyTests(unittest.TestCase):
    def test_shared_discovery_metadata_preserves_both_raw_attempt_statuses_and_digests(self):
        self.assertEqual(verify_retained_projection(), ["failed", "passed"])

    @classmethod
    def setUpClass(cls):
        cls.spec = protocol()
        cls.panel = generate_panel(cls.spec["developmentTestSeed"], cls.spec)
        cls.split = cls.spec["splits"][0]
        cls.frozen = freeze(cls.panel, cls.split, cls.spec)

    def test_hand_multiple_testing_family_and_exact_boundary(self):
        rows = [{"id": chr(97 + i), "pNumerator": numerator, "pDenominator": 1000,
                 "trainingReturnCorrelation": correlation} for i, (numerator, correlation) in
                enumerate([(1, .1), (20, .4), (40, .3), (200, .2)])]
        record = {"eligible": rows}
        expected = {"all": list("abcd"), "correlation_top4": list("abcd"), "raw_alpha": list("abc"),
                    "bonferroni": ["a"], "bh": list("ab"), "by": ["a"]}
        for method, ids in expected.items():
            self.assertEqual(selections(record, method, ".05"), ids, method)
        boundary = {"eligible": [{"id": "x", "pNumerator": 1, "pDenominator": 20}]}
        self.assertEqual(selections(boundary, "bonferroni", ".05"), ["x"])
        self.assertEqual(selections({"eligible": []}, "by", ".05"), [])
        with self.assertRaises(ValueError):
            selections(record, "invented", ".05")

    def test_population_has_exact_seeded_pair_types_and_lifecycle(self):
        self.assertEqual(len(self.panel["pairs"]), 16)
        self.assertEqual(len(self.panel["assets"]), 32)
        self.assertEqual(self.panel, generate_panel(17099, self.spec))
        for pair in self.panel["pairs"]:
            self.assertIn(pair["truth"], {"stable", "unrelated", "break", "delist"})
        for end, expected in [(66, 16), (100, 16), (162, 16), (196, 14)]:
            record = formation(self.panel, 4, end, self.spec)
            self.assertEqual(len(record["eligible"]), expected)
            self.assertEqual(len(record["eligible"]) + len(record["excluded"]), 16)
            self.assertTrue(all(0 < row["pvalue"] <= 1 for row in record["eligible"]))

    def test_independent_training_freeze_counts_and_decimal_fit(self):
        audit = audit_freeze(self.panel, self.split, self.frozen, self.spec)
        self.assertEqual(audit["trainingFreezeMismatches"], 0)
        self.assertEqual(audit["candidateCountMismatches"], 0)
        self.assertEqual(audit["decimalFitAndMembershipChecks"], 76)

    def test_future_only_audit_preserves_settlement_already_observed_in_training(self):
        split = self.spec["splits"][2]
        frozen = freeze(self.panel, split, self.spec)
        self.assertEqual(len(frozen["inner"]["eligible"]), 16)
        self.assertEqual(len(frozen["outer"]["eligible"]), 14)
        audit = audit_freeze(self.panel, split, frozen, self.spec)
        self.assertEqual(audit["trainingFreezeMismatches"], 0)
        changed = deepcopy(self.panel)
        for asset in changed["assets"]:
            if asset["delistingReturn"] is not None:
                asset["delistingReturn"] = -.9
        # Changing a REALIZED validation settlement is legitimately allowed to
        # change training scores. It cannot be called a future-only canary.
        self.assertNotEqual(freeze(changed, split, self.spec)["decisions"], frozen["decisions"])

    def test_oracle_labels_never_affect_selection_and_inputs_remain_unchanged(self):
        panel = deepcopy(self.panel)
        before = canonical(panel)
        for pair in panel["pairs"]:
            pair["truth"] = "unrelated"
        self.assertEqual(freeze(panel, self.split, self.spec), self.frozen)
        self.assertEqual(canonical(self.panel), before)

    def test_inner_validation_changes_do_not_rewrite_inner_candidate_fits(self):
        changed = deepcopy(self.panel)
        inner_end = self.frozen["inner"]["range"][1]
        for asset in changed["assets"]:
            asset["prices"][inner_end:100] = [str(float(p) * 1.1) for p in asset["prices"][inner_end:100]]
        other = freeze(changed, self.split, self.spec)
        self.assertEqual(other["inner"], self.frozen["inner"])
        self.assertEqual(other["innerFits"], self.frozen["innerFits"])

    def test_independent_audit_refuses_dropped_candidate_and_zero_residual_forgery(self):
        broken = deepcopy(self.frozen)
        broken["outer"]["eligible"].pop()
        with self.assertRaisesRegex(AssertionError, "candidate count"):
            audit_freeze(self.panel, self.split, broken, self.spec)
        decision = self.frozen["decisions"]["all_fixed_0.75"]
        rows = ledger(self.panel, self.frozen["outerFits"], decision["selected"], .0, 102, 146, self.spec)
        self.assertEqual(audit_ledger(rows, self.spec, self.panel, self.frozen["outerFits"]), 43)
        row = next(r for r in rows if r["weights"])
        row["grossPnl"] += .001
        row["netPnl"] += .001
        with self.assertRaisesRegex(AssertionError, "ledger identity"):
            audit_ledger(rows, self.spec, self.panel, self.frozen["outerFits"])

    def test_hand_hedge_and_residual_statistic_is_scale_invariant(self):
        xs = list(range(32))
        ys = [2 + 3 * x + (.5 if i % 2 else -.5) for i, x in enumerate(xs)]
        t, fit, _ = statistic(xs, ys)
        # Hand slope:3+8/2728; intercept2-0.00293255*15.5.
        self.assertAlmostEqual(fit["slope"], float(Fraction(3) + Fraction(8, 2728)), delta=1e-12)
        self.assertAlmostEqual(t, statistic(xs, [v * 7 for v in ys])[0], delta=1e-9)

    def test_development_only_full_pipeline_keeps_all_attempted_candidates(self):
        spec = deepcopy(self.spec)
        spec["seeds"] = [17099]
        spec["splits"] = spec["splits"][:1]
        before = canonical(spec)
        report, panels, ledgers = score(spec)
        self.assertEqual(canonical(spec), before)
        self.assertEqual(report["counts"], {"panels": 1, "folds": 1, "uniqueFormationHypotheses": 32,
                         "innerThresholdTrials": 18, "independentFitAndMembershipChecks": 76,
                         "baseLedgers": 7, "costSensitivityLedgers": 14})
        self.assertEqual(report["fullModelExperimentStatus"], "not_run")
        self.assertEqual(report["admissionStatus"], "not_admitted")
        self.assertEqual(len(ledgers), 7)


if __name__ == "__main__":
    unittest.main()
