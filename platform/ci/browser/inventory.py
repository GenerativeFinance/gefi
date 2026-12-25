"""Inventory of the web app's browser checks (#1230 step 3).

`platform/apps/web/scripts/*-browser-check.mjs` holds the Playwright checks written for the design issues. Only the
five journeys run in a workflow (`browser-ci.yml`). This file keeps one row per script in `inventory.json`:

- derived from the source on every `--write` and verified by `--check` (and python-ci-tests):
  `package_script` (its `apps/web/package.json` name, if any), `needs` (what the script needs besides a browser) and
  `runner` (`url` = runs against a served build with `WEB_TEST_URL`; `self_hosted` = starts its own fixture servers
  or the Next control proxy; `external` = needs a database, a Python service or another worktree);
- kept by hand and never overwritten: `owner`, `batch`, `skip_reason`, `next_review` and `last_true_pass`.

`last_true_pass` changes only when a CI run of that script passes; a local run is evidence, not a CI pass. `--check`
accepts only a run URL of this repository (GenerativeFinance/gefi). It cannot see whether that run succeeded:
`--verify-runs` (network, `gh` authenticated) additionally reads each named run from the Actions API and fails unless
it completed with conclusion `success`. Run it when writing a `last_true_pass`. A script with no `batch` must give a
`skip_reason`. A script added without a row, or a row whose script was removed, fails `--check`.

    python3 platform/ci/browser/inventory.py --check                 # what python-ci-tests runs (offline)
    python3 platform/ci/browser/inventory.py --check --verify-runs   # also confirm each last_true_pass run succeeded
    python3 platform/ci/browser/inventory.py --write                 # add rows for new scripts, refresh derived fields
"""
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SCRIPTS = ROOT / "platform" / "apps" / "web" / "scripts"
PACKAGE = ROOT / "platform" / "apps" / "web" / "package.json"
INVENTORY = Path(__file__).with_name("inventory.json")
SUFFIX = "-browser-check.mjs"

# Environment a served-build runner provides to every script. Anything else is a further need.
PROVIDED = {"CHROMIUM_EXECUTABLE_PATH", "CHROMIUM_BIN", "WEB_TEST_URL", "WEB_TEST_EVIDENCE", "SCREENSHOT_DIR", "WEB_SCREENSHOT_DIR",
            "TEST_SOURCE_REVISION"}
EXTERNAL = re.compile(r"DATABASE_URL|_PYTHON$|_WORKTREE$|FIXTURE_URL$|_REVIEW_ID$|_BEARER$|_AUTHORIZATION$|TEST_RUNWAY_EVIDENCE")
HAND_FIELDS = ("owner", "batch", "skip_reason", "next_review", "last_true_pass")
UNASSIGNED = "unassigned: owner decision on #1230"
# The five journeys #1230 step 2 starts with, and the step-1 preview interaction's source.
REPOSITORY = "GenerativeFinance/gefi"
RUN_URL = re.compile(r"https://github\.com/GenerativeFinance/gefi/actions/runs/(\d+)(?:/attempts/(\d+))?")
JOURNEYS = ("runway-workspace", "workspace-access", "cash-export-scope", "comparison-outcome", "a11y-structure")


def scripts():
    return sorted(path.name for path in SCRIPTS.glob(f"*{SUFFIX}"))


def package_names():
    names = {}
    for name, command in json.loads(PACKAGE.read_text())["scripts"].items():
        for script in re.findall(rf"scripts/([\w.-]+{re.escape(SUFFIX)})", command):
            names.setdefault(script, []).append(name)
    return names


def derive(name, package):
    source = (SCRIPTS / name).read_text()
    env = sorted(set(re.findall(r"process\.env\.([A-Z0-9_]+)", source)) - PROVIDED)
    spawns = bool(re.search(r"\bspawn\(|\bexecFile\(|\bfork\(", source))
    runner = "external" if any(EXTERNAL.search(v) for v in env) else "self_hosted" if spawns else "url"
    return {"package_script": sorted(package.get(name, [])), "needs": env, "runner": runner}


def default_row(name, derived):
    stem = name[:-len(SUFFIX)]
    if stem in JOURNEYS:
        batch, skip = "pr-journeys", None
    elif derived["runner"] == "url":
        batch, skip = None, None  # assigned to a nightly batch below
    elif derived["runner"] == "self_hosted":
        batch, skip = "nightly-self-hosted", None
    else:
        batch, skip = None, "needs " + ", ".join(derived["needs"]) + ": no synthetic fixture in CI yet"
    return {"owner": UNASSIGNED, "batch": batch, "skip_reason": skip, "next_review": None, "last_true_pass": None}


