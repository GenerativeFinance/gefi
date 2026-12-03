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
STUDIES = json.loads(Path(__file__).with_name("financial-owner-studies.json").read_bytes())
PUBLISHED = "published-2026-12-02"
EXTENDED = "extended-2026-12-03"
OWNER_HEAD = STUDIES[PUBLISHED]["publication"]
RUN_SOURCE = STUDIES[PUBLISHED]["historicalSource"]
QUEUE = TESTS / STUDIES[PUBLISHED]["record"]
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


def retained_bytes(path, publication):
    relative = path.relative_to(ROOT)
    content = path.read_bytes()
    require(content == git("show", f"{publication}:platform/{relative}"),
            f"historical owner artifact changed: {relative}")
    return content


def historical_record(path, study=STUDIES[PUBLISHED]):
    data = json.loads(retained_bytes(path, study["publication"]))
    require(data["sourceRevision"] == study["historicalSource"] and data["status"] == "passed"
            and data["experimentStatus"] == "not_run", f"invalid owner record: {path.name}")
    return data


def validate_cases(rows, recorded, study=STUDIES[PUBLISHED]):
    require(rows == recorded["cases"], "candidate observations differ from owner receipt")
    keys = {(row["component"], row["caseId"]) for row in rows}
    counts = Counter(component for component, _ in keys)
    require(len(rows) == len(keys) == recorded["fixtureCasesReplayed"] == study["outputs"]
            and len(counts) == recorded["componentsReplayed"] == study["components"]
            and all(row["inputUnchanged"] is True and row["fullRecordedObservationMatched"] is True
                    for row in rows), "incomplete, duplicate, or failed owner replay")
    return dict(sorted(counts.items()))


def retained_observations(rows, publication):
    """Preserve exact full values from the fixtures just replayed by the owner."""
    dual = {"cash-flow", "runway", "working-capital"}
    cache = {}
    observations = []

    def component_cases(component):
        if component in dual:
            path = ROOT / f"packages/calc/fixtures/{component}-observed.json"
            record = json.loads(retained_bytes(path, publication))
            cases = {row["id"]: (row["input"], row["observedPython"]) for row in record["cases"]}
            if component == "working-capital":
                item = record["collections"]
                cases["collection-schedule"] = (item["input"], item["observedPython"])
            return cases
        if component == "accretion-dated-forecast":
            path = TESTS / "dated-share-spreadsheet-observed.json"
            record = json.loads(retained_bytes(path, publication))
            return {row["id"]: (row["input"], row["observed"]) for row in record["variants"]}
        if component == "cash-artifact-producer":
            path = TESTS / "cash-artifact-producer-fixtures.json"
            record = json.loads(retained_bytes(path, publication))
            require(record["realRunAdmitted"] is False, "cash producer fixtures claim admission")
            return {row["id"]: (row["producerInput"], row["artifact"]) for row in record["cases"]}
        path = TESTS / f"{component}-observed.json"
        record = json.loads(retained_bytes(path, publication))
        return {row["id"]: (row["input"], row["observed"]) for row in record["cases"]}

    for row in rows:
        component = row["component"]
        if component not in cache:
            cache[component] = component_cases(component)
        supplied, result = cache[component][row["caseId"]]
        observations.append({**row, "input": supplied, "observed": result})
    return observations


def extended_spreadsheets(study, cached_workbook):
    historical = []
    for name, variants, comparisons in (("partial-period", 18, 977), ("dated-share", 8, 488)):
        path = TESTS / f"{name}-spreadsheet-observed.json"
        record = json.loads(retained_bytes(path, study["publication"]))
        git("merge-base", "--is-ancestor", record["sourceRevision"], study["publication"])
        require(record["status"] == "passed" and record["experimentStatus"] == "not_run"
                and record["microsoftExcelExecuted"] is False and record["inputOnlyBuilder"] is True
                and record["spreadsheetEngine"].startswith("LibreOfficeDev ")
                and len(record["variants"]) == variants == len({row["id"] for row in record["variants"]})
                and record["comparedCells"] == comparisons == sum(len(row["checks"]) for row in record["variants"]),
                f"invalid historical spreadsheet study: {name}")
        for row in record["variants"]:
            artifact = QUANT / row["nativeArtifact"]
            require(digest(retained_bytes(artifact, study["publication"])) == row["nativeWorkbookSha256"],
                    f"historical workbook bytes differ: {row['id']}")
            _, formulas = cached_workbook(artifact)
            require(formulas and digest(json.dumps(formulas).encode()) == row["formulaSha256"],
                    f"historical formula identity differs: {row['id']}")
        historical.append({"study": name, "sourceRevision": record["sourceRevision"],
                           "engine": record["spreadsheetEngine"], "variants": variants,
                           "comparedCells": comparisons, "recordSha256": digest(path.read_bytes())})
    return {"historicalStudies": historical, "freshRecalculation": {"status": "not_run"}}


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
    parser.add_argument("--study", choices=STUDIES, default=PUBLISHED)
    parser.add_argument("--soffice")
    parser.add_argument("--node", default="node")
    parser.add_argument("--node-modules", type=Path)
    args = parser.parse_args()
    require(not sys.flags.optimize, "owner replay requires Python assertions")
    require(bool(args.soffice) == bool(args.node_modules), "provide both spreadsheet backend arguments")
    require(not git("status", "--porcelain"), "financial evidence requires a clean candidate")
    source = git("rev-parse", "HEAD").decode().strip()
    study = STUDIES[args.study]
    git("merge-base", "--is-ancestor", study["publication"], source)
    git("merge-base", "--is-ancestor", study["historicalSource"], study["publication"])
    require(args.study == PUBLISHED or not args.soffice, "fresh workbook mode is for the published study")
    sys.path[:0] = [str(QUANT), str(TESTS)]
    from queue_replay import replay
    from record_transaction_oracle import cached_workbook

    queue = historical_record(TESTS / study["record"], study)
    require(args.study == PUBLISHED or queue["replayProfile"] == args.study, "owner replay profile mismatch")
    require(len(queue["artifactSha256"]) >= study["components"], "missing owner fixture inventory")
    for relative, expected in queue["artifactSha256"].items():
        content = retained_bytes(ROOT / relative, study["publication"])
        require(digest(content) == expected, f"owner evidence missing or substituted: {relative}")
    if args.study == PUBLISHED:
        rows = replay()
        oracle = historical_record(ORACLE)
        spreadsheet = verify_spreadsheet(oracle, cached_workbook)
        extra = {}
    else:
        rows = replay(args.study)
        spreadsheet = extended_spreadsheets(study, cached_workbook)
        extra = {"observations": retained_observations(rows, study["publication"])}
    counts = validate_cases(rows, queue, study)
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
        "sourceRevision": source, "ownerPublicationRevision": study["publication"],
        "historicalSourceRevision": study["historicalSource"], "study": args.study, "python": sys.version,
        "ownerFixtureDigests": queue["artifactSha256"],
        "ownerReplayDriverSha256": digest((TESTS / "queue_replay.py").read_bytes()),
        "ownerSourceTreeSha256": digest(git("ls-tree", "-r", "HEAD", "packages/calc", "services/quant-engine")),
        "components": counts, "cases": rows, "spreadsheet": spreadsheet, **extra,
    }
    with args.out.open("x") as file:
        json.dump(summary, file, indent=2)
    print(json.dumps({"sourceRevision": source, "components": len(counts), "cases": len(rows),
                      "freshSpreadsheet": spreadsheet["freshRecalculation"]["status"]}))


if __name__ == "__main__":
    main()
