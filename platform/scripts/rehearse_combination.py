#!/usr/bin/env python3
"""Merge several branches into a throwaway commit and compare its test, browser and example inventories with the base (#1514).

    python3 platform/scripts/rehearse_combination.py --base origin/main --head <branch> --head <branch> --out record.json [--accepted accepted.json]

It changes no branch and pushes nothing. It stops at a merge conflict and names the files. It fails on every test that is gone
and every inventory finding that the base does not have, unless --accepted lists it: {"<item>": {"reason": "...", "reviewer": "..."}}.
An accepted item that no longer occurs also fails. A pass is not a test run: run every test group on the combined commit too.

Exit status: 0 passed, 1 failed, 3 usage.
"""
import argparse
import json
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile

SCHEMA = "gefi.combined-rehearsal/v1"
NAME = ("-c", "user.name=GeFi rehearsal", "-c", "user.email=rehearsal@example.invalid", "-c", "commit.gpgsign=false")


def output(*command, cwd=None, ok=(0,), errors=False):
    done = subprocess.run([str(part) for part in command], cwd=cwd, capture_output=True, text=True)
    if done.returncode not in ok:
        raise RuntimeError(f"{' '.join(map(str, command[:4]))}: {done.stderr.strip()[-400:] or done.returncode}")
    return done.stderr if errors else done.stdout


def removed_tests(repo, base, head):
    """Every test, test file or whole group that the base collects and the combination does not."""
    with tempfile.TemporaryDirectory() as folder:
        target = Path(folder) / "difference.json"
        output(sys.executable, Path(repo) / "platform/ci/suite_inventory.py", "diff", base, head, "--repo", repo, "--json", target, "--out", Path(folder) / "difference.md")
        found = json.loads(target.read_text())
    items = [f"group_removed:{name}" for name in found["removed_groups"]] + [f"not_readable:{part}" for part in found["incomplete"]["head"]]
    for name, group in found["groups"].items():
        items += [f"test_file_removed:{name}:{file}" for file in [*group["removed_files"], *group["uncollected_files"]]]
        items += [f"test_removed:{name}:{file}:{title}" for file, titles in group["removed_tests"].items() for title in titles["removed"]]
    return items


def inventory_findings(tree):
    """What the browser and the example inventory say about one checkout. Line numbers move, so only the kind and the subject count."""
    platform_folder = Path(tree) / "platform"
    browser = output(sys.executable, "ci/browser/inventory.py", "--check", cwd=platform_folder, ok=(0, 1), errors=True).splitlines()
    example = output(sys.executable, "ci/model_example_inventory.py", "check", cwd=platform_folder).splitlines()
    return {f"browser:{line}" for line in browser} | {f"example:{' '.join(line[2:].split(' ')[:2])}" for line in example if line.startswith("- ")}


def rehearse(repo, base, heads, accepted):
    commit = lambda name: output("git", "-C", repo, "rev-parse", "--verify", f"{name}^{{commit}}").strip()  # noqa: E731
    record = {"schema": SCHEMA, "status": "failed", "base": commit(base), "heads": [{"name": name, "commit": commit(name)} for name in heads], "combined": None, "tree": None,
              "tools": {"python": platform.python_version(), "git": output("git", "--version").split()[2], "machine": platform.machine()}, "conflict": None, "items": [], "acceptedUnused": []}
    folder = tempfile.mkdtemp(prefix="gefi-rehearsal-")
    trees = {name: Path(folder) / name for name in ("base", "combined")}
    try:
        for tree in trees.values():
            output("git", "-C", repo, "worktree", "add", "--quiet", "--detach", tree, record["base"])
        for head in record["heads"]:
            done = subprocess.run(["git", *NAME, "-C", str(trees["combined"]), "merge", "--quiet", "--no-edit", head["commit"]], capture_output=True, text=True)
            if done.returncode:
                files = output("git", "-C", trees["combined"], "diff", "--name-only", "--diff-filter=U").split("\n")
                record["conflict"] = {"head": head["name"], "files": [name for name in files if name]}
                return record
        record["combined"], record["tree"] = (output("git", "-C", trees["combined"], "rev-parse", name).strip() for name in ("HEAD", "HEAD^{tree}"))
        items = removed_tests(trees["combined"], record["base"], record["combined"]) + sorted(inventory_findings(trees["combined"]) - inventory_findings(trees["base"]))
        record["items"] = [{"item": item, "accepted": accepted.get(item)} for item in items]
        record["acceptedUnused"] = sorted(set(accepted) - set(items))
        if all(row["accepted"] for row in record["items"]) and not record["acceptedUnused"]:
            record["status"] = "passed"
        return record
    finally:
        for tree in trees.values():
            subprocess.run(["git", "-C", str(repo), "worktree", "remove", "--force", str(tree)], capture_output=True)
        shutil.rmtree(folder, ignore_errors=True)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--repo", default=Path(__file__).resolve().parents[2], type=Path)
    parser.add_argument("--base", required=True)
    parser.add_argument("--head", action="append", required=True)
    parser.add_argument("--accepted", type=Path)
    parser.add_argument("--out", required=True, type=Path)
    try:
        options = parser.parse_args(argv)
    except SystemExit as error:
        return 3 if error.code else 0
    accepted = json.loads(options.accepted.read_text()) if options.accepted else {}
    if any(not isinstance(row, dict) or not row.get("reason") or not row.get("reviewer") for row in accepted.values()):
        print("every accepted item needs a reason and a reviewer", file=sys.stderr)
        return 3
    record = rehearse(options.repo, options.base, options.head, accepted)
    options.out.write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps({"status": record["status"], "combined": record["combined"], "conflict": record["conflict"], "open": [row["item"] for row in record["items"] if not row["accepted"]],
                      "acceptedUnused": record["acceptedUnused"]}, indent=2, ensure_ascii=False))
    return 0 if record["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
