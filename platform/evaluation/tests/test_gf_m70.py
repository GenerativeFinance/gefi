"""GF-M70: the registered outcome, the risk shares by hand, and a wrong engine that each criterion must catch."""
from fractions import Fraction as F
import unittest

from gfm_measures import allowed_weights as allowed, gf_m70
from wrong_engine import WrongEngineCase, changed, fraction, refused_as_other


def candidate(edit):
    """A fault in every result that has a candidate."""
    return changed(lambda data, out: out.get('candidate') and edit(data, out, out['candidate']))


def move(rows, step):
    for row, sign in ((rows[0], -1), (rows[-1], 1)):
        row['weight'] = fraction(allowed.exact(row['weight']) + sign * step)


class GfM70Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M70'

    def test_registered_outcome(self):
        self.passes(231, reference_check_agreement=10, computed_executions=217, candidate_count=177, final_weight_count=70, borrowing_count=37, held_out_performance=None, financing_cost=None)

    def test_risk_shares_by_hand(self):
        # Volatilities of 20 and 30 percent: with weights of 0.6 and 0.4 each asset gives 0.0144 of a variance of 0.0288.
        w, covariance = [F(3, 5), F(2, 5)], [[F(4, 100), F(0)], [F(0), F(9, 100)]]
        total, volatility, parts, shares = gf_m70.risk(w, covariance)
        self.assertEqual((total, parts, shares), (F(288, 10000), [F(144, 10000)] * 2, [F(1, 2)] * 2))
        self.assertLess(abs(volatility**2 - total), F(1, 10**50))

    def test_states_by_hand(self):
        market = {'assetIds': ['a', 'b'], 'covariance': [['0.04', '0'], ['0', '0.09']], 'ridge': '0'}
        limits = {'lower': ['0', '0'], 'upper': ['1', '1'], 'groups': [], 'currentWeights': None, 'maxTurnover': None}
        def state(w=(F(3, 5), F(2, 5)), market=market, limits=limits, target=None, cap='1'):
            return gf_m70.due_state({'market': market, 'targetVolatility': target, 'maxLeverage': cap}, w, allowed.limit_rows(limits, ['a', 'b']), F(1, 10**10))
        # The volatility is 0.1697, so a target of 0.34 needs a little more than twice the capital.
        self.assertEqual((state(), state(target='0.34', cap='2'), state(target='0.33', cap='2')), ('computed_provisional', 'infeasible_target_volatility_leverage', 'computed_provisional'))
        self.assertEqual((state(target='0'), state(cap='0.9')), ('unavailable_zero_target_risk_budget', 'infeasible_target_volatility_leverage'))
        self.assertEqual(state(limits={**limits, 'upper': ['0.59', '1']}), 'infeasible_exact_risk_budgets_under_limits')
        self.assertEqual(state(market={**market, 'covariance': [['0.04', '0.06'], ['0.06', '0.09']]}), 'unavailable_singular_covariance')
        self.assertEqual(state(market={**market, 'covariance': [['0', '0'], ['0', '0']]}), 'unavailable_zero_risk')

    def test_weights_that_miss_their_budget(self):
        def edit(_, out, found):
            move(found['composition'], F(1, 10**8))
        found = self.fails(candidate(edit), 'risk-share-mismatch-count')
        self.assertEqual(found['comparison-mismatch-count'], 0)

    def test_budgets_that_ignore_the_correlation(self):
        """Weights that only look at each volatility are the usual shortcut. They miss the budgets when assets move together."""
        def edit(data, out, found):
            raw = [gf_m70.root(F(b) / F(row[i])) for i, (b, row) in enumerate(zip(data['riskBudgets'], data['market']['covariance'])) if F(row[i])]
            if len(raw) == len(found['composition']):
                for row, v in zip(found['composition'], raw):
                    row['weight'] = fraction(v / sum(raw))
        self.fails(candidate(edit), 'risk-share-mismatch-count')

    def test_final_weights_beside_a_state_that_forbids_them(self):
        self.fails(candidate(lambda _, out, found: out.update(weights=found['grossWeights'])), 'state-mismatch-count')

    def test_a_cap_on_borrowing_that_is_ignored(self):
        self.fails(changed(lambda _, out: out['computationStatus'].startswith('infeasible_target') and out.update(computationStatus='computed_provisional')), 'state-mismatch-count')

    def test_a_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if len(data['market']['assetIds']) == 1 else out, 'state-mismatch-count')

    def test_reports_that_are_slightly_off(self):
        def off(*path):
            def edit(_, out, found):
                *outer, last = path
                for key in outer:
                    found = found[key]
                if found[last] is not None:
                    found[last] += 1e-9
            return candidate(edit)
        for path in (('effectiveRisk', 'variance'), ('originalRisk', 'volatility'), ('effectiveRisk', 'varianceContributions', 0), ('originalRisk', 'riskShares', 0), ('riskBudgetResiduals', 0), ('oneWayTurnover',),
                     ('constraintReport', 0, 'slack')):
            with self.subTest(path):
                if path == ('originalRisk', 'riskShares', 0):
                    def share(_, out, found):
                        if found['originalRisk']['riskShares']:
                            found['originalRisk']['riskShares'][0] += 1e-9
                    self.fails(candidate(share), 'risk-report-mismatch-count')
                else:
                    self.fails(off(*path), 'risk-report-mismatch-count')
        self.fails(changed(lambda _, out: 'comparisons' in out and out['comparisons']['equalWeight']['risk'].update(variance=1.0)), 'risk-report-mismatch-count')
        self.fails(candidate(lambda _, out, found: found['constraintReport'][0].update(withinTolerance=False)), 'risk-report-mismatch-count')

    def test_borrowing_that_is_not_shown(self):
        def hide(_, out, found):
            if found['borrowingRequiredMinor']:
                found['borrowingRequiredMinor'] = fraction(0)
        def rescale(_, out, found):
            if found['requiredLeverage']:
                found['achievedVolatility'] *= 1.001
        def cash(_, out, found):
            if found['uninvestedCashMinor']:
                found['uninvestedCashMinor'] = fraction(3)
        for name, edit in (('borrowing', hide), ('volatility', rescale), ('cash', cash)):
            with self.subTest(name):
                self.fails(candidate(edit), 'scaling-mismatch-count')

    def test_a_comparison_that_can_be_improved(self):
        def edit(_, out):
            rows = out.get('comparisons', {}).get('constrainedMinimumVariance', {}).get('weights')
            if rows and len(rows) == 4:
                move(rows, F(1, 10**9))
        self.fails(changed(edit), 'comparison-mismatch-count')

    def test_a_result_that_depends_on_the_order(self):
        self.fails(candidate(lambda data, out, found: data['market']['assetIds'][0] == 'c' and move(found['composition'], F(1, 10**7))), 'asset-order-dependence-count')

    def test_weights_that_depend_on_the_capital(self):
        self.fails(candidate(lambda data, out, found: data['capitalMinor'] == '123456789000' and move(found['composition'], F(1, 10**14))), 'capital-homogeneity-mismatch-count')

    def test_weights_that_depend_on_the_unit_of_risk(self):
        self.fails(candidate(lambda data, out, found: data['market']['covariance'][0][0] == '0.160000000000' and move(found['composition'], F(1, 10**7))), 'covariance-homogeneity-mismatch-count')

    def test_an_unfinished_search_that_is_shown(self):
        found = self.fails(changed(lambda _, out: out.get('computationStatus') == 'solver_failed' and out.update(computationStatus='computed_provisional')), 'early-stop-mismatch-count')
        self.assertEqual(found['early-stop-mismatch-count'], 3)

    def test_borrowing_without_a_limit_that_is_accepted(self):
        found = self.fails(refused_as_other('LEVERAGE_OR_TARGET_RANGE'), 'controlled-refusal-mismatch-count')
        self.assertEqual(found['controlled-refusal-mismatch-count'], 3)


if __name__ == '__main__':
    unittest.main()
