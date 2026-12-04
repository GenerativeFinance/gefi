import copy
import unittest
from fractions import Fraction as F
from gefi_quant.fraud_graph_latency import (measure_scoring_latency, check_disconnected_holdout, synthetic_config,
                                            synthetic_edges, _digest, MAX_EDGE_EVALUATIONS)
from gefi_quant.fraud_graph import evaluate_time_split
from gefi_quant import latency_probe
from gefi_quant.cash import NumericalError


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def baseline():
    return {'weights': {'sharedDevice': 3, 'sharedAccount': 2, 'fanOut': 1, 'fanIn': 1, 'componentSize': 1},
            'thresholds': {'sharedDevice': 1, 'sharedAccount': 1, 'fanOut': 2, 'fanIn': 1, 'componentSize': 4}}


def tiny():
    return {'id': 'tiny', 'accounts': 3, 'devices': 2, 'merchants': 2, 'accountLinks': 1, 'payments': 4}


def latency_config():
    return {'tenantId': 'T1', 'currency': 'USD', 'minorDigits': 2, 'ruleBaseline': baseline(), 'alertBudget': 2,
            'graphSizes': [tiny(), {'id': 'small', 'accounts': 40, 'devices': 25, 'merchants': 10, 'accountLinks': 20,
                                    'payments': 120}],
            'repetitions': 3, 'warmup': 1, 'requestedAssurance': 'none'}


def edge(i, at, kind, src, dst, amt=None, tenant='T1'):
    return {'id': i, 'tenantId': tenant, 'at': '2026-01-01T' + at + 'Z', 'kind': kind, 'from': src, 'to': dst,
            'amountMinor': amt}


def holdout_config():
    return {'tenantId': 'T1', 'admissionCutoff': '2026-01-01T12:00:00Z',
            'edges': [edge('h1', '00:00:00', 'uses_device', 'account:t1', 'device:d1'),
                      edge('h2', '01:00:00', 'payment', 'account:t1', 'merchant:m1', '100'),
                      edge('h3', '02:00:00', 'uses_device', 'account:t2', 'device:d1'),
                      edge('h4', '03:00:00', 'payment', 'account:h1', 'merchant:m2', '50'),
                      edge('h5', '04:00:00', 'account_link', 'account:h2', 'account:h3'),
                      edge('h6', '05:00:00', 'payment', 'account:h3', 'merchant:m1', '70'),
                      edge('h7', '12:00:00', 'uses_device', 'account:h1', 'device:d1')],
            'trainingEntities': ['account:t1', 'account:t2'],
            'holdoutEntities': ['account:h1', 'account:h2', 'account:h3', 'account:h9'],
            'requestedAssurance': 'none'}


