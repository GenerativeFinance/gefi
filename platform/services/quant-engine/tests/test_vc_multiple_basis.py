import copy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.vc_multiple_basis import vc_valuation_with_basis
from gefi_quant.vc_valuation import vc_valuation

CASES = json.loads(Path(__file__).with_name('vc-valuation-fixtures.json').read_text())['cases']


def successor(old):
    c = copy.deepcopy(old)
    basis = c.pop('metricBasis')
    c['exitMetric'] = {'amountMinor': c.pop('exitMetricMinor'), 'basis': basis}
    c['exitMultiple'] = {'valuePpm': c.pop('exitMultiplePpm'), 'basis': basis, 'valueKind': 'enterprise'}
    return c


def config():
    """Exit EBITDA 1,000 at 8x less net debt 2,000 is 6,000 of equity; half is diluted away and the target is 3x."""
    return dict(currency='USD', minorDigits=2, valuationDate='2026-01-01', exitDate='2030-12-31', investmentMinor='400',
                exitMetric=dict(amountMinor='1000', basis='ebitda'), exitMultiple=dict(valuePpm=8_000_000, basis='ebitda', valueKind='enterprise'),
                exitNetDebtMinor='2000', equityPolicy='enterprise_less_net_debt_floor_zero',
                target=dict(kind='moic', valuePpm=3_000_000, dayCount='not_applicable'),
                dilutionRounds=[dict(date='2028-01-01', dilutionPpm=500_000)])


class MultipleBasisTests(unittest.TestCase):
    def test_hand_worked_valuation(self):
        # Post-money 6,000 * 0.5 / 3 = 1,000; pre-money 600; ownership 40% now and 20% at exit, worth 1,200 = 3 * 400.
        r = vc_valuation_with_basis(config())
        self.assertEqual((r['impliedPostMoneyMinor'], r['impliedPreMoneyMinor'], r['investmentMinor']), ('1000', '600', '400'))
        self.assertEqual((r['requiredCurrentOwnership'], r['requiredExitOwnership']),
                         ({'numerator': '2', 'denominator': '5'}, {'numerator': '1', 'denominator': '5'}))
        self.assertEqual((r['targetKind'], r['investmentTreatment']), ('moic', 'included_in_post_money_excluded_from_pre_money'))

    def test_the_basis_mismatch_100_accepts_is_refused_both_ways(self):
        for metric, multiple in (('revenue', 'ebitda'), ('ebitda', 'revenue')):
            c = config(); c['exitMetric']['basis'], c['exitMultiple']['basis'] = metric, multiple
            with self.subTest(metric=metric), self.assertRaises(NumericalError) as caught:
                vc_valuation_with_basis(c)
            self.assertEqual((caught.exception.code, caught.exception.field), ('MULTIPLE_BASIS_MISMATCH', 'exitMultiple.basis'))

    def test_every_100_reference_case_is_reproduced(self):
        for case in CASES:
            old = vc_valuation(case['input'])
            new = vc_valuation_with_basis(successor(case['input']))
            self.assertEqual({k: new[k] for k in old if k != 'modelVersion'}, {k: v for k, v in old.items() if k != 'modelVersion'})
            self.assertEqual(new['modelVersion'], 'vc-valuation-1.1.0')

    def test_undefined_outcome_keeps_the_basis(self):
        c = config(); c['exitNetDebtMinor'] = '8000'
        r = vc_valuation_with_basis(c)
        self.assertEqual((r['computationStatus'], r['reason'], r['impliedPostMoneyMinor'], r['exitMultiple']['basis']),
                         ('undefined', 'no_exit_equity', None, 'ebitda'))

    def test_typed_refusals_and_unchanged_input(self):
        for code, change in (('ENTERPRISE_MULTIPLE_REQUIRED', lambda c: c['exitMultiple'].update(valueKind='equity')),
                             ('VALUATION_POLICY', lambda c: c['exitMultiple'].update(basis='net_income')),
                             ('VALUATION_POLICY', lambda c: c['exitMetric'].update(basis=[])),
                             ('EXIT_DATE_ORDER', lambda c: c.update(exitDate='2026-01-01')),
                             ('POSITIVE_INVESTMENT_REQUIRED', lambda c: c.update(investmentMinor='0'))):
            c = config(); change(c)
            with self.subTest(code=code), self.assertRaises(NumericalError) as caught:
                vc_valuation_with_basis(c)
            self.assertEqual(caught.exception.code, code)
        for missing in ('exitMetric', 'exitMultiple'):
            c = config(); c[missing] = 5
            with self.assertRaises(NumericalError):
                vc_valuation_with_basis(c)
        c = config(); before = copy.deepcopy(c); vc_valuation_with_basis(c)
        self.assertEqual(c, before)


if __name__ == '__main__':
    unittest.main()
