"""Generate exact producer fixtures and execute the pinned owner TS contract.

All tenant/run/attempt/manifest bindings here are explicitly synthetic fixtures.
No API, durable repository, upload, real receipt or model availability is changed.
"""

import argparse
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import platform
import subprocess
import sys

from gefi_quant.cash_artifact import cash_flow_artifact

ROOT=Path(__file__).parents[1]
OWNER_REVISION="7ed6f2bd44525042620777f2cd51a4810c85088c"
OWNER_FILES=["platform/packages/schemas/package.json","platform/packages/schemas/src/financial-cash-v1.ts","platform/packages/schemas/src/service-contracts.ts","platform/packages/schemas/src/domain/common.ts","platform/contracts/v1/service.schema.json"]


def sha(data): return hashlib.sha256(data).hexdigest()


def main():
    p=argparse.ArgumentParser();p.add_argument("--node",required=True);p.add_argument("--schema-node-modules",required=True);p.add_argument("--scratch",required=True);args=p.parse_args()
    scratch=Path(args.scratch).resolve();scratch.mkdir(parents=True,exist_ok=True)
    owner=scratch/"owner"
    digests={}
    for name in OWNER_FILES:
        data=subprocess.check_output(["git","show",OWNER_REVISION+":"+name])
        target=owner/name;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
        digests[name]=sha(data)
    modules=owner/"platform/packages/schemas/node_modules"
    if not modules.exists():modules.symlink_to(Path(args.schema_node_modules).resolve(),target_is_directory=True)
    source=subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip()
    environment={"pythonVersion":sys.version,"os":platform.platform(),"nodeVersion":subprocess.check_output([args.node,"--version"],text=True).strip()}
    envsha=sha(json.dumps(environment,sort_keys=True,separators=(",",":")).encode())
    engine=(ROOT/"gefi_quant/cash.py").read_bytes()
    source_fixtures=ROOT.parents[1]/"packages/calc/fixtures/cash-flow-v1.json"
    original=json.loads(source_fixtures.read_text())
    rows=[]
    for case in original["cases"]:
        bindings={"scope":{"tenantId":"s03-synthetic-contract-tenant","projectId":"s03-synthetic-contract-project"},"runId":"fixture-run-"+case["id"],"attemptId":"fixture-attempt-"+case["id"],"manifestId":sha(json.dumps({"fixtureOnly":True,"caseId":case["id"],"sourceRevision":source,"input":case["input"]},sort_keys=True,separators=(",",":")).encode()),"sourceRevision":source,"engineDigest":sha(engine),"environmentDigest":envsha}
        supplied={"input":deepcopy(case["input"]),"bindings":bindings};before=deepcopy(supplied)
        artifact=cash_flow_artifact(supplied)
        assert supplied==before
        rows.append({"id":case["id"],"producerInput":supplied,"expected":case["expected"],"artifact":artifact})
    fixtures={"scope":"synthetic_cash_artifact_producer_fixtures","experimentStatus":"not_run","realRunAdmitted":False,"sourceRevision":source,"cases":rows}
    artifact_path=ROOT/"tests/cash-artifact-producer-fixtures.json"
    artifact_path.write_text(json.dumps(fixtures,indent=2)+"\n")
    command=[args.node,"--experimental-transform-types",str(ROOT/"tests/validate_cash_artifact_contract.mjs"),str(owner),str(artifact_path)]
    run=subprocess.run(command,capture_output=True,text=True,timeout=30)
    assert run.returncode==0,run.stdout+run.stderr
    validation=json.loads(run.stdout)
    assert len(validation["cases"])==15 and all(r["negativeBindingsRejected"]==10 for r in validation["cases"])
    output={"scope":"synthetic_cash_artifact_producer_contract_evidence","status":"passed","experimentStatus":"not_run","sourceRevision":source,"ownerContractRevision":OWNER_REVISION,"ownerContractFilesSha256":digests,"sourceFixturesSha256":sha(source_fixtures.read_bytes()),"producerSha256":sha((ROOT/"gefi_quant/cash_artifact.py").read_bytes()),"engineSha256":sha(engine),"environment":environment,"environmentDigest":envsha,"fixtureArtifactSha256":sha(artifact_path.read_bytes()),"command":command,"processExitCode":run.returncode,"stdout":validation,"stderr":run.stderr,"limitations":["Synthetic stateless admission fixture only; no real manifest/run/receipt/upload or model availability change","Trusted scope, immutable input digest and manifest/engine/environment identities must be supplied by Session01/02","Actual-byte OutputReceipt and attempt/run binding remain the owning admission layer's responsibility","Full GF-M experiments remain not_run; complete-workload proof unsupported","Node loader handles original extensionless TS/JSON imports without editing owner source"]}
    (ROOT/"tests/cash-artifact-producer-observed.json").write_text(json.dumps(output,indent=2)+"\n")
    print(json.dumps({"cases":15,"ownerContractRevision":OWNER_REVISION,"negativeBindingsRejected":150,"realRunAdmitted":False}))


if __name__=="__main__":main()
