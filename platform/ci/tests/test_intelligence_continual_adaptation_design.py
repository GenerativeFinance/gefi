"""Acceptance gaps of #1662: cleared rights, frozen baseline, adapter terms and contamination controls."""

from dataclasses import replace
import ast
from pathlib import Path
import unittest

from intelligence.canonical import digest
from intelligence.continual_adaptation import experiment_design as module
from intelligence.continual_adaptation.contracts import AdmittedInput, Refused, adaptation_identity, review_design
from intelligence.continual_adaptation.experiment_design import (
    AdapterSpec, Dataset, Rights, design, fingerprint, records_digest,
)
from intelligence.continual_adaptation.paired import Case, Plan

# Twelve words, so eight five-word shingles.
HELD = "one two three four five six seven eight nine ten eleven twelve"


def sha(name):
    return digest({"synthetic": name})


BASELINE = {**{key: sha(key) for key in ("weights", "retrieval", "knowledge", "prompt", "tool_policy",
                                        "approval_policy", "holdout_policy")}, "adapter": None}
SPEC = AdapterSpec("adapter-v1", BASELINE["weights"], ("attention-in", "attention-out"), 8, 1_000_000, (1, 2, 3), 500)


def dataset(name="notes", texts=("synthetic bond coupon worked example with entirely different wording",),
            group="issuer-a", *, admission=None, rights=None):
    records = tuple(fingerprint(text, group) for text in texts)
    content = records_digest(records)
    item = AdmittedInput(name, sha(name + "-version"), content, "collector", "curator", frozenset({"training"}),
                         "training", sha(name + "-admission"))
    terms = Rights(content, "synthetic-licence", "fixture-owner", frozenset({"training", "derivative-weights"}),
                   200, sha(name + "-rights"))
    return Dataset(replace(item, **admission or {}), replace(terms, **rights or {}), records)


def plan(spec=SPEC, baseline=None, **changes):
    baseline = baseline or BASELINE
    profile = adaptation_identity("adapter", baseline, {**baseline, "adapter": spec.identity()})
    cases = tuple(Case(f"task-{i}", sha(f"task-{i}"), "valuation", i == 0) for i in range(4))
    return Plan(**{"series": "adapter-study", "method": "adapter", "components": profile, "conditions": sha("conditions"),
                   "wave": 1, "max_waves": 2, "max_calls": 1, "max_units": 10, "cases": cases, "minimum_pairs": 4,
                   **changes})


def review(datasets=None, **changes):
    datasets = [dataset()] if datasets is None else datasets
    context = {"baseline": BASELINE, "frozen_baselines": {digest(BASELINE)}, "adapter": SPEC, "datasets": datasets,
               "evaluation": plan(), "holdout": [fingerprint(HELD, "issuer-held")],
               "holdout_digests": {sha(f"task-{i}") for i in range(4)}, "reviewers": {"curator"},
               "cleared_rights": {item.rights.identity() for item in datasets}, "revoked": set(), "through_day": 100}
    return design(**{**context, **changes})


