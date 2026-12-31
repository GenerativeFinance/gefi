"""Inventory of published model examples, one row per declared model version (#1232). Informational.

What it records, for every declaration under services/quant-engine/declarations:
- the declaration's identity (path, SHA-256, version, producer module);
- each example that names that version: the sibling `<version>-example.json`, and the files under docs/financial/examples
  whose identity fields (`modelVersion`, `modelVersionId`, `version`, `versionId`, `declaration`) name it at their
  shallowest occurrence, with an API request bound through its `-response.json`;
- the fixture identity of each example (path and SHA-256);
- the Python test modules that replay it: modules that open the example file and import the declaration's producer
  module while they run (observed with an audit hook at generation time), and the counted CI group that selects each;
- other readers (a Python module that opens it without importing the producer; a Node test that names it);
- where the version is published: guides under docs/financial that link the declaration or an example, Learning
  content, and the issue bodies under docs/publication that name the version;
- `no_executable_example` with the recorded reason where no example names the version.

`generate` runs the test modules (slow; done when the inventory is refreshed). `check` is static and fast: it rebuilds
everything except the trace from the tree and compares it with the committed inventory, so a new declaration with no row,
a changed fixture or a cited replay test that no counted group selects is named. It also compares the numbers, defaults
and units a guide restates from an example (CLAIMS) with the example file and with the producer's output on the
example's input, and resolves the guides' relative links to example and declaration files.

It does not decide which of a guide and a producer is right; that is the model's own issue. It is a review aid: the
counted test reports findings and fails only when GEFI_MODEL_EXAMPLE_INVENTORY_ENFORCE=1.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import fnmatch
import hashlib
import importlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]  # platform/
SCHEMA = "gefi-model-example-inventory-v1"
INVENTORY = "ci/model-example-inventory.json"
ENFORCE = "GEFI_MODEL_EXAMPLE_INVENTORY_ENFORCE"
DECLARATIONS = "services/quant-engine/declarations"
DOC_EXAMPLES = "docs/financial/examples"
GUIDES = "docs/financial"
LEARNING = ("apps/web/src/lib/m8/learning-content.ts",)
PUBLICATION = "docs/publication"
# Python test folders whose modules are traced. Every counted group that reads a declaration or example lives here.
TRACED = ("evaluation/tests", "services/quant-engine/declaration-tests", "services/quant-engine/tests")
NODE_TESTS = ("packages", "apps", "ci/tests")
NODE_TEST = re.compile(r"\.(?:test|spec)\.[cm]?[jt]sx?$")
SKIP = {"node_modules", ".next", "dist", "target", "__pycache__", ".git", ".open-next"}
IDENTITY_KEYS = ("modelVersion", "modelVersionId", "version", "versionId", "declaration")
NO_EXAMPLE_REASON = ("no example file next to the declaration and no published example names this version; "
                     "the model owner has recorded no reason (#1232 owner decision 3)")
# What each version without an example has instead: (kind, file, name the file uses for the version when it differs).
# `recorded_result` is a recorded result that names the version; `tests_only` a test in a counted group, with no recorded
# result for this version. `check` names an entry that no longer holds. Whether a version may stay without an example is
# the owner's decision (#1232 owner decision 3), so this records what there is and accepts nothing.
STUDIES = "services/quant-engine/tests/reference_studies"
INSTEAD = {
    "carry-trade-1.1.0": ("tests_only", "evaluation/tests/test_carry_trade_successor_declaration.py"),
    "deposit-behavior-1.0.0": ("recorded_result", f"{STUDIES}/deposit-behavior-2026-12-04-observed.json"),
    "ecl-1.0.0": ("recorded_result", f"{STUDIES}/ecl-2026-12-04-observed.json"),
    "fund-cash-dispersion-1.0.0": ("recorded_result", f"{STUDIES}/fund-cash-dispersion-2026-12-04-observed.json"),
    "fund-cash-dispersion-1.1.0": ("tests_only", "evaluation/tests/test_fund_cash_text_seed.py"),
    "irrbb-1.0.0": ("recorded_result", f"{STUDIES}/irrbb-2026-12-04-observed.json"),
    "lp-treasury-1.0.0": ("recorded_result", f"{STUDIES}/treasury-2026-12-03-observed.json"),
    "mbo-1.1.0": ("tests_only", "evaluation/tests/test_mbo_dated_declaration.py"),
    "recapitalization-1.0.0": ("recorded_result", f"{STUDIES}/recapitalization-2026-12-04-observed.json"),
    "recapitalization-1.1.0": ("recorded_result", "evaluation/results/gfm27-funding-priority/attempt-1.json"),
    "renewable-1.1.0": ("recorded_result", f"{STUDIES}/renewable-v1-1-2026-12-09-observed.json"),
    "securitization-waterfall-1.1.0": ("recorded_result", "evaluation/results/gfm50-waterfall/final-attempt-1.json", "securitization-1.1.0"),
    "startup-1.0.0": ("recorded_result", f"{STUDIES}/startup-2026-12-04-observed.json"),
}
RESULTS = (STUDIES, "evaluation/results")
INSTEAD_REASON = {
    "recorded_result": "no example is published; {path} records results of this version",
    "tests_only": "no example is published and no recorded result names this version; {path} tests it",
}

# Numbers, defaults and units that a guide restates from an example. Each claim is found in the guide text (a table row
# by its first-cell label, or a regular expression whose groups are the restated values) and compared with the example
# at `paths` (summed when several). `output` paths are also compared with the producer's result on the example's input.
CLAIMS = (
    {
        "guide": "docs/financial/separation-models.md",
        "examples": {
            "spin-off": {"path": "docs/financial/examples/spin-off-worked-example.json", "producer": "gefi_quant.spin_off:spin_off"},
            "carve-out": {"path": "docs/financial/examples/carve-out-worked-example.json", "producer": "gefi_quant.carve_out:carve_out"},
        },
        "table": {
            "header": "| Independent calculation | Expected and observed minor units |",
            "unit": "minor",
            "rows": (
                {"label": "Parent operating cash", "example": "spin-off", "paths": ("expected.periods.0.parentOperatingCashMinor",)},
                {"label": "SpinCo operating cash", "example": "spin-off", "paths": ("expected.periods.0.spinOperatingCashMinor",)},
                {"label": "Combined", "example": "spin-off",
                 "paths": ("expected.periods.0.parentOperatingCashMinor", "expected.periods.0.spinOperatingCashMinor")},
                {"label": "Carve-out reported direct contribution", "example": "carve-out",
                 "paths": ("expected.columns.reportedHistory.directContributionMinor",)},
                {"label": "Carve-out allocated contribution", "example": "carve-out",
                 "paths": ("expected.columns.allocatedHistory.allocatedContributionMinor",)},
            ),
        },
        "prose": (
            {"pattern": r"historical revenues are (\d+)/(\d+) minor units", "unit": "minor", "example": "spin-off",
             "paths": (("input.history.parentRevenueMinor",), ("input.history.spinRevenueMinor",))},
            {"pattern": r"minor units, direct costs\s+(\d+)/(\d+)", "unit": "minor", "example": "spin-off",
             "paths": (("input.history.parentDirectCostMinor",), ("input.history.spinDirectCostMinor",))},
            {"pattern": r"and shared cost (\d+)\.", "unit": "minor", "example": "spin-off", "paths": (("input.pools.0.costMinor",),)},
            {"pattern": r"Revenue allocation gives (\d+)/(\d+)\.", "unit": "minor", "example": "spin-off",
             "paths": (("expected.historicalAllocations.0.parentAllocatedMinor",), ("expected.historicalAllocations.0.spinAllocatedMinor",))},
            {"pattern": r"retained as `([a-z_]+)` and a count of (one|two|three|\d+)\.", "unit": None, "example": "carve-out",
             "paths": (("expected.computationStatus",), ("expected.unresolvedDiligenceCount",))},
        ),
    },
)
RANK = ("replayed", "replayed_outside_counted_groups", "read_not_replayed", "named_by_node_test_only", "unread")
WORDS = {"zero": 0, "one": 1, "two": 2, "three": 3}


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def rel(root: Path, path: Path) -> str:
    return path.resolve().relative_to(root.resolve()).as_posix()


def finding(code, subject, location=None, detail=None):
    return {"code": code, "subject": subject, "location": location, "detail": detail}


# ---------------------------------------------------------------- declarations, examples and published locations

def declarations(root: Path):
    found = []
    for path in sorted((root / DECLARATIONS).glob("*.json")):
        if path.name.endswith("-example.json"):
            continue
        body = json.loads(path.read_text())
        legacy = "declaration" not in body and isinstance(body.get("producer"), str)
        producer = {} if legacy else body.get("producer") or {}
        version = body.get("modelVersion") if legacy else producer.get("version")
        model_version_id = body.get("modelVersionId") if legacy else producer.get("modelVersionId")
        if legacy:
            module = body["producer"].rsplit(".", 1)[0]
        elif producer.get("module"):
            module = producer["module"]
        elif isinstance(producer.get("path"), str):
            module = producer["path"].removeprefix("services/quant-engine/").removesuffix(".py").replace("/", ".")
        else:
            module = producer.get("entry", "").rsplit(".", 1)[0]
        found.append({"declaration": rel(root, path), "sha256": sha256(path), "version": version,
                      "modelVersionId": model_version_id, "producerModule": module})
    return found


def _identities(value, depth=0, key=None):
    if isinstance(value, dict):
        for k, v in value.items():
            yield from _identities(v, depth + 1, k)
    elif isinstance(value, list):
        for v in value:
            yield from _identities(v, depth + 1, key)
    elif isinstance(value, str) and key in IDENTITY_KEYS:
        yield depth, value


def _names(declaration, value):
    name = declaration["declaration"].rsplit("/", 1)[1]
    return value in (declaration["version"], declaration["modelVersionId"], name) or value.endswith("/" + name)


def doc_example_bindings(root: Path, decls):
    """docs/financial/examples file -> declarations it names at its shallowest identity occurrence (requests via responses)."""
    bound, unbound = {}, []
    files = sorted(p for p in (root / DOC_EXAMPLES).rglob("*.json"))
    for path in files:
        if path.name.endswith("-request.json"):
            continue
        hits = [(depth, d["declaration"]) for depth, value in _identities(json.loads(path.read_text())) for d in decls if _names(d, value)]
        if hits:
            shallowest = min(depth for depth, _ in hits)
            bound[rel(root, path)] = sorted({name for depth, name in hits if depth == shallowest})
    for path in files:
        if path.name.endswith("-request.json"):
            response = rel(root, path.with_name(path.name.replace("-request.json", "-response.json")))
            if response in bound:
                bound[rel(root, path)] = bound[response]
    unbound = [rel(root, p) for p in files if rel(root, p) not in bound]
    return bound, unbound


def _links(text):
    for number, line in enumerate(text.splitlines(), 1):
        for match in re.finditer(r"\]\(([^)\s]+)\)", line):
            target = match.group(1)
            if not re.match(r"^(?:[a-z]+:|#|/)", target):
                yield number, target.split("#", 1)[0]


def guides(root: Path):
    return sorted((root / GUIDES).glob("*.md"))


def guide_links(root: Path):
    """(guide, line, target as written, resolved platform path or None)."""
    found = []
    for guide in guides(root):
        for number, target in _links(guide.read_text()):
            if not target:
                continue
            resolved = (guide.parent / target).resolve()
            try:
                path = rel(root, resolved)
            except ValueError:
                path = None
            found.append((rel(root, guide), number, target, path, resolved.exists()))
    return found


def published(root: Path, decl, examples, links):
    targets = {decl["declaration"], *examples}
    guide_hits = sorted({f"{guide}:{line}" for guide, line, _, path, _ in links if path in targets})
    needles = [n for n in (decl["version"], decl["modelVersionId"], decl["declaration"].rsplit("/", 1)[1]) if n]
    needles += [e.rsplit("/", 1)[1] for e in examples]

    def mentions(paths):
        hits = []
        for path in paths:
            for number, line in enumerate(path.read_text(errors="ignore").splitlines(), 1):
                if any(re.search(rf"(?<![\w.-]){re.escape(n)}(?![\w-])", line) for n in needles):
                    hits.append(f"{rel(root, path)}:{number}")
        return hits
    learning = mentions([root / p for p in LEARNING if (root / p).is_file()])
    publication = mentions(sorted((root / PUBLICATION).glob("*.md")) if (root / PUBLICATION).is_dir() else [])
    return {"guides": guide_hits, "learning": learning, "publication": publication}


def learning_entries(root: Path, decls):
    """Learning content entries and whether any names a declared version or example (today none does)."""
    entries = []
    names = {d["version"] for d in decls} | {d["modelVersionId"] for d in decls}
    for path in LEARNING:
        file = root / path
        if not file.is_file():
            continue
        text = file.read_text()
        for match in re.finditer(r'\{ id: "([\w-]+)", title: "([^"]+)"[^\n]*?contract: "([^"]+)"', text):
            end = text.find("{ id:", match.end())
            segment = text[match.start():end if end > 0 else None]
            named = sorted(n for n in names if n and n in segment)
            entries.append({"location": f"{path}:{text.count(chr(10), 0, match.start()) + 1}", "id": match.group(1),
                            "contract": match.group(3), "namesDeclaredVersion": named,
                            "fixture": None if not named else "see the declaration row"})
    return entries


def node_readers(root: Path, examples):
    """Node tests that name each example (platform-relative path), literally or as a templated name in its directory."""
    readers = {b: [] for b in examples}
    for base in NODE_TESTS:
        for folder, dirs, files in os.walk(root / base):
            dirs[:] = [d for d in dirs if d not in SKIP]
            for name in files:
                if NODE_TEST.search(name):
                    path = Path(folder) / name
                    text = path.read_text(errors="ignore")
                    for b in examples:
                        if b.rsplit("/", 1)[1] in text:
                            readers[b].append(rel(root, path))
                        elif (b.startswith(DOC_EXAMPLES + "/") and b.rsplit("/", 1)[0] in text
                              and "-" + b.rsplit("-", 1)[1] in text):
                            # A templated name, e.g. join("docs/financial/examples/valuation-api", `${id}-response.json`).
                            readers[b].append(rel(root, path) + " (directory and suffix only; templated name possible)")
    return {b: sorted(r) for b, r in readers.items()}


# ---------------------------------------------------------------- counted groups (read from the tree's own ci/run.py)

def counted_groups(root: Path):
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import suite_inventory
    groups = suite_inventory.runner_groups((root / "ci/run.py").read_text(), read=lambda p: (root / p).read_text())
    return groups["python"]


def group_of(groups, test_path):
    folder, name = test_path.rsplit("/", 1)
    # suite_inventory.runner_groups gives (name, folder, pattern, exclude, ...); later fields (import paths, pinned
    # interpreter) do not select tests, so only the first four are read.
    for group, base, pattern, exclude, *_ in groups:
        if base == folder and fnmatch.fnmatch(name, pattern) and not any(fnmatch.fnmatch(name, rule) for rule in exclude):
            return group
    return None


# ---------------------------------------------------------------- trace (generation only)

WORKER = r"""
import json, os, sys, unittest
from pathlib import Path
root, test, out = sys.argv[1:4]
root = Path(root)
folder = (root / test).parent
sys.path[:0] = [str(folder), str(root / "services/quant-engine"), str(root / "services/quant-engine/tests"),
                str(root / "evaluation"), str(root / "services/contracts"), str(root / "ci")]