def build(existing):
    package = package_names()
    rows, url_without_batch = {}, []
    for name in scripts():
        derived = derive(name, package)
        hand = existing.get(name) or default_row(name, derived)
        row = {"script": name, **derived, **{field: hand.get(field) for field in HAND_FIELDS}}
        if name not in existing and row["batch"] is None and row["skip_reason"] is None:
            url_without_batch.append(name)
        rows[name] = row
    # New url scripts join the smallest nightly url batch, in name order, so batches stay near twelve scripts.
    sizes = {}
    for row in rows.values():
        if row["batch"] and row["batch"].startswith("nightly-url-"):
            sizes[row["batch"]] = sizes.get(row["batch"], 0) + 1
    for name in url_without_batch:
        open_batches = [b for b, n in sorted(sizes.items()) if n < 12]
        batch = open_batches[0] if open_batches else f"nightly-url-{len(sizes) + 1:02d}"
        sizes[batch] = sizes.get(batch, 0) + 1
        rows[name]["batch"] = batch
    return [rows[name] for name in sorted(rows)]


def problems(rows):
    found, names = [], [row["script"] for row in rows]
    on_disk = scripts()
    for name in sorted(set(on_disk) - set(names)):
        found.append(f"{name}: no inventory row (run inventory.py --write and fill owner/batch)")
    for name in sorted(set(names) - set(on_disk)):
        found.append(f"{name}: row for a script that no longer exists")
    if len(names) != len(set(names)):
        found.append("duplicate rows")
    package = package_names()
    for row in rows:
        name = row["script"]
        if name not in on_disk:
            continue
        for key, value in derive(name, package).items():
            if row.get(key) != value:
                found.append(f"{name}: {key} is {row.get(key)!r}, the source says {value!r}")
        if not row.get("owner"):
            found.append(f"{name}: no owner (use {UNASSIGNED!r} until one is named)")
        if not row.get("batch") and not row.get("skip_reason"):
            found.append(f"{name}: neither a batch nor a skip reason")
        if row.get("batch") and row.get("skip_reason"):
            found.append(f"{name}: both a batch and a skip reason")
        if row.get("last_true_pass") is not None and not RUN_URL.fullmatch(str(row["last_true_pass"])):
            found.append(f"{name}: last_true_pass must be the URL of a {REPOSITORY} Actions run that passed")
    return found


def gh_run(run_id, attempt):
    path = f"repos/{REPOSITORY}/actions/runs/{run_id}" + (f"/attempts/{attempt}" if attempt else "")
    out = subprocess.run(["gh", "api", path, "--jq", "{status, conclusion}"], capture_output=True, text=True, timeout=60)
    if out.returncode != 0:
        raise RuntimeError(out.stderr.strip()[:200] or f"gh api exited {out.returncode}")
    return json.loads(out.stdout)


def verify_runs(rows, read=gh_run):
    """Problems for each last_true_pass whose run is unreadable or did not complete successfully."""
    found = []
    for row in rows:
        match = RUN_URL.fullmatch(str(row.get("last_true_pass") or ""))
        if not match:
            continue
        try:
            run = read(match.group(1), match.group(2))
        except Exception as error:  # noqa: BLE001 - an unreadable run is a problem, never a pass
            found.append(f"{row['script']}: last_true_pass run could not be read ({error})")
            continue
        if run.get("status") != "completed" or run.get("conclusion") != "success":
            found.append(f"{row['script']}: last_true_pass run is {run.get('status')}/{run.get('conclusion')}, not a success")
    return found


def load():
    return json.loads(INVENTORY.read_text()) if INVENTORY.exists() else {"scripts": []}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--write", action="store_true")
    parser.add_argument("--verify-runs", action="store_true", help="read each last_true_pass run from the Actions API")
    args = parser.parse_args(argv)
    document = load()
    if args.write:
        rows = build({row["script"]: row for row in document["scripts"]})
        INVENTORY.write_text(json.dumps({"source": "platform/apps/web/scripts/*-browser-check.mjs",
                                         "scripts": rows}, indent=2) + "\n")
        document = load()
    found = problems(document["scripts"])
    if args.verify_runs:
        found += verify_runs(document["scripts"])
    for line in found:
        print(line, file=sys.stderr)
    counts = {}
    for row in document["scripts"]:
        counts[row["batch"] or "skipped"] = counts.get(row["batch"] or "skipped", 0) + 1
    print(json.dumps({"scripts": len(document["scripts"]), "batches": dict(sorted(counts.items())),
                      "problems": len(found)}))
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
