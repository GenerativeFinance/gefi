"""Raw synthetic dated-share inputs. No model imports or expected answers."""

from copy import deepcopy
from transaction_partial_cases import reference_cases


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
