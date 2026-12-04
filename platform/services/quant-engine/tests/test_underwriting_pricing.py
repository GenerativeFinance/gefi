import copy
from fractions import Fraction as F
import unittest
from gefi_quant.cash import NumericalError
from reference_study import replay
from gefi_quant.underwriting_pricing import underwriting_pricing
from underwriting_pricing_cases import config, policy

R = lambda n, d=1: {'numerator': str(n), 'denominator': str(d)}


def cell(result, cid):
    return next(x for x in result['cells'] if x['cellId'] == cid)


class UnderwritingPricingTests(unittest.TestCase):
    def test_exposure_normalisation_and_large_loss_capping(self):
        r = underwriting_pricing(config())
        # P2 and P3 each earn 73/365 = 1/5 years inside the window.
        self.assertEqual((cell(r, 'A')['earnedExposureYears'], cell(r, 'B')['earnedExposureYears']), (R(11, 5), R(16, 5)))
        # Ultimate = 1.25 x incurred; C2 50000 is capped at 20000 and 30000 excess is pooled: load 30000/50000.
        self.assertEqual(r['portfolio']['largeLossLoadRatio'], R(3, 5))
        self.assertEqual(r['portfolio']['cappedPurePremiumMinor'], R(250000, 27))
        self.assertEqual(r['excludedClaims'], [{'claimId': 'C5', 'reason': 'outside_experience_window'}])

    def test_hand_reference_credibility_rate_and_decomposition(self):
        r = underwriting_pricing(config())
        a = cell(r, 'A')
        self.assertEqual((a['credibility'], a['frequencyPerExposureYear'], a['severityCappedMinor']), (R(1, 2), R(15, 11), R(35000, 3)))
        # Z=1/2: 1/2*175000/11 + 1/2*250000/27 = 3737500/297; x1.6 + 1000 then /0.8.
        self.assertEqual(a['components']['cappedCredibilityRiskPremium'], R(3737500, 297))
        self.assertEqual(a['technicalRatePerExposureYearMinor'], R(7846250, 297))
        self.assertEqual(cell(r, 'B')['technicalRatePerExposureYearMinor'], R(629375, 36))
        total = sum(F(int(v['numerator']), int(v['denominator'])) for v in a['components'].values())
        self.assertEqual(total, F(7846250, 297))
        self.assertEqual(a['frequencyPoissonVariance'], R(75, 121))

    def test_quote_premium_per_exposure_period(self):
        q = underwriting_pricing(config())['quote']
        self.assertEqual((q['rawPremiumMinor'], q['premiumMinor'], q['display']), (R(284034250, 21681), '13101', 'USD 131.01'))
        self.assertEqual(q['status'], 'technical_indication_not_approved_rate')

    def test_zero_claim_cell_uses_portfolio_complement(self):
        c = config()
        c['cells'].append(dict(cellId='C', factors=dict(territory='coastal')))
        c['policies'].append(policy('P5', 'C', '2025-01-01', '2026-01-01', 1))
        c['quote']['cellId'] = 'C'
        r = underwriting_pricing(c)
        z = cell(r, 'C')
        self.assertEqual((z['credibility'], z['severityCappedMinor'], z['frequencyPerExposureYear']), (R(0), None, R(0)))
        # Portfolio exposure 32/5 -> pp 50000/(32/5) = 15625/2; rate (15625/2*1.6+1000)/0.8 = 16875.
        self.assertEqual(z['components']['cappedCredibilityRiskPremium'], R(15625, 2))
        self.assertEqual(z['technicalRatePerExposureYearMinor'], R(16875))
        self.assertEqual(r['quote']['premiumMinor'], str(round(F(16875 * 181, 365))))

    def test_forbidden_features_coverage_and_rejections(self):
        c = config(); before = copy.deepcopy(c); underwriting_pricing(c); self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(underwriting_pricing(c)['code'], 'UNSUPPORTED_CAPABILITY')
        cases = [
            ('FORBIDDEN_RATING_FACTOR', lambda c: c['ratingPolicy']['ratingFactors'].append('gender')),
            ('FORBIDDEN_RATING_FACTOR', lambda c: c['cells'][0]['factors'].update(gender='x')),
            ('UNSUPPORTED_COVERAGE', lambda c: c['policies'][0].update(deductibleMinor='0')),
            ('CLAIM_OUTSIDE_POLICY_TERM', lambda c: c['claims'][0].update(lossDate='2026-02-01')),
            ('DEVELOPMENT_FACTOR', lambda c: c['development'].update(factor='0.9')),
            ('ACTUARIAL_RATIONALE', lambda c: c['development'].update(rationale=' ')),
            ('EXPENSE_LOADING', lambda c: c['expenses'].update(variableRatio='0.95')),
            ('DUPLICATE_CELL', lambda c: c['cells'].append(dict(cellId='Z', factors=dict(territory='urban')))),
            ('INPUT_FIELDS', lambda c: c.pop('quote')),
        ]
        for code, mutate in cases:
            c = config(); mutate(c)
            with self.assertRaisesRegex(NumericalError, code):
                underwriting_pricing(c)

    def test_no_losses_leaves_rates_unavailable(self):
        c = config(); c['claims'] = []
        r = underwriting_pricing(c)
        self.assertEqual((r['computationStatus'], cell(r, 'A')['status'], r['quote']['premiumMinor']),
                         ('unavailable', 'unavailable_no_portfolio_losses', None))

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('underwriting-pricing-2026-12-04')), 6)


if __name__ == '__main__':
    unittest.main()
