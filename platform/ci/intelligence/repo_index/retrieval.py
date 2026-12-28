"""Hybrid retrieval with exact locators, an equal-budget benchmark, and stale-context rejection (#1633).

The units are the indexed symbols at one commit. Each unit carries a locator: commit, path, blob, line range and span
digest.

There are four methods:

| Method | How it ranks |
|---|---|
| `lexical` | BM25 over identifier-split tokens of the unit's text |
| `symbol` | the unit's name and qualified name against the query; an identifier written verbatim in the query ranks first |
| `graph` | `symbol`'s top seeds, then their one-hop call-graph neighbours (callees and callers), scores decayed by hop |
| `hybrid` | reciprocal-rank fusion of the three |

All methods get the same budget. A budget is a number of source lines, filled in rank order, skipping any unit that
does not fit, by the same rule for every method. Every served unit is re-read from git and verified against its
locator first. A unit whose blob changed is rejected as `stale_blob`, and one whose path is gone as `missing_path`. A
rejected unit is never served.

The parameters below were fixed before the held-out tasks were run. The benchmark records their digest.
"""
from __future__ import annotations

import hashlib
import json
import math
import re

from .graph import build_graph, verify_graph_identity
from .index import DEFAULT_EXCLUDE, build_index, canonical_bytes, locator, seal, verify_at_tree
from .source import GitTree

BENCHMARK_SCHEMA = "gefi.repo-retrieval-benchmark/v1"
PARAMETERS = {"bm25": {"k1": 1.2, "b": 0.75}, "symbol": {"exact": 10.0, "nameToken": 2.0, "pathToken": 0.5},
              "graph": {"seeds": 3, "decay": 0.5}, "rrf": {"k": 60}, "budgetLines": 120}
METHODS = ("lexical", "symbol", "graph", "hybrid")
STOPWORDS = frozenset("""a an and are as at be by for from how in is it of on or that the this to was what when where which
who why with does do into its their there then than not no""".split())


def parameters_digest(parameters=PARAMETERS) -> str:
    return hashlib.sha256(canonical_bytes(parameters)).hexdigest()


def tokens(text: str) -> list[str]:
    out = []
    for word in re.findall(r"[A-Za-z][A-Za-z0-9]*|[0-9]+", text):
        for part in re.findall(r"[A-Z]+(?=[A-Z][a-z]|[0-9]|$)|[A-Z]?[a-z]+|[A-Z]+|[0-9]+", word):
            part = part.lower()
            if len(part) > 1 and part not in STOPWORDS:
                out.append(part)
    return out


