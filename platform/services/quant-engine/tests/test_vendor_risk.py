import copy
import unittest
from fractions import Fraction as F
from gefi_quant.vendor_risk import assess_vendors, replay_incidents
from gefi_quant.cash import NumericalError


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def rules(version='r1'):
    return {'version': version, 'weights': {'financial': '1', 'operational': '1', 'cyber': '1', 'concentration': '1'},
            'evidenceMaxAgeDays': {'financial': 365, 'cyber': 180}, 'incidentLookbackDays': 90,
            'incidentPoints': {'material': '0.5', 'minor': '0.1'}, 'reviewThreshold': '0.5', 'materialChangeDelta': '0.1'}


def vendor(i, name, tax, country, cat, status, spend):
    return {'id': i, 'legalName': name, 'taxId': tax, 'country': country, 'category': cat,
            'approvalStatus': status, 'annualSpendMinor': spend}


def ev(i, v, comp, on, score):
    return {'id': i, 'vendorId': v, 'component': comp, 'observedOn': on, 'riskScore': score, 'source': 'src-' + comp}


def inc(i, v, occurred, reported, sev):
    return {'id': i, 'vendorId': v, 'occurredOn': occurred, 'reportedOn': reported, 'severity': sev}


def config():
    return {'asOf': '2026-12-01', 'currency': 'USD', 'minorDigits': 2, 'ruleSet': rules(),
            'vendors': [vendor('V1', 'Acme Cloud Inc', 'US-12-345', 'US', 'cloud', 'approved', '6000'),
                        vendor('V2', 'Beta Logistics Ltd', 'GB999', 'GB', 'logistics', 'approved', '3000'),
                        vendor('V3', 'Gamma Pay', None, 'US', 'payments', 'approved', '1000'),
                        vendor('V4', 'ACME CLOUD', 'us12345', 'US', 'cloud', 'pending', '500')],
            'evidence': [ev('E1', 'V1', 'financial', '2026-06-01', '0.4'), ev('E2', 'V1', 'cyber', '2026-03-01', '0.2'),
                         ev('E3', 'V1', 'cyber', '2026-12-15', '0.9'), ev('E4', 'V2', 'financial', '2025-01-01', '0.3'),
                         ev('E5', 'V2', 'cyber', '2026-11-01', '0.5')],
            'incidents': [inc('I1', 'V1', '2026-10-01', '2026-10-03', 'material'),
                          inc('I2', 'V1', '2026-11-20', '2026-12-05', 'minor'),
                          inc('I3', 'V2', '2026-11-10', '2026-11-10', 'minor'),
                          inc('I4', 'V3', '2026-05-01', '2026-05-02', 'material')],
            'priorAssessments': [{'vendorId': 'V1', 'ruleVersion': 'r1', 'asOf': '2026-11-01', 'compositeScore': '0.45'},
                                 {'vendorId': 'V2', 'ruleVersion': 'r1', 'asOf': '2026-11-01', 'compositeScore': '0.1'}],
            'requestedAssurance': 'none'}


def replay_config():
    return {'currency': 'USD', 'minorDigits': 2, 'ruleSet': rules(),
            'vendors': [vendor('A', 'Alpha Hosting', 'T1', 'US', 'cloud', 'approved', '5000'),
                        vendor('B', 'Bravo Compute', 'T2', 'US', 'cloud', 'approved', '3000'),
                        vendor('C', 'Charlie Freight', 'T3', 'DE', 'logistics', 'approved', '2000')],
            'evidence': [ev('A-F', 'A', 'financial', '2025-12-15', '0.9'), ev('A-C', 'A', 'cyber', '2025-12-20', '0.6'),
                         ev('B-F', 'B', 'financial', '2025-12-01', '0.2'), ev('B-C', 'B', 'cyber', '2026-03-15', '0.9'),
                         ev('C-C', 'C', 'cyber', '2025-06-01', '0.1')],
            'incidents': [inc('X1', 'A', '2026-01-20', '2026-01-21', 'material'),
                          inc('X2', 'B', '2026-02-15', '2026-02-16', 'material'),
                          inc('X3', 'C', '2026-01-10', '2026-01-10', 'minor')],
            'checkpoints': ['2026-01-01', '2026-02-01', '2026-03-01'], 'horizonDays': 30, 'requestedAssurance': 'none'}


