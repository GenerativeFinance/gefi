"""Rules of underwriting-pricing-1.0.0 that no quant-engine test checked before (#1236, #203). Amounts are worked out by hand."""
from fractions import Fraction as F
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.underwriting_pricing import underwriting_pricing
from test_underwriting_pricing import R, cell
from underwriting_pricing_cases import claim, config, policy


class UnderwritingRules(unittest.TestCase):
    def refused(self, change, code, field):
        c = config()
        change(c)
        with self.assertRaises(NumericalError) as raised:
            underwriting_pricing(c)
        self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

    def test_a_loss_counts_from_the_first_day_until_the_day_before_the_end(self):
        c = config()
        c['claims'] = [claim('FIRST', 'P1', '2025-01-01', 8000), claim('AFTER', 'P2', '2026-01-01', 8000)]
        r = underwriting_pricing(c)
        self.assertEqual([x['claimId'] for x in r['claims']], ['FIRST'])
        self.assertEqual(r['excludedClaims'], [{'claimId': 'AFTER', 'reason': 'outside_experience_window'}])
        self.refused(lambda c: c['claims'][0].update(lossDate='2026-01-01'), 'CLAIM_OUTSIDE_POLICY_TERM', 'claims.lossDate')

    def test_a_policy_outside_the_window_adds_no_exposure(self):
        c = config()
        c['policies'].append(policy('OLD', 'B', '2023-01-01', '2024-01-01', 1))
        self.assertEqual(cell(underwriting_pricing(c), 'B')['earnedExposureYears'], R(16, 5))
        self.refused(lambda c: c.update(claims=[], policies=[policy('OLD', 'B', '2023-01-01', '2024-01-01', 1)]),
                     'NO_EARNED_EXPOSURE', 'policies')

    def test_a_cell_without_exposure_has_no_rate(self):
        c = config()
        c['cells'].append({'cellId': 'C', 'factors': {'territory': 'coastal'}})
        c['quote']['cellId'] = 'C'
        r = underwriting_pricing(c)
        self.assertEqual(cell(r, 'C')['status'], 'unavailable_no_earned_exposure')
        self.assertEqual(r['quote'], {'cellId': 'C', 'status': 'unavailable_cell_rate', 'premiumMinor': None})

    def test_a_quote_for_two_units_costs_twice_as_much(self):
        c = config()
        c['quote']['exposureUnits'] = 2
        raw = 2 * F(284034250, 21681)
        self.assertEqual(underwriting_pricing(c)['quote']['rawPremiumMinor'], R(raw.numerator, raw.denominator))

    def test_a_development_factor_of_one_keeps_the_reported_loss(self):
        c = config()
        c['development']['factor'] = '1'
        self.assertEqual(underwriting_pricing(c)['claims'][0]['ultimateMinor'], R(8000))

    def test_periods_are_not_empty_and_have_a_longest_length(self):
        for item, code, field, longest in (
                (lambda c: c['experienceWindow'], 'EXPERIENCE_WINDOW', 'experienceWindow', '2035-01-10'),  # 3,661 days
                (lambda c: c['policies'][0], 'POLICY_TERM', 'policies', '2030-01-06'),                     # 1,831 days
                (lambda c: c['quote'], 'POLICY_TERM', 'quote', '2030-01-06')):
            for end in ('2025-01-01', longest):
                self.refused(lambda c: item(c).update(start='2025-01-01', endExclusive=end), code, field)

    def test_names_are_unique_and_known(self):
        self.refused(lambda c: c['ratingPolicy'].update(ratingFactors=['territory', 'territory']), 'RATING_POLICY', 'ratingPolicy.ratingFactors')
        self.refused(lambda c: c['ratingPolicy'].update(ratingFactors=[]), 'RATING_POLICY', 'ratingPolicy.ratingFactors')
        self.refused(lambda c: c['cells'].append({'cellId': 'A', 'factors': {'territory': 'coastal'}}), 'DUPLICATE_CELL', 'cells')
        self.refused(lambda c: c['policies'].append(c['policies'][0]), 'POLICY_CONTEXT', 'policies')
        self.refused(lambda c: c['policies'][0].update(cellId='X'), 'POLICY_CONTEXT', 'policies')
        self.refused(lambda c: c['claims'].append(c['claims'][0]), 'CLAIM_CONTEXT', 'claims')
        self.refused(lambda c: c['claims'][0].update(policyId='X'), 'CLAIM_CONTEXT', 'claims')
        self.refused(lambda c: c['quote'].update(cellId='X'), 'QUOTE_CONTEXT', 'quote.cellId')

    def test_settings_outside_their_range_are_refused(self):
        self.refused(lambda c: c.update(currency='usd', quote=None), 'INVALID_CURRENCY', 'currency')
        self.refused(lambda c: c['largeLoss'].update(thresholdMinor='0'), 'LARGE_LOSS_THRESHOLD', 'largeLoss.thresholdMinor')
        self.refused(lambda c: c['credibility'].update(k='0'), 'CREDIBILITY_K', 'credibility.k')
        self.refused(lambda c: c['expenses'].update(variableRatio='-0.01'), 'EXPENSE_LOADING', 'expenses')
        self.refused(lambda c: c['expenses'].update(riskMarginRatio='-0.01'), 'EXPENSE_LOADING', 'expenses')


if __name__ == '__main__':
    unittest.main()
