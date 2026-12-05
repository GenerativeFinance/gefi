import copy
import unittest
import hashlib
from measurements import canonical, normalize, reconcile


def fixture():
    identity = {'tenant_id':'t','project_id':'p','job_id':'j','attempt_id':'a','worker_subject':'w','fence':1}
    observed = [{'event':'worker_ready','pid':42,'key':{'keyContextId':'key'},'limits':{'addressSpaceBytes':512}},
                {'jobId':1,'pid':42,'key':{'keyContextId':'key'},'processObservation':{'VmHWM':10},'wallSeconds':.1},
                {'event':'supervisor_shutdown','pid':42,'exit':{'userCpuSeconds':.8,'systemCpuSeconds':.2,'maximumResidentSetBytes':12,'reaped':True,'cleanupComplete':True}}]
    for sequence, record in enumerate(observed):
        record['observationSequence'] = sequence  # stamped by the supervisor when produced
    return {'sourceRevision':'source','normalBinarySha256':'normal','genuineWorkFixtureBinarySha256':'fixture','driverSha256':'driver',
            'executions':[{'execution':identity,'sourceRevision':'source','nativeBinarySha256':'normal','driverSha256':'driver','outcome':{'execution':identity,'observations':observed}}]}


def ring(count, start=0):
    """Records shaped like the supervisor's: worker_ready, then native operations, each with its producer sequence."""
    records=[{'event':'worker_ready','pid':42,'key':{'keyContextId':'key'},'limits':{'addressSpaceBytes':512},'observationSequence':0}]
    records+=[{'jobId':i,'pid':42,'key':{'keyContextId':'key'},'processObservation':{'VmHWM':10+i},'wallSeconds':.1,'observationSequence':i}
              for i in range(1,count)]
    return records[start:]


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


class ProducerSequenceTests(unittest.TestCase):
    """Eviction, duplicate, reverse-order and late delivery with sequences assigned by the supervisor."""

    def report(self, final, earlier=()):
        report=fixture(); execution=report['executions'][0]
        execution['outcome']['observations']=final
        if earlier: execution['earlierObservationSnapshots']=list(earlier)
        return report

    def test_eviction_keeps_identity_and_index_ids_would_collide(self):
        early=ring(10); late=ring(70,start=6)  # 64 retained: 6..69; worker_ready and 1..5 evicted
        self.assertEqual(len(late),64)
        rows=normalize(self.report(late,[early]))
        self.assertEqual([r['observationSequence'] for r in rows],list(range(70)))
        by_seq={r['observationSequence']:r['observationId'] for r in rows}
        only_early={r['observationSequence']:r['observationId'] for r in normalize(self.report(early))}
        for seq,ident in only_early.items():self.assertEqual(by_seq[seq],ident)
        # The former index-derived locator gave position 0 of the evicted snapshot (producer record 6) the id that
        # belongs to producer record 0 (worker_ready): the same id for different content.
        locator={k:rows[6][k] for k in ['execution','sourceRevision','nativeBinarySha256','driverSha256']}
        index_id=hashlib.sha256(canonical({**locator,'observationSequence':late.index(late[0])}).encode()).hexdigest()
        self.assertEqual(index_id,by_seq[0]); self.assertEqual(rows[0]['event'],'worker_ready'); self.assertEqual(late[0]['jobId'],6)
        self.assertEqual(reconcile(rows)['duplicatesIgnored'],0)

    def test_evicted_initialization_without_an_earlier_snapshot_fails_closed(self):
        with self.assertRaisesRegex(ValueError,'missing_process_initialization'):normalize(self.report(ring(70,start=6)))

    def test_missing_or_conflicting_producer_sequence_rejects(self):
        missing=ring(3); missing[1].pop('observationSequence')
        with self.assertRaisesRegex(ValueError,'missing_producer_observation_sequence'):normalize(self.report(missing))
        changed=ring(3); changed[2]=dict(changed[2],wallSeconds=.5)
        with self.assertRaisesRegex(ValueError,'conflicting_producer_sequence'):normalize(self.report(changed,[ring(3)]))
        for bad in (-1,True,'3',1.0):
            records=ring(3); records[2]['observationSequence']=bad
            with self.assertRaisesRegex(ValueError,'missing_producer_observation_sequence'):normalize(self.report(records))

    def test_duplicate_reverse_and_late_delivery_reconcile_to_the_same_attempt(self):
        shutdown={'event':'supervisor_shutdown','pid':42,'observationSequence':70,
                  'exit':{'userCpuSeconds':.9,'systemCpuSeconds':.1,'maximumResidentSetBytes':99,'reaped':True,'cleanupComplete':True}}
        rows=normalize(self.report(ring(70,start=6)+[shutdown],[ring(10)]))
        before=[r for r in rows if r['event']!='supervisor_shutdown']; late=[r for r in rows if r['event']=='supervisor_shutdown']
        first=reconcile(before)
        # The shutdown record arrives last, after process termination, plus duplicates in reverse order.
        replayed=reconcile(list(reversed(before))+before+late+late)
        self.assertEqual(replayed['duplicatesIgnored'],len(before)+1)
        self.assertEqual(len(replayed['attempts']),1)
        attempt=replayed['attempts'][0]
        self.assertEqual(attempt['execution'],{'tenant_id':'t','project_id':'p','job_id':'j','attempt_id':'a','worker_subject':'w','fence':1})
        self.assertEqual(attempt['processes']['42:key']['residentLifetimeUserCpuSeconds'],.9)
        self.assertEqual(attempt['peakObservedRssBytes'],99)
        self.assertEqual(first['attempts'][0]['peakObservedRssBytes'],79)
        self.assertEqual(replayed['records'][-1]['observationSequence'],70)
        self.assertTrue(all(r['reaped'] is None for r in replayed['records'][:-1]))
        self.assertEqual(replayed['authority'],'evidence_only_no_acceptance_or_executionStopped_authority')
