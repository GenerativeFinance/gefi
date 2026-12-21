"""Independent synthetic expectations for concept ranking and exact benchmark citations."""

import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from intelligence.repo_index import semantic_benchmark as sem
from intelligence.repo_index.fixture_repo import make_repo
from intelligence.repo_index.index import canonical_bytes, seal
from intelligence.repo_index.retrieval import recompute


class SemanticBenchmark(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.repo = str(Path(directory.name) / "repo")
        [self.commit] = make_repo(self.repo, [{
            "python/access.py": 'def permission():\n    """Review permission."""\n    return True\n',
            "python/rates.py": 'def rate():\n    """Calculate interest."""\n    return 2\n',
        }])
        self.target = "python/access.py#permission@function"

    def test_concept_matches_a_paraphrase_with_no_exact_term(self):
        corpus = sem.ConceptCorpus(self.repo, self.commit, ("python/",))
        self.assertEqual(corpus.rank("lexical", "privilege"), [])
        self.assertEqual([uid for uid, _ in corpus.rank("semantic", "privilege")], [self.target])
        self.assertEqual(corpus.rank("semantic", "interest"), [])

    def test_readback_recomputes_line_budget_and_checks_locations(self):
        plan = {"schema": sem.PLAN_SCHEMA, "commit": self.commit, "include": ["python/"], "budgetLines": 3,
                "tasks": [{"id": "t", "split": "heldout", "query": "privilege", "relevant": [self.target]}]}
        result = sem.benchmark(self.repo, plan)
        self.assertEqual(sem.readback(self.repo, result), [])
        row = result["tasks"][0]["methods"]["semantic"]
        self.assertEqual((row["ids"], row["linesUsed"], row["precision"]), ([self.target], 3, 1.0))
        row["locators"][0]["digest"] = "0" * 64
        self.assertIn("t/semantic: locator refused at benchmark commit", sem.readback(self.repo, seal(result)))


class RetainedReceipt(unittest.TestCase):
    def test_frozen_result_retains_all_cases_outcomes_and_citations(self):
        root = Path(sem.__file__).with_name("benchmarks")
        plan = json.loads((root / "context-plan-4a7e1480.json").read_bytes())
        result = json.loads((root / "context-result-4a7e1480.json").read_bytes())
        self.assertEqual(result["tasksDigest"], hashlib.sha256(canonical_bytes(plan)).hexdigest())
        self.assertEqual(recompute(result), [])
        self.assertEqual(result["invalidTasks"], [])
        self.assertEqual({row["id"] for row in result["tasks"]}, {task["id"] for task in plan["tasks"]})
        locators = [loc for row in result["tasks"] for method in row["methods"].values() for loc in method["locators"]]
        self.assertEqual(len(locators), 1097)
        self.assertTrue(all(loc["commit"] == plan["commit"] for loc in locators))
        heldout = result["aggregates"]["heldout"]
        self.assertEqual([heldout[method]["meanRecall"] for method in sem.METHODS],
                         [0.5, 0.125, 0.125, 0.0, 0.25, 0.25])
