"""Rules of irrbb-1.0.0 that no quant-engine test checked before (#1236, #194). Amounts are worked out by hand."""
from copy import deepcopy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.irrbb import irrbb
from test_irrbb import BOOK


def half_yearly(kind, maturity, treatment='run_off', **terms):
    """One asset of 1,000,000 on a zero curve with two periods of half a year."""
    asset = {**deepcopy(BOOK['instruments'][0]), 'kind': kind, 'maturityPeriods': maturity, 'couponPpm': 0, **terms}
    return {**deepcopy(BOOK), 'periodsPerYear': 2, 'niiHorizonPeriods': 2, 'baseCurvePpm': [0, 0], 'shocks': [],
            'gapBucketsPeriods': [1], 'balanceSheetTreatment': treatment, 'instruments': [asset]}


class IrrbbRules(unittest.TestCase):
    def test_yearly_coupons_and_spreads_are_split_over_the_periods(self):
        for config, value, income in (
                (half_yearly('fixed', 2, couponPpm=60000), 1_060_000, 60_000),       # 2 x 3%
                (half_yearly('floating', 2, spreadPpm=20000), 1_010_000, 10_000)):   # known first coupon 0%, then 1%
            base = irrbb(config)['results'][0]
            self.assertEqual((base['eveMinor'], base['niiMinor']), (str(value), str(income)))

    def test_a_replaced_loan_earns_its_spread(self):
        for config, income in (
                (half_yearly('fixed', 1, 'constant_balance_sheet', couponPpm=60000, replacementSpreadPpm=10000), 30_000 + 5_000),
                (half_yearly('floating', 1, 'constant_balance_sheet', spreadPpm=20000), 10_000)):
            self.assertEqual(irrbb(config)['results'][0]['niiMinor'], str(income))

    def refused(self, change, code, field):
        config = deepcopy(BOOK)
        change(config)
        with self.assertRaises(NumericalError) as raised:
            irrbb(config)
        self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

    def test_settings_outside_their_range_are_refused(self):
        self.refused(lambda c: c.update(currency='usd'), 'INVALID_CURRENCY', 'currency')
        self.refused(lambda c: c.update(periodsPerYear=3), 'PERIODS_PER_YEAR', 'periodsPerYear')
        self.refused(lambda c: c.update(baseCurvePpm=[0] * 121, shocks=[]), 'CURVE_LENGTH', 'baseCurvePpm')
        self.refused(lambda c: c.update(niiHorizonPeriods=4), 'INVALID_INTEGER', 'niiHorizonPeriods')

    def test_shocks_are_unique_limited_and_cover_the_curve_exactly(self):
        shock = {'id': 'up200', 'kind': 'parallel', 'bps': 1}
        self.refused(lambda c: c['shocks'].append(shock), 'DUPLICATE_SHOCK', 'up200')
        self.refused(lambda c: c['shocks'].append({**shock, 'id': 'base'}), 'DUPLICATE_SHOCK', 'base')
        self.refused(lambda c: c.update(shocks=[{**shock, 'id': f's{i}'} for i in range(17)]), 'SHOCK_LIMIT', 'shocks')
        self.refused(lambda c: c['shocks'][2].update(bps=[1, 2, 3, 4]), 'SHOCK_LENGTH', 'steepener')
        self.refused(lambda c: c['shocks'][0].update(kind='twist'), 'SHOCK_KIND', 'up200')

    def test_instrument_terms_must_fit_the_kind(self):
        fixed, floating, deposit = 'mortgage-fixed', 'corporate-frn', 'retail-deposits'
        self.refused(lambda c: c['instruments'].append(deepcopy(c['instruments'][0])), 'INSTRUMENT_TERMS', fixed)
        self.refused(lambda c: c['instruments'][0].update(side='equity'), 'INSTRUMENT_TERMS', fixed)
        self.refused(lambda c: c['instruments'][0].update(kind='swap'), 'INSTRUMENT_TERMS', fixed)
        self.refused(lambda c: c['instruments'][0].update(amortisation='annuity'), 'INSTRUMENT_TERMS', fixed)
        self.refused(lambda c: c['instruments'][0].update(nmd=c['instruments'][2]['nmd']), 'INSTRUMENT_TERMS', fixed)
        self.refused(lambda c: c['instruments'][1].update(replacementSpreadPpm=0), 'FLOATING_REPLACES_AT_OWN_SPREAD', floating)
        self.refused(lambda c: c['instruments'][2].update(replacementSpreadPpm=0), 'NMD_TERMS', deposit)


if __name__ == '__main__':
    unittest.main()
