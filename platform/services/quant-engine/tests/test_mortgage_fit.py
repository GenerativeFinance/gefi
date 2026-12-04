import math
import random
import unittest
from gefi_quant.mortgage_hazard import fit_hazards, project_mortgage
from gefi_quant.cash import NumericalError


def history(statuses, ltv, start=2020 * 12, age0=1):
    return [dict(period='%04d-%02d' % ((start + k) // 12, (start + k) % 12 + 1), status=s, age=str(age0 + k), ltv=str(ltv), incentive='0')
            for k, s in enumerate(statuses)]


def loan(i, statuses, ltv, servicer='sv-a'):
    return dict(loanId='L%d' % i, servicerId=servicer, vintage='2020', history=history(statuses, ltv))


def config(loans, terms=('ltv',), ridge='0'):
    return dict(id='fitted-hazard', version='1.0.0', terms=list(terms), ridge=ridge, maxIterations=50, tolerance='0.000000000001',
                loans=loans, requestedAssurance='none')


def grouped():
    # ltv=0: 8 stays, 1 default, 1 prepay; ltv=1: 4 stays, 2 defaults, 2 prepays (censored months excluded)
    return [loan(0, ['current'] * 8 + ['censored'], 0), loan(1, ['default'], 0), loan(2, ['prepaid'], 0),
            loan(3, ['current'] * 4 + ['censored'], 1), loan(4, ['default'], 1), loan(5, ['default'], 1),
            loan(6, ['prepaid'], 1), loan(7, ['prepaid'], 1)]


class MortgageFitTests(unittest.TestCase):
    def test_closed_form_grouped_competing_risks(self):
        r = fit_hazards(config(grouped()))
        self.assertEqual((r['fitStatus'], r['loanMonths'], r['censoredMonthsExcluded']), ('converged', 18, 2))
        self.assertEqual(r['outcomeCounts'], {'current': 12, 'default': 3, 'prepaid': 3})
        m = r['model']
        for event in ('default', 'prepay'):
            self.assertAlmostEqual(float(m[event]['intercept']), math.log(1 / 8), places=9)  # ln(1/8)
            self.assertAlmostEqual(float(m[event]['ltv']), math.log(2 / 4) - math.log(1 / 8), places=9)  # ln 4
            self.assertEqual((m[event]['age'], m[event]['incentive']), ('0.000000000000', '0.000000000000'))

    def test_fitted_model_feeds_projection_with_matching_hazards(self):
        model = fit_hazards(config(grouped()))['model']
        c = dict(loan=dict(id='x', servicerId='sv-a', vintage='2021', currency='USD', minorDigits=2, balanceMinor='100000', noteRatePercent='6',
                           remainingTermMonths=12, loanAgeMonths=0, propertyValueMinor='100000'),
                 model=model, scenario=dict(id='s', marketRatePercent='6', rateShockBp=0, hpiShockPercent='0', hpiMonthlyChangePercent='0',
                                            lossSeverity='0.3'), horizonMonths=1, requestedAssurance='none')
        p = project_mortgage(c)['periods'][0]
        # ltv = 1 in month 1 -> group-1 rates 2/8 each
        self.assertAlmostEqual(float(p['defaultHazard']), 0.25, places=9)
        self.assertAlmostEqual(float(p['prepayHazard']), 0.25, places=9)

    def test_recovers_simulated_panel(self):
        rng = random.Random(5)
        truth = {'default': (-4.0, 0.02, 1.5), 'prepay': (-3.5, -0.01, 0.6)}
        loans = []
        for i in range(400):
            statuses, ltvs, ages = [], [], []
            ltv0 = 0.5 + 0.4 * rng.random()
            for t in range(36):
                age, ltv = 1 + t, ltv0 * (1 - t / 400)
                zd = truth['default'][0] + truth['default'][1] * age + truth['default'][2] * ltv
                zp = truth['prepay'][0] + truth['prepay'][1] * age + truth['prepay'][2] * ltv
                ed, ep = math.exp(zd), math.exp(zp)
                u = rng.random() * (1 + ed + ep)
                s = 'current' if u < 1 else 'default' if u < 1 + ed else 'prepaid'
                statuses.append(s); ltvs.append(ltv); ages.append(age)
                if s != 'current':
                    break
            hist = [dict(period='%04d-%02d' % ((2020 * 12 + k) // 12, (2020 * 12 + k) % 12 + 1), status=s, age=str(a), ltv='%.6f' % l)
                    for k, (s, a, l) in enumerate(zip(statuses, ages, ltvs))]
            loans.append(dict(loanId='S%d' % i, servicerId='sv-%d' % (i % 3), vintage='2020', history=hist))
        r = fit_hazards(config(loans, ('age', 'ltv')))
        self.assertEqual(r['fitStatus'], 'converged')
        for event, (b0, ba, bl) in truth.items():
            for term, value in (('intercept', b0), ('age', ba), ('ltv', bl)):
                est, se = float(r['model'][event][term]), float(r['standardErrors'][event][term])
                self.assertLess(abs(est - value), 4 * se, (event, term, est, value, se))
        self.assertEqual(r['servicers'], ['sv-0', 'sv-1', 'sv-2'])

    def test_panel_validation(self):
        bad_terminal = grouped(); bad_terminal[1]['history'] = history(['default', 'current'], 0)
        gap = grouped(); gap[0]['history'][3]['period'] = '2020-09'
        no_prepay = [x for x in grouped() if x['history'][-1]['status'] != 'prepaid']
        for loans, code in [(bad_terminal, 'EVENT_AFTER_TERMINAL'), (gap, 'NON_CONSECUTIVE_PERIODS'), (no_prepay, 'EVENT_CLASS_ABSENT')]:
            with self.assertRaises(NumericalError) as e:
                fit_hazards(config(loans))
            self.assertEqual(e.exception.code, code)
        with self.assertRaises(NumericalError) as e:
            fit_hazards(config(grouped(), terms=('fico',)))
        self.assertEqual(e.exception.code, 'UNSUPPORTED_OPTION')
        c = config(grouped()); c['requestedAssurance'] = 'proof_required'
        self.assertEqual(fit_hazards(c)['code'], 'UNSUPPORTED_CAPABILITY')


if __name__ == '__main__':
    unittest.main()
