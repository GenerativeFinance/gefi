"""GF-M59: the registered outcome, a convertible bond by hand, and a wrong engine that each criterion must catch."""
from decimal import Decimal as D, localcontext
from fractions import Fraction as F
import json
import math
import unittest
from unittest.mock import patch

from gfm_measures import gf_m59 as m
from wrong_engine import WrongEngineCase, changed, refused_as_other

BOND = {'face': '100', 'conversionRatio': '1', 'maturityYears': '3', 'coupons': [], 'call': None, 'put': None}
KNOWN, CALCULATE = {}, m.own


def own_once(data):
    key = json.dumps(data, sort_keys=True)
    if key not in KNOWN:
        KNOWN[key] = CALCULATE(data)
    return KNOWN[key]


def doubling(**changes):
    """three steps of a year in which the share doubles with probability 1/3 or halves, without interest"""
    return m.tree({**BOND, **changes}, D(100), D(2).ln(), D(0), D(0), D(0), 3, '0')


class GfM59Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M59'

    @classmethod
    def setUpClass(cls):
        cls.enterClassContext(patch.object(m, 'own', own_once))  # the separate calculation does not depend on the engine

    def near(self, found, expected):
        self.assertLess(abs(D(found) - m.dec(expected)), D('1e-20'))

    def test_registered_outcome(self):
        self.passes(500, reference_check_agreement=37, computed_executions=97, ended_by_conversion_share=0.4163797340120463, ended_by_call_share=0.18538104834098665, ended_by_put_share=0.15755526282302312,
                    market_price_error=None, realised_hedge_result=None)

    def test_a_tree_by_hand(self):
        # 400 after two years converts at once. From 100 after two years, 200 converts and 50 is repaid. All else is repaid.
        found = doubling()
        self.near(found['ended'][m.SHARES], F(7, 27))
        self.near(found['equity'], F(1, 9) * 400 + F(4, 27) * 200)
        self.near(found['cash'], F(20, 27) * 100)
        self.near(found['delta'], (F(2000, 9) - F(1000, 9)) / 150)

    def test_a_coupon_goes_to_whoever_still_holds_the_bond(self):
        # A coupon of 27 after two years is not paid where the bond has ended before it: the holder at 400 takes the shares only if they are worth more.
        found = doubling(coupons=[{'timeYears': '2', 'amount': '27'}], put={'price': '130', 'fromYears': '2'})
        # At 25 the bond is worth 100 + 27, so it is sold for 130 without the coupon. At 100 it is kept, at 400 the coupon is worth more than converting now.
        self.near(found['ended'][m.PUT], F(4, 9))
        self.near(found['value'], F(4, 9) * 130 + F(4, 9) * (F(400, 3) + 27) + F(1, 9) * (400 + 27))

    def test_a_call_and_equal_amounts_by_hand(self):
        self.assertEqual(m.decide(D(120), D(100), D(100), None), (m.SHARES, D(100)))  # called, and conversion is worth the same
        self.assertEqual(m.decide(D(120), D(99), D(100), None), (m.CALLED, D(100)))
        self.assertEqual(m.decide(D(100), D(0), D(100), D(100)), (None, D(100)))  # nobody acts without a gain
        self.assertEqual(m.decide(D(90), D(80), None, D(95)), (m.PUT, D(95)))
        self.near(doubling(call={'price': '100', 'fromYears': '0'})['value'], 100)

    def test_closed_values_by_hand(self):
        coupons = {**BOND, 'coupons': [{'timeYears': '1', 'amount': '5'}, {'timeYears': '3', 'amount': '5'}]}
        self.assertEqual(m.certain(coupons, D(0)), 110)
        self.assertEqual(m.certain(coupons, D(0), '1'), 105)  # the coupon of that day has been paid
        self.assertAlmostEqual(m.option_formula('100', '0.2', '0', '1', 100.0), 100 + 100 * math.erf(0.1 / math.sqrt(2)), places=12)

    def test_a_grid_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if data['model'].get('steps') == 17 and data['bond'].get('face') == '1000' else out, 'value-mismatch-count')

    def test_par_discounted_as_debt(self):
        def edit(data, out):  # the fault of version 1.0.0, where one node changes sides
            if data['bond']['conversionRatio'] == '1' and data['market']['spot'] == '100' and out['equityComponent'] > 1:
                out.update(equityComponent=out['equityComponent'] - 1, debtComponent=out['debtComponent'] + 0.9, value=out['value'] - 0.1)
        self.fails(changed(edit), 'value-mismatch-count')

    def test_a_bond_floor_without_the_spread(self):
        self.fails(changed(lambda data, out: 'checks' in out and out['checks'].update(bondFloor=out['checks']['bondFloor'] * math.exp(0.02))), 'floor-mismatch-count')

    def test_a_hedge_as_a_share_of_the_conversion_ratio(self):
        def edit(data, out):
            if out.get('hedgeSharesPerBond') and float(data['bond']['conversionRatio']):
                out['hedgeSharesPerBond'] /= float(data['bond']['conversionRatio'])
        self.fails(changed(edit), 'sensitivity-mismatch-count')

    def test_a_check_that_always_holds(self):
        self.fails(changed(lambda _, out: 'checks' in out and out['checks'].update(gammaConsistent=True)), 'check-flag-mismatch-count')

    def test_a_spread_change_that_is_not_applied(self):
        def edit(data, out):
            for row in out.get('scenarios', []):
                row['creditSpread'] = float(data['market']['creditSpread'])
        self.fails(changed(edit), 'scenario-value-mismatch-count')

    def test_a_coupon_missing_from_a_scenario(self):
        def edit(data, out):
            for row in out.get('scenarios', []):
                paid = sum(float(c['amount']) for c in data['bond']['coupons'] if float(c['timeYears']) <= row['elapsedYears'])
                row['decomposition']['timeAndCoupon'] -= paid
        self.fails(changed(edit), 'scenario-result-mismatch-count')

    def test_costs_with_the_wrong_sign(self):
        self.fails(changed(lambda _, out: [row['decomposition'].update(transactionCosts=-row['decomposition']['transactionCosts']) for row in out.get('scenarios', [])]), 'scenario-result-mismatch-count')

    def test_a_bond_without_choices_that_gains_a_little(self):
        self.fails(changed(lambda data, out: data['bond']['conversionRatio'] == '0' and data['bond']['put'] is None and data['bond']['face'] == '1000' and out.update(value=out['value'] + 0.001)), 'straight-bond-mismatch-count')

    def test_a_limit_far_from_the_option_formula(self):
        self.fails(changed(lambda data, out: data['market']['spot'] == '90' and out.update(value=out['value'] + 0.3)), 'option-formula-mismatch-count')

    def test_an_amount_that_does_not_grow_with_the_bond(self):
        self.fails(changed(lambda data, out: data['bond']['face'] == '2000' and out['scenarios'][0].update(hedgedPnlAfterCosts=out['scenarios'][0]['hedgedPnlAfterCosts'] / 2)), 'scale-mismatch-count')

    def test_a_value_that_changes_with_a_share_split(self):
        self.fails(changed(lambda data, out: data['bond']['conversionRatio'] == '125' and out['checks'].update(treeGamma=out['checks']['treeGamma'] + 1)), 'share-split-mismatch-count')

    def test_a_scenario_that_starts_where_the_one_before_it_ended(self):
        self.fails(changed(lambda data, out: data.get('scenarios') and data['scenarios'][0]['id'] == 'rise-early' and out['scenarios'][1].update(stock=out['scenarios'][1]['stock'] * 1.1)), 'scenario-order-dependence-count')

    def test_a_refusal_with_another_code(self):
        self.fails(refused_as_other('DUPLICATE_SCENARIO_ID'), 'controlled-refusal-mismatch-count')


if __name__ == '__main__':
    with localcontext() as context:
        context.prec = 50
        unittest.main()
