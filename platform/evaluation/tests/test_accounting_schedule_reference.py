"""#1564: hand-worked schedules, deliberate failures, and GF-M23 output checked against rebuilt balance sheets."""
from copy import deepcopy
from datetime import date
from fractions import Fraction as F
import json
from pathlib import Path
import random
import unittest

from accounting_schedule_reference import (ReferenceRefusal, closing_debt, failures, indexed_principal, iterate_closing_debt,
                                           lbo_statements, project, reference_index, sources_less_uses)
from gefi_quant.cash import NumericalError
from gefi_quant.lbo import lbo

STUDY = Path(__file__).resolve().parents[2] / 'services/quant-engine/tests/reference_studies/lbo-2026-12-04-inputs.json'
OPENING = {'cash': 100, 'workingCapital': 50, 'fixedAssets': 450, 'debt': 200, 'equity': 400}
YEAR = {'ebitda': 50, 'depreciation': 10, 'capex': 220, 'workingCapitalIncrease': 0, 'dividends': 0}


class Base(unittest.TestCase):
    def refused(self, code, call, *args, **kwargs):
        with self.assertRaisesRegex(ReferenceRefusal, f'^{code}$'):
            call(*args, **kwargs)


class Schedule(Base):
    def test_debt_and_interest_that_depend_on_each_other(self):
        # Debt rises from 200 to 400, so interest is 10% of 300 = 30. Cash: 100 + 50 - 220 - 30 + 200 = 100, the minimum.
        year, = project(OPENING, [YEAR], '0.1', 0, 100)
        self.assertEqual((year['closing']['debt'], year['interest'], year['closing']['cash']), (400, 30, 100))
        # Assets 100 + 50 + 660 = 810. Claims 400 + 400 + (50 - 10 - 30) = 810.
        self.assertEqual((year['closing']['fixedAssets'], year['closing']['equity']), (660, 410))
        self.assertEqual(failures([year], '0.1', 100), [])

    def test_tax_lowers_the_cost_of_interest(self):
        # Tax 50%, so half the after-tax rate is 0.025. With debt 400: interest 30, tax (80 - 30) / 2 = 25.
        # Cash 100 + 90 - 25 - 30 - capex + 200 = 100 gives capex 235.
        year, = project(OPENING, [{**YEAR, 'ebitda': 90, 'capex': 235}], '0.1', '0.5', 100)
        self.assertEqual((year['closing']['debt'], year['interest'], year['tax'], year['profit']), (400, 30, 25, 25))
        self.assertEqual(failures([year], '0.1', 100), [])

    def test_debt_stops_at_zero_and_cash_rises(self):
        # Repaying all 200 costs interest of 10 on the average of 200 and 0. Cash: 100 + 400 - 10 - 200 = 290.
        year, = project(OPENING, [{**YEAR, 'ebitda': 400, 'capex': 0}], '0.1', 0, 100)
        self.assertEqual((year['closing']['debt'], year['closing']['cash']), (0, 290))
        self.assertEqual(failures([year], '0.1', 100), [])
        self.assertEqual(failures([year], '0.1', 291), [(0, 'minimum_cash')])
        self.assertEqual(iterate_closing_debt(F(200), F(500), F(100), F(1, 10), F(0), 5)[0], 0)

    def test_iteration_reaches_the_direct_answer_or_refuses(self):
        # Before debt, cash is 100 + 50 - 220 = -70.
        closing, steps = iterate_closing_debt(F(200), F(-70), F(100), F(1, 10), F(1, 10**9), 50)
        self.assertLess(abs(closing - 400), F(1, 10**9)); self.assertLess(steps, 12)
        self.assertEqual(closing_debt(F(200), F(-70), F(100), F(1, 10)), 400)
        self.refused('circularity_limit_reached', iterate_closing_debt, F(200), F(-70), F(100), F(1, 10), F(1, 10**9), 3)
        # At an after-tax rate of 200% each borrowed unit costs a unit of cash: no closing balance exists.
        self.refused('circularity_limit_reached', iterate_closing_debt, F(200), F(-70), F(100), F(2), F(1, 10**9), 50)
        self.refused('circularity_not_contracting', closing_debt, F(200), F(-70), F(100), F(2))
        self.refused('circularity_not_contracting', project, OPENING, [YEAR], 2, 0, 100)

    def test_random_schedules_hold_every_identity(self):
        rng = random.Random(1564)
        for _ in range(200):
            o = {'cash': rng.randint(0, 200), 'workingCapital': rng.randint(-50, 100), 'fixedAssets': rng.randint(100, 900), 'debt': rng.randint(0, 100)}
            o['equity'] = o['cash'] + o['workingCapital'] + o['fixedAssets'] - o['debt']
            years = [{'ebitda': rng.randint(150, 300), 'depreciation': rng.randint(0, 40), 'capex': rng.randint(0, 250),
                      'workingCapitalIncrease': rng.randint(-20, 40), 'dividends': rng.randint(0, 30)} for _ in range(5)]
            minimum = rng.randint(0, 100)
            self.assertEqual(failures(project(o, years, F(rng.randint(0, 9), 100), F(rng.randint(0, 40), 100), minimum), None, minimum), [])

    def test_each_identity_fails_on_its_own_error(self):
        good = project(OPENING, [YEAR, {**YEAR, 'ebitda': 90, 'capex': 20}], '0.1', 0, 100)
        def broken(change):
            bad = deepcopy(good); change(bad)
            return {name for _, name in failures(bad, '0.1', 100)}
        def add(period, part, key, value):
            return lambda s: s[period][part].update({key: s[period][part][key] + value})
        self.assertEqual(broken(add(1, 'closing', 'workingCapital', 1)), {'balance_sheet'})
        self.assertEqual(broken(add(1, 'flows', 'investing', 1)), {'cash_roll_forward'})
        self.assertEqual(broken(lambda s: s[1].update(profit=s[1]['profit'] + 1)), {'equity_roll_forward'})
        self.assertEqual(broken(lambda s: s[1].update(opening={**s[1]['opening'], 'workingCapital': 0})), {'opening_equals_prior_closing'})
        # Interest on the opening balance only: 20 instead of 30.
        self.assertEqual(broken(lambda s: s[0].update(interest=F(20))), {'average_balance_interest'})
        self.assertIn('minimum_cash', broken(add(1, 'closing', 'cash', -1)))
        self.assertIn('minimum_cash', broken(add(1, 'closing', 'cash', 1)))  # idle cash while debt is outstanding

    def test_refusals(self):
        self.refused('opening_balance_sheet', project, {**OPENING, 'equity': 399}, [YEAR], '0.1', 0, 100)
        self.refused('tax_loss_needs_terms', project, OPENING, [{**YEAR, 'ebitda': 10}], '0.1', 0, 100)
        self.refused('terms_domain', project, OPENING, [YEAR], '0.1', 1, 100)
        self.refused('inexact_input:rate', project, OPENING, [YEAR], 0.1, 0, 100)


