#!/usr/bin/env python3
"""Regenerate the category data behind docs/architecture/acceptance-ledger-*.md (Refs #57, #1250).

Read-only: it calls `gh api` (GET only) and `git log`. It writes a TSV to stdout with one row per
number referenced in the bodies of #57 and #1250:
number, kind, state, category, open PRs naming it, count of main commits referencing it, labels, title.

Usage, from the repository root:
    python3 platform/scripts/acceptance-ledger.py <main-commit> > ledger.tsv
"""
import collections
import json
import re
import subprocess
import sys

REPO = "repos/GenerativeFinance/gefi"
DECISIONS = {1254, 1255, 1256, 1257, 1258}
UMBRELLAS = {57, 1250}


def gh(path):
    return json.loads(subprocess.check_output(["gh", "api", path]))


def main(commit):
    numbers = set()
    for tracker in sorted(UMBRELLAS):
        body = gh(f"{REPO}/issues/{tracker}")["body"] or ""
        numbers |= {int(n) for n in re.findall(r"(?<![\w/])#(\d{2,4})\b", body)}
        numbers |= {int(n) for n in re.findall(r"gefi/issues/(\d+)", body)}
    numbers |= UMBRELLAS

    log = subprocess.check_output(["git", "log", commit, "--format=%H%x1f%B%x1e"], text=True)
    commits = collections.defaultdict(set)
    for record in log.split("\x1e"):
        if "\x1f" in record:
            sha, message = record.split("\x1f", 1)
            for n in set(re.findall(r"#(\d+)\b", message)):
                commits[int(n)].add(sha)

    open_prs = collections.defaultdict(list)
    page = 1
    while True:
        batch = gh(f"{REPO}/pulls?state=open&per_page=100&page={page}")
        for pr in batch:
            for n in set(re.findall(r"#(\d+)", (pr["title"] or "") + " " + (pr["body"] or ""))):
                if int(n) != pr["number"]:
                    open_prs[int(n)].append(pr["number"])
        if len(batch) < 100:
            break
        page += 1

    for n in sorted(numbers):
        item = gh(f"{REPO}/issues/{n}")
        labels = [label["name"] for label in item["labels"]]
        kind = "PR" if item.get("pull_request") else "issue"
        if kind == "PR":
            category = "PR " + item["state"]
        elif item["state"] == "closed":
            category = "closed: " + (item.get("state_reason") or "completed")
        elif n in DECISIONS:
            category = "owner decision: open"
        elif n in UMBRELLAS:
            category = "umbrella tracker: open"
        elif "state:blocked" in labels:
            category = "open: blocked"
        elif open_prs.get(n):
            category = "open: PR in review"
        elif commits.get(n):
            category = "open: code merged (Refs), acceptance not verified"
        else:
            category = "open: not started"
        print("\t".join([
            str(n), kind, item["state"], category, " ".join(f"#{p}" for p in open_prs.get(n, [])),
            str(len(commits.get(n, ()))), ",".join(l for l in labels if l.startswith(("priority", "state"))),
            item["title"][:90],
        ]))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "origin/main")
