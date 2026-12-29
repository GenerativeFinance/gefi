"""GF-M36: the registered outcome, and a wrong engine that each criterion must catch."""
import copy
import unittest
from fractions import Fraction as F
from unittest.mock import patch

import gfm_experiments as gfm
import gfm_protocol_versions as versions
from gfm_measures import gf_m36


def report_with(corrupt):
    """Run GF-M36 with every answer passed through `corrupt(input, output)`."""
    real = gfm.Runner.__init__

    def broken(self, spec):
        real(self, spec)
        model = self.function

        def wrapped(data):
            try:
                out = model(data)
            except gfm.NumericalError as error:
                out = {'errorCode': error.code, 'field': error.field}
            return corrupt(data, copy.deepcopy(out))
        self.function = wrapped
    with patch.object(gfm.Runner, '__init__', broken):
        return versions.run_experiment('GF-M36')


def changed(edit):
    def corrupt(data, out):
        if 'errorCode' not in out:
            edit(data, out)
        return out
    return corrupt


def plus_one(value):
    return {'numerator': str(int(value['numerator']) + int(value['denominator'])), 'denominator': value['denominator']}


class GfM36Tests(unittest.TestCase):
    def fails(self, corrupt, *criteria):
        report = report_with(corrupt)
        self.assertEqual(report['status'], 'failed')
        for name in criteria:
            self.assertEqual(report['criterionOutcomes'][name], 'failed', name)
        return report

    def test_registered_outcome(self):
        report = versions.run_experiment('GF-M36')
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        self.assertEqual(report['population']['modelExecutions'], 368)
        metrics = {m['id']: m for m in report['metrics']}
        self.assertEqual((metrics['reference-check-agreement']['value'], metrics['computed-executions']['value'], metrics['tie-count']['value']), (21, 346, 9))
        for name in ('signed-instrument-agreement', 'clause-reading-accuracy'):
            self.assertIsNone(metrics[name]['value'])
            self.assertEqual(report['unavailableMetrics'][name]['source'], 'protocol')

    def test_solution_by_hand(self):
        # Two post-money SAFEs, 100 at cap 1000 and 250 at cap 2500: T = (1000 + T) x (1/10 + 1/10), so T = 250.
        protocol = versions.load_protocol('GF-M36')[0]
        grid, spec = protocol['population']['perturbationGrid'], gfm.load_study(protocol)
        base = gfm.cases_of(spec, {'cap_binds'})['cap_binds']
        found = gf_m36.solve(gf_m36.with_instruments(base, grid['simultaneous']['sets'][0]['instruments'], {'numerator': '4', 'denominator': '1'}))
        self.assertEqual((found['total'], [r['shares'] for r in found['rows']], [r['price'] for r in found['rows']]), (250, [125, 125], [F(4, 5), 2]))
        # 100 new shares: 1000 + 250 + 400 / 4.
        self.assertEqual(found['whole'], 1350)
        # Half to even, days in each calendar year, and a leap day.
        self.assertEqual([gf_m36.half_even(F(n, 2)) for n in (1, 3, 5, 4)], [0, 2, 2, 2])
        self.assertEqual(gf_m36.years_between('2023-10-01', '2024-03-01', 'ACT/ACT_ISDA'), F(92, 365) + F(60, 366))
        self.assertEqual(gf_m36.years_between('2024-02-28', '2024-03-01', 'ACT/365F'), F(2, 365))

    def test_interest_that_is_one_cent_off(self):
        def edit(_, out):
            row = out['instruments'][0]
            row['accruedInterestMinor'] = str(int(row['accruedInterestMinor']) + 1)
        self.fails(changed(edit), 'accrual-mismatch-count')

    def test_a_discount_taken_where_the_cap_binds(self):
        def edit(_, out):
            for row in out['instruments']:
                row['bindingRule'] = 'discounted_round'
        self.fails(changed(edit), 'conversion-mismatch-count', 'reference-check-agreement')

    def test_shares_that_do_not_pay_the_amount(self):
        def edit(_, out):
            out['instruments'][0]['conversionShares'] = plus_one(out['instruments'][0]['conversionShares'])
        self.fails(changed(edit), 'amount-reconciliation-residual-max', 'conversion-mismatch-count', 'ownership-residual-max')

    def test_ownership_that_leaves_out_the_new_money(self):
        def edit(_, out):
            out['newMoneyOwnership'] = {'numerator': '0', 'denominator': '1'}
        self.fails(changed(edit), 'ownership-residual-max')

    def test_a_solvable_set_that_is_refused(self):
        def corrupt(data, out):
            return {'errorCode': gf_m36.CIRCULAR, 'field': 'instruments'} if len(data['instruments']) == 2 else out
        self.fails(corrupt, 'solvability-mismatch-count')

    def test_an_unsolvable_set_that_gets_an_answer(self):
        answer = []

        def corrupt(data, out):
            if 'errorCode' not in out:
                answer[:] = [out]
            return copy.deepcopy(answer[0]) if out.get('errorCode') == gf_m36.CIRCULAR else out
        self.fails(corrupt, 'solvability-mismatch-count', 'reference-check-agreement')

    def test_a_result_that_depends_on_the_order(self):
        def edit(_, out):
            out['instruments'][0]['postFinancingOwnership'] = {'numerator': '0', 'denominator': '1'}
        self.fails(changed(edit), 'order-dependence-count')

    def test_a_result_that_depends_on_the_money_unit(self):
        def edit(data, out):
            if int(data['newInvestmentMinor']) > 100_000:
                out['newMoneyShares'] = plus_one(out['newMoneyShares'])
        self.fails(changed(edit), 'money-homogeneity-mismatch-count')

    def test_an_unresolved_term_that_is_accepted(self):
        def corrupt(_, out):
            return {'errorCode': 'OTHER', 'field': 'x'} if out.get('errorCode', '').startswith('UNRESOLVED') else out
        report = self.fails(corrupt, 'controlled-refusal-mismatch-count')
        self.assertEqual({m['id']: m['value'] for m in report['metrics']}['controlled-refusal-mismatch-count'], 4)


if __name__ == '__main__':
    unittest.main()
