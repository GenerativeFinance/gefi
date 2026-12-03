"""Execute input-only workbook formulas in LibreOffice; compare after execution.

Ordinary unit tests replay the saved evidence without requiring a native office
installation. This command performs the actual bounded native reference study.
It is not a registered full GF-M experiment or Microsoft Excel execution.
"""

import argparse
from copy import deepcopy
from datetime import date
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import platform
import shutil
import subprocess
import sys

from gefi_quant.accretion_forecast import accretion_dilution_forecast
from gefi_quant.merger import merger
from record_transaction_oracle import cached_workbook, fraction
from transaction_partial_cases import reference_cases

ROOT = Path(__file__).parents[1]


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def compare_partial(sheets, supplied, result):
    """Record every comparison, including exact observed differences and units."""
    book = sheets["Forecast"]
    checks = []

    def check(cell, expected, unit, tolerance=0):
        observed = book[cell]
        if isinstance(expected, str):
            difference = None
            assert observed == expected, (cell, observed, expected)
        else:
            assert type(observed) in (int, float), (cell, observed, expected)
            difference = Fraction(str(observed)) - Fraction(expected)
            assert abs(difference) <= Fraction(str(tolerance)), (cell, observed, expected, difference)
        checks.append({"cell":"Forecast!"+cell,"observedSpreadsheet":observed,"observedPythonExact":str(expected),"differenceSpreadsheetMinusPythonExact":str(difference) if difference is not None else None,"absoluteTolerance":tolerance,"unit":unit})

    forecast = result["forecast"]
    if forecast["periods"] is None:
        closing = merger(supplied["forecast"]["transaction"])
        check("H12", int(closing["fundingGapMinor"]), "currency_minor")
        check("H11", "n.a.", "currency_minor")
        for col in ("C","D","E")[:len(supplied["forecast"]["periods"])]:
            for row in (14,32,41,47,51):
                check(f"{col}{row}", "n.a.", "unavailable")
        return checks

    check("H11", int(forecast["closing"]["closingBalanceSheet"]["cashMinor"]), "currency_minor")
    for i, actual in enumerate(forecast["periods"]):
        col = ("C","D","E")[i]
        debt = forecast["acquisitionDebtSchedule"]["periods"][i]
        facility = debt["facilities"][0]
        exact = {
            14:int(actual["acquisitionInterestAccruedMinor"]),
            15:int(facility["mandatoryPrincipalPaidMinor"]),
            16:int(actual["acquisitionDebtClosingMinor"]),
            24:int(actual["incrementalPretaxAmortizationMinor"]),
            41:int(actual["closingCashMinor"]),
            51:int(actual["reportedNetIncomePostedMinor"]),
            56:int(actual["postCloseOperatingCashPostedMinor"]),
            57:int(actual["fundingShortfallMinor"]),
        }
        for row, expected in exact.items():
            check(f"{col}{row}", expected, "currency_minor")
        for row, key in [(32,"reportedNetIncomeExactMinor"),(54,"postCloseNetIncomeExcludingAlreadyBookedClosingFeesExactMinor"),(55,"postCloseOperatingCashBeforeAcquisitionDebtExactMinor")]:
            check(f"{col}{row}", fraction(actual[key]), "currency_minor", 1e-12)
        check(f"{col}53", fraction(actual["ownedPeriodFraction"]), "owned_days/reporting_days", 1e-12)
        dp = supplied["forecast"]["acquisitionDebt"]["periods"][i]
        check(f"{col}9", (date.fromisoformat(dp["endExclusive"])-date.fromisoformat(dp["startDate"])).days, "days")
        check(f"{col}58", "blocked_debt_funding" if int(actual["fundingShortfallMinor"]) else "computed_provisional", "status")
        if result["periods"] is not None:
            eps = result["periods"][i]
            for row, key, unit in [(45,"weightedAverageUnits","weighted_shares"),(46,"standaloneEps","currency_minor/share"),(47,"proFormaEps","currency_minor/share"),(49,"breakEvenFullPeriodAfterTaxSynergyMinor","currency_minor"),(50,"breakEvenEpsResidual","currency_minor/share")]:
                check(f"{col}{row}", fraction(eps[key]), unit, 1e-12)
            check(f"{col}48", fraction(eps["relativeChange"]) if eps["relativeChange"] is not None else "n.a.", "ratio", 1e-12)
    for i in range(len(forecast["periods"]),len(supplied["forecast"]["periods"])):
        col = ("C","D","E")[i]
        check(f"{col}58", "uncomputed", "status")
        for row in (14,16,32,41,47,51):
            check(f"{col}{row}", "n.a.", "unavailable")
    return checks


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--node", required=True)
    parser.add_argument("--soffice", required=True)
    parser.add_argument("--scratch", required=True)
    parser.add_argument("--skill-dir", required=True)
    parser.add_argument("--dated-shares", action="store_true")
    args = parser.parse_args()
    scratch = Path(args.scratch).resolve()
    scratch.mkdir(parents=True,exist_ok=True)
    study = "dated-share" if args.dated_shares else "partial-period"
    output = ROOT/("tests/outputs/s03-"+study+"-oracle")
    output.mkdir(parents=True,exist_ok=True)
    commands = []

    def run(command):
        result = subprocess.run(command,capture_output=True,text=True,timeout=60)
        commands.append({"command":command,"exitCode":result.returncode,"stdout":result.stdout,"stderr":result.stderr})
        assert result.returncode == 0, commands[-1]
        return result.stdout.strip()

    engine = run([args.soffice,"--version"])
    records = []
    cases = reference_cases()
    evaluate = accretion_dilution_forecast
    input_generation = Path(__file__).with_name("transaction_partial_cases.py")
    if args.dated_shares:
        from dated_share_cases import reference_dated_cases
        from gefi_quant.accretion_dated import accretion_dilution_dated_forecast
        cases = reference_dated_cases()
        evaluate = accretion_dilution_dated_forecast
        input_generation = Path(__file__).with_name("dated_share_cases.py")
    for case in cases:
        name = case["id"]
        folder = scratch/name
        folder.mkdir(exist_ok=True)
        input_path = folder/"input.json"
        input_path.write_text(json.dumps(case["input"],indent=2)+"\n")
        authored = folder/"transaction-oracle.xlsx"
        options = {"referenceInput":str(input_path),"skipPreview":name != cases[0]["id"]}
        run([args.node,str(ROOT/"tests/build_transaction_timing_oracle.mjs"),str(authored),json.dumps(options)])
        native_dir = folder/"recalculated"
        native_dir.mkdir(exist_ok=True)
        run([args.soffice,"-env:UserInstallation="+(scratch/"profile").as_uri(),"--headless","--convert-to","xlsx","--outdir",str(native_dir),str(authored)])
        native = native_dir/authored.name
        assert native.is_file(), name
        sheets, formulas = cached_workbook(native)
        before = deepcopy(case["input"])
        model = evaluate(case["input"])
        assert before == case["input"]
        checks = compare_partial(sheets,case["input"],model)
        saved = output/(name+"-native.xlsx")
        shutil.copyfile(native,saved)
        records.append({"id":name,"input":case["input"],"inputSha256":digest(input_path),"observed":model,"checks":checks,"nativeArtifact":str(saved.relative_to(ROOT)),"nativeWorkbookSha256":digest(saved),"authoredWorkbookSha256":digest(authored),"formulaSha256":hashlib.sha256(json.dumps(formulas).encode()).hexdigest(),"inputImmutability":True})
        if name == cases[0]["id"]:
            shutil.copyfile(authored,output/"transaction-oracle.xlsx")
            for sheet in ("forecast","inputs"):
                shutil.copyfile(folder/(sheet+"-preview.png"),output/(sheet+"-preview.png"))

    skill = Path(args.skill_dir)/"container_tools"
    target = output/"transaction-oracle.xlsx"
    run([sys.executable,str(skill/"set_default_font.py"),str(target),"--middle","--print-output","Forecast","--print-input","Inputs","--time-helpers","Forecast!6:6"])
    # Workbook is an extension of the preserved authoring layout. Only the
    # expanded ranges and their affected dependencies are checked/restyled.
    style = run([sys.executable,str(skill/"check_style.py"),str(target),"--title","Forecast!B2:H2","--title","Inputs!B2:G2","--gutter","Forecast!A","--gutter","Inputs!A","--period-header","Forecast!C7:E7","--result-body","Forecast!C58:E58"])
    formula_check = run([sys.executable,str(skill/"check_formulas.py"),str(target),"--business-rule","Forecast!C11:E60","Withhold subsequent debt, income, cash and EPS after unpaid mandatory debt service; never substitute zero for an uncomputed period."])
    (output/"style-check.json").write_text(style+"\n")
    (output/"formula-check.txt").write_text(formula_check+"\n")
    report = {"scope":"independent_partial_period_transaction_reference","status":"passed","experimentStatus":"not_run","sourceRevision":subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip(),"spreadsheetEngine":engine,"microsoftExcelExecuted":False,"pythonVersion":sys.version,"nodeVersion":run([args.node,"--version"]),"os":platform.platform(),"inputOnlyBuilder":True,"inputGenerationSha256":digest(Path(__file__).with_name("transaction_partial_cases.py")),"builderSha256":digest(Path(__file__).with_name("build_transaction_timing_oracle.mjs")),"evaluatorSha256":digest(__file__),"deliveredWorkbookSha256":digest(target),"comparedCells":sum(len(r["checks"]) for r in records),"variants":records,"commands":commands,"limitations":["Synthetic input-only reference, not market data or investment utility","One fixed-rate ACT/365F loan; no reserve, sweep, refinancing or new draw","Explicit first-full-month amortization, not inferred mid-month accounting policy","Splits at reporting starts here; arbitrary dated share changes are a separate numerical slice","LibreOfficeDev executed; Microsoft Excel was not executed","Full GF-M experiments remain not_run; complete-workload proof unsupported"]}
    report["scope"] = "independent_"+study.replace("-","_")+"_transaction_reference"
    report["inputGenerationSha256"] = digest(input_generation)
    if args.dated_shares:
        report["limitations"][3] = "One dated split per native reference; prospective actual-day units, no statutory retrospective restatement or cash issuance/repurchase"
    (ROOT/("tests/"+study+"-spreadsheet-observed.json")).write_text(json.dumps(report,indent=2)+"\n")
    print(json.dumps({"variants":len(records),"comparedCells":report["comparedCells"],"engine":engine}))


if __name__ == "__main__":
    main()
