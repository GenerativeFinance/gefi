"""GF-M33: the registered outcome, and a wrong engine that each criterion must catch."""
from datetime import date
from fractions import Fraction as F
from functools import lru_cache
import unittest
from unittest.mock import patch

from gfm_measures import dated_rates, gf_m33
import gfm_protocol_versions as versions
from wrong_engine import WrongEngineCase, changed, fraction, refused_as_other


def setUpModule():
    # Every fault asks for the roots of the same amounts again, and they depend on nothing else.
    kept = patch.object(dated_rates, 'tarski', lru_cache(maxsize=None)(dated_rates.tarski))
    kept.start()
    unittest.addModuleCleanup(kept.stop)


def fund(name):
    grid = versions.load_protocol('GF-M33')[0]['population']['perturbationGrid']
    s = next(s for s in grid['structures'] if s['id'] == name)
    return gf_m33.Books({'currency': 'USD', 'maxMarkAgeDays': 30, **s})


def rates(out):
    return [p['metrics']['irr'] for p in out['positions']] + [out['fundMetrics']['irr']]


class GfM33Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M33'

    def test_registered_outcome(self):
        self.passes(149, reference_check_agreement=41, computed_executions=124, unfunded_count=18, several_returns_count=54, unavailable_return_count=18,
                    audited_report_agreement=None, mark_quality=None)

    def test_records_by_hand(self):
        books = fund('three-currencies')
        usd, eur, jpy, gone, untouched = books.positions
        # 5 x 3/2 = 7.5 and 7 x 1/2 = 3.5: half to even gives 8 and 4.
        self.assertEqual((eur['fields']['trace'][0]['baseAmountMinor'], jpy['fields']['trace'][0]['baseAmountMinor']), ('8', '4'))
        self.assertEqual((usd['fields']['units'], usd['paid'], usd['received'], usd['ownership']), ('7500', 370001, 210777, F(1, 12)))
        # 30 days is not above a limit of 30. The written-off holding has no units, so it is not stale.
        self.assertEqual([p['fields']['stale'] for p in books.positions], [False, True, False, False, False])
        self.assertEqual((gone['received'], untouched['ownership'], books.fund['fields']['fxQuoteIdsUsed']), (0, None, ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7']))
        self.assertEqual([p['cashMinor'] for p in fund('money-comes-late').fund['fields']['cashPoints']], ['100', '-3900', '1100'])

    def test_returns_by_hand(self):
        rows = [dated_rates.flows({date.fromisoformat(d): v for d, v in p['dated'].items()}) for p in fund('returns-on-a-grid').positions]
        self.assertEqual([dated_rates.due_state(r) for r in rows], [('multiple', 2), ('multiple', 3), ('unique', 1), ('none', 0)])
        amounts = dated_rates.grid(rows[1])[1]
        self.assertEqual(amounts, (-1000, 3600, -4310, 1716))
        between = lambda low, high: dated_rates.count_between(amounts, 1 / (1 + F(high, 100)), 1 / (1 + F(low, 100)))
        self.assertEqual([between(9, 11), between(10, 20), between(11, 19), between(10, 10), between(0, 31), between(20, 40)], [1, 2, 0, 1, 3, 2])
        steps = [dated_rates.grid(dated_rates.flows({date.fromisoformat(d): v for d, v in p['dated'].items()})) for p in fund('twelve-and-thirteen-steps').positions]
        self.assertEqual((steps[0][0], len(steps[0][1]) - 1, steps[1]), (28, 12, None))

    def test_a_dividend_that_changes_the_units(self):
        def edit(_, out):
            for p in out['positions']:
                p['units'] = str(int(p['units']) + 1)
        self.fails(changed(edit), 'position-mismatch-count', 'reference-check-agreement')

    def test_a_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if not data['positions'] else out, 'position-mismatch-count')

    def test_a_cash_curve_that_hides_the_deficit(self):
        found = self.fails(changed(lambda _, out: out.update(fundingStatus='funded')), 'fund-mismatch-count')
        self.assertEqual(found['fund-mismatch-count'], 18)

    def test_a_multiple_of_money_that_came_back_only(self):
        self.fails(changed(lambda _, out: out['fundMetrics'].update(tvpi=out['fundMetrics']['dpi'])), 'multiple-mismatch-count')

    def test_a_return_that_is_shown_where_several_exist(self):
        def edit(_, out):
            for r in rates(out):
                if r['status'] == 'multiple':
                    r.update(status='unique', annualRate=r['roots'][0]['annualRate'])
        self.fails(changed(edit), 'return-state-mismatch-count')

    def test_a_second_return_that_is_lost(self):
        def edit(_, out):
            for r in rates(out):
                if r['status'] == 'multiple':
                    r['roots'].pop()
        self.fails(changed(edit), 'return-state-mismatch-count')

    def test_returns_that_are_slightly_off(self):
        def one(_, out):
            for r in rates(out):
                if 'lowerAnnualRate' in r:
                    r.update({key: str(float(r[key]) + 1e-6) for key in ('lowerAnnualRate', 'upperAnnualRate')})
        def grid(_, out):
            for r in rates(out):
                for root in r.get('roots', []):
                    root['gridRateLowerExact'] = root['gridRateUpperExact'] = fraction(dated_rates.exact(root['gridRateUpperExact']) + F(1, 10**9))
        def shown(_, out):
            for r in rates(out):
                for root in r.get('roots', []):
                    root['annualRate'] = root['annualRate'] and root['annualRate'] + 1e-6
        for name, edit in (('one', one), ('grid', grid), ('shown', shown)):
            with self.subTest(name):
                found = self.fails(changed(edit), 'return-mismatch-count')
                self.assertEqual(found['position-mismatch-count'], 0)

    def test_cash_that_does_not_reconcile(self):
        self.fails(changed(lambda _, out: out.update(cashResidualMinor='1')), 'identity-residual-max')

    def test_a_result_that_depends_on_the_order(self):
        def edit(data, out):
            if data['positions'] and data['positions'][0]['id'] == 'untouched':
                out['fundCashMinor'] = '0'
        self.fails(changed(edit), 'position-order-dependence-count')

    def test_money_that_depends_on_the_units(self):
        def edit(data, out):
            if any(int(p['mark']['companyFullyDilutedUnits']) >= 1_000_000_000 for p in data['positions']):
                out['holdingNavMinor'] = '0'
        self.fails(changed(edit), 'unit-homogeneity-mismatch-count')

    def test_a_result_that_depends_on_the_money_unit(self):
        def edit(data, out):
            if data['openingCashMinor'] == '500000':
                out['fundMetrics']['dpi'] = {'status': 'finite', **fraction(1)}
        self.fails(changed(edit), 'money-homogeneity-mismatch-count')

    def test_a_sale_of_too_many_units_that_is_accepted(self):
        found = self.fails(refused_as_other('POSITIVE_UNITS_REQUIRED'), 'controlled-refusal-mismatch-count')
        self.assertEqual(found['controlled-refusal-mismatch-count'], 1)


if __name__ == '__main__':
    unittest.main()
