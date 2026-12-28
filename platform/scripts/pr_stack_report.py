#!/usr/bin/env python3
"""Which exact commits does each open pull request contain, build on and test? (#2304)

Read only. It reads GitHub with GET requests and commit ancestry from the local clone. `git fetch` adds objects to the
clone and moves no branch. Nothing is pushed, rerun, labelled or merged, and the report never says that a pull request may merge.

    python3 scripts/pr_stack_report.py --github OWNER/REPO [--pr N ...] [--save snapshot.json] [--json out.json] [--markdown out.md]
    python3 scripts/pr_stack_report.py --snapshot snapshot.json [--previous report.json]

Two rules hold everywhere:

- An answer about ancestry comes from commit parents only. Same titles, mentions, equal patches and equal trees are listed as
  hints and never change an answer.
- What could not be read is `unknown`, never `no`: a missing page, a refused request, a commit whose parents are not in the
  clone, or a branch that moved while the report was being made.

See docs/operations/pr-stack-report.md. Stdlib only.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import urllib.parse

SNAPSHOT, REPORT = "gefi.pr-stack-snapshot.v1", "gefi.pr-stack-report.v1"
REQUIRED = "Platform / Required"
APP = "github-actions"
SCANNER = "github-advanced-security"
LANGUAGES = ("actions", "javascript-typescript", "python", "ruby", "rust", "swift")  # As in codeql.yml; a test compares them.
YES, NO, UNKNOWN = "yes", "no", "unknown"
MIGRATION = re.compile(r"packages/db/drizzle/(\d{4})_[^/]+\.sql$")
HOLD_LABELS = ("state:blocked", "state:needs-decision", "security")
STATEMENT = "This report describes commits and checks. It is not a review, an approval or a decision to merge."


# --- Ancestry -------------------------------------------------------------------------------------------------------------

class Graph:
    """Commit parents. A commit that is not a key was not available, so nothing is known about what lies behind it."""

    def __init__(self, commits: dict[str, list[str]], main: str | None):
        self.commits, self._reach = commits, {}
        self.main, self.main_complete = self._walk(main, frozenset()) if main else (frozenset(), False)

    def _walk(self, start, stop):
        seen, todo, complete = set(), [start], True
        while todo:
            sha = todo.pop()
            if sha in seen or sha in stop:
                continue
            seen.add(sha)
            if sha in self.commits:
                todo.extend(self.commits[sha])
            else:
                complete = False
        return frozenset(seen), complete

    def unmerged(self, sha):
        """Commits behind `sha` that are not on main, and whether that list is complete."""
        if sha not in self._reach:
            self._reach[sha] = self._walk(sha, self.main)
        return self._reach[sha]

    def on_main(self, sha):
        return YES if sha in self.main else NO if self.main_complete else UNKNOWN

    def contains(self, container, sha):
        seen, complete = self.unmerged(container)
        if sha in seen:
            return YES
        if sha in self.main:
            # On main, but not necessarily behind this branch, which can have left main earlier.
            seen, complete = self._walk(container, frozenset())
            return YES if sha in seen else NO if complete else UNKNOWN
        return NO if complete and self.main_complete else UNKNOWN

    def chain(self, sha, base):
        """The branch's own line: first parents down to its base commit or main. Merged-in branches are second parents, so
        they are not on it, and neither are the commits of the branch it is stacked on."""
        line, below = [], self.unmerged(base)[0] | self.main
        while sha and sha not in below and sha not in line:
            line.append(sha)
            parents = self.commits.get(sha)
            sha = parents[0] if parents else None
        return line


# --- Analysis (pure: the same snapshot gives the same report, whatever the order of its records) ---------------------------

def analyse(snapshot: dict) -> dict:
    repository, main = snapshot["repository"], snapshot["main"]
    prs = {p["number"]: p for p in sorted(snapshot["prs"], key=lambda p: p["number"])}
    graph = Graph(snapshot["commits"], main["start"])
    end = graph if main["end"] == main["start"] else Graph(snapshot["commits"], main["end"]) if main["end"] else None
    gaps = sorted(({"scope": g["scope"], "reason": g["reason"]} for g in snapshot.get("gaps", [])), key=lambda g: (g["scope"], g["reason"]))
    if main["end"] != main["start"]:
        gaps.append({"scope": "main", "reason": "main moved while the report was made" if main["end"] else "main was not read a second time"})

    def moved(number):
        return prs[number].get("moved", False)

    def on_main(sha):
        first, second = graph.on_main(sha), end.on_main(sha) if end else UNKNOWN
        return first if first == second else UNKNOWN

    heads = {n: p["head"]["sha"] for n, p in prs.items()}
    merged = {n: on_main(heads[n]) for n in prs}
    open_ = [n for n, p in prs.items() if p["state"] == "open"]
    # Only a branch of this repository can be the base of a pull request here. A fork may use the same name.
    by_ref: dict[str, list[int]] = {}
    for n in open_:
        if prs[n]["head"]["repo"] == repository:
            by_ref.setdefault(prs[n]["head"]["ref"], []).append(n)
    chains = {n: graph.chain(heads[n], prs[n]["base"]["sha"]) for n in prs}
    line_of: dict[str, set[int]] = {}
    for n in prs:
        for sha in chains[n]:
            line_of.setdefault(sha, set()).add(n)

    def missing(container, child):
        """How many commits of `child` the container lacks, or None when that cannot be counted."""
        have, complete = graph.unmerged(heads[container])
        want, whole = graph.unmerged(heads[child])
        return len(want - have) if complete and whole and graph.main_complete else None

    def relation(container, child):
        """How `container` holds `child`, from commits alone."""
        if moved(container) or moved(child):
            return {"kind": UNKNOWN, "reason": "a head moved while the report was made"}
        if heads[container] == heads[child]:
            return {"kind": "same_head"}
        if (found := graph.contains(heads[container], heads[child])) == YES:
            return {"kind": "included"}
        have, _ = graph.unmerged(heads[container])
        # An earlier commit on the child's own line. If that commit is also on another branch's line, it may have come from there.
        for sha in chains[child]:
            if sha in have:
                if graph.contains(heads[child], heads[container]) == YES:
                    break  # the child was built on the container, not the other way round
                if others := sorted(line_of[sha] - {child}):
                    return {"kind": "shared_history", "commit": sha, "also_on": others}
                return {"kind": "behind", "included_commit": sha, "missing_commits": missing(container, child)}
        return {"kind": "none"} if found == NO else {"kind": UNKNOWN, "reason": "history is incomplete"}

    rows = {}
    for n, pr in prs.items():
        base = _base(n, pr, prs, heads, by_ref, graph, chains, snapshot, moved, missing, merged)
        includes, behind, shared, unknown = [], [], [], []
        for child in prs:
            if child == n or merged[child] == YES or merged[n] == YES or prs[child]["state"] != "open":
                continue
            found = relation(n, child)
            entry = {"pr": child, "head": heads[child], **{k: v for k, v in found.items() if k != "kind"}}
            if found["kind"] in ("included", "same_head"):
                includes.append({**entry, "same_head": found["kind"] == "same_head"})
            elif found["kind"] == "behind" and child not in base["prs"]:
                behind.append(entry)
            elif found["kind"] == "shared_history":
                shared.append(entry)
            elif found["kind"] == UNKNOWN:
                unknown.append(entry)
        checks = _checks(pr, snapshot.get("required", REQUIRED))
        rows[n] = {
            "pr": n, "title": pr["title"], "state": "merged" if pr.get("merged") else pr["state"], "draft": pr["draft"],
            "head": {**pr["head"], "moved": moved(n)}, "base": base, "on_main": merged[n],
            "contains_current_main": graph.contains(heads[n], main["start"]) if main["end"] == main["start"] and not moved(n) else UNKNOWN,
            "merge_state": pr.get("mergeable_state") or UNKNOWN,
            "synthetic_merge": {"current_commit": pr.get("merge_commit_sha") if not pr.get("merged") else None,
                                "commit_when_tested": UNKNOWN if checks["required"]["state"] not in ("absent", UNKNOWN) else None},
            "merge_commit": pr.get("merge_commit_sha") if pr.get("merged") else None,
            "includes": includes, "behind_child": behind, "shared_history": shared, "relation_unknown": unknown,
            "checks": checks, "reviews": _reviews(pr), "holds": _holds(n, pr, snapshot),
            "migrations": sorted(f for f in pr["files"] if MIGRATION.search(f)) if pr.get("files") is not None else None,
        }
    cycles = _cycles({n: rows[n]["base"]["prs"] for n in open_})
    order, unordered = _order(open_, rows, cycles)
    for n, row in rows.items():
        row["unresolved"] = _unresolved(n, rows, cycles) if n in open_ and merged[n] != YES else []
        row["evidence_key"] = _evidence_key(n, rows)
    return {
        "schema": REPORT, "statement": STATEMENT, "repository": repository, "captured_at": snapshot["captured_at"], "main": dict(main),
        "gaps": gaps, "order": order, "unordered": unordered, "cycles": cycles,
        "path_overlaps": _overlaps(open_, prs, rows, merged), "conflicts": sorted(snapshot.get("conflicts", []), key=lambda c: (c["a"], str(c["b"]))),
        "hints": _hints(open_, prs, rows, merged), "prs": [rows[n] for n in prs],
    }


def _base(n, pr, prs, heads, by_ref, graph, chains, snapshot, moved, missing, merged):
    ref, sha = pr["base"]["ref"], pr["base"]["sha"]
    out = {"ref": ref, "sha": sha, "prs": [], "missing_commits": None}
    if ref == snapshot["default_branch"]:
        return {**out, "kind": "default_branch"}
    parents = [p for p in by_ref.get(ref, []) if p != n]
    if parents:
        out["prs"] = parents
        parent = parents[0]
        if moved(n) or moved(parent):
            return {**out, "kind": UNKNOWN}
        found = graph.contains(heads[n], heads[parent])
        if found == YES:
            return {**out, "kind": "based_on", "missing_commits": 0}
        if found == UNKNOWN:
            return {**out, "kind": UNKNOWN}
        have, _ = graph.unmerged(heads[n])
        older = any(c in have for c in chains[parent])
        return {**out, "kind": "behind_base" if older else "diverged_from_base", "missing_commits": missing(n, parent)}
    branch = snapshot.get("branches", {}).get(ref, UNKNOWN)
    kind = UNKNOWN if branch == UNKNOWN else "base_branch_missing" if branch is None else "missing_base_pr"
    # The base commit itself can still be found, for example after its branch was renamed.
    found_in = [p for p in prs if p != n and prs[p]["state"] == "open" and not moved(p) and graph.on_main(sha) == NO and graph.contains(heads[p], sha) == YES
                and graph.contains(heads[p], heads[n]) != YES]
    return {**out, "kind": kind, "base_commit_on_main": graph.on_main(sha), "base_commit_found_in": found_in}


def _checks(pr, required):
    head, checks = pr["head"]["sha"], pr.get("checks")
    if checks is None:
        return {"required": {"name": required, "state": UNKNOWN}, "counts": None, "not_passed": [], "ignored_sources": [], "scan": {"complete": UNKNOWN, "languages": {}, "findings": UNKNOWN}}
    latest, ignored = {}, set()
    for c in checks:
        if c["name"] == required and c["app"] != APP:
            ignored.add(c["app"])
            continue
        key = (c["app"], c.get("workflow") or "", c["name"])
        if key not in latest or _age(c) > _age(latest[key]):
            latest[key] = c
    states = {key: _state(c, head) for key, c in latest.items()}
    counts = {}
    for state in states.values():
        counts[state] = counts.get(state, 0) + 1
    mine = [(key, c) for key, c in latest.items() if key[2] == required]
    if mine:
        key, c = max(mine, key=lambda item: _age(item[1]))
        found = {"name": required, "state": states[key], **{k: c.get(k) for k in ("run_id", "attempt", "job_id", "head_sha", "url")}}
    else:
        found = {"name": required, "state": "absent"}
    skip = ("success", "skipped", "neutral")
    return {"required": found, "counts": dict(sorted(counts.items())), "ignored_sources": sorted(ignored), "scan": _scan(states),
            "not_passed": sorted(({"name": key[2], "state": s, **({"why": latest[key].get("why") or UNKNOWN} if s == "cancelled" else {}), "url": latest[key].get("url")} for key, s in states.items() if s not in skip), key=lambda x: (x["name"], x["state"], x["url"] or ""))}


def _scan(states):
    """Whether every language was analysed. A scan that did not run says nothing about the code, whatever the others say."""
    ran = {key[2][9:-1]: s for key, s in states.items() if key[0] == APP and re.fullmatch(r"Analyze \(.+\)", key[2])}
    languages = {name: ran.get(name, "absent") for name in sorted({*LANGUAGES, *ran})}
    return {"complete": YES if all(s == "success" for s in languages.values()) else NO, "languages": languages,
            "findings": next((s for key, s in states.items() if key[0] == SCANNER and key[2] == "CodeQL"), "absent")}


def why_cancelled(messages: list[str] | None) -> str:
    """The reason that GitHub gives on a cancelled job. A reason that it does not give stays unknown."""
    text = " ".join(messages or [])
    if "was not acquired by Runner" in text:
        return "no runner took the job"
    if "higher priority waiting request" in text:
        return "replaced by a newer run"
    return UNKNOWN


def _age(check):
    return (check.get("started_at") or "9999", check.get("run_id") or 0, check.get("attempt") or 0, check.get("job_id") or 0)


def _state(check, head):
    if check["head_sha"] != head:
        return "stale"
    if check["status"] != "completed":
        return "pending"
    return {"failure": "failed", "startup_failure": "failed", None: UNKNOWN}.get(check["conclusion"], check["conclusion"])


def _reviews(pr):
    if pr.get("reviews") is None:
        return None
    latest = {}
    for r in sorted(pr["reviews"], key=lambda r: (r["submitted_at"] or "", r["user"] or "", r["state"])):
        if r["state"] in ("APPROVED", "CHANGES_REQUESTED", "DISMISSED"):
            latest[r["user"]] = r
    return [{"user": u, "state": r["state"], "commit": r["commit_id"], "on_current_head": r["commit_id"] == pr["head"]["sha"]} for u, r in sorted(latest.items(), key=lambda i: i[0] or "")]


def _holds(n, pr, snapshot):
    holds = [{"kind": "label", "reason": label, "source": None} for label in pr.get("labels", []) if label in HOLD_LABELS]
    holds += [{"kind": h["kind"], "reason": h["reason"], "source": h.get("source")} for h in snapshot.get("holds", []) if h["pr"] == n]
    return sorted(holds, key=lambda h: (h["kind"], h["reason"]))


def _cycles(edges):
    """Groups of pull requests whose base branches lead back to themselves."""
    def reach(start):
        seen, todo = set(), list(edges.get(start, []))
        while todo:
            x = todo.pop()
            if x not in seen:
                seen.add(x)
                todo.extend(edges.get(x, []))
        return seen
    to = {n: reach(n) for n in edges}
    groups = {tuple(sorted(m for m in edges if m in to[n] and n in to[m])) for n in edges if n in to[n]}
    return [list(g) for g in sorted(groups)]


def _needs(n, rows):
    """What has to land before, or together with, this pull request: its base, and every pull request whose commits it carries."""
    return set(rows[n]["base"]["prs"]) | {c["pr"] for c in rows[n]["includes"] if not c["same_head"]}


def _order(open_, rows, cycles):
    left = [n for n in open_ if rows[n]["on_main"] != YES]
    stuck, order, placed = {n for c in cycles for n in c}, [], set()
    todo = sorted(set(left) - stuck)
    while True:
        ready = [n for n in todo if (_needs(n, rows) & set(left)) <= placed]
        if not ready:
            break
        order.append(ready[0])
        placed.add(ready[0])
        todo.remove(ready[0])
    return order, sorted(set(left) - placed)


def _count(commits):
    return "an unknown number of commits" if commits is None else f"{commits} commit{'' if commits == 1 else 's'}"


def _unresolved(n, rows, cycles):
    row, out = rows[n], []
    base = row["base"]
    names = " ".join(f"#{p}" for p in base["prs"])
    lacks = _count
    if base["kind"] == "based_on":
        out.append(f"base {names} is open")
    elif base["kind"] in ("behind_base", "diverged_from_base"):
        out.append(f"base {names} is open and has {lacks(base['missing_commits'])} that this head lacks")
    elif base["kind"] == "missing_base_pr":
        out.append(f"base branch `{base['ref']}` has no open pull request")
    elif base["kind"] == "base_branch_missing":
        found = " ".join(f"#{p}" for p in base["base_commit_found_in"])
        out.append(f"base branch `{base['ref']}` does not exist" + (f"; its commit is in {found}" if found else ""))
    elif base["kind"] == UNKNOWN:
        out.append(f"the relation to base `{base['ref']}` is unknown")
    if any(n in c for c in cycles):
        out.append("its base branches form a cycle")
    if row["head"]["moved"]:
        out.append("its head moved while the report was made")
    if row["draft"]:
        out.append("it is a draft")
    out += [f"hold ({h['kind']}): {h['reason']}" for h in row["holds"]]
    out += [f"changes requested by {r['user']}" for r in row["reviews"] or [] if r["state"] == "CHANGES_REQUESTED"]
    for c in row["behind_child"]:
        out.append(f"holds an older commit of #{c['pr']} and lacks {lacks(c['missing_commits'])} of it")
    if drafts := [f"#{c['pr']}" for c in row["includes"] if rows[c["pr"]]["draft"]]:
        out.append(f"carries {len(drafts)} draft{'' if len(drafts) == 1 else 's'}: {' '.join(drafts)}")
    for c in row["includes"]:
        child = rows[c["pr"]]
        out += [f"carries #{c['pr']}, held ({h['kind']}): {h['reason']}" for h in child["holds"]]
        out += [f"carries #{c['pr']}, changes requested by {r['user']}" for r in child["reviews"] or [] if r["state"] == "CHANGES_REQUESTED"]
    if row["relation_unknown"]:
        out.append(f"its relation to {len(row['relation_unknown'])} pull requests is unknown")
    if (state := row["checks"]["required"]["state"]) != "success":
        out.append(f"required check on this head: {state}")
    return out


def _evidence_key(n, rows):
    """Changes when this head, its base chain or a pull request it holds changes. Nothing else touches it."""
    def base_chain(x, seen):
        for p in rows[x]["base"]["prs"]:
            if p not in seen:
                seen.add(p)
                base_chain(p, seen)
        return seen
    row, chain = rows[n], base_chain(n, set())
    parts = {"head": row["head"]["sha"], "base": [row["base"]["ref"], row["base"]["kind"]], "chain": sorted((p, rows[p]["head"]["sha"]) for p in chain),
             "holds": sorted((c["pr"], c["head"], kind) for kind in ("includes", "behind_child") for c in row[kind])}
    return hashlib.sha256(json.dumps(parts, sort_keys=True).encode()).hexdigest()


def _overlaps(open_, prs, rows, merged):
    """Files that two pull requests change without one holding the other, and migration numbers used twice."""
    left = [n for n in open_ if merged[n] != YES and prs[n].get("files") is not None]
    held = {n: {c["pr"] for k in ("includes", "behind_child") for c in rows[n][k]} | set(rows[n]["base"]["prs"]) for n in left}
    out = []
    for i, a in enumerate(left):
        for b in left[i + 1:]:
            if b in held[a] or a in held[b]:
                continue
            both = sorted(set(prs[a]["files"]) & set(prs[b]["files"]))
            mine = {m.group(1): f for f in prs[a]["files"] if (m := MIGRATION.search(f))}
            clash = sorted({m.group(1) for f in prs[b]["files"] if (m := MIGRATION.search(f)) and mine.get(m.group(1), f) != f})
            if both or clash:
                out.append({"a": a, "b": b, "files": both, "migration_numbers": clash})
    return out


def _hints(open_, prs, rows, merged):
    left, out = [n for n in open_ if merged[n] != YES], []
    related = {n: {c["pr"] for k in ("includes", "behind_child", "shared_history") for c in rows[n][k]} | set(rows[n]["base"]["prs"]) for n in left}
    for i, a in enumerate(left):
        for b in left[i + 1:]:
            pa, pb = prs[a], prs[b]
            if pa["title"].strip().lower() == pb["title"].strip().lower():
                out.append({"kind": "same_title", "a": a, "b": b})
            if pa["head"]["sha"] != pb["head"]["sha"]:
                for key, kind in (("patch_id", "equal_patch"), ("tree", "equal_tree")):
                    if pa.get(key) and pa.get(key) == pb.get(key):
                        out.append({"kind": kind, "a": a, "b": b})
            if pa["base"]["ref"] == pb["base"]["ref"] and rows[a]["base"]["kind"] != "default_branch":
                out.append({"kind": "same_base_name", "a": a, "b": b})
        for b in sorted(set(prs[a].get("mentions", [])) & set(left)):
            if b != a and b not in related[a] and a not in related[b]:
                out.append({"kind": "mentioned_only", "a": a, "b": b})
    return sorted(out, key=lambda h: (h["kind"], h["a"], h["b"]))


def invalidated(previous: dict, current: dict) -> list[dict]:
    """Pull requests whose earlier evidence no longer describes the same commits."""
    before = {r["pr"]: r for r in previous["prs"]}
    out = []
    for row in current["prs"]:
        old = before.get(row["pr"])
        if old and old["evidence_key"] != row["evidence_key"]:
            own = old["head"]["sha"] != row["head"]["sha"]
            out.append({"pr": row["pr"], "reason": "its own head changed" if own else "a pull request it builds on or holds changed",
                        "was": old["head"]["sha"], "now": row["head"]["sha"]})
    return out


# --- Markdown -------------------------------------------------------------------------------------------------------------

def markdown(report: dict, only: list[int] | None = None) -> str:
    rows = {r["pr"]: r for r in report["prs"]}
    show = lambda n: not only or n in only
    cell = lambda text: str(text).replace("|", "\\|").replace("\n", " ")
    main = report["main"]
    lines = ["# Pull request stacks and the commits they tested", "", report["statement"], "",
             f"`{report['repository']}`, read {report['captured_at']}. `main` was `{main['start']}`" + (" at both ends." if main["start"] == main["end"] else f" at the start and `{main['end']}` at the end."), "",
             "A pull request check runs on a temporary merge of the head into the base of that moment. GitHub does not record that merge commit with the check, so the head is exact and the merge commit is unknown.", ""]
    if report.get("invalidated") is not None:
        lines += ["## Evidence that no longer applies", ""] + ([f"- #{i['pr']}: {i['reason']}" for i in report["invalidated"]] or ["None."]) + [""]
    lines += ["## Order", "", "A pull request comes after its base and after every pull request whose commits it carries.", "",
              "| # | Pull request | Head | Base | Holds | Required check on this head | Unresolved |", "|---|---|---|---|---|---|---|"]
    for i, n in enumerate(report["order"], 1):
        if not show(n):
            continue
        r = rows[n]
        c = r["checks"]["required"]
        check = f"[{c['state']}]({c['url']})" if c.get("url") else c["state"]
        if c.get("attempt"):
            check += f", attempt {c['attempt']}"
        lines.append(f"| {i} | #{n} {cell(r['title'])} | `{r['head']['sha'][:12]}` | {cell(r['base']['ref'])}: {r['base']['kind']} | "
                     f"{len(r['includes'])} in full, {len(r['behind_child'])} behind | {check} | {cell('; '.join(r['unresolved'])) or 'none found'} |")
    stuck = [n for n in report["unordered"] if show(n)]
    if stuck:
        lines += ["", "**Not ordered**, because of a cycle or a pull request behind one: " + " ".join(f"#{n}" for n in stuck) + "."]
    done = [r for r in report["prs"] if r["on_main"] == YES and show(r["pr"])]
    if done:
        lines += ["", "## Already on main", ""] + [f"- #{r['pr']} `{r['head']['sha'][:12]}`, {r['state']}" + (f", merge commit `{r['merge_commit'][:12]}`" if r["merge_commit"] else "") for r in done]
    open_rows = [r for r in report["prs"] if show(r["pr"]) and r["state"] == "open"]
    if failing := [r for r in open_rows if r["checks"]["not_passed"]]:
        lines += ["", "## Checks on these heads that did not pass", "", "A cancelled check is not a pass, whatever the reason.", ""]
        lines += [f"- #{r['pr']}: " + "; ".join(f"[{cell(c['name'])}]({c['url']}) {c['state']}" + (f" ({c['why']})" if c.get("why") else "") for c in r["checks"]["not_passed"]) for r in failing]
    if scanned := [r for r in open_rows if r["checks"]["scan"]["complete"] != UNKNOWN]:
        names = sorted({n for r in scanned for n in r["checks"]["scan"]["languages"]})
        lines += ["", "## Code scan by language", "", "Complete means that every language was analysed on this head. Findings is the scanner's own result, and covers only what was analysed.", "",
                  "| Pull request | Head | Complete | " + " | ".join(names) + " | Findings check |", "|---" * (len(names) + 4) + "|"]
        lines += [f"| #{r['pr']} | `{r['head']['sha'][:12]}` | {r['checks']['scan']['complete']} | " + " | ".join(r["checks"]["scan"]["languages"].get(n, "absent") for n in names) + f" | {r['checks']['scan']['findings']} |" for r in scanned]
    if behind := [(r, c) for r in open_rows for c in r["behind_child"]]:
        lines += ["", "## Holds an older commit", "", "A check on the holder did not test the missing commits.", "",
                  "| Holder | Holder head | Child | Commit held | Child head | Missing |", "|---|---|---|---|---|---|"]
        lines += [f"| #{r['pr']} | `{r['head']['sha'][:12]}` | #{c['pr']} | `{c['included_commit'][:12]}` | `{c['head'][:12]}` | {_count(c['missing_commits'])} |" for r, c in behind]
    if common := [r for r in open_rows if r["shared_history"]]:
        lines += ["", "## Common commits whose owner is unclear", "", "The holder has a commit that is on the line of more than one pull request. Commits alone do not show whose it is.", ""]
        for r in common:
            groups = {}
            for c in r["shared_history"]:
                groups.setdefault(c["commit"], []).append(f"#{c['pr']}")
            lines += [f"- #{r['pr']} has `{sha[:12]}`, as do " + " ".join(names) for sha, names in sorted(groups.items())]
    if holders := [r for r in open_rows if r["includes"]]:
        lines += ["", "## Holds in full, at these exact commits", ""]
        lines += [f"- #{r['pr']} `{r['head']['sha'][:12]}`: " + ", ".join(f"#{c['pr']} `{c['head'][:12]}`" + (" (same head)" if c["same_head"] else "") for c in r["includes"]) for r in holders]
    clashes = [c for c in report["conflicts"] if show(c["a"]) or show(c["b"])]
    if clashes:
        lines += ["", "## Files that conflict in a trial merge", ""] + [f"- #{c['a']} with {c['b'] if c['b'] == 'main' else '#%s' % c['b']}: " + ", ".join(f"`{p}`" for p in c["paths"]) for c in clashes]
    numbers = [o for o in report["path_overlaps"] if o["migration_numbers"] and (show(o["a"]) or show(o["b"]))]
    if numbers:
        lines += ["", "## Migration numbers used twice", ""] + [f"- #{o['a']} and #{o['b']}: {', '.join(o['migration_numbers'])}" for o in numbers]
    hints = [h for h in report["hints"] if show(h["a"]) or show(h["b"])]
    if hints:
        lines += ["", "## Hints only", "", "These do not show that one pull request holds another.", ""]
        for kind in sorted({h["kind"] for h in hints}):
            pairs = [f"#{h['a']} and #{h['b']}" for h in hints if h["kind"] == kind]
            lines.append(f"- {kind.replace('_', ' ')}: " + "; ".join(pairs[:20]) + (f"; and {len(pairs) - 20} more in the JSON report" if len(pairs) > 20 else ""))
    lines += ["", "## Not known", ""] + ([f"- {cell(g['scope'])}: {cell(g['reason'])}" for g in report["gaps"]] or ["Every request and commit that this report needs was read."])
    return "\n".join(lines) + "\n"


# --- GitHub reader ---------------------------------------------------------------------------------------------------------

def gh_get(path: str) -> tuple[int, dict, object]:
    """One GET request through the GitHub CLI: status, headers, body."""
    done = subprocess.run(["gh", "api", "--method", "GET", "-i", path], capture_output=True, text=True, timeout=120)
    head, _, body = done.stdout.replace("\r\n", "\n").partition("\n\n")
    first, *rest = head.split("\n")
    status = int(first.split()[1]) if first.startswith("HTTP/") else 0
    headers = {k.lower(): v.strip() for k, _, v in (line.partition(":") for line in rest)}
    try:
        return status, headers, json.loads(body)
    except ValueError:
        return status, headers, None


class Reader:
    """Reads every page or records that it could not. A list with a missing page is returned as None, never as a shorter list."""

    def __init__(self, repository: str, get=gh_get):
        self.root, self.repository, self.get, self.gaps = f"repos/{repository}", repository, get, []

    def one(self, path, scope, absent=False):
        for _ in range(3):
            status, _, body = self.get(f"{self.root}/{path}")
            if status == 200 and body is not None:
                return body
            if status == 404 and absent:
                return None
            if status and status < 500 and status != 429:
                break
        self.gaps.append({"scope": scope, "reason": f"GitHub answered {status or 'nothing'}"})
        return UNKNOWN

    def pages(self, path, scope, key=None):
        items, page, total = [], 1, None
        while True:
            joined = f"{self.root}/{path}{'&' if '?' in path else '?'}per_page=100&page={page}"
            for _ in range(3):
                status, headers, body = self.get(joined)
                if status == 200 and body is not None or status and status < 500 and status != 429:
                    break
            if status != 200 or body is None:
                self.gaps.append({"scope": scope, "reason": f"page {page} was not read: GitHub answered {status or 'nothing'}"})
                return None
            found = body[key] if key else body
            total = body.get("total_count") if key else None
            items += found
            if 'rel="next"' not in headers.get("link", ""):
                break
            page += 1
        if total is not None and total != len(items):
            self.gaps.append({"scope": scope, "reason": f"{len(items)} of {total} records were read"})
            return None
        return items


def _pull(p):
    return {"number": p["number"], "title": p["title"], "state": p["state"], "merged": bool(p.get("merged_at")), "draft": bool(p.get("draft")),
            "base": {"ref": p["base"]["ref"], "sha": p["base"]["sha"]},
            "head": {"repo": (p["head"].get("repo") or {}).get("full_name"), "ref": p["head"]["ref"], "sha": p["head"]["sha"]},
            "merge_commit_sha": p.get("merge_commit_sha"), "mergeable_state": p.get("mergeable_state"), "labels": sorted(l["name"] for l in p.get("labels", [])),
            "mentions": sorted({int(x) for x in re.findall(r"(?<![\w/])#(\d{1,6})\b", p.get("body") or "")} - {p["number"]})}


def read_checks(reader: Reader, number: int, head: str):
    runs = reader.pages(f"actions/runs?head_sha={head}", f"#{number} workflow runs", "workflow_runs")
    found = reader.pages(f"commits/{head}/check-runs?filter=all", f"#{number} checks", "check_runs")
    if runs is None or found is None:
        return None
    by_suite, attempts = {r["check_suite_id"]: r for r in runs}, {}
    for run in runs:
        if run["run_attempt"] > 1:
            jobs = reader.pages(f"actions/runs/{run['id']}/jobs?filter=all", f"#{number} attempts of run {run['id']}", "jobs")
            if jobs is None:
                return None
            attempts.update({j["id"]: j["run_attempt"] for j in jobs})
    checks = []
    for c in found:
        run = by_suite.get(c["check_suite"]["id"])
        job = c["id"] if c["app"]["slug"] == APP else None
        why = None
        if c["conclusion"] == "cancelled" and job:
            notes = reader.pages(f"check-runs/{job}/annotations", f"#{number} reason for the cancelled {c['name']}")
            why = why_cancelled(None if notes is None else [n["message"] or "" for n in notes])
        checks.append({"name": c["name"], "app": c["app"]["slug"], "workflow": run["name"] if run else None, "event": run["event"] if run else None, "status": c["status"],
                       "conclusion": c["conclusion"], "head_sha": c["head_sha"], "run_id": run["id"] if run else None, "job_id": job,
                       "attempt": (attempts.get(job) if run["run_attempt"] > 1 else 1) if run else None, "started_at": c["started_at"], "url": c["details_url"], **({"why": why} if why else {})})
    return checks


class Clone:
    def __init__(self, path):
        self.path = str(path)

    def git(self, *args, text=None, ok=(0,)):
        done = subprocess.run(["git", "-C", self.path, *args], input=text, capture_output=True, text=True, errors="replace")
        if done.returncode not in ok:
            raise RuntimeError(f"git {args[0]} failed: {done.stderr.strip()[:300]}")
        return done.stdout

    def missing(self, shas):
        out = self.git("cat-file", "--batch-check", text="".join(f"{s}\n" for s in shas))
        return [line.split()[0] for line in out.splitlines() if line.endswith(" missing")]

    def fetch(self, shas):
        """Objects only: no ref, no FETCH_HEAD, no tag."""
        need = self.missing(shas)
        for i in range(0, len(need), 50):
            part = need[i:i + 50]
            if subprocess.run(["git", "-C", self.path, "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "origin", *part], capture_output=True).returncode:
                for sha in part:  # one refused commit must not hide the others
                    subprocess.run(["git", "-C", self.path, "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "origin", sha], capture_output=True)
        return self.missing(shas)

    def commits(self, shas):
        out = self.git("rev-list", "--parents", "--stdin", text="".join(f"{s}\n" for s in shas))
        graph = {line.split()[0]: line.split()[1:] for line in out.splitlines()}
        shallow = Path(self.path, self.git("rev-parse", "--git-path", "shallow").strip())
        for sha in shallow.read_text().split() if shallow.exists() else []:
            graph.pop(sha, None)  # git shows such a commit without parents, but it has some
        return graph

    def describe(self, base, head):
        fork = self.git("merge-base", base, head, ok=(0, 1)).split()
        if not fork:
            return None, None, None
        files = self.git("diff", "--name-only", "--no-renames", "-z", fork[0], head).split("\0")
        patch = self.git("patch-id", "--stable", text=self.git("diff", "--no-ext-diff", fork[0], head)).split()
        return sorted(f for f in files if f), patch[0] if patch else None, self.git("rev-parse", f"{head}^{{tree}}").strip()

    def conflicts(self, a, b):
        out = self.git("merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", a, b, ok=(0, 1)).split("\0")
        return sorted({p for p in out[1:] if p})


def collect(repository: str, clone: Clone, only: list[int], get=gh_get, holds=(), now=None) -> dict:
    reader = Reader(repository, get)
    about = reader.one("branches/main", "main")
    start = about["commit"]["sha"] if about != UNKNOWN else None
    listed = reader.pages("pulls?state=open&sort=created&direction=asc", "open pull requests")
    prs = {p["number"]: _pull(p) for p in listed or []}
    for n in only:
        if n not in prs and (one := reader.one(f"pulls/{n}", f"#{n}")) != UNKNOWN:
            prs[n] = _pull(one)
    shas = sorted({s for p in prs.values() for s in (p["head"]["sha"], p["base"]["sha"])} | ({start} if start else set()))
    absent = set(clone.fetch(shas))
    reader.gaps += [{"scope": s, "reason": "this commit is not in the clone and could not be fetched"} for s in sorted(absent)]
    commits = clone.commits([s for s in shas if s not in absent])

    refs = {p["head"]["ref"] for p in prs.values() if p["state"] == "open" and p["head"]["repo"] == repository}
    branches = {}
    for ref in sorted({p["base"]["ref"] for p in prs.values()} - refs - {"main"}):
        found = reader.one(f"branches/{urllib.parse.quote(ref, safe='')}", f"branch {ref}", absent=True)
        branches[ref] = found if found in (None, UNKNOWN) else found["commit"]["sha"]
    snapshot = {"schema": SNAPSHOT, "repository": repository, "default_branch": "main", "required": REQUIRED, "holds": list(holds), "branches": branches,
                "captured_at": (now or datetime.now(timezone.utc)).strftime("%Y-%m-%dT%H:%M:%SZ"), "commits": commits, "main": {"start": start, "end": start}, "prs": list(prs.values())}
    # With --pr, only those pull requests and what they hold or build on are read in detail.
    wanted = set(prs)
    if only:
        rows, wanted, todo = {r["pr"]: r for r in analyse(snapshot)["prs"]}, set(), list(only)
        while todo:
            n = todo.pop()
            if n in rows and n not in wanted:
                wanted.add(n)
                todo += rows[n]["base"]["prs"] + [c["pr"] for k in ("includes", "behind_child") for c in rows[n][k]]

    def detail(n):
        p, sha = prs[n], prs[n]["head"]["sha"]
        one = reader.one(f"pulls/{n}", f"#{n}")
        if one != UNKNOWN:
            p["mergeable_state"], p["merge_commit_sha"] = one.get("mergeable_state"), one.get("merge_commit_sha")
        p["checks"] = read_checks(reader, n, sha)
        reviews = reader.pages(f"pulls/{n}/reviews", f"#{n} reviews")
        p["reviews"] = None if reviews is None else [{"user": (r.get("user") or {}).get("login"), "state": r["state"], "commit_id": r.get("commit_id"), "submitted_at": r.get("submitted_at")} for r in reviews]
        if sha not in absent and p["base"]["sha"] not in absent:
            p["files"], p["patch_id"], p["tree"] = clone.describe(p["base"]["sha"], sha)
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(detail, sorted(wanted)))
    if len(wanted) < len(prs):
        reader.gaps.append({"scope": f"{len(prs) - len(wanted)} other pull requests", "reason": "only their commits were read, not their checks, reviews or files"})

    pairs = [n for n in sorted(only or []) if prs.get(n, {}).get("state") == "open" and prs[n]["head"]["sha"] not in absent]
    snapshot["conflicts"] = []
    for i, a in enumerate(pairs):
        for b in [*pairs[i + 1:], *(["main"] if start and start not in absent else [])]:
            if paths := clone.conflicts(prs[a]["head"]["sha"], start if b == "main" else prs[b]["head"]["sha"]):
                snapshot["conflicts"].append({"a": a, "b": b, "paths": paths})

    # Read the heads again. Whatever moved in between is unknown, not old.
    again = reader.pages("pulls?state=open&sort=created&direction=asc", "open pull requests, second reading")
    if again is None or listed is None:
        for p in prs.values():
            p["moved"] = True
    else:
        now_ = {p["number"]: (p["head"]["sha"], p["base"]["ref"]) for p in again}
        for n in sorted(set(now_) - set(prs)):
            reader.gaps.append({"scope": f"#{n}", "reason": "it was opened while the report was made"})
        for n, p in prs.items():
            p["moved"] = p["state"] == "open" and now_.get(n) != (p["head"]["sha"], p["base"]["ref"])
    about = reader.one("branches/main", "main, second reading")
    snapshot["main"]["end"] = about["commit"]["sha"] if about != UNKNOWN else None
    if snapshot["main"]["end"] and snapshot["main"]["end"] not in commits and not clone.fetch([snapshot["main"]["end"]]):
        commits.update(clone.commits([snapshot["main"]["end"]]))
    snapshot["gaps"] = reader.gaps
    return snapshot


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--github", metavar="OWNER/REPO")
    source.add_argument("--snapshot", type=Path)
    parser.add_argument("--clone", type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument("--pr", type=int, action="append", default=[], help="show this pull request, and read only what it needs; repeat for more")
    parser.add_argument("--holds", type=Path, help='JSON list of {"pr", "kind": "owner" or "security", "reason", "source"}')
    parser.add_argument("--previous", type=Path, help="an earlier JSON report: list the evidence that no longer applies")
    parser.add_argument("--save", type=Path)
    parser.add_argument("--json", type=Path)
    parser.add_argument("--markdown", type=Path)
    args = parser.parse_args(argv)
    if args.snapshot:
        snapshot = json.loads(args.snapshot.read_text())
        if snapshot.get("schema") != SNAPSHOT:
            parser.error(f"{args.snapshot} is not a {SNAPSHOT} file")
    else:
        snapshot = collect(args.github, Clone(args.clone), args.pr, holds=json.loads(args.holds.read_text()) if args.holds else ())
    if args.save:
        args.save.write_text(json.dumps(snapshot, indent=1, sort_keys=True) + "\n")
    report = analyse(snapshot)
    if args.previous:
        report["invalidated"] = invalidated(json.loads(args.previous.read_text()), report)
    if args.json:
        args.json.write_text(json.dumps(report, indent=1, sort_keys=True) + "\n")
    text = markdown(report, args.pr)
    if args.markdown:
        args.markdown.write_text(text)
    else:
        sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