class Corpus:
    def __init__(self, repo: str, commit: str, include=("",), exclude=DEFAULT_EXCLUDE, graph: dict | None = None):
        self.repo, self.commit = repo, commit
        self.index = build_index(repo, commit, include, exclude)
        self.graph = build_graph(repo, commit, include, exclude, index=self.index) if graph is None else graph
        if graph is not None:
            verify_graph_identity(graph, commit, self.index["tree"], self.index)
        tree = GitTree(repo, commit, tuple(include), tuple(exclude))
        texts = {}
        ok = [r for r in self.index["files"] if r["status"] == "ok" and r["symbols"]]
        data = tree.read_many([r["path"] for r in ok]) if ok else {}
        self.units: dict[str, dict] = {}
        for record in ok:
            lines = data[record["path"]].decode("utf-8").lstrip("\ufeff").replace("\r\n", "\n").split("\n")
            texts[record["path"]] = lines
            for s in record["symbols"]:
                body = "\n".join(lines[s["startLine"] - 1:s["endLine"]])
                self.units[s["id"]] = {"id": s["id"], "name": s["name"], "qualname": s["qualname"], "kind": s["kind"],
                                       "locator": locator(self.index, record, s),
                                       "lines": s["endLine"] - s["startLine"] + 1,
                                       "tokens": tokens(body), "nameTokens": set(tokens(s["qualname"])),
                                       "pathTokens": set(tokens(record["path"]))}
        self.order = sorted(self.units)
        lengths = [len(u["tokens"]) for u in self.units.values()] or [1]
        self.avg_length = sum(lengths) / len(lengths)
        self.df: dict[str, int] = {}
        self.tf: dict[str, dict[str, int]] = {}
        for uid, unit in self.units.items():
            counts: dict[str, int] = {}
            for t in unit["tokens"]:
                counts[t] = counts.get(t, 0) + 1
            self.tf[uid] = counts
            for t in counts:
                self.df[t] = self.df.get(t, 0) + 1
        self.neighbours: dict[str, set[str]] = {}
        for e in self.graph["edges"]:
            if e["kind"] == "call" and e["status"] == "resolved" and e.get("caller") in self.units and e["toSymbol"] in self.units:
                self.neighbours.setdefault(e["caller"], set()).add(e["toSymbol"])
                self.neighbours.setdefault(e["toSymbol"], set()).add(e["caller"])

    # -- rankings: lists of (unit id, score), best first, ties broken by unit id --------------------------------------
    def lexical(self, query: str, p=PARAMETERS) -> list[tuple[str, float]]:
        q = tokens(query)
        n = len(self.units)
        k1, b = p["bm25"]["k1"], p["bm25"]["b"]
        scores = {}
        for uid in self.order:
            tf, length = self.tf[uid], len(self.units[uid]["tokens"])
            score = 0.0
            for t in q:
                if t in tf:
                    idf = math.log(1 + (n - self.df[t] + 0.5) / (self.df[t] + 0.5))
                    score += idf * tf[t] * (k1 + 1) / (tf[t] + k1 * (1 - b + b * length / self.avg_length))
            if score > 0:
                scores[uid] = score
        return sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))

    def symbol(self, query: str, p=PARAMETERS) -> list[tuple[str, float]]:
        words = set(re.findall(r"[A-Za-z_$][\w$]*", query))
        q = set(tokens(query))
        scores = {}
        for uid in self.order:
            u = self.units[uid]
            score = 0.0
            if u["name"] in words or u["qualname"] in words:
                score += p["symbol"]["exact"]
            if u["nameTokens"]:
                score += p["symbol"]["nameToken"] * len(q & u["nameTokens"]) / len(u["nameTokens"])
            score += p["symbol"]["pathToken"] * len(q & u["pathTokens"]) / max(1, len(u["pathTokens"]))
            if score > 0 and (q & u["nameTokens"] or u["name"] in words or u["qualname"] in words):
                scores[uid] = score
        return sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))

    def graph_rank(self, query: str, p=PARAMETERS) -> list[tuple[str, float]]:
        seeds = self.symbol(query, p)[:p["graph"]["seeds"]]
        scores = {uid: s for uid, s in seeds}
        for uid, s in seeds:
            for other in sorted(self.neighbours.get(uid, ())):
                scores[other] = max(scores.get(other, 0.0), s * p["graph"]["decay"])
        return sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))

    def hybrid(self, query: str, p=PARAMETERS) -> list[tuple[str, float]]:
        k = p["rrf"]["k"]
        scores: dict[str, float] = {}
        for ranking in (self.lexical(query, p), self.symbol(query, p), self.graph_rank(query, p)):
            for rank, (uid, _) in enumerate(ranking, 1):
                scores[uid] = scores.get(uid, 0.0) + 1.0 / (k + rank)
        return sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))

    def rank(self, method: str, query: str, p=PARAMETERS):
        return {"lexical": self.lexical, "symbol": self.symbol, "graph": self.graph_rank, "hybrid": self.hybrid}[method](query, p)

    def retrieve(self, method: str, query: str, budget_lines: int | None = None, p=PARAMETERS) -> list[dict]:
        """Rank, then fill the line budget in rank order, skipping units that do not fit (same rule for all)."""
        budget = p["budgetLines"] if budget_lines is None else budget_lines
        used, out = 0, []
        for rank, (uid, score) in enumerate(self.rank(method, query, p), 1):
            unit = self.units[uid]
            if used + unit["lines"] > budget:
                continue
            used += unit["lines"]
            out.append({"id": uid, "rank": rank, "score": round(score, 6), "lines": unit["lines"], "locator": unit["locator"]})
        return out


