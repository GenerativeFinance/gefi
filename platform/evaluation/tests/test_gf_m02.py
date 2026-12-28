"""GF-M02: the registered outcome, the test of optimality by hand, and a wrong engine that each criterion must catch."""
from fractions import Fraction as F
import unittest

from gfm_measures import allowed_weights as allowed
from wrong_engine import WrongEngineCase, changed, fraction, refused_as_other

HALF, NONE = F(1, 2), {'groups': [], 'currentWeights': None, 'maxTurnover': None}


def move(out, step):
    """Move a part of the first weight to the last asset. The total stays one."""
    rows = out['weights']
    for row, sign in ((rows[0], -1), (rows[-1], 1)):
        row['weight'] = fraction(allowed.exact(row['weight']) + sign * step)


class GfM02Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M02'

    def test_registered_outcome(self):
        self.passes(188, reference_check_agreement=15, computed_executions=166, optimal_count=128, infeasible_count=37, several_optima_count=26, optimality_gap_max=0,
                    held_out_performance=None, approved_benchmark_comparison=None)

    def test_corners_by_hand(self):
        limits = {'lower': ['0', '0', '0'], 'upper': ['0.5', '1', '1'], **NONE}
        rows = allowed.limit_rows(limits, ['a', 'b', 'c'])
        self.assertEqual(allowed.whole_set(rows), [(0, 0, 1), (0, 1, 0), (HALF, 0, HALF), (HALF, HALF, 0)])
        # Moving a tenth away from (1/2, 1/2, 0) allows a hexagon that the two bounds at zero and one half cut.
        near = allowed.limit_rows({**limits, 'currentWeights': ['0.5', '0.5', '0'], 'maxTurnover': '0.1'}, ['a', 'b', 'c'])
        self.assertEqual(allowed.whole_set(near), [tuple(F(v, 10) for v in w) for w in ((4, 5, 1), (4, 6, 0), (5, 4, 1), (5, 5, 0))])
        self.assertEqual(allowed.whole_set(allowed.limit_rows({**limits, 'lower': ['0', '0.6', '0.6']}, ['a', 'b', 'c'])), [])

    def test_optimality_by_hand(self):
        covariance, free = [[F(4), F(0)], [F(0), F(9)]], [(F(0), F(1)), (F(1), F(0))]
        # The least variance is at 9/13. At one half the slope is 4 against 9, so moving to the first asset lowers it by 2.5.
        self.assertEqual(allowed.largest_fall((F(9, 13), F(4, 13)), covariance, F(1), [0, 0], free), 0)
        self.assertEqual(allowed.largest_fall((HALF, HALF), covariance, F(1), [0, 0], free), F(5, 4))
        rows = allowed.limit_rows({'lower': ['0', '0', '0'], 'upper': ['1', '1', '1'], **NONE}, ['a', 'b', 'c'])
        twins = [[F(4), F(4), F(0)], [F(4), F(4), F(0)], [F(0), F(0), F(4)]]
        self.assertEqual(allowed.all_optima((F(1, 4), F(1, 4), HALF), twins, [0, 0, 0], rows), [(0, HALF, HALF), (HALF, 0, HALF)])

    def test_weights_that_can_be_improved(self):
        def edit(_, out):
            if out.get('weights') and len(out['weights']) == 4 and allowed.exact(out['weights'][0]['weight']) > F(1, 10):
                move(out, F(1, 10**9))
        self.fails(changed(edit), 'optimality-gap-max', 'amount-mismatch-count')

    def test_weights_that_break_a_limit(self):
        self.fails(changed(lambda _, out: out.get('weights') and move(out, F(2))), 'limit-violation-count')

    def test_weights_that_do_not_sum_to_one(self):
        def edit(_, out):
            if out.get('weights'):
                out['weights'][0]['weight'] = fraction(allowed.exact(out['weights'][0]['weight']) * F(1, 2))
        self.fails(changed(edit), 'limit-violation-count')

    def test_an_empty_set_that_is_called_optimal(self):
        found = self.fails(changed(lambda _, out: out.update(computationStatus='optimal')), 'state-mismatch-count')
        self.assertEqual(found['state-mismatch-count'], 38)

    def test_a_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if len(data['market']['assetIds']) == 1 else out, 'state-mismatch-count')

    def test_an_equal_optimum_that_is_not_the_first(self):
        def edit(data, out):
            if out.get('weights') and data['market']['covariance'][0][:2] == ['0.04', '0.04'] and data['market']['ridge'] == '0' and data['market']['assetIds'][0] == 'a':
                a, b = out['weights'][:2]
                a['weight'], b['weight'] = b['weight'], a['weight']
        found = self.fails(changed(edit), 'tie-rule-mismatch-count')
        self.assertEqual((found['optimality-gap-max'], found['limit-violation-count']), (0, 0))

    def test_numbers_that_do_not_follow_from_the_weights(self):
        def set_to(key, value):
            return lambda _, out: out.get('weights') and out.update({key: value})
        def slack(_, out):
            if out.get('weights'):
                out['constraintReport'][0]['binding'] = not out['constraintReport'][0]['binding']
        def exposure(_, out):
            if out.get('weights'):
                out['weights'][0]['exposureMinor'] = fraction(-1)
        def volatility(_, out):
            if out.get('weights') and out['volatility']:
                out['volatility'] *= 1 + 1e-14
        edits = {**{key: set_to(key, fraction(77)) for key in ('objective', 'expectedReturn', 'variance', 'effectiveVariance', 'budgetResidual', 'oneWayTurnover')},
                 'limit report': slack, 'exposure': exposure, 'volatility': volatility}
        for name, edit in edits.items():
            with self.subTest(name):
                found = self.fails(changed(edit), 'amount-mismatch-count')
                self.assertEqual(found['optimality-gap-max'], 0)

    def test_a_result_that_depends_on_the_order(self):
        self.fails(changed(lambda data, out: out.get('weights') and data['market']['assetIds'] == ['c', 'b', 'a'] and out.update(objective=fraction(5))), 'asset-order-dependence-count')

    def test_weights_that_depend_on_the_capital(self):
        self.fails(changed(lambda data, out: out.get('weights') and data['capitalMinor'] == '123456789000' and move(out, F(1, 10**9))), 'capital-homogeneity-mismatch-count')

    def test_weights_that_depend_on_the_unit_of_risk(self):
        self.fails(changed(lambda data, out: out.get('weights') and data['riskAversion'].startswith('0.7') and move(out, F(1, 10**9))), 'covariance-homogeneity-mismatch-count')

    def test_an_impossible_covariance_that_is_accepted(self):
        found = self.fails(refused_as_other('COVARIANCE_NOT_PSD'), 'controlled-refusal-mismatch-count')
        self.assertEqual(found['controlled-refusal-mismatch-count'], 1)


if __name__ == '__main__':
    unittest.main()
