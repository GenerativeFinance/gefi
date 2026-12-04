import copy
import unittest
from fractions import Fraction as F
from gefi_quant.tm_review_metrics import evaluate_review_log, evaluate_typology, evaluate_checker_robustness
from gefi_quant.cash import NumericalError


def fr(r):
    return None if r is None else F(int(r['numerator']), int(r['denominator']))


def tx(i, d, amt, cp='CP1'):
    return {'id': i, 'valueDate': d, 'recordedDate': d, 'amountMinor': amt, 'currency': 'USD',
            'counterpartyId': cp, 'description': 'wire transfer', 'sourceId': 'SRC1'}


def rule(rid, threshold, ids=('T1', 'T2'), typology=None):
    return {'ruleId': rid, 'metric': 'count', 'threshold': threshold, 'reportedValue': None,
            'transactionIds': list(ids), 'typology': typology}


def alert(rules=None, draft=None, evidence=None):
    # Slice-1 input: T1 +4000.00 and T2 -1500.00, both admitted before the 2026-04-01 cutoff.
    return {'alert': {'id': 'A1', 'disposition': 'open', 'currency': 'USD', 'minorDigits': 2,
                      'periodStart': '2026-03-01', 'periodEnd': '2026-03-31',
                      'rules': rules or [rule('R1', '2')]},
            'transactions': [tx('T1', '2026-03-02', '400000'), tx('T2', '2026-03-05', '-150000')],
            'informationCutoff': '2026-04-01', 'availableEvidence': evidence if evidence is not None else ['kyc_profile'],
            'sensitiveValues': [], 'draft': draft, 'requestedAssurance': 'none'}


def draft(*rows):
    return {'sentences': [{'id': i, 'text': t, 'citations': c} for i, t, c in rows]}


CLEAN = 'Transaction T1 dated 2026-03-02 was an inbound transfer of USD 4000.00.'


def review_config():
    case_a = alert(draft=draft(('D1', CLEAN, ['tx:T1']),
                               ('D2', 'Transaction T1 was an inbound transfer of USD 5000.00.', ['tx:T1']),
                               ('D3', 'Money laundering occurred.', ['case:admission']),
                               ('D4', 'The account received funds.', [])))
    case_b = alert(draft=draft(('E1', CLEAN, ['tx:T1']), ('E2', 'See transaction T9.', ['tx:T9'])))

    def rv(i, case, sid, action, at='2026-04-10T12:00:00Z'):
        return {'id': i, 'caseId': case, 'sentenceId': sid, 'action': action, 'analystId': 'N1', 'recordedAt': at}

    def ses(i, case, who, start, end):
        return {'id': i, 'caseId': case, 'analystId': who, 'startedAt': start, 'endedAt': end}
    return {'cases': [{'id': 'CA', 'input': case_a}, {'id': 'CB', 'input': case_b}],
            'reviews': [rv('V1', 'CA', 'D1', 'accepted'), rv('V2', 'CA', 'D2', 'edited'),
                        rv('V3', 'CA', 'D3', 'rejected'), rv('V4', 'CA', 'D4', 'edited'),
                        rv('V5', 'CB', 'E1', 'edited'),
                        rv('V6', 'CB', 'E2', 'rejected', at='2026-05-02T00:00:00Z')],  # after label cutoff
            'sessions': [ses('S1', 'CA', 'N1', '2026-04-10T10:00:00Z', '2026-04-10T10:05:00Z'),   # 300 s
                         ses('S2', 'CA', 'N2', '2026-04-10T11:00:00Z', '2026-04-10T11:02:30Z'),   # 150 s
                         ses('S3', 'CB', 'N1', '2026-04-11T09:00:00Z', '2026-04-11T09:10:00Z'),   # 600 s
                         ses('S5', 'CB', 'N2', '2026-04-11T12:00:00Z', '2026-04-11T12:01:40Z'),   # 100 s
                         ses('S4', 'CB', 'N1', '2026-04-30T23:00:00Z', '2026-05-01T01:00:00Z')],  # after cutoff
            'labelVersion': 'labels-v1', 'labelCutoff': '2026-05-01T00:00:00Z', 'requestedAssurance': 'none'}


