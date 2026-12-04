import copy
import unittest
from gefi_quant.credit_oracle import score_borrower, evaluate_scorecard, average_precision
from gefi_quant.cash import NumericalError
from fractions import Fraction as F


def feat(value, when='2024-05-01'):
    return dict(value=value, observedAt=when, sourceId='bureau-x')


def config():
    card = dict(id='retail-pd', version='1.0.0', intercept='-4', horizonMonths=12, defaultDefinition='dpd90-12m', features=[
        dict(name='dti', coefficient='3', reference='0.3', required=True, postOutcome=False),
        dict(name='delinquencies', coefficient='0.5', reference='0', required=True, postOutcome=False),
        dict(name='tradelines', coefficient='-0.1', reference='5', required=False, postOutcome=False)])
    return dict(scorecard=card, currency='USD', minorDigits=2, requestedAssurance='none',
                applicant=dict(id='app-1', lenderId='lender-a', decisionDate='2024-06-01', features=dict(dti=feat('0.5'), delinquencies=feat('2'))),
                lgd=dict(value='0.45', status='assumed', sourceId='policy-lgd-v1'), ead=dict(amountMinor='1000000', status='estimated', sourceId='ccf-v2'),
                policy=dict(approveBelowPd='0.05', declineAtOrAbovePd='0.3', thinFileFeature='tradelines', thinFileMinimum='3'))


class CreditScoringTests(unittest.TestCase):
    def test_hand_pd_el_reasons_and_escalation(self):
        c = config(); before = copy.deepcopy(c); r = score_borrower(c)
        self.assertEqual(c, before)
        # z = -4 + 3*.5 + .5*2 + (-.1*5 imputed) = -2 ; PD = 1/(1+e^2)
        self.assertEqual(r['logOdds'], '-2.000000000000')
        self.assertEqual(r['probabilityOfDefault'], '0.119202922022')
        self.assertEqual(r['expectedLossMinor'], '53641')  # .11920292202 * .45 * 1e6 = 53641.31
        self.assertEqual([x['feature'] for x in r['reasonCodes']], ['delinquencies', 'dti'])
        self.assertEqual(r['reasonCodes'][0]['logOddsContribution'], '1.000000000000')
        self.assertEqual(r['escalations'], ['THIN_FILE', 'GREY_BAND_PD'])
        self.assertEqual((r['policyCandidate'], r['recommendationStatus']), ('manual_escalation', 'reviewer_decision_required'))
        self.assertEqual((r['lossGivenDefault']['status'], r['exposureAtDefault']['status']), ('assumed', 'estimated'))
        self.assertEqual(r['featureProvenance']['tradelines']['status'], 'missing_reference_imputed')

    def test_full_file_approve_candidate(self):
        c = config(); c['applicant']['features']['tradelines'] = feat('8'); c['policy']['approveBelowPd'] = '0.1'
        r = score_borrower(c)
        self.assertEqual(r['probabilityOfDefault'], '0.091122961015')  # 1/(1+e^2.3)
        self.assertEqual((r['policyCandidate'], r['escalations']), ('approve_candidate', []))

    def test_missing_required_feature_is_unavailable_and_escalated(self):
        c = config(); del c['applicant']['features']['dti']
        r = score_borrower(c)
        self.assertEqual((r['computationStatus'], r['probabilityOfDefault'], r['expectedLossMinor']), ('unavailable', None, None))
        self.assertIn('MISSING_REQUIRED_FEATURE', r['escalations'])

    def test_leakage_and_input_validation(self):
        cases = []
        c = config(); c['applicant']['features']['dti']['observedAt'] = '2024-06-02'; cases.append((c, 'FEATURE_AFTER_DECISION'))
        c = config(); c['scorecard']['features'][2]['postOutcome'] = True; cases.append((c, 'POST_DEFAULT_FEATURE'))
        c = config(); c['applicant']['features']['zip'] = feat('1'); cases.append((c, 'UNDECLARED_FEATURE'))
        c = config(); c['policy']['approveBelowPd'] = '0.5'; cases.append((c, 'POLICY_ORDER'))
        c = config(); c['lgd']['value'] = '1.2'; cases.append((c, 'DECIMAL_RANGE'))
        c = config(); c['lgd']['status'] = 'guess'; cases.append((c, 'UNSUPPORTED_OPTION'))
        for c, code in cases:
            with self.assertRaises(NumericalError) as e:
                score_borrower(c)
            self.assertEqual(e.exception.code, code)
        c = config(); c['requestedAssurance'] = 'proof_required'
        self.assertEqual(score_borrower(c)['code'], 'UNSUPPORTED_CAPABILITY')


