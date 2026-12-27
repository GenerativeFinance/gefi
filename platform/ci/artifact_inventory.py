"""Actions artifact byte inventory by class, for the retention decision (#970 scope 6).

GET only: it reads `/actions/artifacts` and never changes retention, deletes or downloads an artifact. The API lists
artifacts newest first, 100 per page. A bounded sample reads `--pages` pages spread evenly over the whole list
(systematic page sampling, always including the first and last page), so the sample spans every date still
listed instead of only the newest hours.

Each artifact is put in a class by normalising its name (`<sha>` for a 40-hex commit, `<n>` for a run, attempt or
PR number). Classes are grouped as:

- `ci`: per-run CI evidence and diagnostics; the population the retention proposal is about;
- `release`: exact-artifact release evidence (#93: `cloudflare-bundles-attempt-<n>` from #1054, `release-assessment`,
  `release-recovery-drill`), reported separately because its retention is the owner's release decision;
- `native`: the four native workflows and the genuine native proof, out of #970's scope.

The report gives, per class, sampled count, bytes, mean and largest artifact, distinct runs, main versus other
branches, observed retention days and creation dates, plus an estimate scaled by `total_count / sampled`. It also
states the coverage: pages read, records sampled out of `total_count`, and the date window.

`--save FILE` keeps the fetched pages; `--from FILE` recomputes with no network, so a posted table can be reproduced
exactly. Stdlib only.
"""
import argparse
from collections import defaultdict
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import re
import sys
import urllib.request

API = "https://api.github.com"
PER_PAGE = 100
# (pattern, group). Release evidence: #1054's Worker bundles, #1070's candidate decisions, #93's future deploy record,
# and platform-ci's release gate and recovery drill. Native: the four native workflows and platform-ci's genuine native proof.
_RULES = (
    (re.compile(r"^cloudflare-(bundles|candidate|release)-"), "release"),
    (re.compile(r"^release-(assessment|recovery-drill)$"), "release"),
    (re.compile(r"^(native-proof|admitted-native|durable-native|current-owner-(?:admitted|durable)|bounded-checks|native-resource|service-distribution)-"), "native"),
)


def normalise(name):
    name = re.sub(r"[0-9a-f]{40}", "<sha>", name)
    return re.sub(r"(?<![0-9a-z])\d+(?![0-9a-z])", "<n>", name)


def classify(name):
    """(class, group) for an artifact name."""
    for pattern, group in _RULES:
        if pattern.search(name):
            return normalise(name), group
    return normalise(name), "ci"


def parse(stamp):
    return datetime.fromisoformat(stamp.replace("Z", "+00:00")) if stamp else None


def sample_pages(total_count, pages, per_page=PER_PAGE):
    """Evenly spaced 1-based page numbers covering the whole list, first and last included."""
    last = max(1, math.ceil(total_count / per_page))
    if pages >= last:
        return list(range(1, last + 1))
    if pages <= 1:
        return [1]
    return sorted({1 + round(i * (last - 1) / (pages - 1)) for i in range(pages)})


def retention_days(artifact):
    created, expires = parse(artifact.get("created_at")), parse(artifact.get("expires_at"))
    return None if created is None or expires is None else round((expires - created).total_seconds() / 86400)


