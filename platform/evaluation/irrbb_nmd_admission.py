"""Re-execute the exact supplemental NMD study under its own reference plan."""

from hashlib import sha256
import json

from frozen_owner_study import STUDIES, frozen_report, study_split
from harness import Protocol, Sample
from record_irrbb_nmd_differences import PROFILE, compare

INPUT_DIGEST = "b1b64a62fb50711121b5130ac2da7790de834f7dedcc7cf21014f5e17fe7236c"
ARCHIVE_DIGEST = "0393ea302abff2ad89e89f2879993b922e267928ce67213c62ad212dda0d0c75"
DIFFERENCES_DIGEST = "89e4aea14309b80f1598d39a810d9c04d887c1191adb9dce50692d6946e3d0fd"
UNITS = {
    "results": "exact USD minor-unit EVE and NII, posted USD minor units, and zero rates in ppm",
    "behaviouralSensitivity": "posted USD minor-unit behavioural and contractual deltas",
    "repricingGap": "period buckets and posted USD minor units",
    "balanceSheetTreatment": "declared EVE and NII balance-sheet policy",
    "behaviouralAssumptions": "supplied behavioural-policy status",
    "supervisoryOutlierTest": "supervisory evaluation status",
    "computationStatus": "controlled computation outcome",
    "errorCode": "controlled input error code",
    "field": "controlled input field",
    "code": "controlled capability code",
}


def reference_split(cases):
    cutoff = "2026-12-31T00:00:00Z"  # Fixed synthetic as-of for the undated periodic grid.
    protocol = Protocol(
        PROFILE, "v1", "2025-01-01T00:00:00Z", "2025-07-01T00:00:00Z",
        "2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z", 0, tuple(case["id"] for case in cases),
        "Frozen public synthetic NMD stress cases using supplied behavioural policy.",
        "Supplied deposit rates, runoff, shocks and floors. No external market feeds or transaction costs.",
        "Declared periodic EVE maturity grid and NII horizon", "criterion comparisons",
        "session03-independent-nmd-survival-direct-pv-constant-nii-v1", (0,),
    )
    return study_split(protocol, [
        Sample(case["id"], case["id"], cutoff, cutoff, "2026-12-31T00:00:01Z", INPUT_DIGEST, (0,), 0)
        for case in cases
    ])


def run_irrbb_nmd_reference():
    raw = (STUDIES / f"{PROFILE}-differences.json").read_bytes()
    if sha256(raw).hexdigest() != DIFFERENCES_DIGEST:
        raise ValueError("archived NMD difference receipt changed")
    archived = json.loads(raw)
    report = frozen_report(PROFILE, INPUT_DIGEST, ARCHIVE_DIGEST, UNITS, reference_split, "GF-M82",
                           "gefi_quant.irrbb.irrbb")
    cases = [{"caseId": row["id"], "checks": [
        leaf for check in row["checks"]
        for leaf in compare(check["expected"], row["observed"][check["path"]], check["path"])
    ]} for row in report["observations"]]
    if cases != archived["cases"]:
        raise ValueError("fresh NMD comparisons differ from the exact owner receipt")
    numeric = sum("difference" in check for row in cases for check in row["checks"])
    structural = sum(len(row["checks"]) for row in cases) - numeric
    if numeric != archived["numericComparisons"] or structural != archived["structuralComparisons"]:
        raise ValueError("NMD comparison coverage differs from the exact owner receipt")
    for name, unit, count in (
        ("exact-numeric-comparisons", "exact numeric leaves", numeric),
        ("exact-structural-comparisons", "exact structural leaves", structural),
    ):
        report["metrics"][name] = {"unit": unit, "matched": count, "denominator": count}
    return {**report, "archived_differences_sha256": DIFFERENCES_DIGEST}
