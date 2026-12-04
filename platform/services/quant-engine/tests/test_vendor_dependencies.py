import copy
import unittest
from fractions import Fraction as F
from gefi_quant.vendor_dependencies import analyse_dependencies, check_assurance_summary
from gefi_quant.cash import NumericalError


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def graph():
    # VA and VB both rely on sub-processor SX (fourth party), which relies on SY (fifth party).
    # P1 (critical): r1 = A1 or B1 (two vendors, both via SX/SY); r2 = C1 or C2 (both VC).
    # P2 (critical): A2 only. P3 (not critical): C1 only. P4 (critical): B1 or C2 (no common party).
    return {'graphVersion': 'g1', 'requestedAssurance': 'none',
            'vendors': [{'id': 'VA'}, {'id': 'VB'}, {'id': 'VC'}, {'id': 'VD'}],
            'subProcessors': [{'id': 'SX', 'subProcessorIds': ['SY']}, {'id': 'SY', 'subProcessorIds': []},
                              {'id': 'SZ', 'subProcessorIds': []}, {'id': 'SU', 'subProcessorIds': []}],
            'services': [{'id': 'A1', 'vendorId': 'VA', 'subProcessorIds': ['SX']},
                         {'id': 'A2', 'vendorId': 'VA', 'subProcessorIds': []},
                         {'id': 'B1', 'vendorId': 'VB', 'subProcessorIds': ['SX']},
                         {'id': 'C1', 'vendorId': 'VC', 'subProcessorIds': ['SZ']},
                         {'id': 'C2', 'vendorId': 'VC', 'subProcessorIds': []}],
            'processes': [{'id': 'P1', 'critical': True, 'requirements': [{'id': 'r1', 'serviceIds': ['A1', 'B1']},
                                                                          {'id': 'r2', 'serviceIds': ['C1', 'C2']}]},
                          {'id': 'P2', 'critical': True, 'requirements': [{'id': 'r1', 'serviceIds': ['A2']}]},
                          {'id': 'P3', 'critical': False, 'requirements': [{'id': 'r1', 'serviceIds': ['C1']}]},
                          {'id': 'P4', 'critical': True, 'requirements': [{'id': 'r1', 'serviceIds': ['B1', 'C2']}]}]}


def parties(r):
    return {p['partyId']: p for p in r['parties']}


def rules():
    return {'version': 'r1', 'weights': {'financial': '1', 'operational': '1', 'cyber': '1', 'concentration': '1'},
            'evidenceMaxAgeDays': {'financial': 365, 'cyber': 180}, 'incidentLookbackDays': 90,
            'incidentPoints': {'material': '0.5', 'minor': '0.1'}, 'reviewThreshold': '0.5', 'materialChangeDelta': '0.1'}


def vendor(i, name, status):
    return {'id': i, 'legalName': name, 'taxId': None, 'country': 'US', 'category': 'cloud', 'approvalStatus': status,
            'annualSpendMinor': '1000'}


def sentence(i, v, text, *assertions):
    return {'id': i, 'vendorId': v, 'text': text, 'assertions': [{'subject': s, 'polarity': p} for s, p in assertions]}


