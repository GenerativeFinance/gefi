import copy
import unittest
from fractions import Fraction as F
from gefi_quant.fraud_graph_eval import evaluate_alert_curves
from gefi_quant.fraud_graph import evaluate_time_split
from gefi_quant.cash import NumericalError


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def edge(i, at, kind, src, dst, amt=None, conf=None, tenant='T1'):
    if kind != 'payment' and conf is None:
        conf = '1'
    return {'id': i, 'tenantId': tenant, 'at': '2026-' + at, 'kind': kind, 'from': src, 'to': dst,
            'amountMinor': amt, 'confidence': conf}


def label(t, lab, at, tenant='T1'):
    return {'transactionId': t, 'tenantId': tenant, 'label': lab, 'labelledAt': '2026-' + at}


def baseline():
    # sharedDevice +3, sharedAccount +2, fanOut >= 2 +1, fanIn >= 1 +1; componentSize effectively disabled.
    return {'weights': {'sharedDevice': 3, 'sharedAccount': 2, 'fanOut': 1, 'fanIn': 1, 'componentSize': 0},
            'thresholds': {'sharedDevice': 1, 'sharedAccount': 1, 'fanOut': 2, 'fanIn': 1, 'componentSize': 10 ** 6}}


def config():
    # Training month: household h1-h3 on device dH (+ a high-confidence h1-h2 link); mule ring u1-u4 on device dM,
    # each paying collector mc. Test month: p1..p6.
    edges = [edge('hd1', '01-02T00:00:00Z', 'uses_device', 'account:h1', 'device:dH', conf='0.9'),
             edge('hd2', '01-02T00:01:00Z', 'uses_device', 'account:h2', 'device:dH', conf='0.9'),
             edge('hd3', '01-02T00:02:00Z', 'uses_device', 'account:h3', 'device:dH', conf='0.9'),
             edge('hl1', '01-02T01:00:00Z', 'account_link', 'account:h1', 'account:h2', conf='0.95')]
    edges += [edge('md%d' % i, '01-03T00:0%d:00Z' % i, 'uses_device', 'account:u%d' % i, 'device:dM', conf='0.8')
              for i in range(1, 5)]
    edges += [edge('mp%d' % i, '01-0%dT00:00:00Z' % (4 + i), 'payment', 'account:u%d' % i, 'account:mc', '100')
              for i in range(1, 5)]
    edges += [edge('p1', '02-02T12:00:00Z', 'payment', 'account:h1', 'merchant:grocer', '5000'),
              edge('p2', '02-03T12:00:00Z', 'payment', 'account:u1', 'account:mc', '100'),
              edge('p3', '02-04T12:00:00Z', 'payment', 'account:mc', 'merchant:xch', '400'),
              edge('p4', '02-05T12:00:00Z', 'payment', 'account:h2', 'merchant:grocer', '3000'),
              edge('p5', '02-06T12:00:00Z', 'payment', 'account:n1', 'merchant:xch', '2000'),
              edge('p6', '02-07T12:00:00Z', 'payment', 'account:u2', 'account:mc', '100')]
    labels = [label('p1', 'legit', '02-10T00:00:00Z'), label('p2', 'fraud', '02-10T00:00:00Z'),
              label('p3', 'fraud', '02-12T00:00:00Z'), label('p4', 'legit', '02-12T00:00:00Z'),
              label('p5', 'fraud', '02-20T00:00:00Z'), label('p6', 'fraud', '03-05T00:00:00Z')]
    return {'tenantId': 'T1', 'splitAt': '2026-02-01T00:00:00Z', 'evaluationEnd': '2026-03-01T00:00:00Z',
            'currency': 'USD', 'minorDigits': 2, 'edges': edges, 'labels': labels, 'ruleBaseline': baseline(),
            'alertBudgets': [1, 2, 3, 4, 6], 'minLinkConfidence': '0.5', 'replayPolicy': 'collapse',
            'deviceAccountCap': None, 'evidenceHops': 2, 'evidenceTopN': 3, 'requestedAssurance': 'none'}


def curve(r):
    return {p['budget']: p for p in r['precisionRecallCurve']}


def scores(r):
    return {x['transactionId']: x['ruleScore'] for x in r['ranking']}


