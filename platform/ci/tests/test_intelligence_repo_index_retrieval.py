"""INT-06.04 (#1633): equal-budget retrieval, exact locators, held-out tasks, stale-context rejection.

The synthetic corpus is small enough that each expected ranking and metric below can be checked by hand; the
reasoning is written next to each assertion.
"""
from __future__ import annotations

import hashlib
import json
import os
import tempfile
import unittest

from intelligence.repo_index import retrieval as RT
from intelligence.repo_index.index import canonical_bytes
from intelligence.repo_index.fixture_repo import make_repo

POST = '''from ledger.rounding import round_half_even

def post_entry(amount, account):
    """Post a journal entry after rounding the amount."""
    return {"account": account, "amount": round_half_even(amount)}
'''
ROUNDING = '''def round_half_even(value):
    """Banker's rounding to cents."""
    return round(value, 2)
'''
REPORT = '''def monthly_statement(entries):
    """Summarise balances per account for the month."""
    totals = {}
    for e in entries:
        totals[e["account"]] = totals.get(e["account"], 0) + e["amount"]
    return totals
'''
BIG = "export function bigTable() {\n" + "".join(f"  const row{i} = {i};\n" for i in range(148)) + "}\n"
FILES = {"ledger/post.py": POST, "ledger/rounding.py": ROUNDING, "ledger/report.py": REPORT, "web/big.ts": BIG,
         "web/fx.ts": "export function convertCurrency(amount: number, rate: number) {\n  return amount * rate;\n}\n"}

POST_ID, ROUND_ID = "ledger/post.py#post_entry@function", "ledger/rounding.py#round_half_even@function"
REPORT_ID, BIG_ID = "ledger/report.py#monthly_statement@function", "web/big.ts#bigTable@function"