def aggregate(snapshot, top=10):
    """The inventory report from a snapshot: {repository, fetched_at, total_count, pages: {page: [artifact]}}."""
    records, seen = [], set()
    for page in sorted(snapshot["pages"], key=int):
        for artifact in snapshot["pages"][page]:
            if artifact["id"] in seen:  # pages shift while they are read; count each artifact once
                continue
            seen.add(artifact["id"])
            records.append(artifact)
    classes = defaultdict(lambda: {"count": 0, "bytes": 0, "max_bytes": 0, "max_name": None, "runs": set(), "main_bytes": 0,
                                   "other_bytes": 0, "retention_days": set(), "first": None, "last": None, "expired": 0})
    for artifact in records:
        label, group = classify(artifact["name"])
        row = classes[(group, label)]
        size = int(artifact.get("size_in_bytes") or 0)
        run = artifact.get("workflow_run") or {}
        row["count"] += 1
        row["bytes"] += size
        if size > row["max_bytes"]:
            row["max_bytes"], row["max_name"] = size, artifact["name"]
        if run.get("id") is not None:
            row["runs"].add(run["id"])
        row["main_bytes" if run.get("head_branch") == "main" else "other_bytes"] += size
        days = retention_days(artifact)
        if days is not None:
            row["retention_days"].add(days)
        created = artifact.get("created_at")
        row["first"] = min(filter(None, (row["first"], created)), default=None)
        row["last"] = max(filter(None, (row["last"], created)), default=None)
        row["expired"] += bool(artifact.get("expired"))
    sampled = len(records)
    scale = snapshot["total_count"] / sampled if sampled else 0
    group_bytes = defaultdict(int)
    for (group, _), row in classes.items():
        group_bytes[group] += row["bytes"]
    rows = []
    for (group, label), row in sorted(classes.items(), key=lambda item: (-item[1]["bytes"], item[0][1])):
        rows.append({"group": group, "class": label, "count": row["count"], "bytes": row["bytes"],
                     "share_of_group": round(row["bytes"] / group_bytes[group], 4) if group_bytes[group] else 0,
                     "mean_bytes": round(row["bytes"] / row["count"]), "max_bytes": row["max_bytes"], "max_name": row["max_name"],
                     "runs": len(row["runs"]), "main_bytes": row["main_bytes"], "other_bytes": row["other_bytes"],
                     "retention_days": sorted(row["retention_days"]), "first": row["first"], "last": row["last"],
                     "expired": row["expired"], "estimated_count": round(row["count"] * scale),
                     "estimated_bytes": round(row["bytes"] * scale)})
    created = sorted(filter(None, (artifact.get("created_at") for artifact in records)))
    largest = sorted(records, key=lambda artifact: (-int(artifact.get("size_in_bytes") or 0), artifact["id"]))[:top]
    return {
        "repository": snapshot.get("repository"), "fetched_at": snapshot.get("fetched_at"),
        "coverage": {"total_count": snapshot["total_count"], "pages_read": sorted(int(page) for page in snapshot["pages"]),
                     "pages_listed": max(1, math.ceil(snapshot["total_count"] / PER_PAGE)), "sampled": sampled,
                     "fraction": round(sampled / snapshot["total_count"], 4) if snapshot["total_count"] else 0,
                     "oldest": created[0] if created else None, "newest": created[-1] if created else None},
        "groups": {group: {"bytes": value, "estimated_bytes": round(value * scale)} for group, value in sorted(group_bytes.items())},
        "classes": rows,
        "largest": [{"name": artifact["name"], "bytes": int(artifact.get("size_in_bytes") or 0),
                     "run_id": (artifact.get("workflow_run") or {}).get("id"),
                     "branch": (artifact.get("workflow_run") or {}).get("head_branch"), "created_at": artifact.get("created_at")}
                    for artifact in largest],
    }


def markdown(report):
    coverage = report["coverage"]
    lines = [f"Sample: {coverage['sampled']} of {coverage['total_count']} artifacts ({coverage['fraction']:.1%}), "
             f"{len(coverage['pages_read'])} of {coverage['pages_listed']} pages, created {coverage['oldest']} to {coverage['newest']}; "
             f"fetched {report['fetched_at']}.", "",
             "| Group | Class | Count | Bytes | Share of group | Mean | Largest | Runs | Main bytes | Other bytes | Retention d | Est. bytes |",
             "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|"]
    for row in report["classes"]:
        lines.append(f"| {row['group']} | `{row['class']}` | {row['count']:,} | {row['bytes']:,} | {row['share_of_group']:.1%} | "
                     f"{row['mean_bytes']:,} | {row['max_bytes']:,} | {row['runs']:,} | {row['main_bytes']:,} | {row['other_bytes']:,} | "
                     f"{','.join(map(str, row['retention_days']))} | {row['estimated_bytes']:,} |")
    lines += ["", "Largest sampled artifacts:", ""]
    lines += [f"- `{item['name']}` {item['bytes']:,} bytes, run {item['run_id']} ({item['branch']}), {item['created_at']}"
              for item in report["largest"]]
    return "\n".join(lines)


def _get(path, token):
    request = urllib.request.Request(API + path, headers={"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
                                                           **({"Authorization": f"Bearer {token}"} if token else {})})
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)


def fetch(repository, pages, get=None):
    """Snapshot of the sampled pages. `get(path)` returns parsed JSON; the default reads the GitHub REST API."""
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    get = get or (lambda path: _get(path, token))
    first = get(f"/repos/{repository}/actions/artifacts?per_page={PER_PAGE}&page=1")
    snapshot = {"repository": repository, "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "total_count": first["total_count"], "pages": {"1": first["artifacts"]}}
    for page in sample_pages(first["total_count"], pages):
        if str(page) not in snapshot["pages"]:
            snapshot["pages"][str(page)] = get(f"/repos/{repository}/actions/artifacts?per_page={PER_PAGE}&page={page}")["artifacts"]
    return snapshot


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--repository", default="GenerativeFinance/gefi")
    parser.add_argument("--pages", type=int, default=20, help="pages of 100 to sample, spread over the whole list")
    parser.add_argument("--save", help="write the fetched snapshot here")
    parser.add_argument("--from", dest="source", help="recompute from a saved snapshot, with no network")
    parser.add_argument("--format", choices=("json", "markdown"), default="markdown")
    args = parser.parse_args(argv)
    snapshot = json.loads(Path(args.source).read_text()) if args.source else fetch(args.repository, args.pages)
    if args.save:
        Path(args.save).write_text(json.dumps(snapshot, indent=1) + "\n")
    report = aggregate(snapshot)
    print(json.dumps(report, indent=2) if args.format == "json" else markdown(report))
    return 0


if __name__ == "__main__":
    sys.exit(main())