opened = set()
def hook(event, args):
    if event == "open" and args and isinstance(args[0], str):
        opened.add(os.path.abspath(args[0]))
sys.addaudithook(hook)
suite = unittest.TestLoader().discover(str(folder), pattern=Path(test).name, top_level_dir=str(folder))
with open(os.devnull, "w") as sink:
    result = unittest.TextTestRunner(stream=sink, verbosity=0).run(suite)
prefix = str(root.resolve()) + os.sep
Path(out).write_text(json.dumps({
    "opened": sorted(p[len(prefix):] for p in opened if p.startswith(prefix) and p.endswith(".json")),
    "imported": sorted(m for m in sys.modules if m.startswith("gefi_quant")),
    "tests": result.testsRun, "failed": len(result.failures) + len(result.errors), "skipped": len(result.skipped)}))
"""


def trace(root: Path, jobs=4, modules=None):
    if modules is None:
        modules = [rel(root, p) for base in TRACED for p in sorted((root / base).glob("test_*.py"))]

    def run(test):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "trace.json"
            done = subprocess.run([sys.executable, "-c", WORKER, str(root.resolve()), test, str(out)], cwd=root,
                                  capture_output=True, text=True, timeout=1800)
            if not out.exists():
                return test, {"opened": [], "imported": [], "tests": 0, "failed": 0, "skipped": 0,
                              "error": (done.stderr or "no output")[-400:]}
            return test, json.loads(out.read_text())
    with ThreadPoolExecutor(jobs) as pool:
        return dict(pool.map(run, modules))


# ---------------------------------------------------------------- build and check

def static_rows(root: Path):
    decls = declarations(root)
    bound, unbound = doc_example_bindings(root, decls)
    links = guide_links(root)
    rows = []
    for d in decls:
        sibling = d["declaration"].removesuffix(".json") + "-example.json"
        examples = ([sibling] if (root / sibling).is_file() else []) + sorted(p for p, names in bound.items() if d["declaration"] in names)
        rows.append({**d, "examples": [{"path": p, "sha256": sha256(root / p),
                                        "kind": "declaration-example" if p == sibling else "published-example"} for p in examples],
                     "published": published(root, d, examples, links)})
    return rows, unbound


def instead_reason(version):
    kind, path = INSTEAD.get(version, (None, None))[:2]
    return INSTEAD_REASON[kind].format(path=path) if kind else NO_EXAMPLE_REASON


def check_instead(root: Path, rows, groups):
    """Every version without an example says what it has instead, and that still holds."""
    out = []
    for row in rows:
        entry = INSTEAD.get(row["version"])
        if row["examples"]:
            if entry:
                out.append(finding("instead_not_needed", row["declaration"], entry[1], "the version has an example now; remove its INSTEAD entry"))
            continue
        if not entry:
            out.append(finding("no_example_reason_missing", row["declaration"], detail="no example, and INSTEAD does not say what there is"))
            continue
        kind, path, name = (*entry, row["version"])[:3]
        if not (root / path).is_file():
            out.append(finding("instead_missing", row["declaration"], path, "the cited file is not in the tree"))
        elif kind == "recorded_result" and f'"{name}"' not in (root / path).read_text():
            out.append(finding("instead_other_version", row["declaration"], path, f"the cited result does not name {name}"))
        elif kind == "tests_only" and not group_of(groups, path):
            out.append(finding("instead_unselected", row["declaration"], path, "no counted group selects the cited test"))
        elif kind == "tests_only":
            for result in sorted(p for folder in RESULTS for p in (root / folder).rglob("*.json") if f'"{name}"' in p.read_text()):
                out.append(finding("instead_result_exists", row["declaration"], rel(root, result), f"a recorded result names {name}; cite it"))
    return out


def generate(root: Path, traced):
    rows, unbound = static_rows(root)
    groups = counted_groups(root)
    every = [e["path"] for row in rows for e in row["examples"]] + unbound
    node = node_readers(root, sorted(set(every)))
    for row in rows:
        statuses = []
        for example in row["examples"]:
            replays, reads = [], []
            for test, seen in sorted(traced.items()):
                if example["path"] not in seen["opened"]:
                    continue
                entry = {"test": test, "group": group_of(groups, test), "observed": {"tests": seen["tests"], "failed": seen["failed"]}}
                (replays if row["producerModule"] in seen["imported"] else reads).append(entry)
            example["replayedBy"] = replays
            example["readBy"] = reads
            example["nodeTestsNaming"] = node[example["path"]]
            counted = [r for r in replays if r["group"] and r["observed"]["failed"] == 0]
            example["status"] = ("replayed" if counted else "replayed_outside_counted_groups" if replays
                                 else "read_not_replayed" if reads
                                 else "named_by_node_test_only" if example["nodeTestsNaming"] else "unread")
            statuses.append(example["status"])
        row["status"] = min(statuses, key=RANK.index) if statuses else "no_executable_example"
        row["reason"] = instead_reason(row["version"]) if not statuses else None
    totals = {"declarations": len(rows)}
    for row in rows:
        totals[row["status"]] = totals.get(row["status"], 0) + 1
    return {
        "schema": SCHEMA,
        "about": ("One row per declared model version (#1232). Regenerate with `python3 ci/model_example_inventory.py generate` "
                  "from platform/; `check` compares this file with the tree. 'replayed' means a test module in a counted CI "
                  "group opened the example and imported the producer module while it ran, and passed when this was generated; "
                  "'replayed_outside_counted_groups' the same outside any counted group; 'read_not_replayed' a Python test "
                  "opened the example without importing the producer; 'named_by_node_test_only' only a Node test names the "
                  "file (reading, writing or structure checks, not a replay); 'unread' nothing names it; "
                  "'no_executable_example' no example names the version. A row's status is its best example's."),
        "totals": totals, "rows": rows,
        "unboundExamples": [{"path": p, "sha256": sha256(root / p), "reason": "names no declared model version",
                             "nodeTestsNaming": node[p],
                             "readBy": sorted(t for t, s in traced.items() if p in s["opened"])} for p in unbound],
        "learning": learning_entries(root, [{"version": r["version"], "modelVersionId": r["modelVersionId"]} for r in rows]),
    }


def check_inventory(root: Path, inventory):
    """Static comparison of the committed inventory with the tree. Names each declaration, example or test that drifted."""
    out = []
    rows, unbound = static_rows(root)
    recorded = {r["declaration"]: r for r in inventory.get("rows", [])}
    current = {r["declaration"]: r for r in rows}
    groups = counted_groups(root)
    for name in sorted(current.keys() - recorded.keys()):
        out.append(finding("inventory_row_missing", name, detail="declaration has no inventory row; regenerate the inventory"))
    for name in sorted(recorded.keys() - current.keys()):
        out.append(finding("inventory_row_orphaned", name, detail="row names a declaration that is not in the tree"))
    for name in sorted(current.keys() & recorded.keys()):
        now, was = current[name], recorded[name]
        for key in ("sha256", "version", "modelVersionId", "producerModule"):
            if now[key] != was[key]:
                out.append(finding("declaration_changed", name, detail=f"{key}: inventory {was[key]} tree {now[key]}"))
        now_examples = {e["path"]: e["sha256"] for e in now["examples"]}
        was_examples = {e["path"]: e for e in was["examples"]}
        for path in sorted(now_examples.keys() - was_examples.keys()):
            out.append(finding("example_unlisted", name, path, "example names this version but has no inventory entry"))
        for path in sorted(was_examples.keys() - now_examples.keys()):
            out.append(finding("example_missing", name, path, "inventory lists an example the tree no longer binds to this version"))
        for path in sorted(now_examples.keys() & was_examples.keys()):
            if now_examples[path] != was_examples[path]["sha256"]:
                out.append(finding("example_changed", name, path, f"sha256 inventory {was_examples[path]['sha256']} tree {now_examples[path]}"))
            for replay in was_examples[path].get("replayedBy", []):
                test = replay["test"]
                if not (root / test).is_file():
                    out.append(finding("replay_test_missing", name, test, f"cited replay of {path} is not in the tree"))
                    continue
                if replay["group"] and group_of(groups, test) != replay["group"]:
                    out.append(finding("replay_test_unselected", name, test, f"counted group {replay['group']} no longer selects it"))
        reason = None if now["examples"] else instead_reason(now["version"])
        if was_examples.keys() == now_examples.keys() and was.get("reason") != reason:
            out.append(finding("reason_changed", name, detail=f"inventory {was.get('reason')} tree {reason}"))
        if now["published"] != was["published"]:
            out.append(finding("published_changed", name, detail=f"inventory {was['published']} tree {now['published']}"))
    if sorted(u["path"] for u in inventory.get("unboundExamples", [])) != unbound:
        out.append(finding("unbound_examples_changed", DOC_EXAMPLES, detail=f"tree {unbound}"))
    return out + check_instead(root, [r for r in rows if r["declaration"] in recorded], groups)


def retrace(root: Path, inventory, jobs=4):
    """Run every cited replay module again: a module that no longer opens the example, imports the producer or passes is named."""
    cited = {(r["declaration"], r["producerModule"], e["path"], x["test"]) for r in inventory.get("rows", [])
             for e in r["examples"] for x in e.get("replayedBy", [])}
    seen = trace(root, jobs=jobs, modules=sorted({c[3] for c in cited if (root / c[3]).is_file()}))
    out = []
    for name, module, path, test in sorted(cited):
        got = seen.get(test)
        if got is None:
            continue  # reported by check_inventory as replay_test_missing
        if path not in got["opened"] or module not in got["imported"]:
            out.append(finding("replay_lost", name, test, f"no longer opens {path} and imports {module} while it runs"))
        elif got["failed"] or got.get("error"):
            out.append(finding("replay_failing", name, test, f"{got['failed']} failing test(s) while replaying {path}"))
    return out


def check_links(root: Path):
    out = []
    for guide, line, target, path, exists in guide_links(root):
        scoped = "examples/" in target or "declarations/" in target
        if scoped and not exists:
            out.append(finding("guide_link_unresolved", f"{guide}:{line}", target, "relative link to an example or declaration file does not resolve"))
    return out


def _at(value, path):
    for part in path.split("."):
        value = value[int(part)] if isinstance(value, list) else value[part]
    return value


def _number(text):
    text = text.strip()
    return WORDS[text] if text in WORDS else int(text) if re.fullmatch(r"-?\d+", text) else text


def _arith(expression):
    expression = expression.replace("−", "-")
    if not re.fullmatch(r"[\d\s+\-()]+", expression):
        return None
    return eval(expression, {"__builtins__": {}}, {})  # digits, + - and parentheses only, checked above


def _value(example, paths):
    values = [_at(example, p) for p in paths]
    if len(values) == 1:
        v = values[0]
        return int(v) if isinstance(v, str) and re.fullmatch(r"-?\d+", v) else v
    return sum(int(v) for v in values)


def _unit_ok(unit, paths):
    if unit != "minor":
        return True
    return all(p.rsplit(".", 1)[1].endswith("Minor") for p in paths)


def restated_claims(root: Path, spec):
    """(location, example key, paths, restated value, unit) for every claim the guide makes. Missing anchors are findings."""
    guide = root / spec["guide"]
    lines = guide.read_text().splitlines()
    text = "\n".join(lines)
    claims, out = [], []
    table = spec.get("table")
    if table:
        try:
            start = lines.index(table["header"])
        except ValueError:
            out.append(finding("guide_claim_anchor_missing", spec["guide"], table["header"], "restated table header not found"))
            start = None
        if start is not None:
            if "minor units" not in table["header"] and table["unit"] == "minor":
                out.append(finding("guide_unit_mismatch", f"{spec['guide']}:{start + 1}", detail="table header no longer states minor units"))
            body = []
            for number in range(start + 2, len(lines)):
                if not lines[number].startswith("|"):
                    break
                body.append((number + 1, [c.strip() for c in lines[number].strip().strip("|").split("|")]))
            for row in table["rows"]:
                hit = next(((n, cells) for n, cells in body if cells[0].startswith(row["label"])), None)
                if hit is None:
                    out.append(finding("guide_claim_anchor_missing", spec["guide"], row["label"], "restated table row not found"))
                    continue
                number, cells = hit
                value = _number(cells[-1])
                claims.append((f"{spec['guide']}:{number}", row["example"], row["paths"], value, table["unit"]))
                # The guide's own arithmetic: every side of `a = b` in the first cell evaluates to the restated value.
                formula = re.search(r"`([^`]+)`", cells[0])
                if formula:
                    for side in formula.group(1).split("="):
                        got = _arith(side)
                        if got is not None and got != value:
                            out.append(finding("guide_arithmetic_mismatch", f"{spec['guide']}:{number}", side.strip(),
                                               f"evaluates to {got}, the row states {value}"))
    for prose in spec.get("prose", ()):
        match = re.search(prose["pattern"], text)
        if not match:
            out.append(finding("guide_claim_anchor_missing", spec["guide"], prose["pattern"], "restated sentence not found"))
            continue
        for index, paths in enumerate(prose["paths"], 1):
            number = text.count("\n", 0, match.start(index)) + 1
            claims.append((f"{spec['guide']}:{number}", prose["example"], paths, _number(match.group(index)), prose["unit"]))
    return claims, out


def _producer(root: Path, target):
    """The producer function from this tree's quant-engine, never a gefi_quant package imported from another tree."""
    module, function = target.split(":")
    engine = str((root / "services/quant-engine").resolve())
    package = sys.modules.get("gefi_quant")
    if package is not None and not str(Path(package.__file__).resolve()).startswith(engine + os.sep):
        for name in [m for m in sys.modules if m == "gefi_quant" or m.startswith("gefi_quant.")]:
            del sys.modules[name]
    if engine in sys.path:
        sys.path.remove(engine)
    sys.path.insert(0, engine)
    importlib.invalidate_caches()
    return getattr(importlib.import_module(module), function)