class DesignTests(unittest.TestCase):
    def test_a_qualified_design_is_reviewable_and_never_executable(self):
        result = review()
        self.assertEqual((result["status"], result["findings"], result["datasets"][0]["findings"]),
                         ("design_ready_for_review", [], []))
        self.assertEqual(result["outstanding"], ["separate_training_approval_missing"])
        self.assertIs(result["execution_authorized"], False)
        self.assertEqual(result["scope"], "design_only")

    def test_the_module_imports_nothing_that_could_run_or_fetch(self):
        tree = ast.parse(Path(module.__file__).read_text(encoding="utf-8"))
        names = {node.module for node in ast.walk(tree) if isinstance(node, ast.ImportFrom)}
        names |= {alias.name for node in ast.walk(tree) if isinstance(node, ast.Import) for alias in node.names}
        self.assertEqual(names, {"collections", "dataclasses", "re", "unicodedata", "canonical", "contracts", "paired"})

    def test_each_unqualified_dataset_rejects_the_whole_design(self):
        other = sha("other")
        for reason, bad in (
            ("rights_cover_other_content", dataset(rights={"content_digest": other})),
            ("rights_grant_missing", dataset(rights={"grants": frozenset({"training"})})),
            ("rights_expire_before_experiment_ends", dataset(rights={"valid_through_day": 99})),
            ("adaptation_use_not_permitted", dataset(admission={"permitted_uses": frozenset({"practice"})})),
            ("training_split_not_approved", dataset(admission={"split": "practice"})),
            ("heldout_input_prohibited", dataset(admission={"split": "holdout"})),
            ("independent_admission_unavailable", dataset(admission={"reviewer": "collector"})),
        ):
            with self.subTest(reason=reason):
                good = dataset("good", ("a wholly separate synthetic liquidity ladder description for practice",))
                result = review([good, bad])
                self.assertEqual(result["status"], "rejected")
                self.assertEqual({row["source_id"]: row["findings"] for row in result["datasets"]},
                                 {"good": [], "notes": [reason]})
        self.assertEqual(review([dataset(rights={"valid_through_day": 100})])["status"], "design_ready_for_review")

    def test_uncleared_or_revoked_rights_and_changed_records_reject(self):
        item = dataset()
        for changes in ({"cleared_rights": set()}, {"revoked": {item.rights.identity()}},
                        {"revoked": {item.rights.evidence}}):
            result = review([item], **changes)
            self.assertEqual((result["status"], result["datasets"][0]["findings"]), ("rejected", ["rights_not_cleared"]))
        swapped = replace(item, records=(fingerprint("records swapped after the admission was given", "issuer-a"),))
        self.assertEqual(review([swapped])["datasets"][0]["findings"], ["dataset_content_mismatch"])

    def test_missing_registries_or_holdout_are_refused(self):
        for name in ("revoked", "holdout", "holdout_digests", "cleared_rights"):
            with self.subTest(name=name), self.assertRaisesRegex(Refused, "registry_unavailable"):
                review(**{name: None})
        for changes in ({"holdout": []}, {"datasets": []}):
            with self.assertRaisesRegex(Refused, "count_invalid"):
                review(**changes)

    def test_shared_records_and_reused_admissions_reject(self):
        first = dataset("first")
        text = "synthetic bond coupon worked example with entirely different wording"
        second = dataset("second", (text, "an additional synthetic record about collateral haircuts and margin"))
        self.assertEqual(review([first, second])["findings"], ["training_record_duplicate"])
        third = dataset("third", ("an additional synthetic record about collateral haircuts and margin",),
                        admission={"admission_digest": first.admission.admission_digest})
        self.assertEqual(review([first, third])["findings"], ["admission_reused_for_other_content"])
        self.assertIn("dataset_duplicate", review([first, first])["findings"])


class ContaminationTests(unittest.TestCase):
    def counts(self, text, group="issuer-a"):
        result = review([dataset(texts=(text,), group=group)])
        row = result["datasets"][0]
        self.assertEqual(result["status"] == "rejected", any(row["contamination"].values()))
        return tuple(row["contamination"][key] for key in ("exact", "near_duplicate", "shared_group"))

    def test_case_spacing_and_unicode_forms_do_not_hide_an_exact_copy(self):
        self.assertEqual(self.counts(HELD.upper().replace(" ", " ,\n")), (1, 0, 0))
        self.assertEqual(self.counts(HELD.replace("one", "\uff4f\uff4e\uff45")), (1, 0, 0))

    def test_near_duplicates_count_from_half_of_the_shingles(self):
        words = HELD.split()

        def altered(position):
            return " ".join(words[:position] + ["changed"] + words[position + 1:])

        # Changing word i breaks every shingle that covers it: 1, 4 and 5 of the eight.
        self.assertEqual(self.counts(altered(11)), (0, 1, 0))
        self.assertEqual(self.counts(altered(3)), (0, 1, 0))
        self.assertEqual(self.counts(altered(5)), (0, 0, 0))

    def test_a_held_out_excerpt_or_an_embedded_copy_is_found(self):
        self.assertEqual(self.counts("one two three four five six"), (0, 1, 0))
        self.assertEqual(self.counts("preface " * 60 + HELD + " postscript" * 60), (0, 1, 0))

    def test_the_same_entity_with_new_wording_is_found(self):
        self.assertEqual(self.counts("unrelated synthetic wording about a different contract entirely", "issuer-held"),
                         (0, 0, 1))

    def test_an_empty_record_is_refused(self):
        with self.assertRaisesRegex(Refused, "record_empty"):
            fingerprint(" ... ", "issuer-a")


