import copy
import unittest
from fractions import Fraction as F
from gefi_quant.fraud_graph import build_graph_features, evaluate_time_split
from gefi_quant.cash import NumericalError


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def edge(i, at, kind, src, dst, amt=None, tenant='T1'):
    return {'id': i, 'tenantId': tenant, 'at': at, 'kind': kind, 'from': src, 'to': dst, 'amountMinor': amt}


def label(t, lab, at, tenant='T1'):
    return {'transactionId': t, 'tenantId': tenant, 'label': lab, 'labelledAt': at}


def baseline():
    # weights 3/2/1/1/1; thresholds: any shared device, any linked account, fan-out >= 2, fan-in >= 1, component >= 4.
    return {'weights': {'sharedDevice': 3, 'sharedAccount': 2, 'fanOut': 1, 'fanIn': 1, 'componentSize': 1},
            'thresholds': {'sharedDevice': 1, 'sharedAccount': 1, 'fanOut': 2, 'fanIn': 1, 'componentSize': 4}}


def feature_config():
    return {'tenantId': 'T1', 'decisionCutoff': '2026-01-05T00:00:00Z', 'currency': 'USD', 'minorDigits': 2,
            'edges': [edge('e1', '2026-01-01T00:00:00Z', 'uses_device', 'account:a1', 'device:d1'),
                      edge('e2', '2026-01-01T01:00:00Z', 'uses_device', 'account:a2', 'device:d1'),
                      edge('e3', '2026-01-02T00:00:00Z', 'payment', 'account:a1', 'merchant:m1', '1000'),
                      edge('e4', '2026-01-03T00:00:00Z', 'account_link', 'account:a2', 'account:a3'),
                      edge('e5', '2026-01-04T00:00:00Z', 'payment', 'account:a3', 'account:a2', '500'),
                      edge('e6', '2026-01-05T00:00:00Z', 'payment', 'account:a4', 'merchant:m2', '700'),
                      edge('e7', '2026-01-06T00:00:00Z', 'uses_device', 'account:a5', 'device:d2')],
            'labels': [label('e3', 'fraud', '2026-01-04T00:00:00Z'), label('e5', 'legit', '2026-01-06T00:00:00Z'),
                       label('e6', 'fraud', '2026-01-05T12:00:00Z')],
            'ruleBaseline': baseline(), 'requestedAssurance': 'none'}


def split_config():
    return {'tenantId': 'T1', 'splitAt': '2026-01-10T00:00:00Z', 'evaluationEnd': '2026-01-20T00:00:00Z',
            'currency': 'USD', 'minorDigits': 2, 'alertBudget': 2, 'ruleBaseline': baseline(), 'requestedAssurance': 'none',
            'edges': [edge('t1', '2026-01-01T00:00:00Z', 'uses_device', 'account:a1', 'device:d1'),
                      edge('t2', '2026-01-01T01:00:00Z', 'uses_device', 'account:a2', 'device:d1'),
                      edge('t3', '2026-01-02T00:00:00Z', 'payment', 'account:a1', 'merchant:m1', '1000'),
                      edge('t4', '2026-01-03T00:00:00Z', 'account_link', 'account:a5', 'account:a6'),
                      edge('t5', '2026-01-05T00:00:00Z', 'payment', 'account:a5', 'merchant:m1', '300'),
                      edge('s1', '2026-01-11T00:00:00Z', 'uses_device', 'account:a3', 'device:d1'),
                      edge('s2', '2026-01-12T00:00:00Z', 'payment', 'account:a3', 'merchant:m2', '2000'),
                      edge('s3', '2026-01-13T00:00:00Z', 'payment', 'account:a7', 'merchant:m3', '5000'),
                      edge('s4', '2026-01-14T00:00:00Z', 'payment', 'account:a6', 'merchant:m2', '800'),
                      edge('s5', '2026-01-15T00:00:00Z', 'payment', 'account:a8', 'merchant:m3', '100'),
                      edge('s6', '2026-01-25T00:00:00Z', 'payment', 'account:a3', 'merchant:m2', '999')],
            'labels': [label('t3', 'fraud', '2026-01-05T00:00:00Z'), label('s2', 'fraud', '2026-01-15T00:00:00Z'),
                       label('s3', 'fraud', '2026-01-18T00:00:00Z'), label('s4', 'legit', '2026-01-16T00:00:00Z'),
                       label('s5', 'legit', '2026-01-22T00:00:00Z')]}


