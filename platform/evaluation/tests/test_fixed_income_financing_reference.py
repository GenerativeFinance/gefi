"""GF-M60: the netted decomposition against a separate cash ledger, and settlement-date boundaries (#172)."""
from copy import deepcopy
from datetime import date, timedelta
from decimal import Decimal
import random
import unittest

from fixed_income_financing_reference import cash_ledger, price
from gefi_quant.cash import NumericalError
from gefi_quant.fixed_income_arb import fixed_income_arb


def mark(when, long_yield='0.046', short_yield='0.045', repo='0.04', reverse='0.038', long_haircut='0.02', short_haircut='0.02'):
    return {'date': when, 'longYield': long_yield, 'shortYield': short_yield, 'repoRate': repo, 'reverseRepoRate': reverse,
            'longHaircut': long_haircut, 'shortHaircut': short_haircut}


def config(marks, **changes):
    return {'long': {'id': 'long', 'couponRate': '0.06', 'frequency': 2, 'maturity': '2031-05-15', 'dayCount': '30/360'},
            'short': {'id': 'short', 'couponRate': '0.04', 'frequency': 2, 'maturity': '2030-11-15', 'dayCount': 'ACT/ACT_ICMA'},
            'settlement': '2026-05-15',
            'entry': {'longFace': '1000000', 'longYield': '0.06', 'shortYield': '0.04', 'repoRate': '0.036', 'reverseRepoRate': '0.018',
                      'longHaircut': '0.1', 'shortHaircut': '0.05', 'targetSpreadBps': '2'},
            'hedgeLotFace': '1000', 'costs': {'entryBpsOfPrice': '0', 'exitBpsOfPrice': '0'},
            'paths': [{'id': 'p', 'marks': marks}], 'requestedAssurance': 'none', **changes}