def metrics(retrieved: list[str], relevant: list[str]) -> dict:
    hits = len(set(retrieved) & set(relevant))
    return {"hits": hits, "retrieved": len(retrieved), "relevant": len(relevant),
            "recall": round(hits / len(relevant), 6) if relevant else None,
            "precision": round(hits / len(retrieved), 6) if retrieved else 0.0}


def evaluate(corpus: Corpus, tasks: dict, methods=METHODS, p=PARAMETERS, *, retain_locators=False) -> dict:
    """Run every task through every method at the same budget. A task whose commit differs from the corpus, or
    whose labels are empty, repeated or name a unit not in the corpus, is `invalid` with its reason, and it is excluded from the
    aggregates with a count. It is never scored as zero or as a success."""
    rows, invalid = [], []
    for task in tasks["tasks"]:
        if task.get("commit", corpus.commit) != corpus.commit:
            invalid.append({"id": task["id"], "reason": "commit_mismatch"}); continue
        if not task["relevant"] or len(set(task["relevant"])) != len(task["relevant"]):
            invalid.append({"id": task["id"], "reason": "label_duplicate" if task["relevant"] else "label_empty"}); continue
        missing = [label for label in task["relevant"] if label not in corpus.units]
        if missing:
            invalid.append({"id": task["id"], "reason": "label_missing", "labels": missing}); continue
        row = {"id": task["id"], "split": task["split"], "query": task["query"], "relevant": sorted(task["relevant"]),
               "methods": {}}
        for method in methods:
            got = corpus.retrieve(method, task["query"], p=p)
            row["methods"][method] = {"ids": [r["id"] for r in got], "linesUsed": sum(r["lines"] for r in got),
                                      **metrics([r["id"] for r in got], task["relevant"])}
            if retain_locators:
                row["methods"][method]["locators"] = [r["locator"] for r in got]
        rows.append(row)
    aggregates = {}
    for split in sorted({r["split"] for r in rows}):
        chosen = [r for r in rows if r["split"] == split]
        aggregates[split] = {m: {"tasks": len(chosen),
                                 "meanRecall": round(sum(r["methods"][m]["recall"] for r in chosen) / len(chosen), 6),
                                 "meanPrecision": round(sum(r["methods"][m]["precision"] for r in chosen) / len(chosen), 6)}
                             for m in methods}
    return seal({"schema": BENCHMARK_SCHEMA, "commit": corpus.commit, "indexDigest": corpus.index["digest"],
                 "graphDigest": corpus.graph["digest"], "parameters": p, "parametersDigest": parameters_digest(p),
                 "tasksDigest": hashlib.sha256(canonical_bytes(tasks)).hexdigest(), "budgetLines": p["budgetLines"],
                 "units": len(corpus.units), "invalidTasks": invalid, "aggregates": aggregates, "tasks": rows})


def context_costs(result: dict) -> dict:
    """What each method spent to find what it found, derived from a stored result without the repository.

    The unit is source lines, which is what the budget counts. Model tokens were not measured. `linesPerHit`
    divides every line served by the relevant units found, and is None when a method found none.
    """
    if recompute(result):
        raise ValueError("benchmark result is inconsistent")
    costs = {}
    for split in sorted({row["split"] for row in result["tasks"]}):
        chosen = [row["methods"] for row in result["tasks"] if row["split"] == split]
        costs[split] = {}
        for method in chosen[0]:
            lines, hits = (sum(row[method][key] for row in chosen) for key in ("linesUsed", "hits"))
            costs[split][method] = {"tasks": len(chosen), "tasksWithoutHit": sum(row[method]["hits"] == 0 for row in chosen),
                                    "meanLines": round(lines / len(chosen), 6), "hits": hits,
                                    "linesPerHit": round(lines / hits, 6) if hits else None}
    return costs