def summary_config(sentences):
    return {'asOf': '2026-12-01', 'ruleSet': rules(), 'requestedAssurance': 'none',
            'vendors': [vendor('V1', 'Acme Cloud', 'approved'), vendor('V2', 'Beta Hosting', 'approved'),
                        vendor('V3', 'Gamma Pay', 'pending')],
            # V1: financial 183 days (current, <= 365); cyber 275 days (expired, > 180); the 2026-12-15 item is future.
            # V2: cyber 30 days current; no financial evidence (missing).
            'evidence': [{'id': 'E1', 'vendorId': 'V1', 'component': 'financial', 'observedOn': '2026-06-01',
                          'riskScore': '0.4', 'source': 's'},
                         {'id': 'E2', 'vendorId': 'V1', 'component': 'cyber', 'observedOn': '2026-03-01',
                          'riskScore': '0.1', 'source': 's'},
                         {'id': 'E3', 'vendorId': 'V1', 'component': 'cyber', 'observedOn': '2026-12-15',
                          'riskScore': '0.1', 'source': 's'},
                         {'id': 'E4', 'vendorId': 'V2', 'component': 'cyber', 'observedOn': '2026-11-01',
                          'riskScore': '0.3', 'source': 's'}],
            'certifications': [{'id': 'C1', 'vendorId': 'V1', 'scheme': 'SOC2', 'validFrom': '2026-01-01',
                                'validUntil': '2026-12-31', 'recordedOn': '2026-01-05'},
                               {'id': 'C2', 'vendorId': 'V1', 'scheme': 'ISO 27001', 'validFrom': '2023-01-01',
                                'validUntil': '2025-12-31', 'recordedOn': '2023-01-10'},
                               {'id': 'C3', 'vendorId': 'V2', 'scheme': 'SOC2', 'validFrom': '2027-01-01',
                                'validUntil': '2027-12-31', 'recordedOn': '2026-11-20'},
                               {'id': 'C4', 'vendorId': 'V2', 'scheme': 'ISO27001', 'validFrom': '2026-01-01',
                                'validUntil': '2028-12-31', 'recordedOn': '2026-12-10'}],
            # V1 questionnaire 91 days old (current); V2 548 days (stale); V2's newer one is recorded after asOf.
            'questionnaires': [{'id': 'Q1', 'vendorId': 'V1', 'completedOn': '2026-09-01', 'recordedOn': '2026-09-02'},
                               {'id': 'Q2', 'vendorId': 'V2', 'completedOn': '2025-06-01', 'recordedOn': '2025-06-01'},
                               {'id': 'Q3', 'vendorId': 'V2', 'completedOn': '2026-11-25', 'recordedOn': '2026-12-05'}],
            'assurancePolicy': {'requiredCertifications': ['SOC2', 'ISO 27001'], 'questionnaireMaxAgeDays': 365},
            'sentences': sentences}


def verdicts(r):
    return {s['sentenceId']: (s['status'], s['reasons']) for s in r['sentences']}


def brute_force_disrupted(c, party):
    """Independent single-failure evaluation straight from the declared records."""
    subs = {s['id']: s['subProcessorIds'] for s in c['subProcessors']}

    def down_sub(x):
        return x == party or any(down_sub(y) for y in subs[x])

    down = {s['id']: s['vendorId'] == party or any(down_sub(x) for x in s['subProcessorIds']) for s in c['services']}
    return sorted(p['id'] for p in c['processes'] if p['critical'] and
                  any(all(down[s] for s in r['serviceIds']) for r in p['requirements']))