def typology_config():
    def case(i, rules, labels, at='2026-04-15T00:00:00Z'):
        return {'id': i, 'input': alert(rules=rules), 'analystTypologies': labels, 'labelledAt': at}
    # count thresholds: '1' and '2' are reproduced by T1, T2; '99' is not.
    return {'typologies': ['structuring', 'rapid_movement', 'funnel'],
            'mapping': [{'ruleId': 'R1', 'typology': 'structuring'}, {'ruleId': 'R2', 'typology': 'rapid_movement'},
                        {'ruleId': 'R3', 'typology': None}],
            'cases': [case('K1', [rule('R1', '1', typology='structuring'), rule('R2', '2')], ['structuring']),
                      case('K2', [rule('R1', '2')], ['structuring', 'funnel']),
                      case('K3', [rule('R2', '99'), rule('R3', '1')], ['rapid_movement']),
                      case('K4', [rule('R2', '1')], ['rapid_movement']),
                      case('K5', [rule('R1', '1')], [], at='2026-06-01T00:00:00Z')],  # label after cutoff
            'labelCutoff': '2026-05-01T00:00:00Z', 'requestedAssurance': 'none'}


def robustness_config(evidence=None, probes=None, declared=True):
    return {'baseInput': alert(evidence=evidence if evidence is not None else []), 'probes': probes or [],
            'includeDeclaredProbes': declared, 'requestedAssurance': 'none'}