def recompute(result: dict) -> list[str]:
    """Check a stored benchmark result without the repository: every per-task metric and aggregate must follow
    from the recorded retrieved and relevant lists, and the budget must hold. Returns the problems found."""
    problems = []
    for row in result["tasks"]:
        for method, r in row["methods"].items():
            expected = metrics(r["ids"], row["relevant"])
            for key in ("hits", "retrieved", "relevant", "recall", "precision"):
                if r[key] != expected[key]:
                    problems.append(f"{row['id']}/{method}: {key} {r[key]} != {expected[key]}")
            if r["linesUsed"] > result["budgetLines"]:
                problems.append(f"{row['id']}/{method}: {r['linesUsed']} lines exceed budget {result['budgetLines']}")
    for split, by_method in result["aggregates"].items():
        chosen = [row for row in result["tasks"] if row["split"] == split]
        for method, agg in by_method.items():
            recall = round(sum(row["methods"][method]["recall"] for row in chosen) / len(chosen), 6)
            precision = round(sum(row["methods"][method]["precision"] for row in chosen) / len(chosen), 6)
            if agg["meanRecall"] != recall or agg["meanPrecision"] != precision or agg["tasks"] != len(chosen):
                problems.append(f"aggregate {split}/{method} does not follow from its tasks")
    body = {k: v for k, v in result.items() if k != "digest"}
    if hashlib.sha256(canonical_bytes(body)).hexdigest() != result["digest"]:
        problems.append("digest_does_not_match_content")
    return problems


def assemble_context(repo: str, results: list[dict], at_commit: str) -> dict:
    """Serve only locally verified spans ranked at the requested revision."""
    served, rejected = [], []
    paths = tuple(sorted({loc["path"] for row in results if isinstance(loc := row.get("locator"), dict)
                          and isinstance(loc.get("path"), str) and loc["path"]}))
    tree = GitTree(repo, at_commit, paths)
    for r in results:
        loc = r.get("locator")
        check = verify_at_tree(tree, loc)
        status = check["status"]
        if status == "ok":
            if loc.get("symbol") != r["id"]:
                status = "invalid_locator"
            elif loc["commit"] != at_commit:
                status = "stale_revision"
        if status != "ok":
            rejected.append({"id": r["id"], "status": status, "locator": loc})
            continue
        lines = tree.read(loc["path"]).decode("utf-8").lstrip("\ufeff").replace("\r\n", "\n").split("\n")
        served.append({"id": r["id"], "citation": f"{loc['path']}:{loc['startLine']}-{loc['endLine']}@{at_commit}",
                       "blob": loc["blob"], "text": "\n".join(lines[loc["startLine"] - 1:loc["endLine"]])})
    return {"commit": at_commit, "served": served, "rejected": rejected}


def main(argv=None) -> int:
    import argparse
    import os
    parser = argparse.ArgumentParser(prog="repo-retrieval")
    parser.add_argument("--repo", default=".")
    parser.add_argument("--tasks", required=True)
    parser.add_argument("--include", action="append")
    parser.add_argument("--split", action="append", help="run only these splits (default: all)")
    parser.add_argument("--out", required=True)
    args = parser.parse_args(argv)
    with open(args.tasks) as handle:
        tasks = json.load(handle)
    if args.split:
        tasks = {**tasks, "tasks": [t for t in tasks["tasks"] if t["split"] in args.split]}
    corpus = Corpus(args.repo, tasks["commit"], tuple(args.include or tasks.get("include") or ("",)))
    result = evaluate(corpus, tasks)
    tmp = f"{args.out}.tmp-{os.getpid()}"
    with open(tmp, "wb") as handle:
        handle.write(canonical_bytes(result))
    os.replace(tmp, args.out)
    print(json.dumps({"digest": result["digest"], "invalid": len(result["invalidTasks"]), "aggregates": result["aggregates"]},
                     sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
