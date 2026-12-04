import copy
import unittest
from measurements import normalize, reconcile


def fixture():
    identity = {'tenant_id':'t','project_id':'p','job_id':'j','attempt_id':'a','worker_subject':'w','fence':1}
    observed = [{'event':'worker_ready','pid':42,'key':{'keyContextId':'key'},'limits':{'addressSpaceBytes':512}},
                {'jobId':1,'pid':42,'key':{'keyContextId':'key'},'processObservation':{'VmHWM':10},'wallSeconds':.1},
                {'event':'supervisor_shutdown','pid':42,'exit':{'userCpuSeconds':.8,'systemCpuSeconds':.2,'maximumResidentSetBytes':12,'reaped':True,'cleanupComplete':True}}]
    return {'sourceRevision':'source','normalBinarySha256':'normal','genuineWorkFixtureBinarySha256':'fixture','driverSha256':'driver',
            'executions':[{'execution':identity,'sourceRevision':'source','nativeBinarySha256':'normal','driverSha256':'driver','outcome':{'execution':identity,'observations':observed}}]}


class MeasurementTests(unittest.TestCase):
    def test_setup_and_operation_scopes_remain_distinct(self):
        rows = normalize(fixture()); self.assertIsNone(rows[0]['nativeOperationWallSeconds'])
        self.assertEqual(rows[1]['nativeOperationWallSeconds'], .1)
        self.assertEqual(rows[2]['residentLifetimeUserCpuSeconds'], .8)
        self.assertTrue(all(r['perAttemptCpuSeconds'] is None and r['gpuUsage'] is None and r['costMicros'] is None for r in rows))
        self.assertEqual(rows[1]['configuredPerProcessAddressSpaceBytes'],512)
        self.assertEqual(rows[1]['observedProcessPeakRssBytes'],10)
        rejected=fixture(); rejected['executions'][0]['outcome'].pop('execution')
        rejected['executions'][0]['outcome']['error']='old_key_context_rejected'
        early=normalize(rejected)
        self.assertEqual(early[-1]['earlyRejection'],'old_key_context_rejected')
        self.assertEqual(early[-1]['executionIdentitySource'],'trusted_host_invocation')
        self.assertEqual(early[-1]['execution'],rejected['executions'][0]['execution'])

    def test_duplicate_and_reordered_delivery_do_not_inflate_or_erase_measurements(self):
        rows=normalize(fixture()); original=reconcile(rows)
        repeated=reconcile(list(reversed(rows))+rows)
        self.assertEqual(repeated['records'],original['records']); self.assertEqual(repeated['attempts'],original['attempts'])
        self.assertEqual(repeated['duplicatesIgnored'],3)
        self.assertEqual(repeated['attempts'][0]['processes']['42:key']['residentLifetimeUserCpuSeconds'],.8)
        self.assertEqual(repeated['attempts'][0]['peakObservedRssBytes'],12)

    def test_changed_duplicate_rejects(self):
        rows=normalize(fixture()); changed=copy.deepcopy(rows[-1]); changed['residentLifetimeUserCpuSeconds']=5
        with self.assertRaisesRegex(ValueError,'conflicting_duplicate'): reconcile(rows+[changed])

    def test_retries_and_reused_pid_keep_separate_attempt_records(self):
        report=fixture(); second=copy.deepcopy(report['executions'][0]); second['execution']['attempt_id']='b'; second['execution']['fence']=2
        report['executions'].append(second)
        rows=normalize(report); self.assertEqual(len({r['observationId'] for r in rows}),6)
        result=reconcile(rows); self.assertEqual(len(result['attempts']),2)
        self.assertTrue(all(r['perAttemptCpuSeconds'] is None for r in result['attempts']))

    def test_source_binary_and_execution_drift_reject(self):
        for field in ['sourceRevision','nativeBinarySha256','driverSha256']:
            report=fixture(); report['executions'][0][field]='wrong'
            with self.assertRaisesRegex(ValueError,'identity_mismatch'):normalize(report)
        report=fixture(); report['executions'][0]['outcome']['execution']=dict(report['executions'][0]['execution'],fence=9)
        with self.assertRaisesRegex(ValueError,'identity_mismatch'):normalize(report)

    def test_missing_initialization_and_invalid_values_reject(self):
        report=fixture(); report['executions'][0]['outcome']['observations'].pop(0)
        with self.assertRaisesRegex(ValueError,'initialization'):normalize(report)
        for value in [-1,float('nan'),True]:
            report=fixture();report['executions'][0]['outcome']['observations'][-1]['exit']['userCpuSeconds']=value
            with self.assertRaisesRegex(ValueError,'invalid_observed'):normalize(report)


if __name__=='__main__': unittest.main()