class FraudGraphLatencyTests(unittest.TestCase):
    def test_synthetic_graph_hand_computed(self):
        edges, labels, split, end = synthetic_edges(tiny(), 'T1')
        # 3 device edges, 1 link, 4 payments at +0..+7 s; payer (7j+3) mod 3 = 0,1,2,0; merchant j mod 2.
        self.assertEqual([(e['id'], e['at'][11:19], e['from'], e['to'], e['amountMinor']) for e in edges],
                         [('u0', '00:00:00', 'account:a0', 'device:d0', None), ('u1', '00:00:01', 'account:a1', 'device:d1', None),
                          ('u2', '00:00:02', 'account:a2', 'device:d0', None), ('l0', '00:00:03', 'account:a0', 'account:a1', None),
                          ('p0', '00:00:04', 'account:a0', 'merchant:m0', '100'), ('p1', '00:00:05', 'account:a1', 'merchant:m1', '101'),
                          ('p2', '00:00:06', 'account:a2', 'merchant:m0', '102'), ('p3', '00:00:07', 'account:a0', 'merchant:m1', '103')])
        self.assertEqual((split, end), ('2026-01-01T00:00:04Z', '2026-01-01T00:00:08Z'))  # floor(8/2) = 4 s, 8 s
        self.assertEqual([(x['transactionId'], x['label']) for x in labels],
                         [('p0', 'fraud'), ('p1', 'legit'), ('p2', 'legit'), ('p3', 'legit')])

    def test_measured_call_is_unchanged_slice_one_scoring(self):
        c = latency_config()
        cfg = synthetic_config(c, tiny())
        r = evaluate_time_split(cfg)
        # p0 a0: shared device d0 with a2 (3) + link a1 (2) + component 5 >= 4 (1) = 6; p1 a1: link 2 + comp 1 = 3;
        # p2 a2: device 3 + comp 1 = 4; p3 a0: 6 again (fan-out 1 < 2). Budget 2 -> p0 (fraud), p3 (legit).
        self.assertEqual([(t['transactionId'], t['ruleScore']) for t in r['testTransactions']],
                         [('p0', 6), ('p3', 6), ('p2', 4), ('p1', 3)])
        self.assertEqual((fr(r['metrics']['precisionAtBudget']), fr(r['metrics']['recallAtBudget'])), (F(1, 2), 1))
        out = measure_scoring_latency(c)
        self.assertEqual(out['sizes'][0]['outputSha256'], _digest(r))
        self.assertEqual((out['sizes'][0]['edges'], out['sizes'][0]['testTransactions']), (8, 4))
        self.assertEqual(out['sizes'][1]['edges'], 180)

    def test_latency_structure_without_asserting_timings(self):
        r = measure_scoring_latency(latency_config())
        self.assertEqual((r['probeVersion'], r['computationStatus']), ('latency-probe-1.0.0', 'measured_environment_dependent'))
        self.assertEqual(r['serviceLevelObjective'], 'none_claimed')
        self.assertIn('not per-transaction', r['measurementUnit'])
        self.assertEqual(set(r['environment']), set(latency_probe.environment()))
        self.assertEqual(r['experimentStatus'], 'not_run')
        for s in r['sizes']:
            p = s['probe']
            self.assertEqual((p['samples'], p['inputsPerRepetition'], p['warmupPasses']), (3, 1, 1))
            self.assertEqual(p['measurementKind'], 'environment_dependent_wall_clock')
            self.assertFalse(p['truncatedAtComputeBound'])
            self.assertTrue(p['minNs'] <= p['p50Ns'] <= p['p95Ns'] <= p['p99Ns'] <= p['maxNs'])
            self.assertTrue(all(isinstance(p[k], int) and p[k] >= 0 for k in ('p50Ns', 'p95Ns', 'p99Ns')))
        # declared work: (8 + 180) edges * (3 + 1) passes = 752
        self.assertEqual(r['computeBound']['declaredEdgeEvaluations'], 752)

    def test_compute_bound_and_size_errors(self):
        big = {'id': 'big', 'accounts': 2, 'devices': 1, 'merchants': 1, 'accountLinks': 0, 'payments': 40000}
        cases = [(lambda c: c.update(graphSizes=[big], repetitions=100), 'COMPUTE_BOUND'),
                 (lambda c: c.update(graphSizes=[]), 'SIZE_COUNT'),
                 (lambda c: c['graphSizes'][1].update(id='tiny'), 'DUPLICATE_SIZE_ID'),
                 (lambda c: c['graphSizes'][0].update(accounts=1), 'INVALID_INTEGER'),
                 (lambda c: c['graphSizes'][0].update(accountLinks=4), 'INVALID_INTEGER'),
                 (lambda c: c['graphSizes'][0].update(payments=50000), 'EDGE_COUNT'),
                 (lambda c: c['graphSizes'][0].update(extra=1), 'INPUT_FIELDS'),
                 (lambda c: c.update(repetitions=0), 'INVALID_INTEGER'),
                 (lambda c: c.update(warmup=11), 'INVALID_INTEGER'),
                 (lambda c: c.update(alertBudget=0), 'INVALID_INTEGER'),
                 (lambda c: c.update(currency='usd'), 'INVALID_CURRENCY')]
        for mutate, code in cases:
            c = latency_config()
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                measure_scoring_latency(c)
            self.assertEqual(e.exception.code, code)
        self.assertGreater(40002 * 101, MAX_EDGE_EVALUATIONS)

    def test_holdout_violation_shortest_paths(self):
        r = check_disconnected_holdout(holdout_config())
        self.assertEqual(r['status'], 'holdout_connected_to_training')
        v = {x['holdoutEntity']: x for x in r['violations']}
        # h3 pays merchant m1, which t1 also paid: t1 -h2- m1 -h6- h3 (2 hops); h2 is linked to h3 (3 hops).
        self.assertEqual((v['account:h3']['pathEntities'], v['account:h3']['pathEdgeIds']),
                         (['account:t1', 'merchant:m1', 'account:h3'], ['h2', 'h6']))
        self.assertEqual((v['account:h2']['pathLength'], v['account:h2']['pathEdgeIds']), (3, ['h2', 'h6', 'h5']))
        self.assertNotIn('account:h1', v)
        self.assertEqual((r['admittedEdges'], r['withheld']), (6, {'edgesAtOrAfterCutoff': 1}))

    def test_edge_at_cutoff_not_admitted_and_disconnected_verified(self):
        c = holdout_config()
        c['edges'] = [e for e in c['edges'] if e['id'] != 'h6']
        r = check_disconnected_holdout(c)
        self.assertEqual((r['status'], r['violations']), ('disconnected_holdout_verified', []))
        # h7 (at the cutoff) would join h1 to t1 via device d1; it is withheld, so it is listed but not a violation.
        self.assertEqual(r['connectedOnlyViaWithheldEdges'],
                         [{'holdoutEntity': 'account:h1', 'trainingEntity': 'account:t1', 'pathEdgeIds': ['h1', 'h7']}])
        c['admissionCutoff'] = '2026-01-01T12:00:01Z'
        r = check_disconnected_holdout(c)
        self.assertEqual([(x['holdoutEntity'], x['pathEdgeIds']) for x in r['violations']], [('account:h1', ['h1', 'h7'])])

    def test_shared_and_unseen_entities(self):
        c = holdout_config()
        c['holdoutEntities'].append('account:t2')
        r = check_disconnected_holdout(c)
        shared = [x for x in r['violations'] if x['kind'] == 'shared_entity']
        self.assertEqual([(x['holdoutEntity'], x['pathLength']) for x in shared], [('account:t2', 0)])
        self.assertEqual(r['unseenHoldoutEntities'], ['account:h9'])
        self.assertEqual(r['violatingHoldoutEntities'], 3)

    def test_holdout_error_codes(self):
        cases = [(lambda c: c['edges'][0].update(tenantId='T2'), 'CROSS_TENANT_ACCESS'),
                 (lambda c: c['holdoutEntities'].append('account:h1'), 'DUPLICATE_ENTITY'),
                 (lambda c: c.update(trainingEntities=[]), 'ENTITY_COUNT'),
                 (lambda c: c['trainingEntities'].append('user:x'), 'INVALID_ENTITY'),
                 (lambda c: c.update(admissionCutoff='2026-01-01'), 'INVALID_TIMESTAMP'),
                 (lambda c: c['edges'][1].update(id='h1'), 'DUPLICATE_EDGE_ID'),
                 (lambda c: c['edges'][1].update(amountMinor='0'), 'NONPOSITIVE_AMOUNT'),
                 (lambda c: c.update(extra=1), 'INPUT_FIELDS')]
        for mutate, code in cases:
            c = holdout_config()
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                check_disconnected_holdout(c)
            self.assertEqual(e.exception.code, code)

    def test_proof_required_blocked(self):
        for fn, c in ((measure_scoring_latency, latency_config()), (check_disconnected_holdout, holdout_config())):
            c['requestedAssurance'] = 'proof_required'
            r = fn(c)
            self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
            self.assertEqual(r['modelVersion'], 'fraud-graph-latency-1.0.0')

    def test_holdout_immutable_deterministic_and_order_independent(self):
        c = holdout_config()
        before = copy.deepcopy(c)
        first = check_disconnected_holdout(c)
        self.assertEqual(c, before)
        rev = holdout_config()
        for k in ('edges', 'trainingEntities', 'holdoutEntities'):
            rev[k].reverse()
        out = check_disconnected_holdout(rev)
        self.assertEqual(out['violations'], first['violations'])
        self.assertEqual(out['connectedOnlyViaWithheldEdges'], first['connectedOnlyViaWithheldEdges'])

    def test_latency_inputs_not_mutated_and_digests_deterministic(self):
        c = latency_config()
        before = copy.deepcopy(c)
        a = measure_scoring_latency(c)
        self.assertEqual(c, before)
        b = measure_scoring_latency(latency_config())
        self.assertEqual([s['outputSha256'] for s in a['sizes']], [s['outputSha256'] for s in b['sizes']])
        self.assertEqual(a['configurationSha256'], b['configurationSha256'])


if __name__ == '__main__':
    unittest.main()
