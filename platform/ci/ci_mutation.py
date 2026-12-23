"""Bounded, informational mutation check of CI's own assertions (#1235).

Applies each seeded regression from a seed list to a scratch copy of the checkout (never the checkout itself),
runs only that seed's bounded test command, and classifies the result:

  killed    the command failed and the output reports every expected named test failing
  survived  the test command passed on the mutant
  not_run   nothing was measured: the overall budget ran out, a prerequisite is missing, the mutant did not
            apply exactly once, the unmutated baseline failed, or an earlier warm restore failed
  error     the runner could not verify a result (such as a timeout or a failed command without the named tests)

not_run and error are counted on their own and never as killed: absent evidence is not a pass (#967).

Cache states:
  clean  a fresh copy per mutant (and per baseline), with no bytecode written
  warm   one copy reused for the baseline and every mutant; after each mutant the file is restored byte for byte
         and its sha256 checked. A failed restore is an error and every later mutant in that copy is not_run.

The process exits 0 whatever the results. Only --strict turns a mismatch, not_run or error into exit 1. This
job is informational: it is not part of Platform / Required and must not be wired into it.

Standard library only.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone

SCHEMA = "gefi.ci-mutation-report/1"
SEED_SCHEMA = "gefi.ci-mutation-seeds/1"
OUTCOMES = ("killed", "survived", "not_run", "error")
CACHES = ("clean", "warm")
DEFAULT_SEEDS = Path(__file__).with_name("ci-mutation-seeds.json")
REPO = Path(__file__).resolve().parents[2]
DEFAULT_IGNORE = ("node_modules", "__pycache__", "target", ".venv", ".git", ".pytest_cache", ".turbo", "dist")
TAIL_LINES = 15


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def now():
    return datetime.now(timezone.utc)


def stamp(moment):
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


def git(source, *args):
    try:
        done = subprocess.run(["git", "-C", str(source), *args], capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.SubprocessError):
        return None
    return done.stdout if done.returncode == 0 else None


class Budget:
    def __init__(self, seconds, clock=time.monotonic):
        self.clock, self.deadline = clock, clock() + seconds

    def remaining(self):
        return self.deadline - self.clock()


def load_seeds(path):
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if data.get("schema") != SEED_SCHEMA:
        raise ValueError(f"seed_schema_unknown:{data.get('schema')}")
    commands = data.get("commands") or {}
    seen = set()
    for seed in data.get("seeds") or []:
        for key in ("id", "file", "find", "replace", "command", "expect"):
            if not isinstance(seed.get(key), str):
                raise ValueError(f"seed_field_missing:{seed.get('id')}:{key}")
        if seed["id"] in seen:
            raise ValueError(f"seed_repeated:{seed['id']}")
        if seed["command"] not in commands:
            raise ValueError(f"seed_command_unknown:{seed['id']}")
        if seed["expect"] not in ("killed", "survived"):
            raise ValueError(f"seed_expect_invalid:{seed['id']}")
        seen.add(seed["id"])
    return data


class Scratch:
    """A scratch copy of the parts of the source checkout the seed list names."""

    def __init__(self, source, plan, parent):
        self.root = Path(tempfile.mkdtemp(prefix="gefi-mutation-", dir=parent))
        ignore = shutil.ignore_patterns(*plan.get("ignore", DEFAULT_IGNORE))
        for relative in plan.get("copy", []):
            origin, target = Path(source) / relative, self.root / relative
            if origin.is_dir():
                shutil.copytree(origin, target, ignore=ignore, symlinks=True)
            elif origin.is_file():
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(origin, target)
        # Installed dependencies are linked, not copied: they are read, never mutated.
        for relative in plan.get("link", []):
            origin, target = Path(source) / relative, self.root / relative
            if origin.exists() and not target.exists():
                target.parent.mkdir(parents=True, exist_ok=True)
                target.symlink_to(origin.resolve(), target_is_directory=origin.is_dir())

    def remove(self):
        shutil.rmtree(self.root, ignore_errors=True)


def missing_prerequisites(command, source):
    missing = [f"executable:{name}" for name in command.get("requires_executables", []) if not shutil.which(name)]
    missing += [f"path:{p}" for p in command.get("requires_paths", []) if not (Path(source) / p).exists()]
    return missing


def run_command(command, root, cache, timeout, python):
    """Run one bounded test command in a scratch copy. Returns (exit code or None on timeout, output, seconds)."""
    argv = [part.replace("{python}", python).replace("{root}", str(root)) for part in command["argv"]]
    env = {**os.environ, **{k: v.replace("{root}", str(root)) for k, v in command.get("env", {}).items()}}
    if command.get("pythonpath"):
        env["PYTHONPATH"] = os.pathsep.join(str(root / p) for p in command["pythonpath"])
    if cache == "clean":
        env["PYTHONDONTWRITEBYTECODE"] = "1"
    else:
        env.pop("PYTHONDONTWRITEBYTECODE", None)
    started = time.monotonic()
    try:
        done = subprocess.run(argv, cwd=root / command.get("cwd", "."), env=env, capture_output=True, text=True,
                              timeout=max(timeout, 0.001), errors="replace")
    except subprocess.TimeoutExpired as expired:
        output = expired.stdout or ""
        output = output.decode(errors="replace") if isinstance(output, bytes) else output
        return None, output, time.monotonic() - started
    return done.returncode, (done.stdout or "") + (done.stderr or ""), time.monotonic() - started


def tail(output):
    return output.splitlines()[-TAIL_LINES:]


def named_tests_failed(output, names):
    """Whether each expected test is reported failing in verbose unittest or node:test output; None if none named."""
    if not names:
        return None
    unittest_failure = re.compile(r"^\s*(\S+) \([^)]+\).* \.\.\. FAIL$")
    tap_failure = re.compile(r"^\s*not ok [0-9]+ - (.+)$")
    failures = set()
    for line in output.splitlines():
        match = unittest_failure.fullmatch(line) or tap_failure.fullmatch(line)
        if match:
            failures.add(match[1])
    return {name: name in failures for name in names}



def apply_mutant(path, find, replace):
    """Write the mutant. Returns a reason string if it does not apply exactly once, else None."""
    if not path.is_file():
        return "mutant_did_not_apply:file_missing"
    text = path.read_text(encoding="utf-8")
    occurrences = text.count(find)
    if occurrences != 1:
        return f"mutant_did_not_apply:occurrences={occurrences}"
    path.write_text(text.replace(find, replace, 1), encoding="utf-8")
    return None


def write_mutant_mtime(path, floor_ns):
    """Give the mutant an mtime at least two seconds past floor_ns and return it.

    Python's bytecode cache trusts a .pyc while the source's size and whole-second mtime match. Two mutants of the
    same size written within one second would let a warm copy run the first mutant's bytecode for the second (this
    happened in the fixture tests). Each write therefore gets an mtime no earlier writer in this copy used, as a
    real edit would, and the restore puts the original mtime back, for which the baseline's bytecode is valid.
    """
    moved = max(time.time_ns(), floor_ns + 2_000_000_000)
    os.utime(path, ns=(moved, moved))
    return moved


def restore(path, original, original_stat):
    """Restore the file byte for byte, including its mtime. Overridable in tests."""
    path.write_bytes(original)
    os.utime(path, ns=(original_stat.st_atime_ns, original_stat.st_mtime_ns))


class Runner:
    def __init__(self, source, plan, *, budget, timeout, python=sys.executable, scratch_parent=None):
        self.source, self.plan, self.budget, self.timeout = Path(source), plan, budget, timeout
        self.python, self.scratch_parent = python, scratch_parent
        self.commands = plan.get("commands", {})
        self.baselines = {}
        self.last_mutant_mtime_ns = 0

    def result(self, seed, cache, outcome, reason, **extra):
        expected = seed["expect"]
        value = {"id": seed["id"], "kind": seed.get("kind"), "status": seed.get("status", "proposed"),
                 "cache": cache, "outcome": outcome, "reason": reason, "expect": expected,
                 "matches_expectation": outcome == expected,
                 "accepted_survivor": bool(seed.get("accepted_reason")) and outcome == "survived",
                 "accepted_reason": seed.get("accepted_reason")}
        value.update(extra)
        return value

    def baseline(self, name, cache, scratch):
        """Run the unmutated command once per (command, cache). Clean baselines use a fresh copy of their own."""
        key = (name, cache)
        if key in self.baselines:
            return self.baselines[key]
        remaining = self.budget.remaining()
        if remaining <= 0:
            return {"passed": False, "reason": "budget_exhausted"}
        own = None
        try:
            if scratch is None:
                own = scratch = Scratch(self.source, self.plan, self.scratch_parent)
            limit = min(self.timeout, remaining)
            code, output, seconds = run_command(self.commands[name], scratch.root, cache, limit, self.python)
        except Exception as error:  # noqa: BLE001 - any runner failure is reported, never raised
            value = {"passed": False, "reason": f"baseline_runner_exception:{type(error).__name__}", "outcome": "error"}
        else:
            if code is None:
                value = {"passed": False, "reason": "baseline_timeout", "seconds": round(seconds, 3)}
            else:
                value = {"passed": code == 0, "exit_code": code, "seconds": round(seconds, 3),
                         "reason": None if code == 0 else "baseline_failed", "tail": [] if code == 0 else tail(output)}
        finally:
            if own is not None:
                own.remove()
        self.baselines[key] = value
        return value

    def measure(self, seed, cache, scratch):
        """Apply one seed in scratch, run its command, and leave scratch's target file however the caller restores it."""
        command = self.commands[seed["command"]]
        missing = missing_prerequisites(command, self.source)
        if missing:
            return self.result(seed, cache, "not_run", "prerequisite_missing", missing=missing)
        base = self.baseline(seed["command"], cache, scratch if cache == "warm" else None)
        if not base["passed"]:
            if base.get("reason") == "budget_exhausted":
                return self.result(seed, cache, "not_run", "budget_exhausted")
            if base.get("outcome") == "error":
                return self.result(seed, cache, "error", base["reason"])
            return self.result(seed, cache, "not_run", "baseline_failed", baseline=base)
        remaining = self.budget.remaining()
        if remaining <= 0:
            return self.result(seed, cache, "not_run", "budget_exhausted")
        reason = apply_mutant(scratch.root / seed["file"], seed["find"], seed["replace"])
        if reason:
            return self.result(seed, cache, "not_run", reason)
        floor = max(self.original_stat.st_mtime_ns, self.last_mutant_mtime_ns)
        self.last_mutant_mtime_ns = write_mutant_mtime(scratch.root / seed["file"], floor)
        limit = min(self.timeout, remaining)
        code, output, seconds = run_command(command, scratch.root, cache, limit, self.python)
        if code is None:
            if limit < self.timeout:
                return self.result(seed, cache, "not_run", "budget_exhausted", detail="stopped_mid_run",
                                   seconds=round(seconds, 3))
            return self.result(seed, cache, "error", "timeout", timeout_seconds=self.timeout, seconds=round(seconds, 3))
        if code in command.get("infra_exit_codes", []) or code < 0:
            return self.result(seed, cache, "error", f"infra_exit_code:{code}", seconds=round(seconds, 3),
                               tail=tail(output))
        if code == 0:
            return self.result(seed, cache, "survived", "tests_passed", seconds=round(seconds, 3))
        named_failures = named_tests_failed(output, seed.get("expected_failing", []))
        if not named_failures or not all(named_failures.values()):
            return self.result(seed, cache, "error", "expected_test_failures_unverified", exit_code=code,
                               seconds=round(seconds, 3), named_tests_failed=named_failures, tail=tail(output))
        return self.result(seed, cache, "killed", "tests_failed", exit_code=code, seconds=round(seconds, 3),
                           named_tests_failed=named_failures)

    def run_clean(self, seeds):
        results = []
        for seed in seeds:
            if self.budget.remaining() <= 0:
                results.append(self.result(seed, "clean", "not_run", "budget_exhausted"))
                continue
            scratch = None
            try:
                # Prerequisites and the baseline (in a fresh copy of its own) are settled before the mutant's copy.
                if not missing_prerequisites(self.commands[seed["command"]], self.source) and \
                        self.baseline(seed["command"], "clean", None)["passed"]:
                    scratch = Scratch(self.source, self.plan, self.scratch_parent)
                    target = scratch.root / seed["file"]
                    self.original_stat = target.stat() if target.is_file() else None
                results.append(self.measure(seed, "clean", scratch))
            except Exception as error:  # noqa: BLE001
                results.append(self.result(seed, "clean", "error", f"runner_exception:{type(error).__name__}",
                                           detail=str(error)[:200]))
            finally:
                if scratch is not None:
                    scratch.remove()
        return results

    def run_warm(self, seeds, restorer=None):
        restorer = restorer or restore
        results, broken = [], None
        try:
            scratch = Scratch(self.source, self.plan, self.scratch_parent)
        except Exception as error:  # noqa: BLE001
            return [self.result(seed, "warm", "error", f"scratch_copy_failed:{type(error).__name__}") for seed in seeds]
        try:
            for seed in seeds:
                if broken:
                    results.append(self.result(seed, "warm", "not_run", "prior_restore_failed", failed_seed=broken))
                    continue
                if self.budget.remaining() <= 0:
                    results.append(self.result(seed, "warm", "not_run", "budget_exhausted"))
                    continue
                target = scratch.root / seed["file"]
                original = target.read_bytes() if target.is_file() else None
                self.original_stat = target.stat() if original is not None else None
                try:
                    value = self.measure(seed, "warm", scratch)
                except Exception as error:  # noqa: BLE001
                    value = self.result(seed, "warm", "error", f"runner_exception:{type(error).__name__}",
                                        detail=str(error)[:200])
                if original is not None:
                    expected = hashlib.sha256(original).hexdigest()
                    try:
                        restorer(target, original, self.original_stat)
                        actual = sha256(target)
                    except Exception as error:  # noqa: BLE001
                        actual = f"unreadable:{type(error).__name__}"
                    if actual != expected:
                        broken = seed["id"]
                        value = self.result(seed, "warm", "error", "restore_failed", measured=value["outcome"],
                                            expected_sha256=expected, actual_sha256=actual)
                    else:
                        value["restored_sha256"] = actual
                results.append(value)
        finally:
            scratch.remove()
        return results