class Corpus(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.repo = os.path.join(cls.tmp.name, "repo")
        cls.c1, cls.c2 = make_repo(cls.repo, [FILES, {"ledger/rounding.py": ROUNDING.replace("2)", "4)"),
                                                     "ledger/report.py": None}])
        cls.corpus = RT.Corpus(cls.repo, cls.c1)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def ids(self, method, query, budget=None):
        return [r["id"] for r in self.corpus.retrieve(method, query, budget)]

    def test_exact_identifier_ranks_first_for_symbol(self):
        self.assertEqual(self.ids("symbol", "round_half_even")[0], ROUND_ID)

    def test_lexical_matches_docstring_words(self):
        # Only monthly_statement's text contains "summarise", "balances" and "month".
        self.assertEqual(self.ids("lexical", "summarise balances per account")[0], REPORT_ID)

    def test_graph_reaches_a_callee_the_query_never_names(self):
        # "post_entry" -> seed post_entry (exact name); its only resolved call goes to round_half_even.
        self.assertEqual(self.ids("graph", "post_entry"), [POST_ID, ROUND_ID])
        # round_half_even's text has neither "post" nor "entry", so lexical cannot find it.
        self.assertEqual(self.ids("lexical", "post_entry"), [POST_ID])

    def test_equal_budget_and_oversized_units(self):
        # bigTable spans 150 lines: symbol ranks it first, but it never fits a 120-line budget.
        self.assertEqual(self.corpus.rank("symbol", "bigTable")[0][0], BIG_ID)
        for method in RT.METHODS:
            got = self.corpus.retrieve(method, "bigTable rounding account", 120)
            self.assertNotIn(BIG_ID, [r["id"] for r in got])
            self.assertLessEqual(sum(r["lines"] for r in got), 120)
        self.assertEqual(self.ids("symbol", "bigTable", 200)[0], BIG_ID)

    def test_results_carry_exact_locators(self):
        [first, *_] = self.corpus.retrieve("symbol", "post_entry")
        self.assertEqual({k: first["locator"][k] for k in ("commit", "path", "startLine", "endLine")},
                         {"commit": self.c1, "path": "ledger/post.py", "startLine": 3, "endLine": 5})

    def test_benchmark_metrics_splits_and_invalid_tasks(self):
        tasks = {"commit": self.c1, "tasks": [
            {"id": "t1", "split": "dev", "query": "post_entry", "relevant": [POST_ID, ROUND_ID]},
            {"id": "t2", "split": "heldout", "query": "summarise balances per account", "relevant": [REPORT_ID]},
            {"id": "t3", "split": "heldout", "query": "x", "relevant": ["ledger/none.py#ghost@function"]},
            {"id": "t4", "split": "dev", "query": "x", "relevant": [POST_ID], "commit": self.c2},
        ]}
        result = RT.evaluate(self.corpus, tasks)
        self.assertEqual(result["invalidTasks"], [
            {"id": "t3", "reason": "label_missing", "labels": ["ledger/none.py#ghost@function"]},
            {"id": "t4", "reason": "commit_mismatch"}])
        t1 = result["tasks"][0]["methods"]
        # graph: retrieved exactly the two relevant units -> recall 1, precision 1.
        self.assertEqual((t1["graph"]["recall"], t1["graph"]["precision"]), (1.0, 1.0))
        # lexical: retrieved only post_entry -> recall 1/2, precision 1/1.
        self.assertEqual((t1["lexical"]["recall"], t1["lexical"]["precision"]), (0.5, 1.0))
        self.assertEqual(sorted(result["aggregates"]), ["dev", "heldout"])
        self.assertEqual(result["aggregates"]["heldout"]["lexical"]["tasks"], 1)
        self.assertEqual(result["parametersDigest"], RT.parameters_digest())
        self.assertEqual(RT.recompute(result), [])
        tampered = json.loads(json.dumps(result))
        tampered["tasks"][0]["methods"]["lexical"]["recall"] = 1.0
        self.assertIn("t1/lexical: recall 1.0 != 0.5", RT.recompute(tampered))

    def test_empty_or_repeated_labels_are_invalid_not_scored(self):
        tasks = {"commit": self.c1, "tasks": [
            {"id": "none", "split": "dev", "query": "post_entry", "relevant": []},
            {"id": "twice", "split": "dev", "query": "post_entry", "relevant": [POST_ID, POST_ID]},
            {"id": "good", "split": "dev", "query": "post_entry", "relevant": [POST_ID]}]}
        result = RT.evaluate(self.corpus, tasks)
        self.assertEqual(result["invalidTasks"], [{"id": "none", "reason": "label_empty"}, {"id": "twice", "reason": "label_duplicate"}])
        self.assertEqual(result["aggregates"]["dev"]["lexical"], {"tasks": 1, "meanRecall": 1.0, "meanPrecision": 1.0})

    def test_context_costs_count_every_line_served(self):
        tasks = {"commit": self.c1, "tasks": [
            {"id": "t1", "split": "dev", "query": "post_entry", "relevant": [POST_ID, ROUND_ID]},
            {"id": "t2", "split": "dev", "query": "post_entry", "relevant": [REPORT_ID]}]}
        result = RT.evaluate(self.corpus, tasks)
        costs = RT.context_costs(result)["dev"]
        # Each task: graph serves post_entry (3 lines) and round_half_even (3); lexical serves only post_entry (3).
        self.assertEqual(costs["graph"], {"tasks": 2, "tasksWithoutHit": 1, "meanLines": 6.0, "hits": 2, "linesPerHit": 6.0})
        self.assertEqual(costs["lexical"], {"tasks": 2, "tasksWithoutHit": 1, "meanLines": 3.0, "hits": 1, "linesPerHit": 6.0})
        only_missed = RT.evaluate(self.corpus, {**tasks, "tasks": tasks["tasks"][1:]})
        self.assertIsNone(RT.context_costs(only_missed)["dev"]["lexical"]["linesPerHit"])
        result["tasks"][0]["methods"]["graph"]["hits"] = 1
        with self.assertRaisesRegex(ValueError, "inconsistent"):
            RT.context_costs(result)

    def test_metrics_arithmetic(self):
        self.assertEqual(RT.metrics(["a", "b", "c"], ["a", "d"]),
                         {"hits": 1, "retrieved": 3, "relevant": 2, "recall": 0.5, "precision": 0.333333})
        self.assertEqual(RT.metrics([], ["a"])["precision"], 0.0)

    def test_stale_context_is_rejected_not_served(self):
        results = (self.corpus.retrieve("graph", "post_entry") +
                   self.corpus.retrieve("lexical", "summarise balances per account")[:1])
        context = RT.assemble_context(self.repo, results, self.c2)
        self.assertEqual(context["served"], [])
        self.assertEqual(sorted((r["id"], r["status"]) for r in context["rejected"]),
                         [(POST_ID, "stale_revision"), (REPORT_ID, "missing_path"), (ROUND_ID, "stale_blob")])
        same = RT.assemble_context(self.repo, results, self.c1)
        self.assertEqual(same["rejected"], [])
        self.assertIn(f"ledger/post.py:3-5@{self.c1}", [row["citation"] for row in same["served"]])

    def test_digestless_and_mislabeled_context_is_rejected(self):
        [row] = self.corpus.retrieve("symbol", "post_entry", budget_lines=3)
        loc = {key: value for key, value in row["locator"].items() if key != "digest"}
        context = RT.assemble_context(self.repo, [{**row, "locator": loc}, {**row, "id": REPORT_ID}], self.c1)
        self.assertEqual(context["served"], [])
        self.assertEqual([entry["status"] for entry in context["rejected"]], ["invalid_locator", "invalid_locator"])

    def test_corpus_refuses_a_graph_from_another_commit(self):
        with self.assertRaisesRegex(ValueError, "graph is not bound"):
            RT.Corpus(self.repo, self.c2, graph=self.corpus.graph)


class RetainedBenchmark(unittest.TestCase):
    """The real-repository benchmark at 4583b4ff (run locally: the CI checkout does not hold that commit) must
    follow from its own record, use the current parameters, and match the pinned task file byte for byte."""

    HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "intelligence", "repo_index", "benchmarks")

    def load(self, name):
        with open(os.path.join(self.HERE, name)) as handle:
            return json.load(handle)

    def test_result_is_consistent(self):
        tasks, result = self.load("tasks-4583b4ff.json"), self.load("result-4583b4ff.json")
        self.assertEqual(RT.recompute(result), [])
        self.assertEqual(result["commit"], tasks["commit"])
        self.assertEqual(result["tasksDigest"], hashlib.sha256(canonical_bytes(tasks)).hexdigest())
        self.assertEqual(result["parametersDigest"], RT.parameters_digest())
        self.assertEqual(result["invalidTasks"], [])
        self.assertEqual({s: v["hybrid"]["tasks"] for s, v in result["aggregates"].items()}, {"dev": 8, "heldout": 8})
        for row in result["tasks"]:
            budgets = {m: r["linesUsed"] <= result["budgetLines"] for m, r in row["methods"].items()}
            self.assertTrue(all(budgets.values()), row["id"])


if __name__ == "__main__":
    unittest.main()
