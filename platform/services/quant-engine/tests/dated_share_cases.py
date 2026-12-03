"""Raw synthetic dated-share inputs. No model imports or expected answers."""

from copy import deepcopy
from transaction_partial_cases import reference_cases
import json
from pathlib import Path


def reference_dated_cases():
    raw = reference_cases()
    cases = []
    for identity,index,date,numerator,denominator in [
        ("midperiod_split_after_close",0,"2026-01-20",2,1),
        ("split_before_close",0,"2026-01-10",2,1),
        ("leap_close_and_split",1,"2024-02-29",2,1),
        ("reverse_split_at_report_boundary",0,"2026-02-01",2,3),
        ("year_end_split",3,"2024-12-31",2,1),
        ("no_split_control",0,None,1,1),
        ("zero_baseline_dated_split",0,"2026-01-20",2,1),
        ("negative_baseline_dated_split",0,"2026-01-20",2,1),
    ]:
        supplied = deepcopy(raw[index]["input"])
        supplied.update(shareTimingPolicy="actual_days_prospective_split_units_no_retrospective_restatement",sourceIdentities={"transaction":"synthetic-deal-1","standalone":"synthetic-earnings-1","financing":"synthetic-loan-1"},splitEvents=[{"date":date,"numerator":numerator,"denominator":denominator}] if date else [])
        if identity.startswith("zero_"): supplied["forecast"]["periods"][0]["buyerFullPeriodNetIncomeMinor"]="0"
        if identity.startswith("negative_"): supplied["forecast"]["periods"][0]["buyerFullPeriodNetIncomeMinor"]="-10"
        cases.append({"id":identity,"input":supplied})
    return cases


def reference_sensitivity_cases():
    grids=json.loads(Path(__file__).with_name("accretion-sensitivity-fixtures.json").read_text())["cases"]
    result=[]
    for i,case in enumerate(grids):
        sensitivity=deepcopy(case["input"])
        sensitivity["splitEvents"]=[{"date":"2026-01-16","numerator":2,"denominator":1}]
        result.append({"id":"dated-"+case["id"],"input":{"sensitivity":sensitivity,"shareTimingPolicy":"actual_days_prospective_split_units_no_retrospective_restatement","sourceIdentities":{"transaction":"synthetic-deal-1","standalone":"synthetic-earnings-1","financing":"synthetic-loan-1"}},"expected":{"cellCount":8,"computedCellCount":8 if i==0 else 4,"blockedCellCount":0 if i==0 else 4}})
    return {"cases":result}