def by_id(result):
    return {r['vendorId']: r for r in result['vendors']}


class VendorRiskTests(unittest.TestCase):
    def test_component_scores_and_decomposition_hand_computed(self):
        # Approved spend 6000+3000+1000 = 10000 (V4 pending excluded): shares .6/.3/.1.
        # V1: financial .4 (183 days <= 365), cyber expired, operational 1 material * .5 = .5, concentration .6.
        #     composite (.4+.5+.6)/3 = .5 -> risk_review (>= .5); contributions .4/3, .5/3, .6/3.
        # V2: financial expired (699 days), cyber .5, operational 1 minor * .1, concentration .3 -> .9/3 = .3.
        # V3: no evidence, operational 0 (I4 outside 90-day lookback), concentration .1 -> .1/2 = .05.
        r = assess_vendors(config())
        v = by_id(r)
        self.assertEqual(fr(v['V1']['compositeScore']), F(1, 2))
        self.assertEqual({k: fr(c['contribution']) for k, c in v['V1']['components'].items() if c['contribution']},
                         {'financial': F(4, 30), 'operational': F(5, 30), 'concentration': F(6, 30)})
        self.assertEqual(fr(v['V2']['compositeScore']), F(3, 10))
        self.assertEqual(fr(v['V2']['components']['operational']['score']), F(1, 10))
        self.assertEqual(fr(v['V3']['compositeScore']), F(1, 20))
        for row in r['vendors']:
            parts = [fr(c['contribution']) for c in row['components'].values() if c['contribution'] is not None]
            self.assertEqual(sum(parts), fr(row['compositeScore']))
        self.assertEqual(v['V1']['actions'], ['risk_review', 'evidence_refresh:cyber', 'identity_review'])
        self.assertEqual(v['V2']['actions'], ['evidence_refresh:financial'])
        self.assertEqual(r['experimentStatus'], 'not_run')
        self.assertEqual(r['modelVersion'], 'vendor-risk-1.0.0')
        self.assertIn('composite', r['rules'])
        self.assertIn('componentScore', r['units'])

    def test_expired_evidence_is_never_current_or_assurance(self):
        r = assess_vendors(config())
        cyber = by_id(r)['V1']['components']['cyber']
        fresh = by_id(r)['V1']['evidenceFreshness']['cyber']
        # E2 observed 2026-03-01, age 275 days > 180 -> expired; its .2 is kept only as lastObservedRiskScore.
        self.assertEqual((cyber['status'], cyber['score'], cyber['contribution']), ('expired', None, None))
        self.assertEqual((fresh['status'], fresh['ageDays'], fr(fresh['lastObservedRiskScore'])), ('expired', 275, F(1, 5)))
        self.assertTrue(r['assuranceStatements'].startswith('none_generated'))
        # A very favourable expired score (0 risk) cannot improve the composite.
        c = config()
        c['evidence'][1]['riskScore'] = '0'
        self.assertEqual(by_id(assess_vendors(c))['V1']['compositeScore'], by_id(r)['V1']['compositeScore'])
        # Age exactly at the limit is current; one day more is expired (cyber limit 180).
        c = config()
        c['evidence'][1]['observedOn'] = '2026-06-04'  # 180 days before 2026-12-01
        self.assertEqual(by_id(assess_vendors(c))['V1']['components']['cyber']['status'], 'current')
        c['evidence'][1]['observedOn'] = '2026-06-03'
        self.assertEqual(by_id(assess_vendors(c))['V1']['components']['cyber']['status'], 'expired')

    def test_future_evidence_and_incidents_withheld(self):
        r = assess_vendors(config())
        # E3 (2026-12-15) and I2 (reported 2026-12-05) are after asOf 2026-12-01.
        self.assertEqual(r['withheld'], {'evidenceObservedAfterAsOf': 1, 'incidentsReportedAfterAsOf': 1})
        self.assertEqual(by_id(r)['V1']['incidentCounts'], {'material': 1, 'minor': 0})
        c = config()
        c['asOf'] = '2026-12-20'
        c['priorAssessments'] = []
        v1 = by_id(assess_vendors(c))['V1']
        # Now E3 cyber .9 (5 days old) is current and I2 minor counts: operational .5+.1 = .6.
        self.assertEqual(fr(v1['components']['cyber']['score']), F(9, 10))
        self.assertEqual(fr(v1['components']['operational']['score']), F(3, 5))
        # composite (.4 + .6 + .9 + .6)/4 = .625
        self.assertEqual(fr(v1['compositeScore']), F(5, 8))

    def test_exact_spend_concentration_excludes_unapproved(self):
        c = config()
        c['vendors'][0]['annualSpendMinor'] = '1'
        c['vendors'][1]['annualSpendMinor'] = '1'
        c['vendors'][2]['annualSpendMinor'] = '1'
        r = assess_vendors(c)
        self.assertEqual([fr(v['spendShare']) for v in r['vendors']], [F(1, 3)] * 3)
        self.assertEqual(fr(r['spendConcentrationHhi']), F(1, 3))
        r = assess_vendors(config())
        # .6^2 + .3^2 + .1^2 = .46; V4 (pending) is not in the denominator.
        self.assertEqual(fr(r['spendConcentrationHhi']), F(46, 100))
        self.assertEqual(r['approvedSpendMinor'], '10000')
        self.assertEqual(r['excludedNotApprovedVendors'], ['V4'])
        self.assertEqual([v['vendorId'] for v in r['vendors']], ['V1', 'V2', 'V3'])

    def test_missing_evidence_explicit_with_bounds(self):
        v3 = by_id(assess_vendors(config()))['V3']
        self.assertEqual(v3['nonCurrentComponents'], ['financial', 'cyber'])
        self.assertEqual(v3['evidenceFreshness']['financial']['status'], 'missing')
        self.assertEqual(fr(v3['weightCoverage']), F(1, 2))
        # weighted available = 0 + .1; lower .1/4 = .025, upper (.1 + 2)/4 = .525.
        self.assertEqual(fr(v3['compositeBounds']['lower']), F(1, 40))
        self.assertEqual(fr(v3['compositeBounds']['upper']), F(21, 40))
        self.assertEqual(v3['actions'], ['evidence_refresh:financial', 'evidence_refresh:cyber'])

    def test_material_change_opens_case_and_holds_score(self):
        r = assess_vendors(config())
        v = by_id(r)
        # V1: |.5 - .45| = .05 < .1 -> updated. V2: |.3 - .1| = .2 >= .1 -> case, published stays .1.
        self.assertEqual((v['V1']['scoreState'], fr(v['V1']['publishedScore'])), ('updated', F(1, 2)))
        self.assertEqual((v['V2']['scoreState'], fr(v['V2']['publishedScore'])), ('held_pending_case', F(1, 10)))
        self.assertEqual(v['V3']['scoreState'], 'initial')
        self.assertEqual(len(r['materialChangeCases']), 1)
        case = r['materialChangeCases'][0]
        self.assertEqual((case['vendorId'], case['status'], case['reasons']), ('V2', 'open', ['score_delta_at_or_above_threshold']))
        self.assertEqual(fr(case['delta']), F(1, 5))
        self.assertEqual(case['componentSnapshot']['financial'], {'status': 'expired', 'score': None})
        self.assertEqual(case['caseId'], assess_vendors(config())['materialChangeCases'][0]['caseId'])
        c = config()
        c['ruleSet']['version'] = 'r2'
        reasons = {k['vendorId']: k['reasons'] for k in assess_vendors(c)['materialChangeCases']}
        self.assertEqual(reasons, {'V1': ['rule_version_changed'], 'V2': ['score_delta_at_or_above_threshold', 'rule_version_changed']})

    def test_supplier_identity_merge_candidates(self):
        m = assess_vendors(config())['mergeCandidates']
        # V1 'Acme Cloud Inc'/US-12-345 and V4 'ACME CLOUD'/us12345 match on both keys; never auto-merged.
        self.assertEqual([(x['matchedOn'], x['normalizedKey'], x['vendorIds']) for x in m],
                         [('nameCountry', 'acmecloud|US', ['V1', 'V4']), ('taxId', 'US12345', ['V1', 'V4'])])
        self.assertTrue(all(x['action'] == 'manual_review_no_auto_merge' and x['conflict'] is None for x in m))
        self.assertEqual(fr(m[0]['approvedSpendShareIfMerged']), F(3, 5))  # V4 not approved: 6000/10000
        c = config()
        c['vendors'][3]['taxId'] = 'XX-1'
        m = assess_vendors(c)['mergeCandidates']
        self.assertEqual([(x['matchedOn'], x['conflict']) for x in m], [('nameCountry', 'conflicting_tax_ids')])

    def test_incident_replay_hand_computed(self):
        r = replay_incidents(replay_config())
        m, b = r['policies']['model'], r['policies']['incident_history_baseline']
        # Model alerts A at every checkpoint: Jan1 (.9+.6+0+.5)/4 = .5, Feb1/Mar1 (.9+.6+.5+.5)/4 = .625.
        self.assertEqual([p['alerts']['model'] for p in r['perCheckpoint']], [['A'], ['A'], ['A']])
        # Only (A, Jan1) precedes X1 (Jan20) within 30 days -> precision 1/3; X1 lead 19 days; X2 (B) missed.
        self.assertEqual(fr(m['alertPrecision']), F(1, 3))
        self.assertEqual((m['materialIncidents'], m['missedMaterialIncidents'], m['missedIncidentIds']), (2, 1, ['X2']))
        self.assertEqual(fr(m['meanLeadDays']), 19)
        self.assertIsNone(m['meanReactiveDetectionDelayDays'])
        self.assertEqual(m['reviewerWorkload']['alertsPerCheckpoint'], [1, 1, 1])
        # Baseline alerts only after incidents are reported: [0, 2 (A, C), 3 (A, B, C)] -> 0/5 precision;
        # both missed; reactive delays X1 Feb1-Jan20 = 12, X2 Mar1-Feb15 = 14 -> mean 13.
        self.assertEqual(b['reviewerWorkload']['alertsPerCheckpoint'], [0, 2, 3])
        self.assertEqual((fr(b['alertPrecision']), b['missedMaterialIncidents']), (0, 2))
        self.assertEqual(fr(b['meanReactiveDetectionDelayDays']), 13)
        self.assertEqual(fr(b['reviewerWorkload']['meanAlertsPerCheckpoint']), F(5, 3))
        # Coverage: cloud 12 slots, A both current x3, B financial current x3, B cyber missing (B-C after Mar1) -> 3/4.
        cov = r['sourceCoverageByCategory']
        self.assertEqual((cov['cloud']['slots'], fr(cov['cloud']['currentRate']), fr(cov['cloud']['missingRate'])), (12, F(3, 4), F(1, 4)))
        self.assertEqual((fr(cov['logistics']['expiredRate']), fr(cov['logistics']['missingRate'])), (F(1, 2), F(1, 2)))
        self.assertEqual(m['byCategory']['cloud']['missedMaterialIncidents'], 1)
        self.assertIsNone(m['byCategory']['logistics']['alertPrecision'])
        self.assertEqual([p['withheld'] for p in r['perCheckpoint']],
                         [{'evidenceObservedAfterAsOf': 1, 'incidentsReportedAfterAsOf': 3},
                          {'evidenceObservedAfterAsOf': 1, 'incidentsReportedAfterAsOf': 1},
                          {'evidenceObservedAfterAsOf': 1, 'incidentsReportedAfterAsOf': 0}])

    def test_decomposition_invariant_over_deterministic_weights(self):
        seed = 7
        for _ in range(60):
            c = config()
            for k in c['ruleSet']['weights']:
                seed = (seed * 1103515245 + 12345) % 2 ** 31
                c['ruleSet']['weights'][k] = str(seed % 5)
            if all(w == '0' for w in c['ruleSet']['weights'].values()):
                continue
            for row in assess_vendors(c)['vendors']:
                parts = [fr(x['contribution']) for x in row['components'].values() if x['contribution'] is not None]
                lo, hi = fr(row['compositeBounds']['lower']), fr(row['compositeBounds']['upper'])
                self.assertLessEqual(lo, hi)
                if row['compositeScore'] is not None:
                    self.assertEqual(sum(parts), fr(row['compositeScore']))
                    self.assertTrue(0 <= fr(row['compositeScore']) <= 1)

    def test_invalid_inputs_raise_specific_codes(self):
        cases = [(lambda c: c.update(extra=1), 'INPUT_FIELDS'),
                 (lambda c: c['evidence'][0].update(vendorId='V9'), 'UNKNOWN_VENDOR'),
                 (lambda c: c['vendors'][1].update(id='V1'), 'DUPLICATE_VENDOR_ID'),
                 (lambda c: c['evidence'][1].update(observedOn='2026-06-01', component='financial'), 'EVIDENCE_DATE_CONFLICT'),
                 (lambda c: c['evidence'][1].update(id='E1'), 'DUPLICATE_EVIDENCE_ID'),
                 (lambda c: c['evidence'][0].update(observedOn='2026-02-30'), 'INVALID_DATE'),
                 (lambda c: c['evidence'][0].update(riskScore='1.5'), 'SCORE_RANGE'),
                 (lambda c: c['evidence'][0].update(component='esg'), 'INVALID_COMPONENT'),
                 (lambda c: c['incidents'][0].update(reportedOn='2026-09-01'), 'REPORTED_BEFORE_OCCURRED'),
                 (lambda c: c['ruleSet'].update(weights={'financial': '0', 'operational': '0', 'cyber': '0', 'concentration': '0'}), 'WEIGHTS_ZERO'),
                 (lambda c: c['priorAssessments'][0].update(asOf='2026-12-01'), 'PRIOR_NOT_BEFORE_ASOF'),
                 (lambda c: c['vendors'][0].update(approvalStatus='maybe'), 'INVALID_APPROVAL_STATUS'),
                 (lambda c: c.update(currency='usd'), 'INVALID_CURRENCY')]
        for mutate, code in cases:
            c = config()
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                assess_vendors(c)
            self.assertEqual(e.exception.code, code)
        c = replay_config()
        c['checkpoints'] = ['2026-02-01', '2026-01-01']
        with self.assertRaises(NumericalError) as e:
            replay_incidents(c)
        self.assertEqual(e.exception.code, 'CHECKPOINT_ORDER')

    def test_proof_required_blocked(self):
        for fn, c in ((assess_vendors, config()), (replay_incidents, replay_config())):
            c['requestedAssurance'] = 'proof_required'
            r = fn(c)
            self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
            self.assertEqual(r['modelVersion'], 'vendor-risk-1.0.0')

    def test_inputs_not_mutated_and_deterministic(self):
        for fn, make in ((assess_vendors, config), (replay_incidents, replay_config)):
            c = make()
            before = copy.deepcopy(c)
            first = fn(c)
            self.assertEqual(c, before)
            self.assertEqual(fn(make()), first)


if __name__ == '__main__':
    unittest.main()
