"""Record actual controlled/uncontrolled exceptions without inventing outputs."""

import argparse
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import platform
import subprocess
import sys
from gefi_quant.cash import NumericalError
from gefi_quant.merger_accrual import merger_accrual_forecast
from gefi_quant.accretion_dated import accretion_dilution_dated_forecast
from gefi_quant.merger_forecast import merger_forecast
from numerical_validation_cases import validation_cases, action_validation_cases

ROOT=Path(__file__).parents[1]
FUNCTIONS={"accrual":merger_accrual_forecast,"dated":accretion_dilution_dated_forecast,"merger":merger_forecast}


def observe(case):
    supplied=deepcopy(case["input"])
    try:
        output=FUNCTIONS[case["model"]](supplied)
        observation={"exceptionType":None,"errorCode":None,"returnedComputationStatus":output.get("computationStatus")}
    except Exception as error:
        observation={"exceptionType":type(error).__name__,"errorCode":error.code if isinstance(error,NumericalError) else None,"message":str(error)}
    return {**case,"observed":observation,"unit":"domain_error_code","inputUnchanged":supplied==case["input"],"matched":observation["exceptionType"]=="NumericalError" and observation["errorCode"]==case["expectedErrorCode"] and supplied==case["input"]}


def main():
    p=argparse.ArgumentParser();p.add_argument("--output",required=True);p.add_argument("--require-pass",action="store_true");p.add_argument("--suite",choices=("core","debt-actions"),default="core");a=p.parse_args()
    rows=[observe(c) for c in (action_validation_cases() if a.suite=="debt-actions" else validation_cases())]
    record={"scope":"partial_numerical_input_validation","suite":a.suite,"status":"passed" if all(r["matched"] for r in rows) else "failed","experimentStatus":"not_run","sourceRevision":subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip(),"pythonVersion":sys.version,"os":platform.platform(),"command":[sys.executable,*sys.argv],"sourceFilesSha256":{name:hashlib.sha256((ROOT/name).read_bytes()).hexdigest() for name in ("gefi_quant/merger_forecast.py","gefi_quant/merger_accrual.py","gefi_quant/accretion_dated.py","tests/numerical_validation_cases.py","tests/record_numerical_validation.py")},"cases":rows}
    Path(a.output).write_text(json.dumps(record,indent=2)+"\n")
    print(json.dumps({"status":record["status"],"cases":len(rows),"matched":sum(r["matched"] for r in rows)}))
    if a.require_pass:assert record["status"]=="passed"


if __name__=="__main__":main()
