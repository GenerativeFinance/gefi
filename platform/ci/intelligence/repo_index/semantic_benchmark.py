"""Offline concept-based semantic retrieval and source-verified equal-budget benchmark."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from . import retrieval as rt
from .index import canonical_bytes, seal, verify_at_tree
from .source import FULL_COMMIT, GitTree

PLAN_SCHEMA = "gefi.repo-context-tasks/v2"
RESULT_SCHEMA = "gefi.repo-retrieval-benchmark/v2"
METHODS = ("lexical", "symbol", "semantic", "graph", "hybrid", "semantic_hybrid")
# General repository concepts. These manually specified relationships are the entire semantic model.
CONCEPTS = {
    "access": ["auth", "authorization", "credential", "permission", "privilege", "scope"],
    "admission": ["admit", "admission", "approve", "evidence", "receipt", "review"],
    "atomicity": ["atomic", "commit", "rollback", "transaction"],
    "benchmark": ["benchmark", "evaluate", "metric", "precision", "recall"],
    "budget": ["budget", "cap", "limit", "quota", "threshold"],
    "catalogue": ["catalogue", "inventory", "register", "registry"],
    "database": ["column", "database", "drizzle", "migration", "schema", "sql", "sqlite", "table"],
    "dependency": ["dependency", "dependencies", "edge", "graph", "import", "link", "relationship"],
    "failure": ["blocked", "error", "failure", "invalid", "refusal", "reject"],
    "identity": ["alias", "crosswalk", "identifier", "identity", "locator", "reference"],
    "incremental": ["cache", "delta", "incremental", "memo", "rebuild", "reuse"],
    "integrity": ["blob", "checksum", "digest", "hash", "integrity", "verify"],
    "ordering": ["journal", "order", "sequence"],
    "ownership": ["codeowners", "maintainer", "owner", "ownership"],
    "publication": ["activate", "generation", "publish", "restore", "snapshot"],
    "request": ["api", "endpoint", "handler", "request", "route", "routing"],
    "revision": ["historical", "pin", "pinned", "provenance", "revision", "stale", "version"],
    "search": ["context", "query", "rank", "retrieve", "retrieval", "search"],
}
SEMANTIC = {"concepts": CONCEPTS, "weights": {"name": 2, "body": 1, "path": 0.5, "breadthPenalty": 0.25}}


def _concepts(words):
    word_set = set(words)
    return {concept for concept, aliases in CONCEPTS.items() if word_set.intersection(aliases)}


class ConceptCorpus(rt.Corpus):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.features = {uid: tuple(_concepts(unit[key]) for key in ("nameTokens", "tokens", "pathTokens"))
                         for uid, unit in self.units.items()}

    def semantic(self, query):
        concepts = _concepts(rt.tokens(query))
        if not concepts:
            return []
        weights = SEMANTIC["weights"]
        scores = []
        for uid, (name, body, path) in self.features.items():
            matched = (weights["name"] * len(concepts & name) + weights["body"] * len(concepts & body)
                       + weights["path"] * len(concepts & path))
            if matched:
                scores.append((uid, matched / (len(concepts) + weights["breadthPenalty"] * len(name | body | path))))
        return sorted(scores, key=lambda item: (-item[1], item[0]))

    def rank(self, method, query, p=rt.PARAMETERS):
        if method == "semantic":
            return self.semantic(query)
        if method != "semantic_hybrid":
            return super().rank(method, query, p)
        scores = {}
        for ranking in (self.lexical(query, p), self.semantic(query), self.graph_rank(query, p)):
            for ordinal, (uid, _) in enumerate(ranking, start=1):
                scores[uid] = scores.get(uid, 0.0) + 1 / (p["rrf"]["k"] + ordinal)
        return sorted(scores.items(), key=lambda item: (-item[1], item[0]))


def benchmark(repo: str, plan: dict) -> dict:
    commit, include, budget = plan["commit"], plan["include"], plan["budgetLines"]
    if (plan.get("schema") != PLAN_SCHEMA or not isinstance(commit, str) or not FULL_COMMIT.fullmatch(commit)
            or not isinstance(include, list) or not include or not all(isinstance(p, str) and p for p in include)
            or type(budget) is not int or not 1 <= budget <= 1000 or not plan["tasks"]):
        raise ValueError("context plan is invalid")
    seen = set()
    for task in plan["tasks"]:
        if (set(task) != {"id", "split", "query", "relevant"} or task["id"] in seen or not task["id"]
                or task["split"] not in ("dev", "heldout") or not task["query"] or not task["relevant"]
                or len(set(task["relevant"])) != len(task["relevant"])):
            raise ValueError("context task is invalid")
        seen.add(task["id"])
    parameters = {**rt.PARAMETERS, "budgetLines": budget, "semantic": SEMANTIC}
    corpus = ConceptCorpus(repo, commit, tuple(include))
    result = rt.evaluate(corpus, plan, methods=METHODS, p=parameters, retain_locators=True)
    result.update(schema=RESULT_SCHEMA, methods=list(METHODS))
    return seal(result)


def readback(repo: str, result: dict) -> list[str]:
    """Recompute the result and verify every retained location directly against the pinned Git tree."""
    problems = rt.recompute(result)
    if (result["schema"] != RESULT_SCHEMA or result["methods"] != list(METHODS)
            or rt.parameters_digest(result["parameters"]) != result["parametersDigest"]):
        problems.append("invalid benchmark profile")
    tree = GitTree(repo, result["commit"])
    for task in result["tasks"]:
        if set(task["methods"]) != set(METHODS):
            problems.append(f"{task['id']}: missing ranking method")
        for method, row in task["methods"].items():
            locators = row["locators"]
            if ([loc["symbol"] for loc in locators] != row["ids"] or len(set(row["ids"])) != len(row["ids"])
                    or sum(loc["endLine"] - loc["startLine"] + 1 for loc in locators) != row["linesUsed"]):
                problems.append(f"{task['id']}/{method}: locators disagree with ranking or line budget")
                continue
            if any(loc["commit"] != tree.commit or verify_at_tree(tree, loc)["status"] != "ok" for loc in locators):
                problems.append(f"{task['id']}/{method}: locator refused at benchmark commit")
    return problems


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=".")
    parser.add_argument("--plan", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    plan = json.loads(args.plan.read_text(encoding="utf-8"))
    result = benchmark(args.repo, plan)
    args.out.write_bytes(canonical_bytes(result))
    problems = readback(args.repo, result)
    print(json.dumps({"digest": result["digest"], "invalidTasks": result["invalidTasks"],
                      "aggregates": result["aggregates"], "readbackProblems": problems}, sort_keys=True))
    return int(bool(problems or result["invalidTasks"]))


if __name__ == "__main__":
    raise SystemExit(main())
