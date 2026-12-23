"""Leakage injection and cutoff-mutation suite for the nine directional and time-series models (S09-T19).

See `directional_leakage_mutation.py`. For each model, every injection probe must pass on the unchanged code,
and every in-memory mutant of the model's cutoff or lag logic must be caught by at least one probe. `EXPECTED`
records the current status per model. A change in status fails here and names the model; a status other than
`caught` is a finding for the model's owner and must link its issue.

Test code only: no producer, runner, protocol or retained result is changed, and the mutants never touch disk.
"""
import hashlib
import unittest

import directional_leakage_mutation as suite

EXPECTED = {
    "GF-M51": "caught", "GF-M52": "caught", "GF-M53": "caught", "GF-M54": "caught", "GF-M55": "caught",
    "GF-M56": "caught", "GF-M04": "caught", "GF-M05": "caught", "GF-M02": "caught",
}


def tree_digests():
    names = {spec_target for spec in suite.MODELS.values() for _, spec_target, *_ in spec["mutants"]}
    names |= {"gefi_quant.portfolio_optimiser"}
    return {n: hashlib.sha256(suite.source_path(n).read_bytes()).hexdigest() for n in sorted(names)}


class DirectionalLeakageMutation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.before = tree_digests()
        cls.reports = {r["model"]: r for r in suite.evaluate_all()}

    def test_one_expected_status_per_model(self):
        self.assertEqual(set(EXPECTED), set(suite.MODELS))
        self.assertEqual(set(self.reports), set(suite.MODELS))

    def test_injection_probes_pass_on_the_unchanged_code(self):
        for model, report in self.reports.items():
            with self.subTest(model=model):
                self.assertGreaterEqual(len(report["probesOnOriginal"]), 4)
                self.assertEqual(report["leaksOnOriginal"], [], f"{model} ({report['issue']}) leaks on the original code")

    def test_every_cutoff_mutant_is_caught(self):
        for model, report in self.reports.items():
            self.assertGreaterEqual(len(report["mutants"]), 3, model)
            for mutant in report["mutants"]:
                with self.subTest(model=model, mutant=mutant["mutant"]):
                    self.assertTrue(mutant["caught"], f"{model} mutant {mutant['mutant']} passes every probe")

    def test_status_matches_the_recorded_table(self):
        for model, report in self.reports.items():
            with self.subTest(model=model):
                self.assertEqual(report["status"], EXPECTED[model], f"{model} ({report['issue']}) changed status")

    def test_mutants_never_write_the_working_tree(self):
        self.assertEqual(tree_digests(), self.before)

    def test_mutation_anchors_must_be_unique(self):
        with self.assertRaises(ValueError):
            suite.mutate("gefi_quant.trend_following", [("return", "return")])
        with self.assertRaises(ValueError):
            suite.mutate("gefi_quant.trend_following", [("this text is not in the module", "")])


if __name__ == "__main__":
    unittest.main()
