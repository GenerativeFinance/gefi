"""Summarize actual archived numeric differences without creating oracle answers."""
import argparse
from decimal import Decimal
from hashlib import sha256
import json
from pathlib import Path
import re
import sys

parser = argparse.ArgumentParser()
parser.add_argument("profile")
args = parser.parse_args()
if sys.flags.optimize or not re.fullmatch(r"[a-z0-9-]{1,90}", args.profile):
    raise ValueError("valid profile and assertions required")
folder = Path(__file__).with_name("reference_studies")
source = folder/(args.profile+"-observed.json")
data = json.loads(source.read_text())
assert data["status"] == "passed"
target = folder/(args.profile+"-differences.json")
if target.exists():
    raise ValueError("retain the existing difference receipt; version the next study")
rows = []
for case in data["cases"]:
    for check in case["checks"]:
        actual = case["observed"]
        for part in check["path"].split("."):
            actual = actual[int(part)] if isinstance(actual,list) else actual[part]
        expected = check["expected"]
        if type(expected) not in (int,float) or type(actual) not in (int,float):
            assert actual == expected
            continue
        difference = Decimal(str(actual))-Decimal(str(expected))
        tolerance = Decimal(str(check.get("absoluteTolerance",0)))
        assert abs(difference) <= tolerance
        rows.append({"caseId":case["id"],"path":check["path"],"expected":expected,"observed":actual,
                     "observedMinusExpected":str(difference),"absoluteTolerance":str(tolerance)})
result = {"sourceRevision":data["sourceRevision"],"profile":args.profile,"status":"passed",
          "observedArtifactSha256":sha256(source.read_bytes()).hexdigest(),"inputSha256":data["inputSha256"],
          "command":[sys.executable,str(Path(__file__).resolve()),args.profile],
          "recorderSha256":sha256(Path(__file__).read_bytes()).hexdigest(),"python":sys.version,
          "numericComparisons":len(rows),"comparisons":rows}
target.write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps({"profile":args.profile,"numericComparisons":len(rows),"status":"passed"}))