def source_fingerprint(source, files):
    status = git(source, "status", "--porcelain", "--untracked-files=no")
    return {"git_status": status, "files": {f: sha256(Path(source) / f) if (Path(source) / f).is_file() else None
                                            for f in sorted(set(files))}}


def summarise(results):
    counts = {cache: {outcome: 0 for outcome in OUTCOMES} for cache in CACHES}
    for value in results:
        counts[value["cache"]][value["outcome"]] += 1
    total = {outcome: sum(counts[c][outcome] for c in CACHES) for outcome in OUTCOMES}
    by_seed = {}
    for value in results:
        by_seed.setdefault(value["id"], {})[value["cache"]] = value["outcome"]
    differing = sorted(seed for seed, states in by_seed.items() if len(states) == 2 and len(set(states.values())) > 1)
    return counts, total, differing


def previous_age(path, moment):
    if not path:
        return None, "no_previous_report"
    try:
        report = json.loads(Path(path).read_text(encoding="utf-8"))
        last = report.get("last_successful_run_at") if not report.get("completed") else report.get("generated_at")
        if not last:
            return None, "previous_report_has_no_successful_run"
        then = datetime.strptime(last, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        return last, round((moment - then).total_seconds())
    except (OSError, ValueError, AttributeError) as error:
        return None, f"previous_report_unreadable:{type(error).__name__}"


def run(source, seeds_path, *, caches=CACHES, only=(), budget_seconds=600.0, timeout=120.0, python=sys.executable,
        previous=None, scratch_parent=None, restorer=None):
    started = now()
    report = {"schema": SCHEMA, "informational": True, "required": False, "generated_at": stamp(started),
              "source": str(source), "base_commit": (git(source, "rev-parse", "HEAD") or "").strip() or None,
              "caches": list(caches), "budget_seconds": budget_seconds, "timeout_seconds": timeout}
    try:
        plan = load_seeds(seeds_path)
    except (OSError, ValueError) as error:
        report.update(completed=False, failure=f"seed_list_unreadable:{error}",
                      counts={c: {o: 0 for o in OUTCOMES} for c in CACHES}, totals={o: 0 for o in OUTCOMES},
                      results=[])
        return report
    seeds = [seed for seed in plan["seeds"] if not only or seed["id"] in only]
    report["seed_list"] = {"path": str(seeds_path), "status": plan.get("status", "proposed"),
                           "note": plan.get("status_note"), "selected": [s["id"] for s in seeds],
                           "unknown_selected": sorted(set(only) - {s["id"] for s in plan["seeds"]})}
    before = source_fingerprint(source, [s["file"] for s in seeds])
    budget = Budget(budget_seconds)
    runner = Runner(source, plan, budget=budget, timeout=timeout, python=python, scratch_parent=scratch_parent)
    results = []
    for cache in caches:
        results += runner.run_clean(seeds) if cache == "clean" else runner.run_warm(seeds, restorer)
    after = source_fingerprint(source, [s["file"] for s in seeds])
    counts, total, differing = summarise(results)
    finished = now()
    completed = all(value["outcome"] in ("killed", "survived") for value in results) and before == after
    last_at, age = previous_age(previous, finished)
    report.update(
        completed=completed, finished_at=stamp(finished), seconds=round((finished - started).total_seconds(), 3),
        source_unchanged=before == after, counts=counts, totals=total, differing_between_caches=differing,
        unexpected=[f"{v['id']}@{v['cache']}:{v['outcome']}" for v in results if not v["matches_expectation"]],
        accepted_survivors=[{"id": v["id"], "cache": v["cache"], "reason": v["accepted_reason"]}
                            for v in results if v["accepted_survivor"]],
        baselines={f"{name}@{cache}": value for (name, cache), value in runner.baselines.items()},
        last_successful_run_at=stamp(finished) if completed else last_at,
        previous_successful_run_age_seconds=age if isinstance(age, (int, float)) else None,
        previous_successful_run_age_reason=None if isinstance(age, (int, float)) else age,
        results=results)
    return report


def strict_failures(report):
    reasons = []
    if not report.get("completed"):
        reasons.append("incomplete")
    if report.get("unexpected"):
        reasons.append("unexpected:" + ",".join(report["unexpected"]))
    if report.get("source_unchanged") is False:
        reasons.append("source_changed")
    return reasons


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--source", default=str(REPO), help="checkout to copy from (never written)")
    parser.add_argument("--seeds", default=str(DEFAULT_SEEDS))
    parser.add_argument("--cache", choices=("clean", "warm", "both"), default="both")
    parser.add_argument("--seed", action="append", default=[], help="run only this seed id (repeatable)")
    parser.add_argument("--budget", type=float, default=600.0, help="overall budget in seconds")
    parser.add_argument("--timeout", type=float, default=120.0, help="per-mutant (and per-baseline) timeout in seconds")
    parser.add_argument("--previous", help="previous report, to show the age of the last successful run")
    parser.add_argument("--output", help="write the JSON report here instead of stdout")
    parser.add_argument("--strict", action="store_true",
                        help="exit 1 on any not_run, error, unexpected outcome or source change (informational use only)")
    args = parser.parse_args(argv)
    caches = CACHES if args.cache == "both" else (args.cache,)
    try:
        report = run(Path(args.source), Path(args.seeds), caches=caches, only=tuple(args.seed),
                     budget_seconds=args.budget, timeout=args.timeout, previous=args.previous)
    except Exception as error:  # noqa: BLE001 - the job reports; it never fails a build unless asked to
        report = {"schema": SCHEMA, "informational": True, "required": False, "completed": False,
                  "failure": f"runner_exception:{type(error).__name__}:{error}"}
    text = json.dumps(report, indent=2, sort_keys=True) + "\n"
    if args.output:
        Path(args.output).write_text(text, encoding="utf-8")
    else:
        sys.stdout.write(text)
    if args.strict:
        reasons = strict_failures(report)
        if reasons:
            print("ci_mutation strict: " + "; ".join(reasons), file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
