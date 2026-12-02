"""Execute an independently authored spreadsheet in LibreOffice, then compare.

No model outputs/expected values are supplied to the workbook builder. This is
an optional local reference experiment, not a dependency of ordinary unit CI.
"""

import argparse
from copy import deepcopy
from datetime import datetime
from fractions import Fraction
import hashlib
import json
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile

from gefi_quant.accretion_forecast import accretion_dilution_forecast

ROOT = Path(__file__).parents[1]
NS = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def cached_workbook(path):
    with ZipFile(path) as archive:
        strings = []
        if "xl/sharedStrings.xml" in archive.namelist():
            strings = [
                "".join(x.itertext())
                for x in ET.fromstring(archive.read("xl/sharedStrings.xml")).findall(
                    "s:si", NS
                )
            ]
        book = ET.fromstring(archive.read("xl/workbook.xml"))
        relationships = {
            x.attrib["Id"]: x.attrib["Target"]
            for x in ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
        }
        sheets = {}
        formulas = []
        for sheet in book.findall("s:sheets/s:sheet", NS):
            rid = sheet.attrib[
                "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
            ]
            target = relationships[rid]
            part = (
                target.lstrip("/")
                if target.startswith("/")
                else str(PurePosixPath("xl") / target)
            )
            cells = {}
            for cell in ET.fromstring(archive.read(part)).findall(
                ".//s:sheetData/s:row/s:c", NS
            ):
                address = cell.attrib["r"]
                value = cell.find("s:v", NS)
                kind = cell.attrib.get("t")
                formula = cell.find("s:f", NS)
                if formula is not None:
                    formulas.append([sheet.attrib["name"], address, formula.text])
                if kind == "e":
                    raise AssertionError(
                        (
                            sheet.attrib["name"],
                            address,
                            value.text if value is not None else None,
                        )
                    )
                if kind == "inlineStr":
                    parsed = "".join(cell.find("s:is", NS).itertext())
                elif value is None:
                    parsed = None
                elif kind == "s":
                    parsed = strings[int(value.text)]
                elif kind == "d":
                    parsed = datetime.fromisoformat(value.text.replace("Z", "+00:00"))
                elif kind in ("str", "b"):
                    parsed = value.text if kind == "str" else value.text == "1"
                else:
                    parsed = float(value.text)
                cells[address] = parsed
            sheets[sheet.attrib["name"]] = cells
    return sheets, formulas


