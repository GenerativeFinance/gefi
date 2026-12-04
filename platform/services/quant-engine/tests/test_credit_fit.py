import math
import random
import unittest
from gefi_quant.credit_oracle import fit_scorecard, score_borrower
from gefi_quant.cash import NumericalError


def loan(i, y, feats, orig='2021-01-15', observed=None):
    return dict(loanId='L%d' % i, lenderId='lender-a', originationDate=orig, featuresObservedBy=observed or orig,
                defaulted=y, defaultDate='2021-06-01' if y else None, features={k: ('%.6f' % v if isinstance(v, float) else str(v)) for k, v in feats.items()})


def config(rows, features=('flag',), ridge='0'):
    return dict(id='fitted-pd', version='1.0.0', horizonMonths=12, defaultDefinition='dpd90-12m',
                features=[dict(name=n, required=True) for n in features], ridge=ridge, maxIterations=50, tolerance='0.000000000001',
                evaluationDate='2024-01-01', rows=rows, requestedAssurance='none')


def two_groups():
    # x=0: 1 of 4 default; x=1: 2 of 4 default
    ys = [(0, True), (0, False), (0, False), (0, False), (1, True), (1, True), (1, False), (1, False)]
    return [loan(i, y, {'flag': x}) for i, (x, y) in enumerate(ys)]


class CreditFitTests(unittest.TestCase):
    def test_closed_form_binary_feature(self):
        r = fit_scorecard(config(two_groups()))
        self.assertEqual((r['fitStatus'], r['trainingRows'], r['defaults']), ('converged', 8, 3))
        card = r['scorecard']
        # MLE: intercept = logit(1/4) = ln(1/3); slope = logit(1/2) - logit(1/4) = ln 3
        self.assertAlmostEqual(float(card['intercept']), math.log(1 / 3), places=10)
        self.assertAlmostEqual(float(card['features'][0]['coefficient']), math.log(3), places=10)
        self.assertEqual(card['features'][0]['reference'], '0.500000000000')
        # SE of slope: sqrt(1/(4*.25*.75) + 1/(4*.5*.5)) = sqrt(4/3 + 1)
        self.assertAlmostEqual(float(r['standardErrors']['flag']), math.sqrt(4 / 3 + 1), places=8)

    def test_fitted_scorecard_feeds_score_borrower(self):
        card = fit_scorecard(config(two_groups()))['scorecard']
        c = dict(scorecard=card, currency='USD', minorDigits=2, requestedAssurance='none',
                 applicant=dict(id='a', lenderId='lender-b', decisionDate='2024-06-01',
                                features=dict(flag=dict(value='1', observedAt='2024-05-01', sourceId='bureau'))),
                 lgd=dict(value='0.4', status='assumed', sourceId='policy'), ead=dict(amountMinor='1000', status='estimated', sourceId='ccf'),
                 policy=dict(approveBelowPd='0.1', declineAtOrAbovePd='0.6', thinFileFeature=None, thinFileMinimum=None))
        r = score_borrower(c)
        self.assertAlmostEqual(float(r['probabilityOfDefault']), 0.5, places=10)
        self.assertEqual(r['expectedLossMinor'], '200')

    def test_recovers_synthetic_coefficients(self):
        rng = random.Random(11)
        rows = []
        for i in range(3000):
            dti, delinquencies = rng.random(), rng.randrange(4)
            p = 1 / (1 + math.exp(-(-2 + 3 * dti + 0.5 * delinquencies)))
            rows.append(loan(i, rng.random() < p, {'dti': dti, 'delinquencies': delinquencies}))
        r = fit_scorecard(config(rows, ('dti', 'delinquencies')))
        coef = {f['name']: float(f['coefficient']) for f in r['scorecard']['features']}
        for name, truth in (('dti', 3), ('delinquencies', 0.5)):
            self.assertLess(abs(coef[name] - truth), 4 * float(r['standardErrors'][name]), name)
        self.assertLess(abs(float(r['scorecard']['intercept']) + 2), 4 * float(r['standardErrors']['intercept']))

    def test_separation_is_reported_and_ridge_regularises(self):
        rows = [loan(i, x == 1, {'flag': x}) for i, x in enumerate([0, 0, 0, 1, 1, 1])]
        r = fit_scorecard(config(rows))
        self.assertIn(r['fitStatus'], ('not_converged', 'diverged', 'separation_or_singular'))
        self.assertEqual((r['computationStatus'], r['scorecard']), ('unavailable', None))
        self.assertEqual(fit_scorecard(config(rows, ridge='1'))['fitStatus'], 'converged')

    def test_leakage_maturity_and_design_checks(self):
        rows = two_groups() + [loan(99, False, {'flag': 1}, orig='2023-06-01')]
        self.assertEqual(fit_scorecard(config(rows))['immatureExcluded'], 1)
        cases = [(two_groups() + [loan(50, False, {'flag': 1}, observed='2021-02-01')], 'FEATURE_AFTER_DECISION'),
                 ([loan(i, i == 0, {'flag': 1}) for i in range(4)], 'CONSTANT_FEATURE'),
                 ([loan(i, False, {'flag': i}) for i in range(4)], 'OUTCOME_VARIATION'),
                 (two_groups() + [loan(60, True, {'flag': 0, 'zip': 1})], 'TRAINING_FEATURES')]
        for data, code in cases:
            with self.assertRaises(NumericalError) as e:
                fit_scorecard(config(data))
            self.assertEqual(e.exception.code, code)
        c = config(two_groups()); c['requestedAssurance'] = 'proof_required'
        self.assertEqual(fit_scorecard(c)['code'], 'UNSUPPORTED_CAPABILITY')


if __name__ == '__main__':
    unittest.main()
