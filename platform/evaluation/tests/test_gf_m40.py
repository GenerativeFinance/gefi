"""GF-M40: the registered outcome, and a wrong engine that each criterion must catch."""
from decimal import Decimal as D
from fractions import Fraction as F
import unittest

from gfm_measures import dated_rates, gf_m40
import gfm_protocol_versions as versions
from wrong_engine import WrongEngineCase, changed, fraction, refused_as_other

SERIES = gf_m40.SERIES


def due(name, series):
    grid = versions.load_protocol('GF-M40')[0]['population']['perturbationGrid']
    return gf_m40.recompute({'maxMarkAgeDays': 14, **next(s for s in grid['structures'] if s['id'] == name)}, series)


class GfM40Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M40'

    def test_registered_outcome(self):
        self.passes(100, reference_check_agreement=62, computed_executions=87, unique_return_count=78, unavailable_return_count=22, return_outside_bounds_count=12,
                    audited_report_agreement=None, benchmark_comparison=None)

    def test_records_by_hand(self):
        even, loss = due('loss-and-even', 'gross'), due('loss-and-even', 'net')
        self.assertEqual((even['multiples'], loss['multiples']), ([F(2, 5), F(3, 5), 1, 1], [F(11, 1000), F(7, 1000), F(9, 500), F(9, 500)]))
        self.assertEqual((even['mark']['status'], loss['mark']), ('fresh', {'markDate': '2026-12-01', 'ageDays': 30, 'status': 'stale'}))
        self.assertEqual(dated_rates.worth_at(dated_rates.flows(even['dated']), '0'), 0)
        states = {(i, s): dated_rates.due_state(dated_rates.flows(due(i, s)['dated']))[0] for i in ('no-records', 'one-day', 'outside-the-bounds', 'steep-inside-the-bounds') for s in SERIES}
        self.assertEqual(states, {('no-records', 'gross'): 'undefined', ('no-records', 'net'): 'undefined', ('one-day', 'gross'): 'undefined', ('one-day', 'net'): 'undefined',
                                  ('outside-the-bounds', 'gross'): 'inconclusive', ('outside-the-bounds', 'net'): 'inconclusive',
                                  ('steep-inside-the-bounds', 'gross'): 'unique', ('steep-inside-the-bounds', 'net'): 'unique'})
        # 1000 grows to 12000 in thirty days: the yearly growth is 12 to the power 365 / 30.
        rows = dated_rates.flows(due('steep-inside-the-bounds', 'gross')['dated'])
        self.assertLess(abs(dated_rates.worth(rows, (D(12).ln() * 365 / 30).exp())), D('1e-20'))

    def test_the_checker_adds_up_the_growth_with_all_digits(self):
        """The first run of this study rounded 1 + r to 28 digits and so refused true residuals of large amounts."""
        rows = [(0, -4 * 10**18), (365, 5 * 10**18)]
        rate = '0.25' + '0' * 40 + '1'
        self.assertLess(dated_rates.worth_at(rows, rate), 0)
        self.assertGreater(dated_rates.worth_at(rows, rate), D('-1e-22'))

    def edit_each(self, edit):
        def both(data, out):
            for name in SERIES:
                edit(data[name], out[name])
        return changed(both)

    def test_paid_in_that_forgets_a_call(self):
        self.fails(self.edit_each(lambda _, s: s.update(paidInMinor='0')), 'money-mismatch-count', 'reference-check-agreement')

    def test_a_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if not data['gross']['flows'] else out, 'money-mismatch-count')

    def test_a_multiple_without_money_paid_in(self):
        def edit(_, s):
            if s['dpi']['status'] == 'undefined':
                s['dpi'] = {'status': 'finite', **fraction(0)}
        self.fails(self.edit_each(edit), 'multiple-mismatch-count')

    def test_a_return_for_several_changes_of_sign(self):
        def edit(_, s):
            if s['irr']['status'] == 'unavailable':
                s['irr'].update(status='unique', annualRate='0.1', lowerAnnualRate='0.1', upperAnnualRate='0.1')
        self.fails(self.edit_each(edit), 'return-state-mismatch-count')

    def test_returns_that_are_slightly_off(self):
        def shift(*keys):
            def edit(_, s):
                if s['irr']['status'] == 'unique':
                    s['irr'].update({key: str(D(s['irr'][key]) + D('1e-6')) for key in keys})
            return edit
        ends = ('lowerAnnualRate', 'upperAnnualRate')
        for name, keys in (('interval and rate', (*ends, 'annualRate')), ('rate', ('annualRate',)), ('residual', ('npvResidualMinor',)), ('width', ('upperAnnualRate',))):
            with self.subTest(name):
                found = self.fails(self.edit_each(shift(*keys)), 'return-mismatch-count')
                self.assertEqual(found['return-state-mismatch-count'], 0)

    def test_the_worse_end_of_the_interval(self):
        """1.0.0 could export a rate that misses the stated residual. The study must see that."""
        def edit(_, s):
            r = s['irr']
            if r['status'] == 'unique':
                r['annualRate'] = r['upperAnnualRate'] if r['annualRate'] == r['lowerAnnualRate'] else r['lowerAnnualRate']
        self.fails(self.edit_each(edit), 'return-mismatch-count')

    def test_an_old_mark_that_is_called_fresh(self):
        self.fails(self.edit_each(lambda _, s: s['markFreshness'].update(status='fresh')), 'mark-and-date-mismatch-count')

    def test_dates_that_are_said_to_agree(self):
        self.fails(changed(lambda _, out: out['periodAlignment'].update(status='same_dates')), 'mark-and-date-mismatch-count')

    def test_parts_that_do_not_give_the_whole(self):
        def edit(_, s):
            if s['tvpiIdentityResidual']:
                s['tvpiIdentityResidual'] = fraction(F(1, 1000))
        self.fails(self.edit_each(edit), 'identity-residual-max')

    def test_a_result_that_depends_on_the_order(self):
        def edit(data, out):
            if len(data['gross']['flows']) == 9 and data['gross']['flows'][0]['id'] == 'i':
                out['gross']['distributedMinor'] = '0'
        self.fails(changed(edit), 'flow-order-dependence-count')

    def test_net_that_is_read_from_gross(self):
        def edit(_, out):
            out['net'] = {**out['gross'], 'basis': out['net']['basis']}
        self.fails(changed(edit), 'series-independence-mismatch-count', 'money-mismatch-count')

    def test_a_result_that_depends_on_the_money_unit(self):
        def edit(data, out):
            if data['gross']['residualValueMinor'] == '600000':
                out['gross']['dpi'] = {'status': 'finite', **fraction(1)}
        self.fails(changed(edit), 'money-homogeneity-mismatch-count')

    def test_a_currency_that_is_ignored(self):
        found = self.fails(refused_as_other('FX_REQUIRED'), 'controlled-refusal-mismatch-count')
        self.assertEqual(found['controlled-refusal-mismatch-count'], 1)


if __name__ == '__main__':
    unittest.main()
