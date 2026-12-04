import copy
import unittest
from fractions import Fraction as F
from gefi_quant.vendor_identity_eval import evaluate_identity_merges, replay_alias_incidents
from gefi_quant.vendor_risk import replay_incidents
from gefi_quant.cash import NumericalError


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def vendor(i, name, tax, country, status='approved', spend='1000', cat='cloud'):
    return {'id': i, 'legalName': name, 'taxId': tax, 'country': country, 'category': cat,
            'approvalStatus': status, 'annualSpendMinor': spend}


def pair(i, a, b, label):
    return {'id': i, 'vendorIds': [a, b], 'label': label}


def merge_config():
    return {'vendors': [vendor('A1', 'Acme Cloud Inc', 'US-1', 'US'), vendor('A2', 'ACME CLOUD', None, 'US', 'pending', '0'),
                        vendor('B1', 'Bravo Freight Ltd', 'GB7', 'GB'), vendor('B2', 'Bravo Logistics', 'gb-7', 'GB'),
                        vendor('C1', 'Charlie Pay', 'DE1', 'DE'), vendor('C2', 'Charlie Payments GmbH', None, 'DE', 'pending'),
                        vendor('D1', 'Delta Data', 'FR1', 'FR'), vendor('D2', 'Delta Data', 'IT9', 'IT'),
                        vendor('E1', 'Echo Systems Inc', 'US-5', 'US'), vendor('E2', 'Echo Systems LLC', 'US-6', 'US'),
                        vendor('F1', 'Foxtrot Labs', None, 'US'), vendor('F2', 'FOXTROT LABS', None, 'US')],
            'labelledPairs': [pair('P1', 'A1', 'A2', 'same_supplier'), pair('P2', 'B1', 'B2', 'same_supplier'),
                              pair('P3', 'C1', 'C2', 'same_supplier'), pair('P4', 'D1', 'D2', 'different_supplier'),
                              pair('P5', 'E1', 'E2', 'different_supplier'), pair('P6', 'F1', 'F2', 'same_supplier'),
                              pair('P7', 'A1', 'B1', 'different_supplier')],
            'requestedAssurance': 'none'}


def ev(i, v, comp):
    return {'id': i, 'vendorId': v, 'component': comp, 'observedOn': '2025-12-01', 'riskScore': '0.4', 'source': 'src'}


def inc(i, v, occurred, reported):
    return {'id': i, 'vendorId': v, 'occurredOn': occurred, 'reportedOn': reported, 'severity': 'material'}


def replay_config():
    rules = {'version': 'r1', 'weights': {'financial': '1', 'operational': '1', 'cyber': '1', 'concentration': '1'},
             'evidenceMaxAgeDays': {'financial': 365, 'cyber': 180}, 'incidentLookbackDays': 90,
             'incidentPoints': {'material': '0.5', 'minor': '0.1'}, 'reviewThreshold': '0.4', 'materialChangeDelta': '0.1'}
    return {'currency': 'USD', 'minorDigits': 2, 'ruleSet': rules,
            'vendors': [vendor('A1', 'Acme Cloud Inc', 'US-1', 'US', spend='5000'),
                        vendor('A2', 'ACME CLOUD', None, 'US', 'pending', '0'),
                        vendor('C1', 'Charlie Pay', 'DE1', 'DE', spend='5000'),
                        vendor('C2', 'Charlie Payments GmbH', None, 'DE', spend='0')],
            'evidence': [ev('EA1', 'A1', 'financial'), ev('EA2', 'A1', 'cyber'),
                         ev('EC1', 'C1', 'financial'), ev('EC2', 'C1', 'cyber')],
            'incidents': [inc('X1', 'A2', '2025-12-20', '2025-12-21'), inc('X2', 'A1', '2026-01-15', '2026-01-16'),
                          inc('X3', 'A2', '2026-02-10', '2026-02-11'), inc('Y1', 'C2', '2025-12-20', '2025-12-21'),
                          inc('Y2', 'C1', '2026-01-20', '2026-01-21')],
            'checkpoints': ['2026-01-01', '2026-02-01', '2026-03-01'], 'horizonDays': 30,
            'labelledPairs': [pair('L1', 'A1', 'A2', 'same_supplier'), pair('L2', 'C1', 'C2', 'same_supplier'),
                              pair('L3', 'A1', 'C1', 'different_supplier')],
            'requestedAssurance': 'none'}


