from decimal import Decimal
from fractions import Fraction
import unittest

from annual_par_bootstrap_reference import bootstrap_annual_par, simple_accrual_factor
from gefi_quant.cash import NumericalError


def par(*coupons):
    return dict(quoteBasis='annual_coupon_rate_decimal', settlementConvention='on_coupon_date',
                quotes=[dict(maturityYears=i, couponRate=c) for i, c in enumerate(coupons, 1)])


def exact(value):
    return Fraction(int(value['numerator']), int(value['denominator']))


class AnnualParBootstrapTests(unittest.TestCase):
    def test_two_year_independent_par_reference(self):
        result = bootstrap_annual_par(par('0.04', '0.05'))['curve']
        self.assertEqual([exact(row['discountFactor']) for row in result],
                         [Fraction(25, 26), Fraction(165, 182)])
        d1, d2 = (exact(row['discountFactor']) for row in result)
        self.assertEqual(104 * d1, 100)
        self.assertEqual(5 * d1 + 105 * d2, 100)
        expected = (Decimal(182) / Decimal(165)).sqrt() * 100 - 100
        self.assertLess(abs(Decimal(result[1]['annualZeroRatePercent']) - expected), Decimal('0.000000005'))
        self.assertEqual(result[1]['annualZeroRatePercent'], '5.02524949')

    def test_zero_rate_and_flat_par_curve(self):
        flat = bootstrap_annual_par(par('0.04', '0.04', '0.04'))['curve']
        self.assertEqual([exact(row['discountFactor']) for row in flat],
                         [Fraction(25, 26)**i for i in (1, 2, 3)])
        zero = bootstrap_annual_par(par('0', '0'))['curve']
        self.assertEqual([exact(row['discountFactor']) for row in zero], [1, 1])

    def test_missing_terms_and_nonpositive_discounts_never_get_zero_rates(self):
        c = par('0.04', '0.05')
        c['quotes'][1]['maturityYears'] = 3
        with self.assertRaisesRegex(NumericalError, 'ANNUAL_PAR_TERMS_NOT_CONTIGUOUS'):
            bootstrap_annual_par(c)
        with self.assertRaisesRegex(NumericalError, 'NONPOSITIVE_BOOTSTRAPPED_DISCOUNT'):
            bootstrap_annual_par(par('0', '1'))
        c = par('0.04')
        c['settlementConvention'] = 'between_coupon_dates'
        with self.assertRaisesRegex(NumericalError, 'UNSUPPORTED_ANNUAL_PAR_CONVENTION'):
            bootstrap_annual_par(c)

    def test_exact_simple_accrual_refuses_zero_and_negative_values(self):
        c = dict(startDate='2025-01-01', endDate='2026-01-01', dayCount='ACT/365F', annualRate='-0.99')
        r = simple_accrual_factor(c)
        self.assertEqual(exact(r['accrualFactor']), Fraction(1, 100))
        self.assertEqual(exact(r['yearFraction']), Fraction(1))
        for rate in ('-1', '-1.0001'):
            with self.subTest(rate=rate), self.assertRaisesRegex(NumericalError, 'NONPOSITIVE_ACCRUAL_FACTOR'):
                simple_accrual_factor({**c, 'annualRate': rate})
        r = simple_accrual_factor({**c, 'dayCount': 'ACT/360', 'annualRate': '0.06'})
        self.assertEqual(exact(r['yearFraction']), Fraction(73, 72))
        self.assertEqual(exact(r['accrualFactor']), 1 + Fraction(3, 50) * Fraction(73, 72))