class Producer(Base):
    def setUp(self):
        self.cases = []
        for case in json.loads(STUDY.read_text())['cases']:
            try:
                result = lbo(deepcopy(case['input']))
            except NumericalError:
                continue  # refused inputs have no statements
            self.cases.append((case['id'], case['input'], result))

    def test_every_retained_lbo_case_balances(self):
        funded = [(i, c, r) for i, c, r in self.cases if sources_less_uses(c) == 0]
        self.assertGreaterEqual(len(funded), 3)
        for name, config, result in funded:
            with self.subTest(case=name):
                self.assertEqual(failures(lbo_statements(config, result)), [])
        for name, config, result in self.cases:
            self.assertEqual(int(result['entryFundingResidualMinor']), sources_less_uses(config), name)
            if sources_less_uses(config):
                self.assertEqual(result['computationStatus'], 'blocked_entry_funding')

    def test_two_loans_over_four_periods_balance(self):
        rng, seen = random.Random(23), {'draw': 0, 'sweep': 0, 'unpaid': 0, 'periods': 0}
        template = next(c for i, c, _ in self.cases if i == 'sweep-and-exit')
        days = ['2026-01-01', '2026-04-01', '2026-07-01', '2026-10-01', '2027-01-01']
        for _ in range(150):
            c = deepcopy(template); d, loan = c['debt'], c['debt']['facilities'][0]
            d['facilities'] = [{**deepcopy(loan), 'id': f'loan{i}', 'priority': i, 'drawPolicy': 'up_to_commitment', 'prepayAllowed': True,
                                'openingPrincipalMinor': str(rng.randint(0, 50_000)), 'commitmentMinor': '60000', 'maturityDate': '2030-01-01',
                                'undrawnFeePpm': 5000, 'spreadPpm': rng.randint(0, 150_000)} for i in range(2)]
            d.update(openingCashMinor=str(rng.randint(0, 5_000)), reserveCashMinor='1000', sweepPpm=500_000, periods=[
                {'startDate': a, 'endExclusive': b, 'operatingCashFlowMinor': str(rng.randint(-4_000, 12_000)),
                 'actions': [{'facilityId': f'loan{i}', 'drawMinor': str(rng.choice((0, 0, 3_000))), 'scheduledPrincipalMinor': str(rng.randint(0, 2_000)),
                              'fixedFeeMinor': str(rng.randint(0, 50))} for i in range(2)]} for a, b in zip(days, days[1:])])
            c.update(exitPeriodCount=4, entryEnterpriseValueMinor='200000', entryFeesMinor='3000', equityInvestmentMinor='0')
            c['equityInvestmentMinor'] = str(-sources_less_uses(c))
            result = lbo(c)
            self.assertEqual(failures(lbo_statements(c, result)), [])
            for p in result['debtSchedule']['periods']:
                seen['periods'] += 1
                for key, name in (('draw', 'drawMinor'), ('sweep', 'sweepPrincipalPaidMinor'), ('unpaid', 'unpaidInterestMinor')):
                    seen[key] += any(int(f[name]) for f in p['facilities'])
        self.assertTrue(all(count >= 10 for count in seen.values()), seen)  # the interesting paths did occur

    def test_a_wrong_record_in_the_output_is_found(self):
        _, config, result = next(x for x in self.cases if sources_less_uses(x[1]) == 0)
        for key in ('accruedInterestMinor', 'interestPaidMinor', 'mandatoryPrincipalPaidMinor', 'closingPrincipalMinor', 'unpaidInterestMinor', 'drawMinor'):
            bad = deepcopy(result); row = bad['debtSchedule']['periods'][0]['facilities'][0]
            row[key] = str(int(row[key]) + 1)
            with self.subTest(key=key):
                self.assertTrue(failures(lbo_statements(config, bad)))
        bad = deepcopy(result); bad['debtSchedule']['periods'][0]['closingCashMinor'] = str(int(result['debtSchedule']['periods'][0]['closingCashMinor']) - 1)
        self.assertIn((0, 'cash_roll_forward'), failures(lbo_statements(config, bad)))


