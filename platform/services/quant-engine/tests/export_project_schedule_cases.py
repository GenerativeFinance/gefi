"""Public schedule-binding fixtures, not a new numerical/holdout evaluation.

Invoke unchanged producers; no coverage, interest or debt-tail calculations here.
The existing joint owner's delay keeps the phase/test/financing grid fixed.
"""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from gefi_quant.project_finance import project_finance
from gefi_quant.project_finance_sensitivity import _delayed
from gefi_quant.cash import NumericalError

base = json.loads((ROOT / "tests/project-finance-fixtures.json").read_text())["cases"][0]["input"]
delayed, dropped = _delayed(base, 1)
moved = deepcopy(delayed)
# A distinct, explicitly authored phase-grid candidate, not the joint delay.
# Financing dates stay fixed; no lender amendment or revised debt term is assumed.
moved["periods"][1]["phase"] = "construction"
missing = deepcopy(base)
del missing["dscrDefinition"]
try:
    project_finance(missing)
except NumericalError as error:
    missing_outcome = {"code": error.code, "field": error.field}
else:
    raise AssertionError("missing definition unexpectedly accepted")
rows = [{"id": name, "input": value, "output": project_finance(value)}
        for name, value in (("base", base), ("driver-delay-fixed-calendar", delayed), ("moved-modeled-operation-start", moved))]
print(json.dumps({"scope": "public_synthetic_schedule_contract_conformance", "python": sys.version,
                  "cases": rows, "missingDefinitionInput": missing, "missingDefinitionOutcome": missing_outcome,
                  "operatingDriversDropped": dropped,
                  "sources": {str(path.relative_to(ROOT)): hashlib.sha256(path.read_bytes()).hexdigest() for path in (
                      Path(__file__).resolve(), ROOT / "gefi_quant/project_finance.py",
                      ROOT / "gefi_quant/project_finance_sensitivity.py", ROOT / "gefi_quant/project_finance_joint_stress.py",
                      ROOT / "tests/project-finance-fixtures.json")}}, allow_nan=False))
