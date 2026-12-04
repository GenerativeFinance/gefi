import copy
import unittest
from fractions import Fraction as F
from gefi_quant.mortgage_hazard import project_mortgage, evaluate_hazards, schedule
from gefi_quant.cash import NumericalError


def zero():
    return dict(intercept='0', age='0', ltv='0', incentive='0')


def config():
    return dict(loan=dict(id='loan-1', servicerId='sv-a', vintage='2021', currency='USD', minorDigits=2, balanceMinor='120000', noteRatePercent='12',
                          remainingTermMonths=3, loanAgeMonths=10, propertyValueMinor='200000'),
                model=dict(id='mnl-hazard', version='1.0.0', default=zero(), prepay=zero()),
                scenario=dict(id='base', marketRatePercent='6', rateShockBp=0, hpiShockPercent='0', hpiMonthlyChangePercent='0', lossSeverity='0.25'),
                horizonMonths=3, requestedAssurance='none')


def realistic(**scenario):
    c = config()
    c['loan'].update(balanceMinor='30000000', noteRatePercent='6.5', remainingTermMonths=360, loanAgeMonths=0, propertyValueMinor='40000000')
    c['model'].update(default=dict(intercept='-7', age='0.01', ltv='2', incentive='0'), prepay=dict(intercept='-5', age='0.005', ltv='-0.5', incentive='0.8'))
    c['scenario'].update(scenario); c['horizonMonths'] = 60
    return c


class MortgageProjectionTests(unittest.TestCase):
    def test_hand_minor_unit_schedule(self):
        payment, balances, interest = schedule(120000, F(1, 100), 3)
        self.assertEqual(payment, 40803)  # 1200 / (1 - 1.01^-3) = 40802.65
        self.assertEqual(balances, [120000, 80397, 40398, 0])
        self.assertEqual(interest, [1200, 804, 404])

    def test_hand_equal_hazards_and_exact_mass(self):
        c = config(); before = copy.deepcopy(c); r = project_mortgage(c)
        self.assertEqual(c, before)
        p1 = r['periods'][0]
        self.assertEqual((p1['defaultHazard'], p1['prepayHazard']), ('0.333333333333', '0.333333333333'))  # e^0/(1+e^0+e^0)
        self.assertEqual(p1['cashFlowsMinor'], {'interest': '800', 'scheduledPrincipal': '13201', 'prepaidPrincipal': '40000',
                                                'defaultedBalance': '40000', 'recovery': '30000', 'loss': '10000'})
        self.assertEqual(p1['expectedSurvivingBalanceMinor'], '26799')  # 80397/3
        self.assertAlmostEqual(float(r['periods'][1]['cumulativeDefault']), 4 / 9, places=12)
        self.assertTrue(r['terminal']['massConserved']); self.assertTrue(r['terminal']['survivorsMatured'])
        for p in r['periods']:
            self.assertAlmostEqual(float(p['survival']) + float(p['cumulativeDefault']) + float(p['cumulativePrepay']), 1, places=11)
        t = r['totalsMinor']
        self.assertLessEqual(abs(int(t['scheduledPrincipal']) + int(t['prepaidPrincipal']) + int(t['defaultedBalance']) - 120000), 2)
        self.assertEqual(r['servicingActions'], 'reviewer_decision_required')

    def test_rate_and_house_price_shocks_move_the_right_hazard(self):
        base = project_mortgage(realistic())
        rally = project_mortgage(realistic(rateShockBp=-200))
        crash = project_mortgage(realistic(hpiShockPercent='-30'))
        self.assertEqual(rally['scenario']['incentivePercentagePoints'], '2.500000000000')
        self.assertGreater(F(rally['terminal']['cumulativePrepay']), F(base['terminal']['cumulativePrepay']))
        self.assertGreater(F(crash['terminal']['cumulativeDefault']), F(base['terminal']['cumulativeDefault']))
        self.assertTrue(crash['terminal']['massConserved']); self.assertFalse(crash['terminal']['survivorsMatured'])

    def test_full_term_projection_is_fast_and_conserves_mass(self):
        c = realistic(); c['horizonMonths'] = 360
        r = project_mortgage(c)
        self.assertTrue(r['terminal']['massConserved'])
        self.assertEqual(r['scheduledPaymentMinor'], '189620')
        self.assertEqual(r['periods'][-1]['expectedSurvivingBalanceMinor'], '0')

    def test_validation(self):
        cases = []
        c = config(); c['horizonMonths'] = 4; cases.append((c, 'HORIZON_BEYOND_TERM'))
        c = config(); c['scenario']['hpiShockPercent'] = '-95'; cases.append((c, 'DECIMAL_RANGE'))
        c = config(); c['scenario']['rateShockBp'] = '100'; cases.append((c, 'INVALID_INTEGER'))
        c = config(); c['loan']['balanceMinor'] = '0'; cases.append((c, 'NONPOSITIVE_DOMAIN'))
        c = config(); c['model']['default']['fico'] = '1'; cases.append((c, 'INPUT_FIELDS'))
        for c, code in cases:
            with self.assertRaises(NumericalError) as e:
                project_mortgage(c)
            self.assertEqual(e.exception.code, code)
        c = config(); c['requestedAssurance'] = 'proof_required'
        self.assertEqual(project_mortgage(c)['code'], 'UNSUPPORTED_CAPABILITY')