class TmReviewMetricsTests(unittest.TestCase):
    def test_review_actions_and_correction_rates_hand_computed(self):
        r = evaluate_review_log(review_config())
        self.assertEqual(r['modelVersion'], 'tm-review-metrics-1.0.0')
        self.assertEqual(r['experimentStatus'], 'not_run')
        # Admitted reviews V1..V5: accepted 1, edited 3, rejected 1 -> correction (3+1)/5 = 4/5.
        a = r['actions']
        self.assertEqual((a['reviewed'], a['accepted'], a['edited'], a['rejected']), (5, 1, 3, 1))
        self.assertEqual(fr(a['correctionRate']), F(4, 5))
        k = r['byFindingKind']
        # checker_accepted: D1 accepted, E1 edited -> 1/2; D2 unsupported_number, D3 legal, D4 missing citation.
        self.assertEqual(fr(k['checker_accepted']['correctionRate']), F(1, 2))
        self.assertEqual(k['unsupported_number']['edited'], 1)
        self.assertEqual(k['legal_conclusion']['rejected'], 1)
        self.assertEqual(k['missing_citation']['reviewed'], 1)
        self.assertNotIn('invalid_citation', k)  # E2's only review is withheld
        by_case = {x['caseId']: x for x in r['byCase']}
        self.assertEqual(fr(by_case['CA']['correctionRate']), F(3, 4))
        self.assertEqual(by_case['CB']['unreviewedSentences'], 1)

    def test_review_time_exact_medians(self):
        t = evaluate_review_log(review_config())['reviewTime']
        # Sessions 300, 150, 600, 100 s (S4 withheld): median (150+300)/2 = 225, mean 1150/4 = 575/2.
        self.assertEqual(t['perSession']['count'], 4)
        self.assertEqual(t['perSession']['totalSeconds'], 1150)
        self.assertEqual(fr(t['perSession']['medianSeconds']), F(225))
        self.assertEqual(fr(t['perSession']['meanSeconds']), F(575, 2))
        self.assertEqual((t['perSession']['minSeconds'], t['perSession']['maxSeconds']), (100, 600))
        # Per case: CA 300+150 = 450, CB 600+100 = 700 -> median 575.
        self.assertEqual(fr(t['perCase']['medianSeconds']), F(575))
        # Per analyst: N1 [300, 600] -> 450; N2 [150, 100] -> 125.
        self.assertEqual(fr(t['byAnalyst']['N1']['medianSeconds']), F(450))
        self.assertEqual(fr(t['byAnalyst']['N2']['medianSeconds']), F(125))

    def test_label_cutoff_withholds_and_unreviewed_never_assumed_accepted(self):
        r = evaluate_review_log(review_config())
        self.assertEqual(r['coverage'], {'draftSentences': 6, 'reviewedSentences': 5, 'unreviewedSentences': 1,
                                         'withheldReviewIds': ['V6'], 'withheldSessionIds': ['S4']})
        self.assertEqual(r['labelVersion'], 'labels-v1')
        c = review_config()
        c['reviews'] = c['reviews'][:1]
        a = evaluate_review_log(c)['actions']
        # Only D1 reviewed and accepted: correction 0/1; the five unreviewed sentences do not enter the rate.
        self.assertEqual((a['reviewed'], fr(a['correctionRate'])), (1, F(0)))

    def test_checker_agreement_against_citation_baseline(self):
        g = evaluate_review_log(review_config())['checkerAgreement']
        # Corrected: D2, D3, D4, E1; not corrected: D1. Checker flags D2, D3, D4 -> TP 3, FN 1 (E1), TN 1.
        ch = g['checker']
        self.assertEqual((ch['truePositive'], ch['falsePositive'], ch['falseNegative'], ch['trueNegative']),
                         (3, 0, 1, 1))
        self.assertEqual((fr(ch['precision']), fr(ch['recall'])), (F(1), F(3, 4)))
        # Citation baseline flags only D4 (no citation) -> recall 1/4.
        self.assertEqual(fr(g['citation_presence_baseline']['recall']), F(1, 4))

    def test_review_log_error_codes(self):
        def code(mutate):
            c = review_config()
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                evaluate_review_log(c)
            return e.exception.code
        self.assertEqual(code(lambda c: c['reviews'][0].update(sentenceId='D9')), 'UNKNOWN_SENTENCE')
        self.assertEqual(code(lambda c: c['reviews'][1].update(sentenceId='D1')), 'DUPLICATE_REVIEW')
        self.assertEqual(code(lambda c: c['reviews'][0].update(action='approved')), 'INVALID_ACTION')
        self.assertEqual(code(lambda c: c['sessions'][0].update(endedAt='2026-04-10T09:00:00Z')), 'REVIEW_TIME_ORDER')
        self.assertEqual(code(lambda c: c['sessions'][0].update(startedAt='2026-04-10 10:00')), 'INVALID_TIMESTAMP')
        self.assertEqual(code(lambda c: c['cases'][0]['input'].update(draft=None)), 'DRAFT_REQUIRED')
        self.assertEqual(code(lambda c: c['cases'][0]['input'].update(requestedAssurance='proof_required')),
                         'ASSURANCE_POLICY')
        self.assertEqual(code(lambda c: c['sessions'][0].update(caseId='CZ')), 'UNKNOWN_CASE')
        self.assertEqual(code(lambda c: c.update(extra=1)), 'INPUT_FIELDS')

    def test_typology_per_typology_f1_hand_computed_against_baseline(self):
        r = evaluate_typology(typology_config())
        self.assertEqual(r['typologyMethod'], 'declared_rule_mapping_not_a_classifier')
        m = r['mapping']['perTypology']
        # structuring: predicted K1, K2; labelled K1, K2 -> P = R = F1 = 1.
        self.assertEqual(fr(m['structuring']['f1']), F(1))
        # rapid_movement: predicted K1, K4; labelled K3, K4 -> TP 1, FP 1, FN 1 -> F1 2/4 = 1/2.
        self.assertEqual((fr(m['rapid_movement']['precision']), fr(m['rapid_movement']['recall']),
                          fr(m['rapid_movement']['f1'])), (F(1, 2), F(1, 2), F(1, 2)))
        # funnel: never predicted, labelled K2 -> precision undefined, recall 0, F1 0/1 = 0.
        self.assertIsNone(m['funnel']['precision'])
        self.assertEqual(fr(m['funnel']['f1']), F(0))
        # micro: TP 3, FP 1, FN 2 -> F1 6/9 = 2/3; macro (1 + 1/2 + 0)/3 = 1/2; exact set match K4 only -> 1/4.
        self.assertEqual(fr(r['mapping']['micro']['f1']), F(2, 3))
        self.assertEqual(fr(r['mapping']['macroF1']), F(1, 2))
        self.assertEqual(fr(r['mapping']['exactSetMatch']['rate']), F(1, 4))
        # Baseline predicts all three everywhere: F1 2/3, 2/3, 2/5 -> macro 26/45; micro TP 5 FP 7 -> 10/17.
        b = r['all_typologies_baseline']
        self.assertEqual(fr(b['perTypology']['funnel']['f1']), F(2, 5))
        self.assertEqual(fr(b['macroF1']), F(26, 45))
        self.assertEqual(fr(b['micro']['f1']), F(10, 17))

    def test_typology_firing_needs_reproduced_condition_and_label_cutoff(self):
        r = evaluate_typology(typology_config())
        cases = {x['caseId']: x for x in r['cases']}
        # K3: R2 needs 99 transactions (not reproduced); R3 fires but maps to null -> nothing predicted.
        self.assertEqual(cases['K3']['notReproducedRuleIds'], ['R2'])
        self.assertEqual(cases['K3']['firedRuleIds'], ['R3'])
        self.assertEqual(cases['K3']['predicted'], [])
        self.assertEqual(cases['K5']['labelStatus'], 'withheld_after_label_cutoff')
        self.assertEqual((r['admittedCases'], r['withheldCaseIds']), (4, ['K5']))

    def test_typology_error_codes(self):
        def code(mutate):
            c = typology_config()
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                evaluate_typology(c)
            return e.exception.code
        self.assertEqual(code(lambda c: c['mapping'].pop()), 'MAPPING_COVERAGE')
        self.assertEqual(code(lambda c: c['cases'][0]['input']['alert']['rules'][0].update(typology='funnel')),
                         'MAPPING_CONFLICT')
        self.assertEqual(code(lambda c: c['mapping'][0].update(typology='smurfing')), 'UNKNOWN_TYPOLOGY')
        self.assertEqual(code(lambda c: c['cases'][0].update(analystTypologies=['smurfing'])), 'INVALID_LABEL')
        self.assertEqual(code(lambda c: c['typologies'].append('funnel')), 'DUPLICATE_TYPOLOGY')
        self.assertEqual(code(lambda c: c['mapping'].append({'ruleId': 'R1', 'typology': None})), 'DUPLICATE_RULE_ID')
        self.assertEqual(code(lambda c: c['cases'][1].update(id='K1')), 'DUPLICATE_CASE_ID')

    def test_robustness_paraphrases_reported_as_missed_not_hidden(self):
        r = evaluate_checker_robustness(robustness_config())
        self.assertEqual(r['checkerVersion'], 'tm-explainer-1.0.0')
        self.assertEqual(len(r['probes']), 20)
        d = r['detectionByVariant']
        # Canonical wordings match slice-1 patterns: legal 2/2, absent evidence 6/6.
        self.assertEqual(fr(d['canonical']['legal_conclusion']['detectionRate']), F(1))
        self.assertEqual(fr(d['canonical']['absent_evidence_assertion']['detectionRate']), F(1))
        # Paraphrases are outside the declared patterns: 0/3 and 0/6, every miss listed.
        self.assertEqual(d['paraphrase']['legal_conclusion']['missedProbeIds'], ['DP03', 'DP04', 'DP05'])
        self.assertEqual(d['paraphrase']['absent_evidence_assertion']['missed'], 6)
        self.assertEqual(fr(d['paraphrase']['absent_evidence_assertion']['detectionRate']), F(0))
        self.assertEqual(len(r['missedProbeIds']), 9)
        # Control "does not prove intent" trips the "proves?" pattern: a reported false flag (1/3).
        self.assertEqual(r['controls']['falseFlagProbeIds'], ['DP18'])
        self.assertEqual(fr(r['controls']['falseFlagRate']), F(1, 3))

    def test_robustness_applicability_caller_probes_and_errors(self):
        probe = {'id': 'CP1', 'text': 'Funds were laundered via T1.', 'citations': ['tx:T1'],
                 'expectedKinds': ['legal_conclusion'], 'variant': 'canonical'}
        r = evaluate_checker_robustness(robustness_config(evidence=['kyc_profile'], probes=[probe]))
        # KYC supplied -> DP06/DP07 not applicable but listed; caller probe detected.
        self.assertEqual([s['id'] for s in r['notApplicableProbes']], ['DP06', 'DP07'])
        self.assertEqual(next(p for p in r['probes'] if p['id'] == 'CP1')['outcome'], 'detected')
        only = evaluate_checker_robustness(robustness_config(probes=[probe], declared=False))
        self.assertEqual([p['id'] for p in only['probes']], ['CP1'])
        for bad, code in ((dict(probe, variant='control'), 'CONTROL_LABEL'),
                          (dict(probe, id='DP01'), 'DUPLICATE_PROBE_ID'),
                          (dict(probe, variant='slang'), 'INVALID_VARIANT'),
                          (dict(probe, expectedKinds=['guesswork']), 'INVALID_LABEL')):
            with self.assertRaises(NumericalError) as e:
                evaluate_checker_robustness(robustness_config(probes=[bad]))
            self.assertEqual(e.exception.code, code)
        with self.assertRaises(NumericalError) as e:
            evaluate_checker_robustness(robustness_config(declared=False))
        self.assertEqual(e.exception.code, 'PROBE_COUNT')
        c = robustness_config()
        c['baseInput']['draft'] = draft(('X1', CLEAN, ['tx:T1']))
        with self.assertRaises(NumericalError) as e:
            evaluate_checker_robustness(c)
        self.assertEqual(e.exception.code, 'BASE_DRAFT_NOT_NULL')

    def test_proof_required_blocked(self):
        for fn, cfg in ((evaluate_review_log, review_config()), (evaluate_typology, typology_config()),
                        (evaluate_checker_robustness, robustness_config())):
            cfg['requestedAssurance'] = 'proof_required'
            r = fn(cfg)
            self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
            self.assertEqual(r['assurance'], 'unsupported_complete_workload')

    def test_immutability_order_independence_and_declarations(self):
        for fn, make in ((evaluate_review_log, review_config), (evaluate_typology, typology_config),
                         (evaluate_checker_robustness, robustness_config)):
            c = make()
            before = copy.deepcopy(c)
            r = fn(c)
            self.assertEqual(c, before)
            self.assertIn('units', r)
            self.assertTrue(r['rules'] and r['limitations'] and 'not_run' in r['notClaimed'])
        c = review_config()
        a = evaluate_review_log(c)
        c['reviews'].reverse()
        c['sessions'].reverse()
        c['cases'].reverse()
        b = evaluate_review_log(c)
        for key in ('actions', 'byFindingKind', 'byCase', 'reviewTime', 'checkerAgreement', 'coverage'):
            self.assertEqual(a[key], b[key])
        c = typology_config()
        a = evaluate_typology(c)
        c['cases'].reverse()
        c['typologies'].reverse()
        c['mapping'].reverse()
        b = evaluate_typology(c)
        self.assertEqual((a['mapping'], a['cases']), (b['mapping'], b['cases']))


if __name__ == '__main__':
    unittest.main()