class BaselineAndAdapterTests(unittest.TestCase):
    def test_baseline_adapter_and_plan_mismatches_reject(self):
        adapted = {**BASELINE, "adapter": sha("earlier-adapter")}
        foreign = replace(SPEC, base_weights=sha("other-weights"))
        for reason, changes in (
            ("baseline_not_frozen", {"frozen_baselines": set()}),
            ("baseline_not_frozen", {"revoked": {digest(BASELINE)}}),
            ("baseline_already_adapted", {"baseline": adapted, "frozen_baselines": {digest(adapted)},
                                          "evaluation": plan(baseline=adapted)}),
            ("adapter_base_weights_mismatch", {"adapter": foreign, "evaluation": plan(foreign)}),
            ("evaluation_plan_mismatch", {"evaluation": plan(components=sha("other"))}),
            ("evaluation_plan_mismatch", {"evaluation": plan(method="fine-tuning")}),
            ("evaluation_task_not_held_out", {"holdout_digests": {sha("task-0")}}),
            ("protected_controls_missing", {"evaluation": plan(cases=tuple(
                replace(case, protected=False) for case in plan().cases))}),
        ):
            with self.subTest(reason=reason):
                result = review(**changes)
                self.assertEqual((result["status"], result["findings"]), ("rejected", [reason]))
        with self.assertRaisesRegex(Refused, "evaluation_plan_required"):
            review(evaluation=None)

    def test_adapter_terms_are_bounded_and_need_three_distinct_seeds(self):
        for changes, reason in (({"seeds": (1, 2)}, "count_invalid"), ({"seeds": (1, 1, 2)}, "adapter_specification_invalid"),
                                ({"rank": 0}, "count_invalid"), ({"max_steps": 0}, "count_invalid"),
                                ({"max_trainable_parameters": 0}, "count_invalid"), ({"target_modules": ()}, "count_invalid"),
                                ({"target_modules": ("same", "same")}, "adapter_specification_invalid")):
            with self.subTest(changes=changes), self.assertRaisesRegex(Refused, reason):
                replace(SPEC, **changes).identity()
        self.assertEqual(SPEC.identity(), replace(SPEC, seeds=(3, 2, 1)).identity())


class ReviewDesignTests(unittest.TestCase):
    def item(self, name, admission):
        return AdmittedInput(name, sha(name + "-v"), sha(name + "-c"), "collector", "curator",
                             frozenset({"training"}), "training", sha(admission))

    def test_an_invented_training_review_stays_blocked(self):
        context = {"reviewers": {"curator"}, "revoked": set(), "holdout_digests": set()}
        receipt = sha("training-review")

        def status(**changes):
            result = review_design("adapter", sha("profile"), [self.item("a", "a")],
                                   **{**context, "training_review": receipt, **changes})
            self.assertFalse(result["execution_authorized"])
            return result["status"], result["reason"]

        self.assertEqual(status(), ("blocked", ["training_review_not_registered"]))
        self.assertEqual(status(registered_training_reviews={receipt}), ("design_ready_for_review", []))
        self.assertEqual(status(registered_training_reviews={receipt}, revoked={receipt}),
                         ("blocked", ["training_review_not_registered"]))
        self.assertEqual(status(training_review=None), ("blocked", ["separate_training_approval_missing"]))

    def test_one_admission_covers_one_content(self):
        with self.assertRaisesRegex(Refused, "admission_reused_for_other_content"):
            review_design("adapter", sha("profile"), [self.item("a", "same"), self.item("b", "same")],
                          reviewers={"curator"}, revoked=set(), holdout_digests=set())


    def test_duplicate_content_unknown_method_and_empty_input_are_refused(self):
        context = {"reviewers": {"curator"}, "revoked": set(), "holdout_digests": set()}
        first = self.item("a", "a")
        for reason, method, inputs in (
            ("adaptation_input_duplicate", "adapter", [first, replace(self.item("b", "b"), content_digest=first.content_digest)]),
            ("adaptation_design_invalid", "unknown", [first]), ("adaptation_design_invalid", "adapter", []),
        ):
            with self.subTest(reason=reason), self.assertRaisesRegex(Refused, reason):
                review_design(method, sha("profile"), inputs, **context)
        with self.assertRaisesRegex(Refused, "registry_unavailable"):
            review_design("adapter", sha("profile"), [first], **{**context, "holdout_digests": None})


if __name__ == "__main__":
    unittest.main()