class VendorIdentityEvalTests(unittest.TestCase):
    def test_pairwise_precision_recall_hand_computed(self):
        r = evaluate_identity_merges(merge_config())
        s, b = r['policies']['slice1_candidate_groups'], r['policies']['exact_normalised_name_baseline']
        # Slice 1: P1 (name+country acmecloud|US), P2 (taxId GB7), P6 (foxtrotlabs|US) hit; P5 echosystems|US is a
        # false merge; P3 (charliepay vs charliepayments) missed; P4, P7 true negatives.
        # precision 3/(3+1) = 3/4, recall 3/(3+1) = 3/4, false-merge rate 1/3.
        self.assertEqual((s['truePositives'], s['falseMerges'], s['missedMerges'], s['trueNegatives']), (3, 1, 1, 2))
        self.assertEqual((fr(s['precision']), fr(s['recall']), fr(s['falseMergeRate'])), (F(3, 4), F(3, 4), F(1, 3)))
        # Baseline (exact lowercase alphanumeric name): only P6 foxtrotlabs and P4 deltadata (false merge) match.
        # precision 1/2, recall 1/4, false-merge rate 1/3.
        self.assertEqual((b['truePositives'], b['falseMerges'], b['missedMerges'], b['trueNegatives']), (1, 1, 3, 2))
        self.assertEqual((fr(b['precision']), fr(b['recall']), fr(b['falseMergeRate'])), (F(1, 2), F(1, 4), F(1, 3)))
        self.assertEqual(r['labelCounts'], {'same_supplier': 4, 'different_supplier': 3})

    def test_false_merge_and_missed_merge_lists(self):
        r = evaluate_identity_merges(merge_config())['policies']
        s, b = r['slice1_candidate_groups'], r['exact_normalised_name_baseline']
        self.assertEqual([(x['pairId'], x['matchedOn'], x['conflicts']) for x in s['falseMergeList']],
                         [('P5', ['nameCountry'], ['conflicting_tax_ids'])])
        self.assertEqual([x['pairId'] for x in s['missedMergeList']], ['P3'])
        self.assertEqual(s['missedMergeList'][0]['keys']['C2'],
                         {'taxKey': None, 'nameCountryKey': 'charliepayments|DE', 'baselineNameKey': 'charliepaymentsgmbh'})
        self.assertEqual([x['pairId'] for x in b['falseMergeList']], ['P4'])
        self.assertEqual([x['pairId'] for x in b['missedMergeList']], ['P1', 'P2', 'P3'])
        self.assertEqual(s['truePositivePairIds'], ['P1', 'P2', 'P6'])

    def test_never_auto_merged(self):
        c = merge_config()
        r = evaluate_identity_merges(c)
        self.assertTrue(r['mergesApplied'].startswith('none'))
        self.assertTrue(all(p['mergeAction'] == 'manual_review_no_auto_merge' for p in r['policies'].values()))
        self.assertEqual(len(r['pairs']), 7)  # every input record survives; nothing is collapsed
        rr = replay_alias_incidents(replay_config())
        self.assertEqual(rr['scenarioKind'], 'counterfactual_attribution_not_a_merge')
        self.assertTrue(rr['mergesApplied'].startswith('none'))

    def test_baseline_normalisation_and_empty_key(self):
        c = merge_config()
        c['vendors'] = [vendor('N1', 'Kilo-Data, S.A.', None, 'ES'), vendor('N2', 'kilo data sa', None, 'PT'),
                        vendor('N3', '--', None, 'US'), vendor('N4', '..', None, 'US')]
        c['labelledPairs'] = [pair('Q1', 'N1', 'N2', 'same_supplier'), pair('Q2', 'N3', 'N4', 'different_supplier')]
        r = evaluate_identity_merges(c)
        got = {p['pairId']: p['predicted'] for p in r['pairs']}
        # 'kilodatasa' == 'kilodatasa' (country ignored by the baseline); slice 1 needs the same country.
        self.assertEqual(got['Q1'], {'slice1_candidate_groups': False, 'exact_normalised_name_baseline': True})
        # Empty normalised names never match under the baseline; slice 1 groups them on '' + country.
        self.assertFalse(got['Q2']['exact_normalised_name_baseline'])
        self.assertTrue(got['Q2']['slice1_candidate_groups'])
        self.assertEqual([x['pairId'] for x in r['policies']['slice1_candidate_groups']['falseMergeList']], ['Q2'])
        # Baseline: Q1 TP, nothing else predicted -> precision 1, recall 1, false-merge rate 0/1.
        b = r['policies']['exact_normalised_name_baseline']
        self.assertEqual((fr(b['precision']), fr(b['recall']), fr(b['falseMergeRate'])), (1, 1, 0))

    def test_inconsistent_and_invalid_pairs_raise_specific_codes(self):
        cases = [(lambda c: c['labelledPairs'].append(pair('P8', 'A2', 'B1', 'different_supplier')), None),
                 (lambda c: c['labelledPairs'].append(pair('P8', 'A2', 'B2', 'same_supplier')) or
                  c['labelledPairs'].append(pair('P9', 'A2', 'B1', 'same_supplier')), 'INCONSISTENT_LABELS'),
                 (lambda c: c['labelledPairs'].append(pair('P1', 'D1', 'F1', 'same_supplier')), 'DUPLICATE_PAIR_ID'),
                 (lambda c: c['labelledPairs'].append(pair('P8', 'A2', 'A1', 'same_supplier')), 'DUPLICATE_PAIR'),
                 (lambda c: c['labelledPairs'].append(pair('P8', 'A1', 'A1', 'same_supplier')), 'SELF_PAIR'),
                 (lambda c: c['labelledPairs'].append(pair('P8', 'A1', 'Z9', 'same_supplier')), 'UNKNOWN_VENDOR'),
                 (lambda c: c['labelledPairs'].append(pair('P8', 'A1', 'D1', 'maybe')), 'INVALID_PAIR_LABEL'),
                 (lambda c: c['labelledPairs'].append({'id': 'P8', 'vendorIds': ['A1'], 'label': 'same_supplier'}), 'PAIR_SHAPE'),
                 (lambda c: c['labelledPairs'][0].update(note='x'), 'INPUT_FIELDS'),
                 (lambda c: c.update(labelledPairs=[]), 'RECORD_COUNT'),
                 (lambda c: c['vendors'][0].update(country='usa'), 'INVALID_COUNTRY'),
                 (lambda c: c.update(requestedAssurance='maybe'), 'ASSURANCE_POLICY')]
        for mutate, code in cases:
            c = merge_config()
            mutate(c)
            if code is None:  # A2-B1 different is consistent: A2 and B1 sit in different same-supplier clusters
                evaluate_identity_merges(c)
                continue
            with self.assertRaises(NumericalError) as e:
                evaluate_identity_merges(c)
            self.assertEqual(e.exception.code, code)
        c = replay_config()
        c['incidents'][0]['vendorId'] = 'Z9'
        with self.assertRaises(NumericalError) as e:
            replay_alias_incidents(c)
        self.assertEqual(e.exception.code, 'UNKNOWN_VENDOR')

    def test_alias_replay_missed_incidents_hand_computed(self):
        r = replay_alias_incidents(replay_config())
        sc = {k: v['policies']['model'] for k, v in r['scenarios'].items()}
        # Threshold .4; A1 and C1 have financial .4, cyber .4 and concentration .5 (5000/10000).
        # As recorded, A1 at Jan1 has no incident in its own record: (.4+.4+0+.5)/4 = .325 -> no alert, so X2
        # (Jan15) is missed; X3 is on unapproved alias A2 and is not evaluated; Y2 (C1, Jan20) is missed.
        self.assertEqual((sc['as_recorded']['materialIncidents'], sc['as_recorded']['missedIncidentIds']), (2, ['X2', 'Y2']))
        # All labelled merges: X1 -> A1 gives op .5 at Jan1: 1.8/4 = .45 -> alert, detects X2 (lead 14) and,
        # at Feb1 (op min(1, 2*.5) = 1 -> 2.3/4), X3 (Feb10). Y1 -> C1 likewise detects Y2. 3 incidents, 0 missed.
        self.assertEqual((sc['all_labelled_merges']['materialIncidents'], sc['all_labelled_merges']['missedIncidentIds']),
                         (3, []))
        # Slice 1 confirms A1~A2 only (C pair missed): Y2 stays missed.
        self.assertEqual(sc['confirmed_slice1_candidate_merges']['missedIncidentIds'], ['Y2'])
        self.assertEqual(sc['confirmed_slice1_candidate_merges']['detectedIncidentIds'], ['X2', 'X3'])
        # Baseline confirms neither ('acmecloudinc' != 'acmecloud'): same as recorded.
        self.assertEqual(sc['confirmed_baseline_merges']['missedIncidentIds'], ['X2', 'Y2'])
        self.assertEqual(sc['confirmed_baseline_merges']['evaluatedIncidentIds'], ['X2', 'Y2'])

    def test_missed_merge_effect(self):
        e = replay_alias_incidents(replay_config())['missedMergeEffect']
        s, b = e['slice1_candidate_groups'], e['exact_normalised_name_baseline']
        self.assertEqual((s['missedMerges'], s['incidentIdsLostToMissedMerges'], s['missedMaterialIncidentsDelta'],
                          s['materialIncidentsDelta'], s['notEvaluatedUnderScenario']), (1, ['Y2'], 1, 0, []))
        self.assertEqual((b['missedMerges'], b['incidentIdsLostToMissedMerges'], b['missedMaterialIncidentsDelta'],
                          b['materialIncidentsDelta'], b['notEvaluatedUnderScenario']), (2, ['X2', 'X3', 'Y2'], 2, -1, ['X3']))

    def test_alias_incidents_and_canonical_rule(self):
        r = replay_alias_incidents(replay_config())
        self.assertEqual([(a['incidentId'], a['recordedVendorId'], a['canonicalVendorId'], a['recordedVendorApproved'])
                          for a in r['aliasIncidents']],
                         [('X1', 'A2', 'A1', False), ('X3', 'A2', 'A1', False), ('Y1', 'C2', 'C1', True)])
        self.assertEqual(r['scenarios']['all_labelled_merges']['clusters'], [['A1', 'A2'], ['C1', 'C2']])
        self.assertEqual(r['scenarios']['as_recorded']['reattributedIncidentIds'], [])
        # A cluster with no approved member keeps the smallest id as canonical and stays outside the replay.
        c = replay_config()
        c['vendors'] += [vendor('G1', 'Golf Ltd', None, 'US', 'pending', '0'), vendor('G2', 'GOLF', None, 'US', 'rejected', '0')]
        c['incidents'].append(inc('Z1', 'G2', '2026-02-01', '2026-02-02'))
        c['labelledPairs'].append(pair('L4', 'G1', 'G2', 'same_supplier'))
        r = replay_alias_incidents(c)
        self.assertIn(('Z1', 'G1'), [(a['incidentId'], a['canonicalVendorId']) for a in r['aliasIncidents']])
        self.assertNotIn('Z1', r['scenarios']['all_labelled_merges']['policies']['model']['evaluatedIncidentIds'])

    def test_as_recorded_equals_slice_one_replay(self):
        c = replay_config()
        direct = replay_incidents({k: v for k, v in c.items() if k != 'labelledPairs'})
        got = replay_alias_incidents(c)['scenarios']['as_recorded']['policies']
        for p in ('model', 'incident_history_baseline'):
            self.assertEqual(got[p]['missedIncidentIds'], direct['policies'][p]['missedIncidentIds'])
            self.assertEqual(got[p]['alertPrecision'], direct['policies'][p]['alertPrecision'])
            self.assertEqual(got[p]['alerts'], direct['policies'][p]['alerts'])

    def test_proof_required_blocked(self):
        for fn, c in ((evaluate_identity_merges, merge_config()), (replay_alias_incidents, replay_config())):
            c['requestedAssurance'] = 'proof_required'
            r = fn(c)
            self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
            self.assertEqual(r['modelVersion'], 'vendor-identity-eval-1.0.0')

    def test_inputs_not_mutated_deterministic_and_order_independent(self):
        for fn, make in ((evaluate_identity_merges, merge_config), (replay_alias_incidents, replay_config)):
            c = make()
            before = copy.deepcopy(c)
            first = fn(c)
            self.assertEqual(c, before)
            self.assertEqual(fn(make()), first)
            rev = make()
            rev['labelledPairs'].reverse()
            for p in rev['labelledPairs']:
                p['vendorIds'].reverse()
            out = fn(rev)
            self.assertEqual(out['policies' if 'policies' in out else 'scenarios'],
                             first['policies' if 'policies' in first else 'scenarios'])
            self.assertNotEqual(out['configurationSha256'], first['configurationSha256'])


if __name__ == '__main__':
    unittest.main()