def entities(result):
    return {e['entity']: e for e in result['entities']}


def by_tx(result):
    return {t['transactionId']: t for t in result['testTransactions']}


class FraudGraphTests(unittest.TestCase):
    def test_entity_features_hand_computed(self):
        r = build_graph_features(feature_config())
        x = entities(r)
        # Admitted e1..e5 (at < 2026-01-05T00:00:00Z); one component {a1, a2, a3, d1, m1} of size 5.
        self.assertEqual(r['components'], [{'componentId': 'account:a1', 'size': 5}])
        a1, a2, a3 = x['account:a1'], x['account:a2'], x['account:a3']
        self.assertEqual((a1['degree'], a1['sharedDeviceLinks'], a1['sharedAccountLinks'], a1['fanOut'], a1['fanIn']), (2, 1, 0, 1, 0))
        self.assertEqual((a2['degree'], a2['sharedDeviceLinks'], a2['sharedAccountLinks'], a2['fanOut'], a2['fanIn']), (2, 1, 1, 0, 1))
        # a3 is linked to a2 and pays a2: one distinct neighbour.
        self.assertEqual((a3['degree'], a3['sharedAccountLinks'], a3['fanOut'], a3['outflowMinor']), (1, 1, 1, '500'))
        self.assertEqual((x['device:d1']['degree'], x['merchant:m1']['fanIn']), (2, 1))
        self.assertTrue(all(e['componentSize'] == 5 for e in r['entities']))
        self.assertEqual(r['experimentStatus'], 'not_run')
        self.assertEqual(r['modelVersion'], 'fraud-graph-1.0.0')
        self.assertIn('componentLeakage', r['rules'])
        self.assertIn('degree', r['units'])

    def test_rule_score_baseline_hand_computed(self):
        x = entities(build_graph_features(feature_config()))
        # a1: device 3 + component 1 = 4; a2: device 3 + link 2 + fanIn 1 + component 1 = 7; a3: link 2 + component 1 = 3.
        self.assertEqual([x['account:a%d' % i]['ruleScore'] for i in (1, 2, 3)], [4, 7, 3])
        self.assertEqual(x['account:a2']['reasonCodes'],
                         ['rule:sharedDevice', 'rule:sharedAccount', 'rule:fanIn', 'rule:componentSize'])
        self.assertNotIn('ruleScore', x['device:d1'])

    def test_future_edges_and_labels_withheld_at_cutoff(self):
        r = build_graph_features(feature_config())
        # e6 is exactly at the cutoff (withheld: strictly-before admission) and e7 is later.
        self.assertEqual(r['admittedEdgeIds'], ['e1', 'e2', 'e3', 'e4', 'e5'])
        self.assertEqual(r['withheld'], {'edgesAtOrAfterCutoff': 2, 'labelsAtOrAfterCutoff': 2})
        self.assertEqual(r['admittedLabels'], {'e3': 'fraud'})
        self.assertNotIn('account:a4', entities(r))
        self.assertEqual(r['admittedLabelCounts'], {'fraud': 1, 'legit': 0})

    def test_time_split_precision_recall_at_budget(self):
        r = evaluate_time_split(split_config())
        t, m = by_tx(r), r['metrics']
        # s2: a3 shares d1 with a1, a2 (+3), component {a1,a2,a3,a5,a6,d1,m1} = 7 >= 4 (+1) -> 4.
        # s4: a6 linked to a5 (+2), component also holds m2 via s2 -> 8 (+1) -> 3. s3, s5: new payers -> 0.
        self.assertEqual({k: v['ruleScore'] for k, v in t.items()}, {'s2': 4, 's3': 0, 's4': 3, 's5': 0})
        self.assertEqual([x['transactionId'] for x in r['testTransactions']], ['s2', 's4', 's3', 's5'])
        # Budget 2 alerts s2 (fraud) and s4 (legit): precision 1/2; fraud s2, s3 -> recall 1/2;
        # value capture 2000 / (2000 + 5000) = 2/7; s5's label arrives 2026-01-22 >= evaluationEnd -> unlabelled.
        self.assertEqual((fr(m['precisionAtBudget']), fr(m['recallAtBudget']), fr(m['fraudValueCapture'])),
                         (F(1, 2), F(1, 2), F(2, 7)))
        self.assertEqual((m['falsePositiveReviewVolume'], m['unlabelled'], m['labelledFraud']), (1, 1, 2))
        self.assertIsNone(t['s5']['label'])
        self.assertEqual(r['withheld'], {'edgesAtOrAfterEvaluationEnd': 1, 'labelsAtOrAfterEvaluationEnd': 1})
        self.assertNotIn('s6', t)
        self.assertEqual(m['byPayerHistory']['new'], {'transactions': 2, 'fraud': 1, 'alerted': 0, 'truePositives': 0,
                                                      'recall': {'numerator': '0', 'denominator': '1'}})
        self.assertEqual(fr(m['byPayerHistory']['established']['recall']), 1)

    def test_budget_changes_only_cut_point(self):
        c = split_config()
        c['alertBudget'] = 4
        m = evaluate_time_split(c)['metrics']
        # All four alerted: TP s2, s3; FP s4; s5 unlabelled -> precision 2/3, recall 1, capture 1.
        self.assertEqual((fr(m['precisionAtBudget']), fr(m['recallAtBudget']), fr(m['fraudValueCapture'])), (F(2, 3), 1, 1))
        self.assertEqual(m['alertedUnlabelled'], 1)
        c['alertBudget'] = 10 ** 6
        with self.assertRaises(NumericalError) as e:
            evaluate_time_split(c)
        self.assertEqual(e.exception.code, 'INVALID_INTEGER')

    def test_no_future_edge_leakage_into_transaction_scores(self):
        base = by_tx(evaluate_time_split(split_config()))
        c = split_config()
        # Link a3 to a9 one second after s2 and give a3 a new device at the same timestamp as s2:
        # neither may enter s2's strictly-before features.
        c['edges'].append(edge('f1', '2026-01-12T00:00:01Z', 'account_link', 'account:a3', 'account:a9'))
        c['edges'].append(edge('f2', '2026-01-12T00:00:00Z', 'uses_device', 'account:a3', 'device:d9'))
        after = by_tx(evaluate_time_split(c))
        self.assertEqual(after['s2']['ruleScore'], base['s2']['ruleScore'])
        self.assertEqual(after['s2']['reasonCodes'], ['rule:sharedDevice', 'rule:componentSize'])
        # A payment at the same timestamp as another payment by the same payer does not see it.
        c = split_config()
        c['edges'].append(edge('s2b', '2026-01-12T00:00:00Z', 'payment', 'account:a3', 'merchant:m4', '10'))
        t = by_tx(evaluate_time_split(c))
        self.assertEqual(t['s2b']['ruleScore'], t['s2']['ruleScore'])

    def test_component_leakage_check_across_split(self):
        r = evaluate_time_split(split_config())
        leak = r['componentLeakage']
        # {a1,a2,a3,a5,a6,d1,m1,m2} holds train entities and test entities; d1 and a6 appear on both sides.
        self.assertEqual(leak['status'], 'component_leakage_detected')
        self.assertEqual(leak['leakingComponents'], [{'componentId': 'account:a1', 'size': 8, 'trainEntities': 6,
                                                      'testEntities': 4, 'sharedEntities': ['account:a6', 'device:d1']}])
        self.assertEqual(leak['testTransactionsInLeakingComponents'], 2)
        # Disconnected holdout: drop s1 (shared device) and s4 (linked payer) -> test entities disjoint.
        c = split_config()
        c['edges'] = [e for e in c['edges'] if e['id'] not in ('s1', 's4')]
        c['labels'] = [x for x in c['labels'] if x['transactionId'] != 's4']
        self.assertEqual(evaluate_time_split(c)['componentLeakage'],
                         {'status': 'components_disjoint', 'leakingComponents': [], 'testTransactionsInLeakingComponents': 0})

    def test_cross_tenant_access_rejected(self):
        c = feature_config()
        c['edges'][2]['tenantId'] = 'T2'
        with self.assertRaises(NumericalError) as e:
            build_graph_features(c)
        self.assertEqual(e.exception.code, 'CROSS_TENANT_ACCESS')
        c = split_config()
        c['labels'][1]['tenantId'] = 'T2'
        with self.assertRaises(NumericalError) as e:
            evaluate_time_split(c)
        self.assertEqual(e.exception.code, 'CROSS_TENANT_ACCESS')

    def test_invalid_inputs_raise_specific_codes(self):
        cases = [(lambda c: c.update(extra=1), 'INPUT_FIELDS'),
                 (lambda c: c['edges'][1].update(id='e1'), 'DUPLICATE_EDGE_ID'),
                 (lambda c: c['edges'][0].update(at='2026-01-01 00:00:00'), 'INVALID_TIMESTAMP'),
                 (lambda c: c['edges'][0].update(at='2026-02-30T00:00:00Z'), 'INVALID_TIMESTAMP'),
                 (lambda c: c['edges'][0].update(kind='refund'), 'INVALID_EDGE_KIND'),
                 (lambda c: c['edges'][0].update(to='merchant:m1'), 'EDGE_ENDPOINT_TYPE'),
                 (lambda c: c['edges'][3].update(to='account:a2'), 'SELF_LOOP'),
                 (lambda c: c['edges'][2].update(amountMinor='0'), 'NONPOSITIVE_AMOUNT'),
                 (lambda c: c['edges'][2].update(amountMinor='1.5'), 'INVALID_AMOUNT'),
                 (lambda c: c['edges'][0].update(amountMinor='5'), 'AMOUNT_NOT_ALLOWED'),
                 (lambda c: c['edges'][0].update(**{'from': 'user:x'}), 'INVALID_ENTITY'),
                 (lambda c: c['labels'][0].update(transactionId='e1'), 'UNKNOWN_TRANSACTION'),
                 (lambda c: c['labels'][1].update(transactionId='e3'), 'DUPLICATE_LABEL'),
                 (lambda c: c['labels'][0].update(labelledAt='2026-01-01T00:00:00Z'), 'LABEL_BEFORE_EVENT'),
                 (lambda c: c['labels'][0].update(label='maybe'), 'INVALID_LABEL'),
                 (lambda c: c['ruleBaseline']['thresholds'].update(fanIn=0), 'INVALID_INTEGER'),
                 (lambda c: c.update(currency='usd'), 'INVALID_CURRENCY')]
        for mutate, code in cases:
            c = feature_config()
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                build_graph_features(c)
            self.assertEqual(e.exception.code, code)
        c = split_config()
        c['evaluationEnd'] = c['splitAt']
        with self.assertRaises(NumericalError) as e:
            evaluate_time_split(c)
        self.assertEqual(e.exception.code, 'SPLIT_ORDER')

    def test_proof_required_blocked(self):
        for fn, c in ((build_graph_features, feature_config()), (evaluate_time_split, split_config())):
            c['requestedAssurance'] = 'proof_required'
            r = fn(c)
            self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
            self.assertEqual(r['modelVersion'], 'fraud-graph-1.0.0')

    def test_inputs_not_mutated_and_order_independent(self):
        for fn, make in ((build_graph_features, feature_config), (evaluate_time_split, split_config)):
            c = make()
            before = copy.deepcopy(c)
            first = fn(c)
            self.assertEqual(c, before)
            shuffled = make()
            shuffled['edges'].reverse()
            shuffled['labels'].reverse()
            again = fn(shuffled)
            for k in ('configurationSha256',):
                again.pop(k)
                first.pop(k)
            self.assertEqual(again, first)


if __name__ == '__main__':
    unittest.main()