def check_claims(root: Path, specs=CLAIMS, run_producer=True):
    out = []
    for spec in specs:
        claims, missing = restated_claims(root, spec)
        out += missing
        examples, produced = {}, {}
        for key, meta in spec["examples"].items():
            examples[key] = json.loads((root / meta["path"]).read_text())
            if run_producer and meta.get("producer"):
                try:
                    produced[key] = {"input": examples[key]["input"], "expected": _producer(root, meta["producer"])(examples[key]["input"])}
                except Exception as error:  # a refusal is a finding, not a crash of the inventory
                    out.append(finding("producer_failed_on_example", meta["path"], meta["producer"], f"{type(error).__name__}: {error}"))
        stale_examples = set()
        for location, key, paths, value, unit in claims:
            example_path = spec["examples"][key]["path"]
            if not _unit_ok(unit, paths):
                out.append(finding("guide_unit_mismatch", location, ",".join(paths), f"guide states {unit} units; field is not a minor-unit amount"))
            try:
                expected = _value(examples[key], paths)
            except (KeyError, IndexError, ValueError, TypeError):
                out.append(finding("example_field_missing", example_path, ",".join(paths), f"restated at {location}"))
                continue
            if expected != value:
                out.append(finding("guide_restates_stale_value", location, ",".join(paths),
                                   f"guide states {value}; {example_path} has {expected}"))
            if key in produced and all(p.startswith("expected.") for p in paths):
                try:
                    observed = _value(produced[key], paths)
                except (KeyError, IndexError, ValueError, TypeError):
                    observed = "<absent>"
                if observed != expected:
                    if (example_path, paths) not in stale_examples:
                        stale_examples.add((example_path, paths))
                        out.append(finding("example_stale_against_producer", example_path, ",".join(paths),
                                           f"example has {expected}; producer {spec['examples'][key]['producer']} returns {observed}"))
                    out.append(finding("guide_stale_against_producer", location, ",".join(paths),
                                       f"guide states {value}; producer returns {observed}"))
    return out