def fraction(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


def compare(sheets, result):
    rows = []
    book = sheets["Forecast"]
    forecast = result["forecast"]["periods"]
    for i, col in enumerate(("C", "D", "E")):
        actual = forecast[i]
        eps = result["periods"][i]
        exact = {
            14: int(actual["acquisitionInterestAccruedMinor"]),
            24: int(actual["incrementalPretaxAmortizationMinor"]),
            32: int(actual["reportedNetIncomePostedMinor"]),
            41: int(actual["closingCashMinor"]),
        }
        approximate = {
            45: fraction(actual["weightedAverageUnitsExact"]),
            46: fraction(eps["standaloneEps"]),
            47: fraction(eps["proFormaEps"]),
            49: fraction(eps["breakEvenFullPeriodAfterTaxSynergyMinor"]),
            50: Fraction(0),
        }
        approximate[48] = (
            fraction(eps["relativeChange"])
            if eps["relativeChange"] is not None
            else "n.a."
        )
        for row, expected in {**exact, **approximate}.items():
            value = book[f"{col}{row}"]
            if expected == "n.a.":
                assert value == expected, (col, row, value)
            else:
                tolerance = 0 if row in exact else 1e-12
                assert (
                    type(value) in (int, float)
                    and abs(value - float(expected)) <= tolerance
                ), (col, row, value, expected)
            rows.append(
                {
                    "cell": f"Forecast!{col}{row}",
                    "observedSpreadsheet": value,
                    "pythonExact": str(expected),
                    "absoluteTolerance": 0 if row in exact else 1e-12,
                }
            )
    return rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--node", required=True)
    parser.add_argument("--soffice", required=True)
    parser.add_argument("--scratch", required=True)
    parser.add_argument("--skill-dir", required=True)
    args = parser.parse_args()
    scratch = Path(args.scratch)
    scratch.mkdir(parents=True, exist_ok=True)
    fixtures = json.loads((ROOT / "tests/merger-forecast-fixtures.json").read_text())[
        "cases"
    ]
    native_version = subprocess.check_output(
        [args.soffice, "--version"], text=True
    ).strip()
    variants = [
        ("cash", 1, {}),
        ("stock", 2, {}),
        ("mixed", 3, {}),
        ("zero_buyer_income", 3, {"buyerIncome": 0}),
        ("negative_buyer_income", 3, {"buyerIncome": -10}),
        ("changed_synergy", 3, {"synergy": 12}),
        ("changed_fair_value", 3, {"fairValue": 101}),
        ("changed_book_value", 3, {"bookValue": 61}),
        (
            "half_even_ties",
            3,
            {"fairValue": 15, "bookValue": 0, "fairLife": 6, "bookLife": 6},
        ),
        ("missing_buyer_income", 3, {"buyerIncome": None}),
    ]
    order = [fixtures[1], fixtures[2], fixtures[0]]
    records = []
    final_native = None
    final_authored = None
    for name, case, overrides in variants:
        folder = scratch / name
        folder.mkdir(exist_ok=True)
        source = folder / "transaction-oracle.xlsx"
        destination = folder / "recalculated"
        destination.mkdir(exist_ok=True)
        options = {"case": case, "skipPreview": True, **overrides}
        authored = subprocess.run(
            [
                args.node,
                str(ROOT / "tests/build_transaction_oracle.mjs"),
                str(source),
                json.dumps(options),
            ],
            capture_output=True,
            text=True,
            timeout=30,
        )
        assert authored.returncode == 0, authored.stderr
        native = subprocess.run(
            [
                args.soffice,
                "-env:UserInstallation=file://" + str(scratch / "native-profile"),
                "--headless",
                "--convert-to",
                "xlsx",
                "--outdir",
                str(destination),
                str(source),
            ],
            capture_output=True,
            text=True,
            timeout=30,
        )
        assert native.returncode == 0, native.stderr
        recalculated = destination / source.name
        assert recalculated.is_file()
        sheets, formulas = cached_workbook(recalculated)
        assert formulas
        (folder / "execution.log").write_text(
            authored.stdout + authored.stderr + native.stdout + native.stderr
        )
        supplied = deepcopy(order[case - 1]["input"])
        if "buyerIncome" in overrides and overrides["buyerIncome"] is not None:
            supplied["periods"][0].update(
                buyerFullPeriodNetIncomeMinor=str(overrides["buyerIncome"]),
                buyerPostCloseNetIncomeMinor=str(overrides["buyerIncome"]),
            )
        if "synergy" in overrides:
            supplied["periods"][0]["fullPeriodAfterTaxSynergyMinor"] = str(
                overrides["synergy"]
            )
        if "fairValue" in overrides:
            supplied["transaction"]["allocation"]["assets"][0]["fairValueMinor"] = str(
                overrides["fairValue"]
            )
        if "fairLife" in overrides:
            supplied["transaction"]["allocation"]["assets"][0]["usefulLifeMonths"] = (
                overrides["fairLife"]
            )
        supplied["stepup"]["allocation"] = deepcopy(
            supplied["transaction"]["allocation"]
        )
        if "bookValue" in overrides:
            delta = overrides["bookValue"] - int(
                supplied["stepup"]["bookAssets"][0]["bookValueMinor"]
            )
            supplied["stepup"]["bookAssets"][0]["bookValueMinor"] = str(
                overrides["bookValue"]
            )
            supplied["stepup"]["bookEquityMinor"] = str(
                int(supplied["stepup"]["bookEquityMinor"]) + delta
            )
            supplied["transaction"]["target"]["bookAssetsMinor"] = str(
                int(supplied["transaction"]["target"]["bookAssetsMinor"]) + delta
            )
            supplied["transaction"]["target"]["bookEquityMinor"] = str(
                int(supplied["transaction"]["target"]["bookEquityMinor"]) + delta
            )
        if "bookLife" in overrides:
            supplied["stepup"]["bookAssets"][0]["remainingLifeMonths"] = overrides[
                "bookLife"
            ]
        if "bookValue" in overrides or "bookLife" in overrides:
            # This fixture's book charges are independently known for these controls.
            charges = [20, 21, 20] if overrides.get("bookValue") == 61 else [0, 0, 0]
            for period, charge in zip(supplied["periods"], charges):
                period["targetBookAmortizationIncludedMinor"] = str(charge)
        if name == "missing_buyer_income":
            for row in (32, 46, 47, 48, 49, 50):
                assert sheets["Forecast"][f"C{row}"] == "n.a."
            assert sheets["Forecast"]["C41"] == 481 and sheets["Forecast"]["E41"] == 454
            checks = [
                {
                    "missingInput": "Inputs!C30",
                    "unavailableCells": [
                        "Forecast!C" + str(r) for r in (32, 46, 47, 48, 49, 50)
                    ],
                    "independentCashPreserved": [481, 454],
                }
            ]
        else:
            checks = compare(
                sheets,
                accretion_dilution_forecast({"forecast": supplied, "splitEvents": []}),
            )
        if name == "mixed":
            final_native = recalculated
            final_authored = source
        records.append(
            {
                "variant": name,
                "case": case,
                "controls": overrides,
                "nativeExitCode": native.returncode,
                "xlsxSha256": hashlib.sha256(recalculated.read_bytes()).hexdigest(),
                "formulaSha256": hashlib.sha256(
                    json.dumps(formulas).encode()
                ).hexdigest(),
                "formulaCount": len(formulas),
                "checks": checks,
            }
        )
    target = ROOT / "tests/outputs/s03-transaction-oracle/transaction-oracle.xlsx"
    shutil.copyfile(final_authored, target)
    skill = Path(args.skill_dir) / "container_tools"
    formatter = [
        sys.executable,
        str(skill / "set_default_font.py"),
        str(target),
        "--middle",
        "--print-output",
        "Forecast",
        "--print-input",
        "Inputs",
        "--time-helpers",
        "Forecast!6:6",
    ]
    for _ in range(2):
        subprocess.run(formatter, check=True, capture_output=True, text=True)
    style = subprocess.run(
        [
            sys.executable,
            str(skill / "check_style.py"),
            str(target),
            "--middle",
            "--print-output",
            "Forecast",
            "--print-input",
            "Inputs",
            "--title",
            "Forecast!B2:H2",
            "--title",
            "Inputs!B2:G2",
            "--gutter",
            "Forecast!A",
            "--gutter",
            "Inputs!A",
            "--period-header",
            "Forecast!C7:E7",
            "--neutral-header",
            "Forecast!C7:E7",
            "--neutral-header",
            "Inputs!C7:G7",
        ],
        capture_output=True,
        text=True,
    )
    formula_check = subprocess.run(
        [
            sys.executable,
            str(skill / "check_formulas.py"),
            str(target),
            "--business-rule",
            "Forecast!C41:E41",
            "Cash roll-forward requires supported opening cash; a missing amount cannot be treated as zero.",
        ],
        capture_output=True,
        text=True,
    )
    assert style.returncode == 0, style.stdout + style.stderr
    assert formula_check.returncode == 0, formula_check.stdout + formula_check.stderr
    (target.parent / "style-check.json").write_text(style.stdout)
    (target.parent / "formula-check.txt").write_text(formula_check.stdout)
    output = {
        "scope": "partial_independent_spreadsheet_reference",
        "experimentStatus": "not_run",
        "status": "passed",
        "sourceRevision": subprocess.check_output(
            ["git", "rev-parse", "HEAD"], text=True
        ).strip(),
        "spreadsheetEngine": native_version,
        "builderEngine": "@oai/artifact-tool",
        "pythonVersion": sys.version,
        "inputFixtureSha256": hashlib.sha256(
            (ROOT / "tests/merger-forecast-fixtures.json").read_bytes()
        ).hexdigest(),
        "comparedCells": sum(
            len(r["checks"]) for r in records if r["variant"] != "missing_buyer_income"
        ),
        "numericComparisons": sum(
            type(check.get("observedSpreadsheet")) in (int, float)
            for record in records
            for check in record["checks"]
        ),
        "deliveredWorkbookSha256": hashlib.sha256(target.read_bytes()).hexdigest(),
        "nativeMixedWorkbookSha256": hashlib.sha256(
            final_native.read_bytes()
        ).hexdigest(),
        "nativeExportFormattingAttempt": {
            "status": "failed",
            "reason": "LibreOffice resave lacks the single Normal style expected by the bundled formatter",
            "delivery": "original authoring format retained; native copies independently recalculated",
        },
        "builderSha256": hashlib.sha256(
            (ROOT / "tests/build_transaction_oracle.mjs").read_bytes()
        ).hexdigest(),
        "savedStyleCheckExitCode": style.returncode,
        "savedFormulaCheckExitCode": formula_check.returncode,
        "variants": records,
        "limitations": [
            "Synthetic reference, no market calibration or investment utility",
            "Full-month closing reference only; leap-year/timing/split coverage remains in Python",
            "LibreOffice recalculation executed; Microsoft Excel was not executed",
            "Complete-workload proof unsupported",
        ],
    }
    (ROOT / "tests/transaction-spreadsheet-observed.json").write_text(
        json.dumps(output, indent=2) + "\n"
    )
    print(
        json.dumps(
            {
                "variants": len(records),
                "comparedCells": output["comparedCells"],
                "numericComparisons": output["numericComparisons"],
                "engine": native_version,
            }
        )
    )


if __name__ == "__main__":
    main()
