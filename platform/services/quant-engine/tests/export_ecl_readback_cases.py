"""Read-only GF-M81 consumer fixtures; never rewrites the registered study.

The five computed frozen outputs must still match their archived bytes as JSON.
The two additional wide-integer cases reuse #696's one-period, unit-PD/LGD
derivation: ECL = EAD exactly. They are serialization controls, not new scoring.
"""
from copy import deepcopy
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import platform
import sys

from gefi_quant.ecl import ecl
from reference_study import replay


def export():
    started = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    rows = replay("ecl-2026-12-04")
    cases = [{"id": row["id"], "input": row["input"], "output": row["observed"],
              "origin": "frozen_reference_replay"} for row in rows
             if row["observed"].get("computationStatus") == "computed"]
    for framework in ("cecl", "ifrs9"):
        data = deepcopy(next(c["input"] for c in cases if c["input"]["framework"] == framework))
        data.update(scenarios=[{"id": "base", "weight": "1"}], priorAllowances=[
            {"id": "wide", "allowanceMinor": "9007199254740995", "stage": None if framework == "cecl" else 1},
            {"id": "old", "allowanceMinor": "100", "stage": None if framework == "cecl" else 2},
        ])
        exposure = {"id": "wide", "eadMinor": ["9007199254740993"], "eirPpm": 0,
                    "marginalPd": {"base": ["1"]}, "lgd": {"base": ["1"]}}
        if framework == "ifrs9":
            data["policy"]["stageAssignment"] = "supplied"
            exposure.update(stage=2, originationLifetimePd=None, daysPastDue=0, creditImpaired=False)
        data["exposures"] = [exposure]
        cases.append({"id": f"{framework}-wide-minor", "input": data, "output": ecl(data),
                      "origin": "authored_serialization_control", "expectedAllowanceMinor": "9007199254740993"})
    data = deepcopy(next(c["input"] for c in cases if c["input"]["framework"] == "ifrs9"))
    data.update(periodsPerYear=12, scenarios=[{"id": "base", "weight": "1"}], priorAllowances=[])
    data["policy"]["stageAssignment"] = "supplied"
    for exposure, stage in zip(data["exposures"], (1, 2, 3)):
        exposure.update(eadMinor=["100"] * 24, eirPpm=0, marginalPd={"base": ["0.001"] * 24},
                        lgd={"base": ["0.5"] * 24}, stage=stage, originationLifetimePd=None,
                        daysPastDue=0, creditImpaired=stage == 3)
    cases.append({"id": "ifrs9-monthly-horizons", "input": data, "output": ecl(data),
                  "origin": "authored_serialization_control"})
    root = Path(__file__).resolve().parents[1]
    pins = {}
    for name in ("declarations/ecl-1.0.0.json", "gefi_quant/ecl.py",
                 "tests/reference_studies/ecl-2026-12-04-inputs.json",
                 "tests/reference_studies/ecl-2026-12-04-observed.json"):
        pins[name] = sha256((root / name).read_bytes()).hexdigest()
    return {"scope": "public_synthetic_numerical_readback", "startedAt": started,
            "completedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "python": sys.version, "platform": platform.platform(), "pins": pins, "cases": cases}


if __name__ == "__main__":
    json.dump(export(), sys.stdout, allow_nan=False, sort_keys=True, separators=(",", ":"))
    print()
