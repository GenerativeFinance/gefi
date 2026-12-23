"""GEFI-INT-08.06 (#1644): the point-in-time oracle suite detects broken producers.

Each mutant is one edit to a producer's source text, compiled in memory. No file
is written and the real modules are never replaced. The oracle tests named for a
mutant are run against it and must fail with an assertion or a producer refusal.
Controls: the same tests pass on an unedited copy loaded the same way, and the one
equivalent mutant must leave them passing.

An edit whose source text no longer occurs exactly once fails here, so a producer
change cannot quietly turn a mutant into a no-op.
"""
from pathlib import Path
import types
import unittest
from unittest import mock

import test_int08_pit_backtest_oracle as suite

PRODUCERS = Path(suite.HERE).parent / "services/quant-engine/gefi_quant"
EVALUATOR = "EvaluatorAgreement"
FUTURE = "FutureMutationInvariance"
MOMENTUM_WF = (EVALUATOR, "test_momentum_walk_forward_matches_exact_oracle")
MULTIFACTOR_WF = (EVALUATOR, "test_multifactor_walk_forward_matches_exact_oracle")
MOMENTUM_SCORES = (EVALUATOR, "test_momentum_scores_match_independent_reference")

# name: (module, source text, replacement, tests that must detect it)
MUTANTS = {
    "multifactor_reads_one_day_ahead": (
        "multifactor_ranking", "if published > as_of:", "if (published - as_of).days > 1:",
        [(FUTURE, "test_multifactor_screen_future_rows"), ("VintageSelection", "test_multifactor_publication_boundary_and_oracle_vintage")]),
    "earnings_known_one_day_early": (
        "momentum_screener", "if when + timedelta(days=lag) > as_of or", "if when - timedelta(days=1) > as_of or",
        [(FUTURE, "test_momentum_screen_future_rows"), MOMENTUM_SCORES]),
    "window_ends_after_decision": (
        "momentum_screener", "as_of - timedelta(days=skip)\n", "as_of + timedelta(days=3)\n", [MOMENTUM_SCORES]),
    "future_prices_visible": (
        "momentum_screener", "        if when > as_of:\n            continue  #", "        if False:\n            continue  #",
        [(FUTURE, "test_momentum_screen_future_rows")]),
    "stale_consensus_used": (
        "momentum_screener", "snap = max(before,", "snap = min(before,", [MOMENTUM_SCORES, MOMENTUM_WF]),
    "combined_ignores_surprise": (
        "momentum_screener", "combined = (pp + sp) / 2", "combined = (pp + pp) / 2", [MOMENTUM_SCORES, MOMENTUM_WF]),
    "scores_taken_one_day_late": (
        "ranking_walk_forward", 'producer(deepcopy(p["config"]))', 'producer(dict(deepcopy(p["config"]), asOfDate=p["outcomeStartDate"]))',
        [MOMENTUM_WF]),  # one day is too short a peek for the walk-forward invariance test: no mutated row matters by then
    "scores_taken_at_outcome_end": (
        "ranking_walk_forward", 'producer(deepcopy(p["config"]))', 'producer(dict(deepcopy(p["config"]), asOfDate=p["outcomeEndDate"]))',
        [(FUTURE, "test_walk_forward_rows_up_to_d_are_byte_identical"),
         (FUTURE, "test_multifactor_walk_forward_rows_up_to_d_are_byte_identical")]),
    "cost_uses_top_turnover_twice": (
        "ranking_walk_forward", "cost * (top_turn + bottom_turn)", "cost * (top_turn + top_turn)",
        [MOMENTUM_WF, ("Costs", "test_linear_cost_deduction_is_exact")]),
    "last_bucket_mean_dropped": (
        "ranking_walk_forward", '"bucketMeans": q["bucketMeans"]', '"bucketMeans": q["bucketMeans"][:-1]', [MOMENTUM_WF, MULTIFACTOR_WF]),
    "no_periods_returned": (
        "ranking_walk_forward", '"periods": rows, "summary": _summary(rows)}, c)', '"periods": [], "summary": _summary(rows)}, c)',
        [MULTIFACTOR_WF]),
}
# A split after the window end but on or before the decision divides both window closes
# equally; one after the decision does the same. Reading it early changes no return.
EQUIVALENT = ("momentum_screener", "        if when <= as_of:\n            splits", "        if (when - as_of).days <= 30:\n            splits",
              [(FUTURE, "test_momentum_screen_future_rows"), MOMENTUM_SCORES, ("CorporateActions", "test_split_adjusted_momentum_matches_oracle_exactly")])


def load(name, old=None, new=None):
    """A private copy of a producer module, with at most one edit."""
    path = PRODUCERS / f"{name}.py"
    text = path.read_text(encoding="utf-8")
    if old is not None:
        if text.count(old) != 1:
            raise LookupError(f"{name}: mutation text occurs {text.count(old)} times")
        text = text.replace(old, new)
    module = types.ModuleType(f"gefi_quant.{name}")
    module.__package__ = "gefi_quant"
    exec(compile(text, str(path), "exec"), module.__dict__)
    return module


def outcome(module_name, old, new, test):
    """Run one oracle test with the edited producer in place of the real one."""
    edited = load(module_name, old, new)
    walk = edited if module_name == "ranking_walk_forward" else load("ranking_walk_forward")
    names = {"momentum_walk_forward": walk.momentum_walk_forward, "multifactor_walk_forward": walk.multifactor_walk_forward}
    if walk is not edited:  # the walk-forward must call the edited screen too
        names[module_name] = getattr(edited, module_name)
        setattr(walk, module_name, names[module_name])
    result = unittest.TestResult()
    with mock.patch.multiple(suite, **names):
        getattr(suite, test[0])(test[1]).run(result)
    if result.testsRun != 1 or result.skipped:
        raise AssertionError(f"{test} did not run")
    return result


class ProducerMutants(unittest.TestCase):
    def test_every_mutant_is_detected_by_each_named_test(self):
        for name, (module, old, new, tests) in MUTANTS.items():
            for test in tests:
                with self.subTest(mutant=name, test=test[1]):
                    result = outcome(module, old, new, test)
                    self.assertFalse(result.wasSuccessful())
                    for _, trace in result.errors:  # only a producer refusal counts, not a broken harness
                        self.assertIn("NumericalError", trace)

    def test_unedited_copies_pass_the_same_tests(self):
        # The equivalent mutant below already runs its tests on a loaded screen, so they are not repeated.
        tests = {(module, test) for module, _, _, named in MUTANTS.values() for test in named} - {(EQUIVALENT[0], t) for t in EQUIVALENT[3]}
        for module, test in sorted(tests):
            with self.subTest(module=module, test=test[1]):
                result = outcome(module, None, None, test)
                self.assertTrue(result.wasSuccessful(), result.failures + result.errors)

    def test_equivalent_mutant_changes_nothing(self):
        module, old, new, tests = EQUIVALENT
        for test in tests:
            with self.subTest(test=test[1]):
                result = outcome(module, old, new, test)
                self.assertTrue(result.wasSuccessful(), result.failures + result.errors)

    def test_a_mutation_that_no_longer_applies_is_an_error(self):
        with self.assertRaises(LookupError):
            load("momentum_screener", "text that is not in the source", "x")


if __name__ == "__main__":
    unittest.main()
