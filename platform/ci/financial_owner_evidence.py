"""Re-execute the owner queue, and optionally the independent spreadsheet oracle."""

import argparse
from collections import Counter
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
QUANT = ROOT / "services/quant-engine"
TESTS = QUANT / "tests"
OWNER_HEAD = "64921054d169028af02de2ead59499532ef2ac88"
RUN_SOURCE = "b2776483ac192326655159fa3f25f29ef13e4acf"
QUEUE = TESTS / "session03-transaction-observed.json"
ORACLE = TESTS / "transaction-spreadsheet-observed.json"
WORKBOOK = TESTS / "outputs/s03-transaction-oracle/transaction-oracle.xlsx"
INPUTS = TESTS / "merger-forecast-fixtures.json"
BUILDER = TESTS / "build_transaction_oracle.mjs"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def run(*args):
    return subprocess.run(args, cwd=ROOT, check=True, capture_output=True, timeout=60).stdout


def git(*args):
    return run("git", *args)


def digest(content):
    return sha256(content).hexdigest()


def historical_record(path):
    content = path.read_bytes()
    relative = path.relative_to(ROOT)
    require(content == git("show", f"{OWNER_HEAD}:platform/{relative}"),
            f"historical owner artifact changed: {relative}")
    data = json.loads(content)
    require(data["sourceRevision"] == RUN_SOURCE and data["status"] == "passed"
            and data["experimentStatus"] == "not_run", f"invalid owner record: {relative}")
    return data


def validate_cases(rows, recorded):
    require(rows == recorded["cases"], "candidate observations differ from owner receipt")
    keys = {(row["component"], row["caseId"]) for row in rows}
    counts = Counter(component for component, _ in keys)
    require(len(rows) == len(keys) == recorded["fixtureCasesReplayed"] == 154
            and len(counts) == recorded["componentsReplayed"] == 39
            and all(row["inputUnchanged"] is True and row["fullRecordedObservationMatched"] is True
                    for row in rows), "incomplete, duplicate, or failed owner replay")
    return dict(sorted(counts.items()))


def verify_spreadsheet(record, cached_workbook):
    for path, key, revision in [(WORKBOOK, "deliveredWorkbookSha256", OWNER_HEAD),
                                (INPUTS, "inputFixtureSha256", RUN_SOURCE),
                                (BUILDER, "builderSha256", RUN_SOURCE)]:
        content = path.read_bytes()
        require(digest(content) == record[key], f"spreadsheet digest differs: {path.name}")
        require(content == git("show", f"{revision}:platform/{path.relative_to(ROOT)}"),
                f"spreadsheet inputs changed since recorded execution: {path.name}")
    sheets, formulas = cached_workbook(WORKBOOK)
    mixed = next(row for row in record["variants"] if row["variant"] == "mixed")
    compare_cells(sheets, mixed)
    return {
        "historicalEngine": record["spreadsheetEngine"],
        "historicalVariantCount": len(record["variants"]),
        "historicalComparedCells": record["comparedCells"],
        "historicalNumericComparisons": record["numericComparisons"],
        "deliveredFormulaCount": len(formulas),
        "deliveredFormulaSha256": digest(json.dumps(formulas).encode()),
        "deliveredWorkbookSha256": record["deliveredWorkbookSha256"],
        "inputFixtureSha256": record["inputFixtureSha256"],
        "builderSha256": record["builderSha256"],
        "freshRecalculation": {"status": "not_run"},
    }


def compare_cells(sheets, variant):
    refs = set()
    numeric = 0
    for comparison in variant["checks"]:
        if "missingInput" in comparison:
            require(sheets["Inputs"].get("C30") is None, "missing input was filled")
            for cell in comparison["unavailableCells"]:
                sheet, address = cell.split("!")
                require(sheets[sheet][address] == "n.a.", f"missing value filled at {cell}")
            require([sheets["Forecast"][cell] for cell in ("C41", "E41")]
                    == comparison["independentCashPreserved"], "independent cash changed")
            continue
        cell = comparison["cell"]
        require(cell not in refs, f"duplicate cell: {cell}")
        refs.add(cell)
        sheet, address = cell.split("!")
        actual = sheets[sheet][address]
        expected = comparison["pythonExact"]
        if expected == "n.a.":
            require(actual == expected, f"undefined ratio changed at {cell}")
            continue
        tolerance = comparison["absoluteTolerance"]
        require(tolerance in (0, 1e-12) and type(actual) in (int, float)
                and abs(actual - float(Fraction(expected))) <= tolerance
                and abs(actual - comparison["observedSpreadsheet"]) <= tolerance,
                f"recalculated cell differs at {cell}")
        numeric += 1
    return len(refs), numeric


