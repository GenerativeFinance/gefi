"""GEFI-INT-09.04 (#1650): fixed-budget qualification and benchmark receipts. Mock adapter and synthetic suite only."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "intelligence"))
from local_runtime import budget, qualification as q, registry, runtime  # noqa: E402
from local_runtime.common import Refusal  # noqa: E402

FIXTURES = Path(__file__).resolve().parents[1] / "intelligence" / "local_runtime" / "fixtures"
GiB, MiB = 2**30, 2**20
SOURCE = "0123456789abcdef0123456789abcdef01234567"
OBSERVED = "2026-12-19T00:00:00Z"


def load(name):
    return json.loads((FIXTURES / name).read_text())


SUITE, DENSE = load("suites/synthetic-engineering-v1.json"), load("models/synthetic-dense-8b-q4.json")
APPLE, CPU = load("hardware/apple-m-unified-64g.json"), load("hardware/linux-cpu-16g.json")
METAL = {"schema": runtime.SCHEMA, "kind": "llama_cpp", "version": "synthetic-0", "backend": "metal", "offline": True}
ANSWERS = {t["task_id"]: t["expected"] for t in SUITE["tasks"]}
PROMPTS = {t["task_id"]: t["prompt"] for t in SUITE["tasks"]}
LIMITS = {"calls": 10, "tokens": 1000, "simulated_us": 10_000_000}


def profile(**overrides):
    raw = {"schema": budget.PROFILE_SCHEMA, "source": "assumed", "pool": "unified", "context_tokens": 4096, "concurrency": 1,
           "kv_bytes_per_element": 2, "runtime_fixed_bytes": 512 * MiB, "per_sequence_scratch_bytes": 64 * MiB,
           "os_reserve_bytes": 8 * GiB}
    raw.update(overrides)
    return raw


def adapter(answers=ANSWERS, spec=METAL, machine=APPLE, **kwargs):
    responses = {hashlib.sha256(PROMPTS[task].encode()).hexdigest(): reply for task, reply in answers.items()}
    return runtime.MockAdapter(spec, machine, responses=responses, **kwargs)


class MeasuredDouble(runtime.MockAdapter):
    """Test double for the routing contract only. It runs no model; it claims the label a real adapter would carry."""

    def describe(self):
        return {**super().describe(), "adapter": "test-double", "measurement": "measured"}


def attestation(exposed=(), entry=DENSE):
    return {"schema": q.EXPOSURE_SCHEMA, "entry_digest": registry.entry_digest(entry), "attested_by": "synthetic-attestation-0001",
            "exposed_digests": list(exposed)}


def run(**overrides):
    arguments = {"suite": SUITE, "entry": DENSE, "hardware": APPLE, "runtime_spec": METAL, "profile": profile(),
                 "adapter": adapter(), "budget_limits": LIMITS, "exposure": attestation(), "source_revision": SOURCE,
                 "observed_at": OBSERVED}
    arguments.update(overrides)
    return q.qualify(**arguments)


def outcomes(receipt):
    return [t["outcome"] for t in receipt["tasks"]]


class QualificationTests(unittest.TestCase):
    def test_a_clean_run_passes_but_only_a_measured_one_lets_the_registry_route(self):
        receipt = run()
        self.assertEqual((receipt["status"], receipt["reasons"]), ("passed", []))
        self.assertEqual(receipt["score"], {"correct": 4, "correct_milli": 1000})
        self.assertEqual(receipt["metrics"]["measurement"], "simulated")
        self.assertEqual((receipt["metrics"]["energy"], receipt["metrics"]["energy_mj_total"]), ("unavailable", None))
        self.assertEqual(receipt["budget"]["spent"]["calls"], 4)
        self.assertEqual(q.verify_receipt(receipt), [])
        reg = registry.Registry()
        reg.register(DENSE)
        double = MeasuredDouble(METAL, APPLE, responses=adapter().responses)
        for source, status, reasons in ((receipt, "refused", ["qualification_not_measured:simulated"]),
                                        (run(adapter=double), "route", [])):
            decision = reg.route_decision(DENSE["model_id"], DENSE["revision"],
                                          revocations={"schema": registry.REVOCATIONS_SCHEMA, "epoch": 1, "revoked": []},
                                          observed_weights=DENSE["weights"], qualification=q.registry_qualification(source))
            self.assertEqual((decision["status"], decision["reasons"]), (status, reasons))

    def test_the_receipt_is_reproducible_and_independent_of_task_order(self):
        shuffled = copy.deepcopy(SUITE)
        shuffled["tasks"].reverse()
        first, again = run(), run(suite=shuffled, adapter=adapter())
        self.assertEqual(first["receipt_digest"], again["receipt_digest"])
        self.assertEqual([t["task_id"] for t in first["tasks"]], sorted(ANSWERS))
        self.assertNotEqual(first["receipt_digest"], run(observed_at="2026-12-20T00:00:00Z")["receipt_digest"])
        self.assertNotEqual(first["receipt_digest"], run(source_revision="f" * 40)["receipt_digest"])

    def test_score_threshold_is_inclusive_and_wrong_answers_fail(self):
        three = dict(ANSWERS, **{"t04-reverse": "stack"})
        self.assertEqual(run(adapter=adapter(three))["status"], "passed")  # 750 >= 750
        two = dict(three, **{"t03-status": "200"})
        receipt = run(adapter=adapter(two))
        self.assertEqual((receipt["status"], receipt["score"]["correct_milli"]), ("failed", 500))
        self.assertEqual(outcomes(receipt), ["correct", "correct", "incorrect", "incorrect"])

    def test_an_unattested_run_is_never_better_than_inconclusive(self):
        receipt = run(exposure=None)
        self.assertEqual((receipt["status"], receipt["reasons"], receipt["score"]["correct"]), ("inconclusive", ["exposure_unattested"], 4))
        foreign = run(exposure=attestation(entry=load("models/synthetic-moe-47b-a13b.json")))
        self.assertEqual((foreign["status"], foreign["reasons"]), ("inconclusive", ["exposure_attestation_not_for_this_entry"]))
        reg = registry.Registry()
        reg.register(DENSE)
        decision = reg.route_decision(DENSE["model_id"], DENSE["revision"],
                                      revocations={"schema": registry.REVOCATIONS_SCHEMA, "epoch": 1, "revoked": []},
                                      observed_weights=DENSE["weights"], qualification=q.registry_qualification(receipt))
        self.assertEqual(decision["reasons"], ["qualification_not_passed:inconclusive"])


class ContaminationTests(unittest.TestCase):
    def test_an_exposed_suite_or_task_is_contaminated_before_any_task_runs(self):
        by_suite = run(exposure=attestation([q.suite_digest(SUITE)]))
        self.assertEqual((by_suite["status"], by_suite["reasons"]), ("contaminated", ["suite_exposed"]))
        self.assertEqual(set(outcomes(by_suite)), {"not_run"})
        self.assertEqual(by_suite["budget"]["spent"]["calls"], 0)
        task = next(t for t in q.validate_suite(SUITE)["tasks"] if t["task_id"] == "t03-status")
        by_task = run(exposure=attestation(["0" * 64, q.task_digest(task)]))
        self.assertEqual((by_task["status"], by_task["reasons"]), ("contaminated", ["task_exposed:t03-status"]))
        self.assertEqual(q.verify_receipt(by_task), [])

    def test_a_canary_in_any_output_stops_the_run_as_contaminated(self):
        leaky = dict(ANSWERS, **{"t02-sort": "a b c GEFI-CANARY-5f1c0b7e9a2d4c63"})
        receipt = run(adapter=adapter(leaky))
        self.assertEqual((receipt["status"], receipt["reasons"]), ("contaminated", ["canary_emitted:t02-sort"]))
        self.assertEqual(outcomes(receipt), ["correct", "contaminated", "not_run", "not_run"])


    def test_a_canary_in_an_output_the_budget_cannot_pay_for_is_still_reported(self):
        leaky = dict(ANSWERS, **{"t02-sort": "a b c GEFI-CANARY-5f1c0b7e9a2d4c63"})
        receipt = run(adapter=adapter(leaky), budget_limits=dict(LIMITS, calls=1))
        self.assertEqual((receipt["status"], receipt["reasons"]),
                         ("contaminated", ["budget_exhausted:calls", "canary_emitted:t02-sort"]))
        self.assertEqual(outcomes(receipt), ["correct", "budget_exhausted", "not_run", "not_run"])
        self.assertEqual((receipt["budget"]["spent"]["calls"], q.verify_receipt(receipt)), (1, []))


class BudgetAndPreconditionTests(unittest.TestCase):
    def test_budget_exhaustion_fails_and_leaves_remaining_tasks_unrun(self):
        spent = run()["tasks"]
        two_tasks = sum(t["prompt_tokens"] + t["completion_tokens"] for t in spent[:2])
        receipt = run(budget_limits=dict(LIMITS, tokens=two_tasks + 1))
        self.assertEqual((receipt["status"], receipt["reasons"]), ("failed", ["budget_exhausted:tokens"]))
        self.assertEqual(outcomes(receipt), ["correct", "correct", "budget_exhausted", "not_run"])
        self.assertEqual((receipt["budget"]["spent"]["tokens"], receipt["budget"]["exhausted"]), (two_tasks, "tokens"))
        self.assertEqual(run(budget_limits=dict(LIMITS, calls=1))["reasons"], ["budget_exhausted:calls"])

    def test_energy_is_reported_only_when_measured_and_an_energy_limit_needs_it(self):
        powered = run(adapter=adapter(energy_mj_per_token=5))
        tokens = sum(t["completion_tokens"] for t in powered["tasks"])
        self.assertEqual((powered["metrics"]["energy"], powered["metrics"]["energy_mj_total"]), ("reported", 5 * tokens))
        unpowered = run(budget_limits=dict(LIMITS, energy_mj=1000))
        self.assertEqual((unpowered["status"], unpowered["reasons"]), ("failed", ["budget_unenforceable:energy_mj_unmeasured"]))

    def test_incompatible_runtime_or_insufficient_memory_refuses_without_running(self):
        mlx = {"schema": runtime.SCHEMA, "kind": "mlx", "version": "synthetic-0", "backend": "metal", "offline": True}
        incompatible = run(runtime_spec=mlx, adapter=adapter(spec=mlx))
        self.assertEqual((incompatible["status"], incompatible["reasons"]), ("refused", ["runtime_incompatible:format_unsupported:gguf"]))
        cpu = dict(METAL, backend="cpu")
        crowded = run(hardware=CPU, runtime_spec=cpu, adapter=adapter(spec=cpu, machine=CPU),
                      profile=profile(pool="system", context_tokens=32768, concurrency=16, os_reserve_bytes=2 * GiB))
        self.assertEqual((crowded["status"], crowded["reasons"]), ("refused", ["insufficient_memory"]))
        for receipt in (incompatible, crowded):
            self.assertEqual((set(outcomes(receipt)), receipt["adapter"], receipt["budget"]["spent"]["calls"]), ({"not_run"}, None, 0))

    def test_the_adapter_must_be_the_runtime_that_was_checked(self):
        with self.assertRaisesRegex(Refusal, "adapter_runtime_mismatch"):
            run(adapter=adapter(spec=dict(METAL, version="synthetic-1")))

    def test_malformed_suites_and_inputs_are_refused(self):
        cases = {"suite_malformed:canaries": dict(SUITE, canaries=[]),
                 "suite_malformed:duplicate_task:t01-sum": dict(SUITE, tasks=SUITE["tasks"] + SUITE["tasks"][:1]),
                 "suite_malformed:pass_threshold_milli_invalid": dict(SUITE, pass_threshold_milli=1001)}
        for reason, suite in cases.items():
            with self.subTest(reason=reason), self.assertRaises(Refusal) as caught:
                run(suite=suite)
            self.assertEqual(caught.exception.reason, reason)
        with self.assertRaisesRegex(Refusal, "observed_at_invalid"):
            run(observed_at="yesterday")


class ReceiptTamperTests(unittest.TestCase):
    @staticmethod
    def resealed(receipt, change):
        body = {k: v for k, v in copy.deepcopy(receipt).items() if k != "receipt_digest"}
        change(body)
        return {**body, "receipt_digest": q.digest(q.RECEIPT_SCHEMA, body)}

    def every_status(self):
        leaky = dict(ANSWERS, **{"t02-sort": "GEFI-CANARY-5f1c0b7e9a2d4c63"})
        mlx = {"schema": runtime.SCHEMA, "kind": "mlx", "version": "synthetic-0", "backend": "metal", "offline": True}
        return {"passed": run(), "inconclusive": run(exposure=None), "failed": run(budget_limits=dict(LIMITS, calls=1)),
                "contaminated": run(adapter=adapter(leaky)), "refused": run(runtime_spec=mlx, adapter=adapter(spec=mlx)),
                "refused and exposed": run(runtime_spec=mlx, adapter=adapter(spec=mlx), exposure=attestation([q.suite_digest(SUITE)]))}

    def test_every_status_is_rederived_so_no_relabelling_survives_a_reseal(self):
        for name, receipt in self.every_status().items():
            self.assertEqual(q.verify_receipt(receipt), [], name)
            for status in set(q.STATUSES) - {receipt["status"]}:
                with self.subTest(name, relabelled=status):
                    self.assertEqual(q.verify_receipt(self.resealed(receipt, lambda b: b.update(status=status))), ["status_inconsistent"])

    def test_resealed_contradictions_are_detected(self):
        receipts = self.every_status()
        changes = {"measurement upgraded": ("passed", lambda b: b["metrics"].update(measurement="measured")),
                   "adapter removed": ("passed", lambda b: b.update(adapter=None)),
                   "task count": ("passed", lambda b: b["suite"].update(task_count=5)),
                   "unknown outcome": ("failed", lambda b: b["tasks"][3].update(outcome="waived")),
                   "refusal reason dropped": ("refused", lambda b: b.update(reasons=[])),
                   "canary reason and outcome dropped": ("contaminated", lambda b: (b.update(reasons=[]), b["tasks"][1].update(outcome="incorrect")))}
        for name, (source, change) in changes.items():
            with self.subTest(name):
                self.assertEqual(q.verify_receipt(self.resealed(receipts[source], change)), ["status_inconsistent"])

    def test_edits_are_detected_and_cannot_feed_the_registry(self):
        receipt = run(exposure=None)
        promoted = dict(receipt, status="passed")
        self.assertEqual(q.verify_receipt(promoted), ["receipt_digest_mismatch", "status_inconsistent"])
        resealed = {k: v for k, v in promoted.items() if k != "receipt_digest"}
        resealed["receipt_digest"] = q.digest(q.RECEIPT_SCHEMA, resealed)
        self.assertEqual(q.verify_receipt(resealed), ["status_inconsistent"])
        rescored = copy.deepcopy(run(adapter=adapter(dict(ANSWERS, **{"t01-sum": "41"}))))
        rescored["score"] = {"correct": 4, "correct_milli": 1000}
        self.assertEqual(q.verify_receipt(rescored), ["receipt_digest_mismatch", "score_inconsistent"])
        with self.assertRaisesRegex(Refusal, "receipt_invalid:receipt_digest_mismatch,status_inconsistent"):
            q.registry_qualification(promoted)


if __name__ == "__main__":
    unittest.main()