class FraudGraphEvalTests(unittest.TestCase):
    def test_precision_recall_curve_over_budgets_hand_computed(self):
        r = evaluate_alert_curves(config())
        # h1 (p1) and h2 (p4): shared device +3, h1-h2 link +2 = 5. u1 (p2) and u2 (p6): shared device +3 = 3
        # (fan-out 1 < 2). mc (p3): fan-in 4 -> +1. n1 (p5) unseen -> 0. Ranking by (-score, at, id).
        self.assertEqual([x['transactionId'] for x in r['ranking']], ['p1', 'p4', 'p2', 'p6', 'p3', 'p5'])
        self.assertEqual(scores(r), {'p1': 5, 'p4': 5, 'p2': 3, 'p6': 3, 'p3': 1, 'p5': 0})
        k = curve(r)
        # Labelled fraud p2, p3, p5 (p6's label arrives 2026-03-05 >= evaluationEnd -> unlabelled); value 100+400+2000.
        # b=1: p1 legit -> 0/1; b=3: p2 -> precision 1/3, recall 1/3, capture 100/2500; b=4 adds unlabelled p6;
        # b=6: TP 3, FP 2 -> 3/5, recall 1.
        self.assertEqual([(p['truePositives'], p['falsePositiveReviewVolume'], p['alertedUnlabelled']) for p in k.values()],
                         [(0, 1, 0), (0, 2, 0), (1, 2, 0), (1, 2, 1), (3, 2, 1)])
        self.assertEqual([fr(k[b]['precision']) for b in (1, 2, 3, 4, 6)], [0, 0, F(1, 3), F(1, 3), F(3, 5)])
        self.assertEqual([fr(k[b]['recall']) for b in (1, 3, 6)], [0, F(1, 3), 1])
        self.assertEqual((fr(k[3]['fraudValueCapture']), fr(k[6]['fraudValueCapture'])), (F(1, 25), 1))
        # Ties at the cut: ranks 1/2 both score 5 and ranks 3/4 both score 3.
        self.assertEqual([k[b]['cutSplitsTie'] for b in (1, 2, 3, 4, 6)], [True, False, True, False, False])
        self.assertEqual(k[6]['recallByPayerHistory']['new'], {'fraud': 1, 'truePositives': 1,
                                                               'recall': {'numerator': '1', 'denominator': '1'}})
        self.assertEqual((r['modelVersion'], r['experimentStatus'], r['latency']), ('fraud-graph-eval-1.0.0', 'not_run',
                                                                                   'not_measured'))
        self.assertEqual(r['sliceOne']['modelVersion'], 'fraud-graph-1.0.0')
        for key in ('curve', 'averagePrecision', 'linkConfidence', 'deviceCap', 'replay'):
            self.assertIn(key, r['rules'])
        self.assertIn('confidence', r['units'])

    def test_average_precision_exact_with_tie_bounds(self):
        a = evaluate_alert_curves(config())['averagePrecision']
        # Labelled order p1 L, p4 L, p2 F, p3 F, p5 F: (1/3 + 2/4 + 3/5) / 3 = 43/90; no mixed-label tie group.
        self.assertEqual((fr(a['value']), fr(a['tieLowerBound']), fr(a['tieUpperBound'])), (F(43, 90),) * 3)
        self.assertEqual(fr(a['prevalence']), F(3, 5))
        c = config()
        c['labels'][5] = label('p6', 'legit', '02-20T00:00:00Z')
        a = evaluate_alert_curves(c)['averagePrecision']
        # Score-3 group {p2 F, p6 L}. Declared (p2 first): (1/3 + 2/5 + 3/6)/3 = 37/90 (= upper bound).
        # Fraud last: p1, p4, p6, p2, p3, p5 -> (1/4 + 2/5 + 3/6)/3 = 23/60.
        self.assertEqual((fr(a['value']), fr(a['tieUpperBound']), fr(a['tieLowerBound'])),
                         (F(37, 90), F(37, 90), F(23, 60)))

    def test_mule_ring_and_household_evidence_subgraphs(self):
        r = evaluate_alert_curves(config())
        ev = {e['transactionId']: e for e in r['evidence']}
        self.assertEqual(list(ev), ['p1', 'p4', 'p2'])  # top evidenceTopN = 3 ranks
        mule = ev['p2']['evidenceSubgraph']
        # 2 hops from u1: hop-0 edges md1, mp1; hop-1 edges from dM (md2-md4) and mc (mp2-mp4).
        self.assertEqual(mule['edgeIds'], ['md1', 'mp1', 'md2', 'md3', 'md4', 'mp2', 'mp3', 'mp4'])
        self.assertEqual([(n['entity'], n['hop']) for n in mule['nodes']],
                         [('account:u1', 0), ('account:mc', 1), ('device:dM', 1),
                          ('account:u2', 2), ('account:u3', 2), ('account:u4', 2)])
        self.assertEqual(ev['p2']['reasons'][0]['supportingEdgeIds'], ['md1', 'md2', 'md3', 'md4'])
        home = ev['p1']['evidenceSubgraph']
        self.assertEqual(home['edgeIds'], ['hd1', 'hl1', 'hd2', 'hd3'])
        self.assertEqual(fr(home['minLinkConfidence']), F(9, 10))
        self.assertEqual([x['reasonCode'] for x in ev['p1']['reasons']], ['rule:sharedDevice', 'rule:sharedAccount'])
        self.assertEqual(ev['p1']['reasons'][1]['supportingEdgeIds'], ['hl1'])
        # The declared baseline ranks the household (5) above the mule payment (3): it does not separate them;
        # only the subgraph shows the collector with four inbound payments.
        self.assertGreater(ev['p1']['ruleScore'], ev['p2']['ruleScore'])

    def test_subgraph_uses_only_admitted_edges_strictly_before_and_is_bounded(self):
        c = config()
        c['evidenceHops'], c['evidenceTopN'] = 1, 3
        c['edges'].append(edge('lo', '01-20T00:00:00Z', 'account_link', 'account:u1', 'account:h3', conf='0.3'))
        c['edges'].append(edge('same', '02-03T12:00:00Z', 'uses_device', 'account:u1', 'device:dZ'))
        ev = {e['transactionId']: e for e in evaluate_alert_curves(c)['evidence']}
        # 1 hop from u1 before 2026-02-03T12:00:00Z: md1, mp1 only. The low-confidence link and the edge at the
        # payment timestamp (and the payment itself, p3 later) are absent.
        self.assertEqual(ev['p2']['evidenceSubgraph']['edgeIds'], ['md1', 'mp1'])
        # Truncation: a payer with 250 prior distinct payments keeps 200 edges, sorted by (hop, at, id).
        c = config()
        c['edges'] += [edge('z%03d' % i, '01-15T00:00:00Z', 'payment', 'account:h1', 'merchant:z%03d' % i, '1')
                       for i in range(250)]
        c['evidenceHops'], c['evidenceTopN'] = 1, 1
        e = evaluate_alert_curves(c)['evidence'][0]
        self.assertEqual((e['transactionId'], e['evidenceSubgraph']['totalEdges'], e['evidenceSubgraph']['truncated'],
                          len(e['evidenceSubgraph']['edgeIds'])), ('p1', 252, True, 200))
        self.assertEqual(e['evidenceSubgraph']['edgeIds'][:3], ['hd1', 'hl1', 'z000'])
        fan = [x for x in e['reasons'] if x['reasonCode'] == 'rule:fanOut'][0]
        self.assertEqual((len(fan['supportingEdgeIds']), fan['truncated']), (200, True))

    def test_link_confidence_threshold_excludes_and_counts(self):
        c = config()
        c['edges'].append(edge('lk', '01-04T00:00:00Z', 'account_link', 'account:u1', 'account:u2', conf='0.4'))
        r = evaluate_alert_curves(c)
        self.assertEqual(r['admission']['linksBelowConfidence'], {'uses_device': 0, 'account_link': 1})
        self.assertEqual(r['admission']['linksBelowConfidenceIds'], ['lk'])
        self.assertEqual(scores(r)['p2'], 3)
        # A link exactly at the threshold is admitted: u1 and u2 gain sharedAccount (+2) -> 5.
        c['minLinkConfidence'] = '0.4'
        r = evaluate_alert_curves(c)
        self.assertEqual(r['admission']['linksBelowConfidence'], {'uses_device': 0, 'account_link': 0})
        self.assertEqual((scores(r)['p2'], scores(r)['p6']), (5, 5))
        self.assertEqual([x['transactionId'] for x in r['ranking']][:4], ['p1', 'p2', 'p4', 'p6'])
        # Raising the threshold above the device links (0.8/0.9) removes every shared-device signal.
        c['minLinkConfidence'] = '0.96'
        r = evaluate_alert_curves(c)
        self.assertEqual(r['admission']['linksBelowConfidence'], {'uses_device': 7, 'account_link': 2})
        self.assertEqual(scores(r), {'p1': 0, 'p4': 0, 'p2': 0, 'p6': 0, 'p3': 1, 'p5': 0})

    def test_edge_replay_policies(self):
        base = evaluate_alert_curves(config())
        c = config()
        c['edges'].append(dict(c['edges'][8], id='mp1r'))   # replayed training payment u1 -> mc
        c['edges'].append(dict(c['edges'][13], id='p2r'))   # replayed test payment p2
        c['labels'].append(label('p2r', 'fraud', '02-10T00:00:00Z'))
        r = evaluate_alert_curves(c)
        self.assertEqual(r['admission']['replayGroups'], [{'edgeIds': ['mp1', 'mp1r'], 'kept': ['mp1']},
                                                          {'edgeIds': ['p2', 'p2r'], 'kept': ['p2']}])
        self.assertEqual((r['admission']['replayEdgesDropped'], r['admission']['labelsOnDroppedReplays']),
                         (['mp1r', 'p2r'], 1))
        self.assertEqual(r['precisionRecallCurve'], base['precisionRecallCurve'])
        self.assertEqual(r['averagePrecision'], base['averagePrecision'])
        c['replayPolicy'] = 'report_only'
        r = evaluate_alert_curves(c)
        # Kept replay inflates the labelled fraud count to 4: recall at budget 4 (p1, p4, p2, p2r) = 2/4.
        self.assertEqual(curve(r)[4]['truePositives'], 2)
        self.assertEqual(fr(curve(r)[4]['recall']), F(1, 2))
        self.assertEqual(r['averagePrecision']['labelledFraud'], 4)
        c['replayPolicy'] = 'reject'
        with self.assertRaises(NumericalError) as e:
            evaluate_alert_curves(c)
        self.assertEqual(e.exception.code, 'EDGE_REPLAY')

    def test_duplicated_device_injection_and_device_cap(self):
        c = config()
        # One injected identifier dX attached to five unrelated accounts, plus a repeat edge of i1; i5 pays in test.
        c['edges'] += [edge('xd%d' % i, '01-10T00:0%d:00Z' % i, 'uses_device', 'account:i%d' % i, 'device:dX')
                       for i in range(1, 6)]
        c['edges'].append(edge('xd1b', '01-11T00:00:00Z', 'uses_device', 'account:i1', 'device:dX'))
        c['edges'].append(edge('q1', '02-08T12:00:00Z', 'payment', 'account:i5', 'merchant:shop', '700'))
        c['labels'].append(label('q1', 'legit', '02-10T00:00:00Z'))
        r = evaluate_alert_curves(c)
        self.assertEqual(scores(r)['q1'], 3)  # uncapped: i5 shares dX with four accounts
        c['deviceAccountCap'] = 3
        r = evaluate_alert_curves(c)
        a = r['admission']
        # (at, id) order: md4 would be dM's 4th account, xd4/xd5 dX's 4th/5th; the repeat xd1b stays.
        self.assertEqual(a['deviceCapExcludedEdgeIds'], ['md4', 'xd4', 'xd5'])
        self.assertEqual(a['saturatedDevices'], [
            {'device': 'device:dM', 'firstExcludedAt': '2026-01-03T00:04:00Z', 'excludedAccounts': ['account:u4'],
             'admittedAccounts': 3},
            {'device': 'device:dX', 'firstExcludedAt': '2026-01-10T00:04:00Z',
             'excludedAccounts': ['account:i4', 'account:i5'], 'admittedAccounts': 3}])
        q1 = [x for x in r['ranking'] if x['transactionId'] == 'q1'][0]
        self.assertEqual((q1['ruleScore'], q1['payerHistory']), (0, 'new'))
        # The cap below the mule-ring size also removes u4 from dM; u1 still shares dM with u2, u3 -> 3.
        self.assertEqual(scores(r)['p2'], 3)

    def test_curve_matches_slice_one_at_each_budget(self):
        c = config()
        r = evaluate_alert_curves(c)
        for p in r['precisionRecallCurve']:
            inner = {k: c[k] for k in ('tenantId', 'splitAt', 'evaluationEnd', 'currency', 'minorDigits', 'ruleBaseline',
                                       'requestedAssurance')}
            inner['edges'] = [{k: v for k, v in e.items() if k != 'confidence'} for e in c['edges']]
            inner['labels'], inner['alertBudget'] = c['labels'], p['budget']
            m = evaluate_time_split(inner)['metrics']
            self.assertEqual((p['precision'], p['recall'], p['fraudValueCapture'], p['falsePositiveReviewVolume']),
                             (m['precisionAtBudget'], m['recallAtBudget'], m['fraudValueCapture'],
                              m['falsePositiveReviewVolume']))

    def test_invalid_inputs_raise_specific_codes(self):
        cases = [(lambda c: c.update(extra=1), 'INPUT_FIELDS'),
                 (lambda c: c['edges'][0].pop('confidence'), 'INPUT_FIELDS'),
                 (lambda c: c['edges'][0].update(confidence='1.5'), 'CONFIDENCE_RANGE'),
                 (lambda c: c['edges'][0].update(confidence=None), 'INVALID_DECIMAL'),
                 (lambda c: c['edges'][8].update(confidence='1'), 'CONFIDENCE_NOT_ALLOWED'),
                 (lambda c: c.update(minLinkConfidence='-0.1'), 'CONFIDENCE_RANGE'),
                 (lambda c: c.update(alertBudgets=[]), 'BUDGET_COUNT'),
                 (lambda c: c.update(alertBudgets=[2, 2]), 'BUDGET_ORDER'),
                 (lambda c: c.update(alertBudgets=[0]), 'INVALID_INTEGER'),
                 (lambda c: c.update(evidenceTopN=7), 'EVIDENCE_TOPN_RANGE'),
                 (lambda c: c.update(evidenceHops=4), 'INVALID_INTEGER'),
                 (lambda c: c.update(replayPolicy='ignore'), 'INVALID_REPLAY_POLICY'),
                 (lambda c: c.update(deviceAccountCap=0), 'INVALID_INTEGER'),
                 (lambda c: c['edges'][2].update(tenantId='T2'), 'CROSS_TENANT_ACCESS'),
                 (lambda c: c['labels'][0].update(tenantId='T2'), 'CROSS_TENANT_ACCESS'),
                 (lambda c: c['edges'][1].update(id='hd1'), 'DUPLICATE_EDGE_ID'),
                 (lambda c: c.update(requestedAssurance='maybe'), 'ASSURANCE_POLICY')]
        for mutate, code in cases:
            c = config()
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                evaluate_alert_curves(c)
            self.assertEqual(e.exception.code, code, code)

    def test_proof_required_blocked(self):
        c = config()
        c['requestedAssurance'] = 'proof_required'
        r = evaluate_alert_curves(c)
        self.assertEqual((r['computationStatus'], r['code'], r['assurance']),
                         ('blocked', 'UNSUPPORTED_CAPABILITY', 'unsupported_complete_workload'))
        self.assertNotIn('precisionRecallCurve', r)

    def test_inputs_not_mutated_and_order_independent(self):
        c = config()
        before = copy.deepcopy(c)
        r = evaluate_alert_curves(c)
        self.assertEqual(c, before)
        c['edges'].reverse()
        c['labels'].reverse()
        s = evaluate_alert_curves(c)
        drop = ('configurationSha256',)
        self.assertEqual({k: v for k, v in r.items() if k not in drop}, {k: v for k, v in s.items() if k not in drop})
        self.assertEqual(r, evaluate_alert_curves(before))


if __name__ == '__main__':
    unittest.main()
