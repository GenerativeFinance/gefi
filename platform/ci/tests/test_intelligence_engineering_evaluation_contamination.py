"""INT-11.02 (#1657): exposed held-out content cannot come back under another name, and exposure is always recordable."""
import unittest

from intelligence.engineering_evaluation import custody
from intelligence.engineering_evaluation.common import Denied


def store(**options):
    item = custody.Custody({"custodian"}, **options)
    add(item)
    return item


def add(item, task="case", version="v1", prompt=b"held-out prompt", solution=b"sealed answer"):
    item.register(caller="custodian", task=task, version=version, prompt=prompt, solution=solution,
                  evaluators={"evaluator"})


def expose(item, task="case", version="v1"):
    return item.invalidate(caller="custodian", task=task, version=version, reason="retrieval-exposure")


def score(item, task="case", version="v1"):
    return item.checkout(caller="evaluator", purpose="score-held-out", task=task, version=version)


class ContaminationTests(unittest.TestCase):
    def refused(self, reason, call, *args, **kwargs):
        with self.assertRaises(Denied) as caught:
            call(*args, **kwargs)
        self.assertEqual(str(caught.exception), reason)

    def test_exposed_content_cannot_be_registered_again(self):
        item = store()
        expose(item)
        for changes in ({"version": "v2"}, {"version": "v2", "prompt": b"reworded prompt"},
                        {"version": "v2", "solution": b"other answer"}, {"task": "renamed"}):
            with self.subTest(changes=changes):
                self.refused("fixture_content_contaminated", add, item, **changes)
        add(item, version="v3", prompt=b"new prompt", solution=b"new answer")
        self.assertEqual(score(item, version="v3"), b"new answer")

    def test_the_same_answer_in_an_unrelated_task_is_not_contaminated(self):
        item = store()
        add(item, task="other", prompt=b"another prompt")
        self.assertEqual(expose(item)["invalidated"], [["case", "v1"]])
        self.assertEqual(score(item, task="other"), b"sealed answer")

    def test_versions_already_sharing_exposed_content_are_invalidated(self):
        item = store()
        add(item, version="v2", prompt=b"reworded prompt")
        add(item, task="copy", solution=b"different answer")
        add(item, version="v3", prompt=b"unrelated prompt", solution=b"unrelated answer")
        self.assertEqual(expose(item)["invalidated"], [["case", "v1"], ["case", "v2"], ["copy", "v1"]])
        for task, version in (("case", "v1"), ("case", "v2"), ("copy", "v1")):
            self.refused("solution_unavailable", score, item, task, version)
        self.assertEqual(score(item, version="v3"), b"unrelated answer")

    def test_checkouts_before_the_exposure_are_reported(self):
        item = store()
        add(item, version="v2", prompt=b"clean prompt", solution=b"clean answer")
        score(item)
        score(item, version="v2")
        with self.assertRaises(Denied):
            item.checkout(caller="agent", purpose="score-held-out", task="case", version="v1")
        expected = [row["digest"] for row in item.audit_records(caller="custodian")
                    if (row["operation"], row["outcome"], row["resource"]) == ("checkout", "allowed", ["case", "v1"])]
        self.assertEqual(len(expected), 1)
        self.assertEqual(expose(item)["prior_checkouts"], expected)

    def test_prompt_cannot_disclose_its_solution(self):
        item = store()
        self.refused("solution_disclosed_by_prompt", add, item, "leak", prompt=b"hint: long answer", solution=b"long answer")
        self.refused("solution_disclosed_by_prompt", add, item, "leak", prompt=b"42", solution=b"42")
        add(item, "short", prompt=b"value of 42 + 0?", solution=b"42")

    def test_exposure_is_recorded_when_the_audit_limit_is_used_up(self):
        item = store(audit_limit=3)
        for _ in range(2):
            item.public_task(caller="agent", task="case", version="v1")
        self.refused("custody_audit_capacity", score, item)
        expose(item)
        expose(item)
        rows = item.audit_records(caller="custodian")
        self.assertEqual([row["operation"] for row in rows], ["register", "read-prompt", "read-prompt", "invalidate"])
        self.refused("custody_audit_capacity", lambda: item.invalidate(
            caller="agent", task="case", version="v1", reason="retrieval-exposure"))

    def test_malformed_requests_do_not_use_audit_capacity(self):
        item = store(audit_limit=2)
        for _ in range(50):
            self.refused("invalid_identity", item.public_task, caller="agent", task="BAD ID", version="v1")
        self.assertEqual(score(item), b"sealed answer")


if __name__ == "__main__":
    unittest.main()
