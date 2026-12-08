"""Read back observed browser identities from the disposable loopback API.

No admission, activation, grant mutation or model execution is performed here.
The public synthetic fixture bearer is not a production credential.
"""
from datetime import datetime,timezone
from hashlib import sha256
import json
from pathlib import Path
import re,sys
from urllib.request import Request,urlopen

def retain(observations,target):
    if target.exists():raise SystemExit('Refusing to replace retained browser records')
    report=json.loads(observations.read_bytes());target.mkdir(parents=True)
    def get(path):
        request=Request('http://127.0.0.1:4789/v1/projects/fund151-fixture/'+path,
            headers={'Authorization':'Bearer gho_valuationOwner','Accept':'application/json'},method='GET')
        with urlopen(request,timeout=5) as response:return response.read()
    def identified(label,pattern,text):
        m=re.search(r'\n'+re.escape(label)+r'\n('+pattern+r')(?:\n|$)',text)
        if not m:raise ValueError('Missing observed '+label)
        return m.group(1)
    rows=[]
    for row in report['checks']:
        run_id=identified('Run','[a-f0-9]{64}',row['identity'])
        attempt_id=identified('Attempt','[a-f0-9-]{36}',row['identity'])
        expected=identified('Artifact SHA-256','[a-f0-9]{64}',row['identity'])
        attempt_bytes=get('attempts/'+attempt_id);attempt=json.loads(attempt_bytes)
        assert attempt['attempt']['id']==attempt_id and attempt['attempt']['runId']==run_id
        assert len(attempt['receipts'])==1 and attempt['evidence']['status']=='passed'
        receipt=attempt['receipts'][0];assert receipt['artifact']['sha256']==expected
        evidence_bytes=get('evidence/'+attempt['evidence']['id']);evidence=json.loads(evidence_bytes)
        assert evidence['attemptId']==attempt_id and evidence['wire']['runId']==run_id
        assert len(evidence['metrics'])==5 and all(m['value']==(1 if m['id']=='artifact_valid' else 0) for m in evidence['metrics'])
        receipt_bytes=get('receipts/'+receipt['id']);assert json.loads(receipt_bytes)==receipt
        artifact=get('receipts/'+receipt['id']+'/artifact');value=json.loads(artifact)
        assert len(artifact)==receipt['artifact']['bytes'] and sha256(artifact).hexdigest()==expected
        assert value['runId']==run_id and value['attemptId']==attempt_id and value['modelVersionId']=='fund-cash-model-1_0_0'
        for suffix,content in [('attempt',attempt_bytes),('evidence',evidence_bytes),('receipt',receipt_bytes),('artifact',artifact)]:
            with (target/(str(row['width'])+'-'+suffix+'.json')).open('xb') as stream:stream.write(content)
        rows.append({'width':row['width'],'runId':run_id,'attemptId':attempt_id,'artifactBytes':len(artifact),'artifactSha256':expected})
    result={'observedAt':datetime.now(timezone.utc).isoformat(),'browserReportSha256':sha256(observations.read_bytes()).hexdigest(),
        'scope':'read_only_local_synthetic_fixture_real_owner_API_PostgreSQL','records':rows}
    (target/'readback.json').write_text(json.dumps(result,indent=2,sort_keys=True)+'\n')
    print(json.dumps(result))

if __name__=='__main__':retain(Path(sys.argv[1]),Path(sys.argv[2]))