class VendorDependencyTests(unittest.TestCase):
    def test_reach_and_disruption_shares_hand_computed(self):
        r = analyse_dependencies(graph())
        p = parties(r)
        self.assertEqual(r['criticalProcesses'], 3)  # P1, P2, P4
        # VA reaches P1 (via A1) and P2 (A2): 2/3; it alone disrupts P2 only: 1/3.
        self.assertEqual((fr(p['VA']['criticalReachShare']), fr(p['VA']['criticalDisruptionShare'])), (F(2, 3), F(1, 3)))
        # VB reaches P1, P4 but disrupts nothing (A1 covers P1.r1, C2 covers P4).
        self.assertEqual((fr(p['VB']['criticalReachShare']), p['VB']['criticalProcessesDisrupted']), (F(2, 3), []))
        # VC reaches P1, P3, P4 (critical P1, P4 -> 2/3) and is common to P1.r2 -> disrupts P1.
        self.assertEqual((p['VC']['processesReached'], p['VC']['criticalProcessesDisrupted']), (['P1', 'P3', 'P4'], ['P1']))
        # SZ only sits under C1: reaches P1 and P3; disrupts P3 (not critical) only -> not a single point of failure.
        self.assertEqual((fr(p['SZ']['criticalReachShare']), p['SZ']['singlePointOfFailure']), (F(1, 3), False))
        self.assertEqual((p['VD']['criticalReachShare'], p['SU']['tier']), ({'numerator': '0', 'denominator': '1'}, None))
        self.assertEqual([p[x]['tier'] for x in ('VA', 'SX', 'SY', 'SZ')], [3, 4, 5, 4])
        self.assertEqual(fr(r['concentration']['maxCriticalReachShare']), F(2, 3))
        self.assertEqual(r['concentration']['partiesAtMaxCriticalReach'], ['SX', 'SY', 'VA', 'VB', 'VC'])
        self.assertEqual((r['modelVersion'], r['experimentStatus']), ('vendor-dependencies-1.0.0', 'not_run'))
        self.assertIn('singlePointOfFailure', r['rules'])
        self.assertIn('shares', r['units'])

    def test_single_points_of_failure_and_hidden_fourth_party_concentration(self):
        r = analyse_dependencies(graph())
        k = r['concentration']
        self.assertEqual([s['partyId'] for s in k['singlePointsOfFailure']], ['SX', 'SY', 'VA', 'VC'])
        self.assertEqual(k['fourthOrNthPartySinglePointsOfFailure'], ['SX', 'SY'])
        self.assertEqual(k['criticalProcessesWithoutSinglePointOfFailure'], ['P4'])
        p1 = [p for p in r['processes'] if p['processId'] == 'P1'][0]
        r1, r2 = p1['requirements']
        # r1 looks vendor-redundant (VA, VB) but both services run on SX -> SY.
        self.assertEqual((r1['redundancy'], r1['commonParties'], r1['hiddenConcentration']),
                         ('multi_vendor', ['SX', 'SY'], ['SX', 'SY']))
        self.assertEqual((r2['redundancy'], r2['commonParties'], r2['hiddenConcentration']), ('single_vendor', ['VC'], []))
        self.assertEqual(p1['singlePointsOfFailure'], ['SX', 'SY', 'VC'])
        self.assertEqual(p1['hiddenConcentrationRequirements'], ['r1'])
        self.assertEqual(r['unreferenced'], {'vendorsWithoutServices': ['VD'], 'subProcessorsNeverReferenced': ['SU'],
                                             'servicesWithoutProcesses': []})

    def test_sub_processor_overlap_exact(self):
        r = analyse_dependencies(graph())
        o = r['subProcessorOverlap']
        self.assertEqual(o['sharedAcrossVendors'], ['SX', 'SY'])
        self.assertEqual(o['vendorPairs'], [{'vendorIds': ['VA', 'VB'], 'sharedSubProcessorIds': ['SX', 'SY'],
                                             'shared': 2, 'union': 2, 'jaccard': {'numerator': '1', 'denominator': '1'}}])
        c = graph()
        c['services'][1]['subProcessorIds'] = ['SZ']  # A2 now also uses SZ: VA {SX, SY, SZ}, VC {SZ}
        o = analyse_dependencies(c)['subProcessorOverlap']
        self.assertEqual([(x['vendorIds'], x['shared'], x['union'], fr(x['jaccard'])) for x in o['vendorPairs']],
                         [(['VA', 'VB'], 2, 3, F(2, 3)), (['VA', 'VC'], 1, 3, F(1, 3))])
        self.assertEqual([x for x in o['bySubProcessor'] if x['subProcessorId'] == 'SZ'][0]['upstreamVendorIds'],
                         ['VA', 'VC'])

    def test_disruption_matches_brute_force_single_failure(self):
        # 40 deterministic graphs: the intersection rule equals direct single-party failure evaluation.
        for seed in range(40):
            c = graph()
            rng = (seed * 7919 + 13) % 997
            pool = ['A1', 'A2', 'B1', 'C1', 'C2']
            for j, p in enumerate(c['processes']):
                k = 1 + (rng + j) % 3
                start = (rng * (j + 3)) % 5
                c['processes'][j]['requirements'] = [{'id': 'r1', 'serviceIds': sorted({pool[(start + i) % 5]
                                                                                        for i in range(k)})}]
                c['processes'][j]['critical'] = (rng + j) % 4 != 0
            c['services'][4]['subProcessorIds'] = ['SZ'] if seed % 2 else []
            r = analyse_dependencies(c)
            for x, row in parties(r).items():
                self.assertEqual(row['criticalProcessesDisrupted'], brute_force_disrupted(c, x), (seed, x))

    def test_graph_errors(self):
        cases = [(lambda c: c.update(extra=1), 'INPUT_FIELDS'),
                 (lambda c: c['subProcessors'][1].update(subProcessorIds=['SX']), 'DEPENDENCY_CYCLE'),
                 (lambda c: c['subProcessors'][2].update(subProcessorIds=['SZ']), 'DEPENDENCY_CYCLE'),
                 (lambda c: c['services'][0].update(id='VA'), 'DUPLICATE_NODE_ID'),
                 (lambda c: c['services'][0].update(vendorId='VQ'), 'UNKNOWN_VENDOR'),
                 (lambda c: c['services'][0].update(subProcessorIds=['SQ']), 'UNKNOWN_SUBPROCESSOR'),
                 (lambda c: c['services'][0].update(subProcessorIds=['SX', 'SX']), 'DUPLICATE_REFERENCE'),
                 (lambda c: c['processes'][0]['requirements'][0].update(serviceIds=['Z9']), 'UNKNOWN_SERVICE'),
                 (lambda c: c['processes'][0]['requirements'][0].update(serviceIds=[]), 'RECORD_COUNT'),
                 (lambda c: c['processes'][0]['requirements'][1].update(id='r1'), 'DUPLICATE_REQUIREMENT_ID'),
                 (lambda c: c['processes'][0].update(critical='yes'), 'INVALID_FLAG'),
                 (lambda c: c.update(processes=[]), 'RECORD_COUNT'),
                 (lambda c: c['vendors'][0].update(id='bad id'), 'INVALID_ID'),
                 (lambda c: c.update(requestedAssurance='maybe'), 'ASSURANCE_POLICY')]
        for mutate, code in cases:
            c = graph()
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                analyse_dependencies(c)
            self.assertEqual(e.exception.code, code, code)

    def test_grounding_rejects_absent_expired_and_stale_as_positive(self):
        r = check_assurance_summary(summary_config([
            sentence('S1', 'V1', 'Acme holds a current SOC2 Type II report.', ('certification:SOC2', 'positive')),
            sentence('S2', 'V1', 'Acme is ISO 27001 certified.'),
            sentence('S3', 'V1', 'Cyber evidence is up-to-date.', ('evidence:cyber', 'positive')),
            sentence('S4', 'V2', 'The security questionnaire is satisfactory.'),
            sentence('S5', 'V2', 'Beta maintains ISO27001 certification.'),
            sentence('S6', 'V2', 'Financial controls are in place.'),
            sentence('S7', 'V2', 'Assurance is complete.', ('certification:ISO 27001', 'positive'))]))
        v = verdicts(r)
        self.assertEqual(v['S1'], ('accepted', []))
        self.assertEqual(v['S2'], ('rejected', ['positive_language_on_expired_certification']))
        self.assertEqual(v['S3'], ('rejected', ['positive_claim_on_expired_evidence', 'positive_language_on_expired_evidence']))
        self.assertEqual(v['S4'], ('rejected', ['positive_language_on_stale_questionnaire']))
        # V2's ISO27001 record is recorded after asOf -> withheld -> absent.
        self.assertEqual(v['S5'], ('rejected', ['positive_language_on_absent_certification']))
        self.assertEqual(v['S6'], ('rejected', ['positive_language_on_missing_evidence']))
        # A paraphrase with no listed term is caught only through its declared assertion.
        self.assertEqual(v['S7'], ('rejected', ['positive_claim_on_absent_certification']))
        self.assertEqual(r['summary'], {'sentences': 7, 'accepted': 1, 'rejected': 6,
                                        'rejectedSentenceIds': ['S2', 'S3', 'S4', 'S5', 'S6', 'S7'],
                                        'status': 'grounding_rejected'})
        self.assertEqual(r['withheld'], {'certificationsRecordedAfterAsOf': 1, 'questionnairesRecordedAfterAsOf': 1,
                                         'evidenceObservedAfterAsOf': 1})
        self.assertTrue(r['assuranceStatements'].startswith('none_generated'))

    def test_fact_table_point_in_time_and_slice_one_freshness(self):
        r = check_assurance_summary(summary_config([sentence('S1', 'V1', 'Acme provides hosting.')]))
        f = {x['vendorId']: x for x in r['facts']}
        self.assertEqual({k: x['status'] for k, x in f['V1']['certifications'].items()},
                         {'iso27001': 'expired', 'soc2': 'current'})
        self.assertEqual({k: x['status'] for k, x in f['V2']['certifications'].items()},
                         {'iso27001': 'absent', 'soc2': 'not_yet_valid'})
        # Evidence freshness comes from vendor-risk-1.0.0 unchanged: ages 183 and 275 days.
        self.assertEqual([(f['V1']['evidence'][k]['status'], f['V1']['evidence'][k]['ageDays']) for k in ('financial', 'cyber')],
                         [('current', 183), ('expired', 275)])
        self.assertEqual(f['V2']['evidence']['financial']['status'], 'missing')
        self.assertEqual(f['V3']['evidence']['cyber'], {'status': 'not_assessed'})
        self.assertEqual((f['V1']['questionnaire']['ageDays'], f['V2']['questionnaire']['status'],
                          f['V2']['questionnaire']['ageDays']), (91, 'stale', 548))
        self.assertEqual(r['reusedSliceOne']['modelVersion'], 'vendor-risk-1.0.0')
        self.assertEqual(r['sentences'][0]['status'], 'accepted')
        # Moving asOf past validUntil turns the current SOC2 into expired; boundary day stays current.
        c = summary_config([sentence('S1', 'V1', 'SOC2 is valid.')])
        c['asOf'] = '2026-12-31'
        self.assertEqual(verdicts(check_assurance_summary(c))['S1'], ('accepted', []))
        c['asOf'] = '2027-01-01'
        self.assertEqual(verdicts(check_assurance_summary(c))['S1'],
                         ('rejected', ['positive_language_on_expired_certification']))

    def test_negation_declarations_and_unattributed_language(self):
        r = check_assurance_summary(summary_config([
            sentence('N1', 'V2', 'SOC2 certification is not yet valid, and ISO 27001 is absent.',
                     ('certification:SOC2', 'negative'), ('certification:ISO27001', 'negative')),
            sentence('N2', 'V1', "ISO 27001 isn't current but SOC2 is current."),
            sentence('N3', 'V1', "ISO 27001 isn't current but SOC2 is current.", ('certification:ISO 27001', 'negative')),
            sentence('N4', 'V1', 'Overall the vendor is fully compliant.'),
            sentence('N5', 'V1', 'Acme reported no issues in its financial review.'),
            sentence('N6', 'V1', 'SOC2 has lapsed.', ('certification:SOC2', 'negative')),
            sentence('N7', 'V1', 'Cyber testing passed.', ('evidence:cyber', 'negative')),
            sentence('N8', 'V3', 'Gamma holds SOC2.')]))
        v = verdicts(r)
        self.assertEqual(v['N1'], ('accepted', []))
        # Mixed clause on a non-current fact needs a declared negative assertion (fail closed).
        self.assertEqual(v['N2'], ('rejected', ['ambiguous_language_on_expired_certification']))
        self.assertEqual(v['N3'], ('accepted', []))
        self.assertEqual(v['N4'], ('rejected', ['unattributed_positive_assurance_language']))
        # "no issues" is a positive phrase, not a negation; V1 financial evidence is current.
        self.assertEqual(v['N5'], ('accepted', []))
        self.assertEqual(v['N6'], ('rejected', ['negative_claim_on_current_certification']))
        self.assertEqual(v['N7'], ('rejected', ['positive_language_on_expired_evidence',
                                                'text_contradicts_declared_negative']))
        self.assertEqual(v['N8'], ('rejected', ['positive_language_on_absent_certification',
                                                'positive_language_on_not_approved_vendor']))
        n2 = [s for s in r['sentences'] if s['sentenceId'] == 'N2'][0]
        self.assertEqual([(cl['subjects'], cl['negationTerms']) for cl in n2['clauses']],
                         [(['certification:iso27001'], ['not']), (['certification:soc2'], [])])

    def test_summary_errors(self):
        good = [sentence('S1', 'V1', 'SOC2 is valid.', ('certification:SOC2', 'positive'))]
        cases = [(lambda c: c.update(extra=1), 'INPUT_FIELDS'),
                 (lambda c: c['sentences'][0].update(vendorId='V9'), 'UNKNOWN_VENDOR'),
                 (lambda c: c['sentences'][0].update(text='  '), 'INVALID_TEXT'),
                 (lambda c: c['sentences'][0].update(text='x' * 1001), 'INVALID_TEXT'),
                 (lambda c: c['sentences'][0]['assertions'][0].update(subject='evidence:legal'), 'INVALID_SUBJECT'),
                 (lambda c: c['sentences'][0]['assertions'][0].update(polarity='maybe'), 'INVALID_POLARITY'),
                 (lambda c: c['sentences'][0]['assertions'].append({'subject': 'certification:soc 2',
                                                                    'polarity': 'negative'}), 'DUPLICATE_ASSERTION'),
                 (lambda c: c['sentences'].append(dict(c['sentences'][0])), 'DUPLICATE_SENTENCE_ID'),
                 (lambda c: c.update(sentences=[]), 'RECORD_COUNT'),
                 (lambda c: c['certifications'][0].update(validUntil='2025-01-01'), 'CERT_VALIDITY_ORDER'),
                 (lambda c: c['certifications'][1].update(id='C1'), 'DUPLICATE_CERTIFICATION_ID'),
                 (lambda c: c['certifications'][0].update(scheme='!'), 'INVALID_SCHEME'),
                 (lambda c: c['assurancePolicy'].update(requiredCertifications=['SOC2', 'soc-2']), 'DUPLICATE_SCHEME'),
                 (lambda c: c['questionnaires'][0].update(recordedOn='2026-08-01'), 'RECORDED_BEFORE_COMPLETED'),
                 (lambda c: c['questionnaires'][0].update(completedOn='2026-02-30'), 'INVALID_DATE'),
                 (lambda c: c['evidence'][0].update(riskScore='2'), 'SCORE_RANGE'),
                 (lambda c: c['ruleSet']['weights'].update(cyber='-1'), 'WEIGHT_RANGE')]
        for mutate, code in cases:
            c = summary_config(copy.deepcopy(good))
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                check_assurance_summary(c)
            self.assertEqual(e.exception.code, code, code)

    def test_proof_required_blocked(self):
        c = graph()
        c['requestedAssurance'] = 'proof_required'
        s = summary_config([sentence('S1', 'V1', 'x')])
        s['requestedAssurance'] = 'proof_required'
        for r in (analyse_dependencies(c), check_assurance_summary(s)):
            self.assertEqual((r['computationStatus'], r['code'], r['assurance']),
                             ('blocked', 'UNSUPPORTED_CAPABILITY', 'unsupported_complete_workload'))

    def test_inputs_not_mutated_and_order_independent(self):
        c = graph()
        before = copy.deepcopy(c)
        r = analyse_dependencies(c)
        self.assertEqual(c, before)
        for k in ('vendors', 'subProcessors', 'services', 'processes'):
            c[k].reverse()
        s = analyse_dependencies(c)
        drop = ('configurationSha256',)
        self.assertEqual({k: v for k, v in r.items() if k not in drop}, {k: v for k, v in s.items() if k not in drop})
        g = summary_config([sentence('S1', 'V1', 'SOC2 is valid.'), sentence('S2', 'V2', 'ISO 27001 is current.')])
        before = copy.deepcopy(g)
        a = check_assurance_summary(g)
        self.assertEqual(g, before)
        self.assertEqual(a, check_assurance_summary(before))


if __name__ == '__main__':
    unittest.main()
