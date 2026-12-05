# Regenerate from platform/: python3 -I apps/api/src/fixtures/native-observations.golden.py > apps/api/src/fixtures/native-observations.golden.json
# Uses Session 04's measurements.normalize unchanged, so the TypeScript locator must match its bytes.
import sys, json
sys.path.insert(0, 'services/zk-verifier/job-conformance')
from measurements import normalize
identity = {'tenant_id':'11111111-1111-4111-8111-111111111111','project_id':'portfolio','job_id':'observed-job','attempt_id':'observed-attempt','worker_subject':'github|1072','fence':3}
observed = [{'event':'worker_ready','pid':4242,'key':{'keyContextId':'key-context-1'},'limits':{'addressSpaceBytes':536870912}},
            {'jobId':7,'pid':4242,'key':{'keyContextId':'key-context-1'},'processObservation':{'VmHWM':1048576},'wallSeconds':0.125},
            {'event':'supervisor_shutdown','pid':4242,'exit':{'userCpuSeconds':0.75,'systemCpuSeconds':0.25,'maximumResidentSetBytes':2097152,'reaped':True,'cleanupComplete':True}}]
for sequence, record in enumerate(observed):
    record['observationSequence'] = sequence  # stamped by the supervisor ring when produced (#84)
src, nb, dr = 'a'*40, 'b'*64, 'c'*64
report = {'sourceRevision':src,'normalBinarySha256':nb,'genuineWorkFixtureBinarySha256':'e'*64,'driverSha256':dr,
  'executions':[{'execution':identity,'sourceRevision':src,'nativeBinarySha256':nb,'driverSha256':dr,'outcome':{'execution':identity,'observations':observed}}]}
print(json.dumps(normalize(report)))