def loan(id, statuses, predicted, servicer='sv-b', vintage='2022', cohort='test', start=2023 * 12):
    history = [dict(period='%04d-%02d' % ((start + k) // 12, (start + k) % 12 + 1), status=s) for k, s in enumerate(statuses)]
    return dict(loanId=id, servicerId=servicer, vintage=vintage, cohort=cohort, history=history,
                predicted={str(h): dict(default=d, prepay=p) for h, (d, p) in predicted.items()})


def evaluation():
    reg = dict(id='m08-reg', registeredAt='2022-12-01T00:00:00Z', splitId='vintage-servicer-time', informationCutoff='2022-12-31T00:00:00Z',
               baselineId='constant-hazard', thresholds=dict(maxIntegratedBrier='0.2'))
    return dict(registration=reg, split=dict(testVintagesFrom='2022', testServicers=['sv-b'], testPeriodsFrom='2023-01'), horizons=[1, 3],
                loans=[loan('train', ['current'] * 3, {}, 'sv-a', '2020', 'train', 2020 * 12),
                       loan('A', ['current', 'current', 'default'], {1: ('0.1', '0.1'), 3: ('0.5', '0.1')}),
                       loan('B', ['current', 'prepaid'], {1: ('0', '0.5'), 3: ('0', '0.6')}),
                       loan('C', ['current', 'censored'], {1: ('0.1', '0.1'), 3: ('0.2', '0.2')}),
                       loan('D', ['current'] * 4, {1: ('0', '0.1'), 3: ('0.1', '0.2')})],
                cashFlows=[dict(loanId='A', period='2023-02', predictedMinor='100', actualMinor='110', scenarioMatched=True),
                           dict(loanId='B', period='2023-02', predictedMinor='50', actualMinor='20', scenarioMatched=True),
                           dict(loanId='D', period='2023-02', predictedMinor='50', actualMinor='0', scenarioMatched=False)])


class MortgageEvaluationTests(unittest.TestCase):
    def test_hand_brier_censoring_and_cash_flow_error(self):
        r = evaluate_hazards(evaluation())
        h1, h3 = r['byHorizon']['1'], r['byHorizon']['3']
        self.assertEqual((h1['included'], h1['censoredBeforeHorizon'], h1['brierDefault'], h1['brierPrepay']), (4, 0, '0.005000000000', '0.070000000000'))
        self.assertEqual((h3['included'], h3['censoredBeforeHorizon'], h3['brierDefault'], h3['brierPrepay']), (3, 1, '0.086666666667', '0.070000000000'))
        self.assertEqual(h3['observedDefault'], '0.333333333333')
        self.assertEqual(r['integratedBrier']['default'], '0.045833333333')  # (1/200 + 13/150)/2
        self.assertEqual((r['cashFlowMaeMinor'], r['cashFlowUnmatchedExcluded']), ('20.000000000000', 1))
        self.assertEqual(r['experimentStatus'], 'not_run')

    def test_terminal_split_and_allocation_checks(self):
        cases = []
        c = evaluation(); c['loans'][1]['history'].append(dict(period='2023-04', status='current')); cases.append((c, 'EVENT_AFTER_TERMINAL'))
        c = evaluation(); c['loans'][0]['servicerId'] = 'sv-b'; cases.append((c, 'SPLIT_LEAKAGE'))
        c = evaluation(); c['loans'][0]['vintage'] = '2022'; cases.append((c, 'SPLIT_LEAKAGE'))
        c = evaluation(); c['loans'][1]['predicted']['3'] = dict(default='0.6', prepay='0.5'); cases.append((c, 'DOUBLE_ALLOCATION'))
        c = evaluation(); c['loans'][1]['predicted']['3'] = dict(default='0.05', prepay='0.1'); cases.append((c, 'CUMULATIVE_DECREASE'))
        c = evaluation(); c['loans'][4]['history'][2]['period'] = '2023-05'; cases.append((c, 'NON_CONSECUTIVE_PERIODS'))
        c = evaluation(); c['registration']['registeredAt'] = '2023-03-01T00:00:00Z'; cases.append((c, 'THRESHOLD_AFTER_OUTCOME'))
        for c, code in cases:
            with self.assertRaises(NumericalError) as e:
                evaluate_hazards(c)
            self.assertEqual(e.exception.code, code)


if __name__ == '__main__':
    unittest.main()
