"""GF-M37: the registered outcome, and a wrong engine that each criterion must catch."""
from fractions import Fraction as F
import unittest

from gfm_measures import gf_m37
import gfm_protocol_versions as versions
from wrong_engine import ANSWERS, WrongEngineCase, changed, fraction, refused_as_other, report_with


def every_option(out):
    return [o for c in out['comparisons'] for o in c['options']]


def every_result(out):
    return [r for o in every_option(out) for r in o['scenarios']]


class GfM37Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M37'

    def test_registered_outcome(self):
        self.passes(119, reference_check_agreement=27, computed_executions=101, limit_excluded_count=255, largest_regret=261,
                    realised_outcome_agreement=None, scenario_calibration=None)

    def test_solution_by_hand(self):
        ties = next(s for s in versions.load_protocol('GF-M37')[0]['population']['perturbationGrid']['structures'] if s['id'] == 'ties')
        solved = lambda reserves: gf_m37.solve({**ties, 'reservesMinor': reserves, 'maxPositionNavPpm': 1_000_000})[1]
        # Money in c or d doubles, and money in a or b comes back unchanged. With 100, full in one equals half in both, and
        # spending later comes first: none in c, full in d.
        self.assertEqual([solved(r)['choices'] for r in ('100', '150', '1000')],
                         [['none', 'none', 'none', 'full'], ['none', 'none', 'half', 'full'], ['none', 'none', 'full', 'full']])
        self.assertEqual([solved(r)['objective'] for r in ('100', '150', '1000')], [100, 150, 200])
        self.assertEqual(solved('1000')['sets'], 81)
        # 7 of 90 shares at 1300 is 101.11 of 2000 after the round. Half of 101 rounds to 50, and adds 50 / 2000.
        c = next(s for s in versions.load_protocol('GF-M37')[0]['population']['perturbationGrid']['structures'] if s['id'] == 'three-companies')
        row = gf_m37.options({**c, 'maxPositionNavPpm': 75_000}, c['companies'][2])[1]
        self.assertEqual(row[:4], (50, F(7 * 1300, 90 * 2000) + F(50, 2000), F(150, 4000), True))
        self.assertEqual(row[4][1][1:], (50 * (F(7777, 2000) - 1), F(7777, 2000)))

    def test_the_shown_return_is_the_one_in_its_interval(self):
        """The study checks the interval. The rate on the screen is a rounded number and may differ by no more than the interval is wide."""
        report_with('GF-M37', lambda _, out: out)
        shown = [r['incrementalIrr'] for (experiment, _), out in ANSWERS.items() if experiment == 'GF-M37' and 'errorCode' not in out for r in every_result(out)]
        shown = [r for r in shown if r['status'] == 'unique']
        self.assertGreater(len(shown), 1000)
        for r in shown:
            self.assertLess(abs(F(r['annualRate']) - F(r['lowerAnnualRate'])), F(1, 10**12))

    def test_ownership_that_forgets_the_new_shares(self):
        def edit(_, out):
            for c in out['comparisons']:
                for o in c['options']:
                    o['ownership'] = c['options'][0]['ownership']
        self.fails(changed(edit), 'option-mismatch-count', 'reference-check-agreement')

    def test_a_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if data['fundNavMinor'] == '0' else out, 'option-mismatch-count')

    def test_a_gain_that_forgets_the_cost(self):
        def edit(_, out):
            for o in every_option(out):
                for r in o['scenarios']:
                    r['incrementalNetExactMinor'] = fraction(gf_m37.exact(r['incrementalNetExactMinor']) + int(o['spendMinor']))
        found = self.fails(changed(edit), 'scenario-gain-mismatch-count')
        self.assertEqual(found['option-mismatch-count'], 0)

    def test_a_return_over_another_time(self):
        def edit(_, out):
            for r in every_result(out):
                if r['incrementalIrr']['status'] == 'unique':
                    for key in ('lowerAnnualRate', 'upperAnnualRate'):
                        r['incrementalIrr'][key] = str(float(r['incrementalIrr'][key]) + 1e-6)
        self.fails(changed(edit), 'return-mismatch-count')

    def test_a_return_that_is_missing_or_invented(self):
        for before, after in (('unique', 'undefined'), ('undefined', 'unique')):
            def edit(_, out):
                for r in every_result(out):
                    if r['incrementalIrr']['status'] == before:
                        r['incrementalIrr'] |= {'status': after, 'annualRate': 0.1}
            with self.subTest(before):
                self.fails(changed(edit), 'return-mismatch-count')

    def test_a_tie_that_goes_to_the_earlier_company(self):
        def edit(_, out):
            choices = {c['companyId']: c for c in out['selectedChoices']}
            if len(choices) == 4 and (choices['c']['choice'], choices['d']['choice']) == ('none', 'full'):
                choices['c']['choice'], choices['d']['choice'] = 'full', 'none'
        found = self.fails(changed(edit), 'selection-mismatch-count')
        self.assertEqual((found['reserve-residual-max'], found['constraint-violation-count']), (0, 0))

    def test_regret_against_the_wrong_best(self):
        def edit(_, out):
            for r in out['scenarioRegretExactMinor']:
                r['numerator'] = '0'
        self.fails(changed(edit), 'regret-mismatch-count', 'reference-check-agreement')

    def test_reserves_that_do_not_add_up(self):
        self.fails(changed(lambda _, out: out.update(remainingReserveMinor=str(int(out['remainingReserveMinor']) + 1))), 'reserve-residual-max')

    def test_more_spent_than_there_is(self):
        def edit(_, out):
            for c in out['selectedChoices']:
                c['choice'] = 'full'
        self.fails(changed(edit), 'constraint-violation-count')

    def test_a_result_that_depends_on_the_order(self):
        def edit(data, out):
            if data['scenarios'][0]['id'] == 'high':
                out['selectedChoices'][0]['choice'] = 'none'
        self.fails(changed(edit), 'scenario-order-dependence-count')

    def test_a_result_that_depends_on_the_money_unit(self):
        def edit(data, out):
            if int(data['fundNavMinor']) > 1_000_000:
                out['objectiveExactMinor'] = fraction(gf_m37.exact(out['objectiveExactMinor']) + 1)
        self.fails(changed(edit), 'money-homogeneity-mismatch-count')

    def test_a_missing_term_that_is_accepted(self):
        found = self.fails(refused_as_other('FUND_NAV_CASH_MARK_RECONCILIATION'), 'controlled-refusal-mismatch-count')
        self.assertEqual(found['controlled-refusal-mismatch-count'], 1)


if __name__ == '__main__':
    unittest.main()
