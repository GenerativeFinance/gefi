"""GF-M41: the registered outcome, and a wrong engine that each criterion must catch."""
from fractions import Fraction as F
import unittest

from gfm_measures import gf_m41
import gfm_protocol_versions as versions
from wrong_engine import WrongEngineCase, changed, fraction, refused_as_other


class GfM41Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M41'

    def test_registered_outcome(self):
        self.passes(143, reference_check_agreement=31, computed_executions=125, several_returns_count=4, no_return_count=3, selected_share=float(F(5, 13)),
                    realised_project_agreement=None, discount_rate_support=None)

    def test_solution_by_hand(self):
        grid = versions.load_protocol('GF-M41')[0]['population']['perturbationGrid']
        first, chain, never = grid['selections'][:3]

        def best(s, budget):
            values = {p['id']: gf_m41.present_value([int(a) for a in p['amountsMinor']], s['ratePpm']) for p in s['projects']}
            return gf_m41.best_set({**s, 'capitalBudgetMinor': budget}, values)
        # At no interest: a 5, b 30, c 35, d 40, e 0, f 11, g 11. With 20 the tie goes to f. e is worth nothing:
        # with it the list of names comes first in the alphabet, a c d e f before a c d f, so the rule takes it when there is money left.
        self.assertEqual([best(first, b)[:3] for b in ('9', '20', '70', '10000')],
                         [([], 0, 0), (['f'], 11, 20), (['c', 'f'], 46, 70), (['a', 'c', 'd', 'e', 'f', 'g'], 102, 170)])
        # a -50, b -10 and c 200 at 10 percent: only all three together gain.
        self.assertEqual([best(chain, b)[:2] for b in ('29', '30')], [([], 0), (['a', 'b', 'c'], 140)])
        self.assertEqual(best(never, '3'), (['b'], 11, 1, 3))
        self.assertEqual(gf_m41.present_value([-100, 0, 121], 100_000), 0)
        self.assertEqual(gf_m41.index_of([-100, 0, 242], 100_000), 2)
        self.assertEqual([gf_m41.payback_of(a) for a in ([1, 2], [-3, 1], [-3, 3, -1, 5], [2, -5, 3])], [('undefined', None), ('not_reached', None), ('observed', 1), ('observed', 2)])
        self.assertEqual([gf_m41.half_even(F(n, 2)) for n in (1, 3, -1, -3)], [0, 2, 0, -2])
        # Every chosen return makes its cash flows worth nothing.
        for case in grid['returns']['rows']:
            for r in case['returns']:
                self.assertEqual(sum(int(a) / (1 + gf_m41.exact(r)) ** n for n, a in enumerate(case['amountsMinor'])), 0, case['id'])

    def test_a_value_discounted_one_period_too_much(self):
        def edit(data, out):
            for p in out['projects']:
                p['npvExactMinor'] = fraction(gf_m41.exact(p['npvExactMinor']) / F(1_000_000 + data['discountRatePpmPerPeriod'], 1_000_000))
        self.fails(changed(edit), 'present-value-mismatch-count', 'reference-check-agreement')

    def test_a_shown_value_that_is_one_unit_off(self):
        self.fails(changed(lambda _, out: [p.update(npvMinor=str(int(p['npvMinor']) + 1)) for p in out['projects']]), 'present-value-mismatch-count')

    def test_a_payback_that_is_one_period_late(self):
        def edit(_, out):
            for p in out['projects']:
                if p['payback']['periodIndex'] is not None:
                    p['payback']['periodIndex'] += 1
        self.fails(changed(edit), 'index-mismatch-count', 'reference-check-agreement')

    def test_a_return_that_is_missed(self):
        def edit(_, out):
            for p in out['projects']:
                if len(p['irr']['roots']) > 2:
                    p['irr']['roots'].pop()
        found = self.fails(changed(edit), 'return-mismatch-count')
        self.assertEqual(found['return-mismatch-count'], 2)

    def test_a_choice_that_ignores_the_tie_rule(self):
        def edit(_, out):
            if 'f' in out['selectedProjectIds'] and 'g' not in out['selectedProjectIds']:
                out['selectedProjectIds'] = sorted({*out['selectedProjectIds'], 'g'} - {'f'})
        found = self.fails(changed(edit), 'selection-mismatch-count')
        self.assertEqual((found['constraint-violation-count'], found['capital-residual-max']), (0, 0))

    def test_capital_that_does_not_add_up(self):
        self.fails(changed(lambda _, out: out.update(unusedCapitalMinor=str(int(out['unusedCapitalMinor']) + 1))), 'capital-residual-max')
        self.fails(changed(lambda _, out: out.update(capitalResidualMinor='1')), 'capital-residual-max')

    def test_a_project_without_what_it_needs(self):
        def edit(_, out):
            if 'd' in out['selectedProjectIds'] and 'a' in out['selectedProjectIds']:
                out['selectedProjectIds'].remove('a')
        self.fails(changed(edit), 'constraint-violation-count')

    def test_a_result_that_depends_on_the_order(self):
        def edit(data, out):
            if data['projects'][0]['id'] == 'g':
                out['selectedProjectIds'] = []
        self.fails(changed(edit), 'order-dependence-count')

    def test_a_result_that_depends_on_the_money_unit(self):
        def edit(data, out):
            if int(data['capitalBudgetMinor']) >= 20_000:
                out['selectedNpvExactMinor'] = fraction(gf_m41.exact(out['selectedNpvExactMinor']) + 1)
        self.fails(changed(edit), 'money-homogeneity-mismatch-count')

    def test_a_missing_term_that_is_accepted(self):
        found = self.fails(refused_as_other('EXCLUSION_GROUP'), 'controlled-refusal-mismatch-count')
        self.assertEqual(found['controlled-refusal-mismatch-count'], 1)


if __name__ == '__main__':
    unittest.main()