def row(id, lender, cohort, orig, pd, y, group):
    return dict(loanId=id, lenderId=lender, cohort=cohort, originationDate=orig, pd=pd, defaulted=y,
                defaultDate=('2021-06-01' if orig.startswith('2021') else '2020-06-01') if y else None, featuresObservedBy=orig, group=group)


def evaluation():
    reg = dict(id='m06-reg', registeredAt='2023-01-01T00:00:00Z', splitId='lender-oot', informationCutoff='2020-12-31T00:00:00Z',
               baselineId='bureau-score', thresholds=dict(minPrAuc='0.5'))
    return dict(registration=reg, labelWindowMonths=12, evaluationDate='2024-01-01', calibrationEdges=['0', '0.5', '1'], approvalCutoffs=['0.75'],
                rows=[row('t1', 'L1', 'train', '2020-01-15', '0.1', False, 'A'), row('t2', 'L1', 'train', '2020-01-15', '0.6', True, 'A'),
                      row('a', 'L2', 'test', '2021-01-15', '0.9', True, 'A'), row('b', 'L2', 'test', '2021-01-15', '0.8', False, 'B'),
                      row('c', 'L2', 'test', '2021-01-15', '0.7', True, 'B'), row('d', 'L2', 'test', '2021-01-15', '0.2', False, 'B'),
                      row('late', 'L2', 'test', '2023-06-01', '0.2', False, 'B')])


class CreditEvaluationTests(unittest.TestCase):
    def test_hand_metrics(self):
        r = evaluate_scorecard(evaluation())
        self.assertEqual(r['immatureExcluded'], 1)
        self.assertEqual(r['prAuc'], '0.833333333333')  # .5*1 + .5*(2/3)
        self.assertEqual(r['test']['brier'], '0.195000000000')
        self.assertEqual([(b['count'], b['observedRate']) for b in r['calibration']], [(1, '0.000000000000'), (3, '0.666666666667')])
        p = r['approvalPolicy'][0]
        self.assertEqual((p['approvalRate'], p['badRateApproved'], p['defaultsDeclinedShare']), ('0.500000000000', '0.500000000000', '0.500000000000'))
        self.assertEqual(sorted(r['bySubgroup']), ['A', 'B'])
        self.assertEqual(r['experimentStatus'], 'not_run')

    def test_tied_scores_form_one_threshold(self):
        self.assertEqual(average_precision([(F(1, 2), 1), (F(1, 2), 0)]), F(1, 2))
        self.assertIsNone(average_precision([(F(1, 2), 0)]))

    def test_split_label_and_probability_checks(self):
        cases = []
        c = evaluation(); c['rows'][0]['lenderId'] = 'L2'; cases.append((c, 'LENDER_LEAKAGE'))
        c = evaluation(); c['rows'][0]['originationDate'] = '2021-02-01'; c['rows'][0]['featuresObservedBy'] = '2021-02-01'; cases.append((c, 'OUT_OF_TIME'))
        c = evaluation(); c['rows'][2]['pd'] = '1.2'; cases.append((c, 'INVALID_PROBABILITY'))
        c = evaluation(); c['rows'][2]['featuresObservedBy'] = '2021-06-01'; cases.append((c, 'POST_DEFAULT_FEATURE'))
        c = evaluation(); c['rows'][3]['featuresObservedBy'] = '2021-02-01'; cases.append((c, 'FEATURE_AFTER_DECISION'))
        c = evaluation(); c['rows'][2]['defaultDate'] = '2022-03-01'; cases.append((c, 'LABEL_WINDOW'))
        c = evaluation(); c['registration']['registeredAt'] = '2024-02-01T00:00:00Z'; cases.append((c, 'THRESHOLD_AFTER_OUTCOME'))
        for c, code in cases:
            with self.assertRaises(NumericalError) as e:
                evaluate_scorecard(c)
            self.assertEqual(e.exception.code, code)


if __name__ == '__main__':
    unittest.main()