def recalculate(record, cached_workbook, args, output_folder):
    engine = run(args.soffice, "--version").decode().strip()
    require(engine == record["spreadsheetEngine"], "spreadsheet engine version differs from reference")
    artifact_tool = args.node_modules.resolve() / "@oai/artifact-tool/package.json"
    version = json.loads(artifact_tool.read_bytes())["version"]
    variants = []
    with TemporaryDirectory(prefix="gefi-oracle-") as scratch:
        scratch = Path(scratch)
        (scratch / "node_modules").symlink_to(args.node_modules.resolve(), target_is_directory=True)
        for source in (BUILDER, INPUTS):
            shutil.copyfile(source, scratch / source.name)
        for row in record["variants"]:
            folder = scratch / row["variant"]
            converted = folder / "recalculated"
            converted.mkdir(parents=True)
            original = folder / WORKBOOK.name
            options = {"case": row["case"], "skipPreview": True, **row["controls"]}
            run(args.node, str(scratch / BUILDER.name), str(original), json.dumps(options))
            run(args.soffice, f"-env:UserInstallation={(scratch / 'profile').as_uri()}",
                "--headless", "--convert-to", "xlsx", "--outdir", str(converted), str(original))
            recalculated = converted / original.name
            sheets, formulas = cached_workbook(recalculated)
            formula_digest = digest(json.dumps(formulas).encode())
            require(len(formulas) == row["formulaCount"] > 0 and formula_digest == row["formulaSha256"],
                    f"formula identity differs for {row['variant']}")
            cells, numeric = compare_cells(sheets, row)
            preserved = output_folder / f"{row['variant']}.xlsx"
            shutil.copyfile(recalculated, preserved)
            variants.append({"variant": row["variant"], "comparedCells": cells,
                             "numericComparisons": numeric, "formulaSha256": formula_digest,
                             "formulaCount": len(formulas), "workbookSha256": digest(preserved.read_bytes())})
    require(len(variants) == 10
            and sum(row["comparedCells"] for row in variants) == record["comparedCells"] == 270
            and sum(row["numericComparisons"] for row in variants) == record["numericComparisons"] == 268,
            "spreadsheet comparison coverage differs from owner record")
    return {"status": "passed", "engine": engine, "artifactToolVersion": version, "variants": variants}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--soffice")
    parser.add_argument("--node", default="node")
    parser.add_argument("--node-modules", type=Path)
    args = parser.parse_args()
    require(not sys.flags.optimize, "owner replay requires Python assertions")
    require(bool(args.soffice) == bool(args.node_modules), "provide both spreadsheet backend arguments")
    require(not git("status", "--porcelain"), "financial evidence requires a clean candidate")
    source = git("rev-parse", "HEAD").decode().strip()
    git("merge-base", "--is-ancestor", OWNER_HEAD, source)
    git("merge-base", "--is-ancestor", RUN_SOURCE, OWNER_HEAD)
    sys.path[:0] = [str(QUANT), str(TESTS)]
    from queue_replay import replay
    from record_transaction_oracle import cached_workbook

    queue = historical_record(QUEUE)
    oracle = historical_record(ORACLE)
    require(len(queue["artifactSha256"]) >= 39, "missing owner fixture inventory")
    for relative, expected in queue["artifactSha256"].items():
        content = (ROOT / relative).read_bytes()
        require(digest(content) == expected
                and content == git("show", f"{OWNER_HEAD}:platform/{relative}"),
                f"owner evidence missing or substituted: {relative}")
    rows = replay()
    counts = validate_cases(rows, queue)
    spreadsheet = verify_spreadsheet(oracle, cached_workbook)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    if args.soffice:
        folder = args.out.parent / "recalculated-workbooks"
        folder.mkdir()
        spreadsheet["freshRecalculation"] = recalculate(oracle, cached_workbook, args, folder)
    require(not git("status", "--porcelain") and git("rev-parse", "HEAD").decode().strip() == source,
            "financial candidate changed during validation")
    summary = {
        "scope": "public_synthetic_owner_numerical_conformance", "status": "passed",
        "experimentStatus": "not_run", "proof": "not_run", "privacy": "not_run",
        "sourceRevision": source, "ownerPublicationRevision": OWNER_HEAD,
        "historicalSourceRevision": RUN_SOURCE, "python": sys.version,
        "ownerFixtureDigests": queue["artifactSha256"],
        "ownerReplayDriverSha256": digest((TESTS / "queue_replay.py").read_bytes()),
        "ownerSourceTreeSha256": digest(git("ls-tree", "-r", "HEAD", "packages/calc", "services/quant-engine")),
        "components": counts, "cases": rows, "spreadsheet": spreadsheet,
    }
    with args.out.open("x") as file:
        json.dump(summary, file, indent=2)
    print(json.dumps({"sourceRevision": source, "components": len(counts), "cases": len(rows),
                      "freshSpreadsheet": spreadsheet["freshRecalculation"]["status"]}))


if __name__ == "__main__":
    main()