def check(root: Path = ROOT, inventory=None, run_producer=True):
    if inventory is None:
        path = root / INVENTORY
        inventory = json.loads(path.read_text()) if path.is_file() else {"rows": []}
    return check_inventory(root, inventory) + check_links(root) + check_claims(root, run_producer=run_producer)


def report(findings):
    if not findings:
        return "model example inventory: no findings"
    lines = [f"model example inventory: {len(findings)} finding(s)"]
    for f in findings:
        lines.append(f"- {f['code']}: {f['subject']}" + (f" [{f['location']}]" if f["location"] else "") + (f" {f['detail']}" if f["detail"] else ""))
    return "\n".join(lines)


def _cell(text):
    return str(text).replace("|", "\\|").replace("\n", " ")


def markdown(inventory, findings, shown=50):
    """The job summary: what is out of date, then one line per declared version."""
    out = ["### Published model examples (informational)", ""]
    if findings:
        out += [f"**{len(findings)} out of date.** This does not block the merge. For a missing or changed row, run "
                "`python3 ci/model_example_inventory.py generate` from `platform/`.", ""]
        for f in findings[:shown]:
            out.append(f"- `{f['code']}` `{f['subject']}`" + (f" [{f['location']}]" if f["location"] else "") + (f": {f['detail']}" if f["detail"] else ""))
        if len(findings) > shown:
            out.append(f"- and {len(findings) - shown} more; the step's log lists all of them")
    else:
        out.append("Every declared version has a current row, and the checked guide numbers and links hold.")
    out += ["", "<details><summary>Each declared version</summary>", "",
            "\"Matched\" is the result of the replay tests when the inventory was generated.", "",
            "| Version | Example executed | Fixture | SHA-256 | Matched |", "|---|---|---|---|---|"]
    for row in inventory["rows"]:
        if not row["examples"]:
            out.append(f"| {_cell(row['version'])} | no executable example | | | |")
        for example in row["examples"]:
            replays = example["replayedBy"]
            matched = "" if not replays else "no" if any(r["observed"]["failed"] for r in replays) else "yes"
            out.append(f"| {_cell(row['version'])} | {'yes' if replays else 'no'} | {_cell(example['path'])} | {example['sha256'][:12]} | {matched} |")
    return "\n".join(out + ["", "</details>", ""]) + "\n"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("command", choices=("generate", "check"))
    parser.add_argument("--root", type=Path, default=ROOT, help="platform/ directory of the tree to read")
    parser.add_argument("--jobs", type=int, default=os.cpu_count() or 2)
    parser.add_argument("--retrace", action="store_true", help="check: also run every cited replay module again (minutes)")
    parser.add_argument("--enforce", action="store_true", help=f"exit 1 on findings (also {ENFORCE}=1)")
    parser.add_argument("--summary", action="store_true", help="check: also append the report as Markdown to $GITHUB_STEP_SUMMARY")
    args = parser.parse_args(argv)
    root = args.root.resolve()
    if args.command == "generate":
        inventory = generate(root, trace(root, jobs=args.jobs))
        (root / INVENTORY).write_text(json.dumps(inventory, indent=1, sort_keys=False) + "\n")
        print(json.dumps(inventory["totals"]))
        return 0
    findings = check(root)
    if args.retrace:
        findings += retrace(root, json.loads((root / INVENTORY).read_text()), jobs=args.jobs)
    print(report(findings))
    if args.summary and os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as stream:
            stream.write(markdown(json.loads((root / INVENTORY).read_text()), findings))
    return 1 if findings and (args.enforce or os.environ.get(ENFORCE) == "1") else 0


if __name__ == "__main__":
    sys.exit(main())