class InflationLag(Base):
    PRICES = {(2026, 1): (300, date(2026, 2, 12)), (2026, 2): (306, date(2026, 3, 12)), (2026, 3): (312, date(2026, 4, 14)), (2025, 12): (290, date(2026, 1, 13))}

    def test_the_index_is_three_months_behind_and_moves_daily(self):
        known = date(2026, 4, 1)
        self.assertEqual(reference_index(self.PRICES, date(2026, 4, 1), known), 300)   # January
        self.assertEqual(reference_index(self.PRICES, date(2026, 4, 16), known), 303)  # half of April's 30 days towards February
        self.assertEqual(reference_index(self.PRICES, date(2026, 4, 30), known), 300 + F(29, 30) * 6)
        self.assertEqual(reference_index(self.PRICES, date(2026, 3, 1), known), 290)   # December of the year before
        # 1,000 at 303 / 300.
        self.assertEqual(indexed_principal(1000, self.PRICES, date(2026, 4, 1), date(2026, 4, 16), known), 1010)

    def test_a_level_that_was_not_published_is_not_used(self):
        self.refused('index_not_published', reference_index, self.PRICES, date(2026, 4, 16), date(2026, 3, 11))
        self.assertEqual(reference_index(self.PRICES, date(2026, 4, 16), date(2026, 3, 12)), 303)
        self.assertEqual(reference_index(self.PRICES, date(2026, 5, 1), date(2026, 4, 1)), 306)   # the first day needs February only
        self.refused('index_not_published', reference_index, self.PRICES, date(2026, 5, 2), date(2026, 4, 1))
        # Without the lag, the April value would need March, which came out on 14 April.
        self.refused('index_lag', reference_index, self.PRICES, date(2026, 4, 1), date(2026, 4, 1), 1)
        self.refused('index_not_published', reference_index, self.PRICES, date(2026, 4, 2), date(2026, 4, 1), 2)

    def test_refusals(self):
        self.refused('index_missing', reference_index, self.PRICES, date(2026, 8, 1), date(2026, 8, 1))
        self.refused('index_domain', reference_index, {(2026, 1): (0, date(2026, 2, 1))}, date(2026, 4, 1), date(2026, 4, 1))
        self.refused('settlement_before_issue', indexed_principal, 1000, self.PRICES, date(2026, 4, 2), date(2026, 4, 1), date(2026, 4, 2))


if __name__ == '__main__':
    unittest.main()