class FinancingReferenceTests(unittest.TestCase):
    def compare(self, supplied):
        """Every netted term of each path against the ledger's gross movements."""
        output = fixed_income_arb(supplied)
        for path, observed in zip(supplied['paths'], output['paths']):
            ledger = cash_ledger(supplied, path)
            total, terms = ledger['totals'], observed['decomposition']
            scale = float(supplied['entry']['longFace'])
            def near(expected, actual):
                self.assertAlmostEqual(float(expected) / scale, actual / scale, places=12)
            self.assertEqual(float(ledger['shortFace']), output['legs']['short']['face'])
            near(total['repo_interest'] + total['reverse_repo_interest'], terms['repoFinancing'])
            near(total.get('long_coupon', 0) + total.get('short_coupon', 0), terms['couponCarry'])
            near(total['long_sale'] + total['long_purchase'] + total['short_cover'] + total['short_sale'], terms['dirtyPriceChange'])
            near(total['entry_cost'], terms['entryCost'])
            near(total['exit_cost'], terms['exitCost'])
            near(ledger['netCash'], observed['netOutcome'])
        return output

    def test_par_bonds_net_financing_by_hand(self):
        # Both at par on a coupon date. Own cash is 100,000; the repo lends 900,000 at 3.6% for 100 days: 9,000.
        supplied = config([mark('2026-08-23', '0.06', '0.04')])
        output = self.compare(supplied)
        ledger = cash_ledger(supplied, supplied['paths'][0])
        self.assertEqual(round(ledger['ownCash'], 20), 100_000)
        self.assertEqual(round(ledger['totals']['repo_interest'], 20), -9_000)
        # The reverse repo lends the whole short sale at 1.8% for 100 days: half a percent of the short face.
        self.assertEqual(round(ledger['totals']['reverse_repo_interest'], 20), ledger['shortFace'] / 200)
        self.assertAlmostEqual(output['paths'][0]['decomposition']['repoFinancing'], -9_000 + float(ledger['shortFace']) / 200, places=6)

    def test_rates_apply_from_the_mark_that_sets_them(self):
        # 3.6% for 10 days, then 7.2% for 10 days, on 900,000: 900 + 1,800. The last mark's 50% never accrues.
        marks = [mark('2026-05-25', '0.06', '0.04', '0.072', '0'), mark('2026-06-04', '0.06', '0.04', '0.5', '0.5')]
        supplied = config(marks)
        self.compare(supplied)
        self.assertEqual(round(cash_ledger(supplied, supplied['paths'][0])['totals']['repo_interest'], 20), -2_700)

    def test_later_haircuts_and_the_short_haircut_move_margin_and_no_cash(self):
        plain = self.compare(config([mark('2026-08-23')]))
        tighter = config([mark('2026-08-23', long_haircut='0.5', short_haircut='0.5')])
        tighter['entry']['shortHaircut'] = '0.5'
        observed = self.compare(tighter)
        self.assertEqual(plain['paths'][0]['netOutcome'], observed['paths'][0]['netOutcome'])
        self.assertGreater(observed['paths'][0]['peakMarginDemand'], plain['paths'][0]['peakMarginDemand'])

    def test_coupon_belongs_to_the_holder_before_settlement(self):
        # Coupons fall on 15 May and 15 November for both bonds.
        for settlement, end, count in (('2026-05-14', '2026-05-15', 1), ('2026-05-15', '2026-11-14', 0),
                                       ('2026-05-15', '2026-11-15', 1), ('2026-11-15', '2026-11-16', 0)):
            with self.subTest(settlement=settlement, end=end):
                flows = self.compare(config([mark(end)], settlement=settlement))['paths'][0]['cashFlows']
                self.assertEqual([f['leg'] for f in flows], ['long', 'short'] * count)

    def test_price_falls_by_the_coupon_on_its_date_only(self):
        supplied = config([mark('2026-11-14'), mark('2026-11-15'), mark('2026-11-16')])
        before, on, after = self.compare(supplied)['paths'][0]['marks']
        self.assertAlmostEqual(before['dirtyLong'] - on['dirtyLong'], 3, delta=0.02)
        self.assertAlmostEqual(after['dirtyLong'], on['dirtyLong'], delta=0.02)
        self.assertLess(abs(on['cumulativePnl'] - before['cumulativePnl']), 0.0003 * 1_000_000)

    def test_last_day_before_maturity_and_maturity_itself(self):
        supplied = config([mark('2030-11-14')], settlement='2030-11-13')
        self.compare(supplied)
        # One flow left: 102 discounted for 1/184 of a period.
        self.assertAlmostEqual(float(price(supplied['short'], date(2030, 11, 14), Decimal('0.045'))), 102 / 1.0225 ** (1 / 184), places=12)
        for changes, marks, code in (({'settlement': '2030-11-15'}, [mark('2030-11-16')], 'SETTLEMENT_AFTER_MATURITY'),
                                     ({'settlement': '2030-11-14'}, [mark('2030-11-15')], 'MARK_DATES'),
                                     ({}, [mark('2026-05-15')], 'MARK_DATES')):
            with self.assertRaisesRegex(NumericalError, code):
                fixed_income_arb(config(marks, **changes))

    def test_later_marks_do_not_change_earlier_rows(self):
        marks = [mark('2026-06-15'), mark('2026-09-15', '0.05'), mark('2026-12-15', '0.03')]
        rows = self.compare(config(marks))['paths'][0]['marks']
        for cut in (1, 2):
            altered = deepcopy(marks)
            for row in altered[cut:]:
                row.update(longYield='0.2', shortYield='0.01', repoRate='0.4', longHaircut='0.9')
            self.assertEqual(self.compare(config(altered))['paths'][0]['marks'][:cut], rows[:cut])

    def test_random_trades(self):
        rng = random.Random(172)
        def rate(low, high):
            return f'{rng.randint(low, high) / 10_000:.4f}'
        coupons = 0
        for _ in range(150):
            settle = date(2026, 1, 1) + timedelta(days=rng.randrange(900))
            days = sorted(rng.sample(range(1, 500), 3))
            marks = [mark((settle + timedelta(days=d)).isoformat(), rate(10, 900), rate(10, 900), rate(0, 900), rate(0, 900)) for d in days]
            supplied = config(marks, settlement=settle.isoformat(), costs={'entryBpsOfPrice': '3', 'exitBpsOfPrice': '7'})
            for leg in ('long', 'short'):
                supplied[leg].update(couponRate=rate(0, 900), frequency=rng.choice([1, 2, 4]), dayCount=rng.choice(['30/360', 'ACT/ACT_ICMA']),
                                     maturity=date(rng.randint(2031, 2040), rng.randint(1, 12), rng.choice([1, 15, 28])).isoformat())
                supplied['entry'][f'{leg}Yield'] = rate(10, 900)
            coupons += len(self.compare(supplied)['paths'][0]['cashFlows'])
        self.assertGreater(coupons, 300)


if __name__ == '__main__':
    unittest.main()
