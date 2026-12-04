import copy
from fractions import Fraction as F
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.conversion_settlement import settle_conversions
from reference_study import execute

STUDIES = Path(__file__).with_name('reference_studies')
ROUND_DOWN = dict(rounding='round_down_cash_in_lieu', aggregation='per_instrument', cashInLieuPrice='conversion_price')


def instrument(identity, principal, cap, discount=0, kind='pre_money_safe'):
    return dict(id=identity, kind=kind, principalMinor=principal, capMinor=cap, discountPpm=discount,
                issuedOn='2026-01-01', annualInterestPpm=0, dayCount='not_applicable', maturityDate=None,
                interestTreatment='none',
                capitalizationPolicy=('base_plus_all_conversions_excludes_new_money' if kind == 'post_money_safe'
                                      else 'base_excludes_all_conversions'),
                conversionRule='lower_of_cap_and_discounted_round', qualifiedFinancingMinimumMinor='100')


def config(instruments, holders, round_price='4', policy=ROUND_DOWN):
    return dict(currency='USD', minorDigits=2, conversionDate='2026-01-31', baseCapitalizationShares='1000',
                roundPriceExactMinorPerShare=dict(numerator=round_price, denominator='1'),
                newInvestmentMinor='400', sharePolicy='exact_fractional_simulation_not_ledger_commit',
                instruments=instruments, settlementPolicy=copy.deepcopy(policy), holderMap=holders,
                requestedAssurance='none')


def r(value):
    value = F(value)
    return dict(numerator=str(value.numerator), denominator=str(value.denominator))


def pair():
    # Both pre-money SAFEs, cap 3500 over base 1000 -> cap price 7/2 < round price 4 (no discount): cap binds.
    return config([instrument('a', '5', '3500'), instrument('b', '6', '3500')], dict(a='ha', b='hb'))


class ConversionSettlementTests(unittest.TestCase):
    def test_cap_versus_discount_switch_settles_at_binding_price(self):
        # Round price 2, discount 20% -> discounted 8/5. Principal 101.
        # cap 1500 -> cap price 3/2 < 8/5: shares 202/3, whole 67, cash (1/3)(3/2)=1/2 -> half-even 0.
        c = config([instrument('s', '101', '1500', 200000)], dict(s='h'), round_price='2')
        out = settle_conversions(c)
        unit = out['settlementUnits'][0]
        self.assertEqual(out['conversion']['instruments'][0]['bindingRule'], 'cap')
        self.assertEqual((unit['wholeShares'], unit['cashInLieuPostedMinor']), ('67', '0'))
        self.assertEqual(unit['cashInLieuExactMinor'], r(F(1, 2)))
        self.assertEqual(unit['cashInLieuRoundingResidualMinor'], r(F(-1, 2)))
        # cap 3000 -> cap price 3 > 8/5: discount binds, shares 505/8 -> whole 63, cash (1/8)(8/5)=1/5 -> 0.
        c['instruments'][0]['capMinor'] = '3000'
        out = settle_conversions(c)
        unit = out['settlementUnits'][0]
        self.assertEqual(out['conversion']['instruments'][0]['bindingRule'], 'discounted_round')
        self.assertEqual((unit['wholeShares'], unit['cashInLieuPostedMinor']), ('63', '0'))
        self.assertEqual(unit['cashInLieuExactMinor'], r(F(1, 5)))
        # 63 * 8/5 = 504/5 = 100.8; + 0.2 cash = 101 = conversion amount.
        self.assertEqual(unit['wholeShareValueExactMinor'], r(F(504, 5)))
        self.assertEqual(unit['reconciliationResidualExactMinor'], r(0))

    def test_cash_in_lieu_rounds_half_even_with_explicit_residual(self):
        # Price 7/2. a: 5 -> 10/7 shares, whole 1, cash 5 - 7/2 = 3/2 -> 2 (residual +1/2).
        # b: 6 -> 12/7 shares, whole 1, cash 6 - 7/2 = 5/2 -> 2 (residual -1/2). Totals 4 exact, 4 posted.
        out = settle_conversions(pair())
        a, b = out['settlementUnits']
        self.assertEqual([a['cashInLieuPostedMinor'], b['cashInLieuPostedMinor']], ['2', '2'])
        self.assertEqual([a['cashInLieuRoundingResidualMinor'], b['cashInLieuRoundingResidualMinor']],
                         [r(F(1, 2)), r(F(-1, 2))])
        self.assertEqual(out['totals']['cashInLieuExactMinor'], r(4))
        self.assertEqual(out['totals']['cashInLieuRoundingResidualMinor'], r(0))
        self.assertEqual(out['totals']['wholeShares'], '2')
        self.assertEqual(out['totals']['unissuedFractionalShares'], r(F(8, 7)))

    def test_per_holder_aggregation_changes_whole_share_count(self):
        # Same holder: 10/7 + 12/7 = 22/7 -> 3 whole shares (vs 1 + 1 per instrument).
        # Cash (1/7)(7/2) = 1/2 -> half-even 0, residual -1/2. 3 * 7/2 + 1/2 = 11 = 5 + 6.
        c = pair()
        c['holderMap'] = dict(a='h', b='h')
        c['settlementPolicy']['aggregation'] = 'per_holder'
        out = settle_conversions(c)
        (unit,) = out['settlementUnits']
        self.assertEqual((unit['unitId'], unit['instrumentIds'], unit['wholeShares']), ('h:1', ['a', 'b'], '3'))
        self.assertEqual(unit['cashInLieuPostedMinor'], '0')
        self.assertEqual(unit['conversionAmountMinor'], '11')
        self.assertEqual(unit['reconciliationResidualExactMinor'], r(0))
        self.assertEqual(out['issuanceEvents'], [dict(holderId='h', classId=None, wholeShares='3',
                                                      priceExact=r(F(7, 2)), sourceInstrumentIds=['a', 'b'])])

    def test_per_holder_different_prices_are_separate_units_and_ownership_deltas(self):
        # c has no cap -> price 4: 6/4 = 3/2 shares, whole 1, cash 2 exact. Not summed with the 7/2 group.
        # Post-settlement shares 1000 + 3 + 1 = 1004; holder 4/1004 = 1/251; base delta 1000/1004 - 1 = -1/251.
        c = pair()
        c['instruments'].append(instrument('c', '6', None))
        c['holderMap'] = dict(a='h', b='h', c='h')
        c['settlementPolicy']['aggregation'] = 'per_holder'
        out = settle_conversions(c)
        self.assertEqual([(u['unitId'], u['wholeShares'], u['cashInLieuPostedMinor'])
                          for u in out['settlementUnits']], [('h:1', '3', '0'), ('h:2', '1', '2')])
        own = out['ownership']
        self.assertEqual(own['postSettlementShares'], '1004')
        self.assertEqual(own['holders'][0]['ownershipDelta'], r(F(1, 251)))
        self.assertEqual(own['baseCapitalization']['ownershipDelta'], r(F(-1, 251)))
        self.assertEqual(own['ownershipDeltaResidual'], r(0))

    def test_post_money_safe_settlement(self):
        # Post-money cap 1000, principal 100: T = 100(1000+T)/1000 -> T = 1000/9, price 9/10.
        # Whole 111, cash (1/9)(9/10) = 1/10 -> 0; 111 * 9/10 + 1/10 = 100.
        c = config([instrument('p', '100', '1000', kind='post_money_safe')], dict(p='hp'), round_price='2')
        unit = settle_conversions(c)['settlementUnits'][0]
        self.assertEqual(unit['conversionPriceExactMinorPerShare'], r(F(9, 10)))
        self.assertEqual((unit['wholeShares'], unit['cashInLieuExactMinor']), ('111', r(F(1, 10))))
        self.assertEqual(unit['reconciliationResidualExactMinor'], r(0))

    def test_block_fractional_lists_units_and_allows_whole_results(self):
        c = pair()
        c['settlementPolicy']['rounding'] = 'block_fractional'
        out = settle_conversions(c)
        self.assertEqual(out['computationStatus'], 'blocked_fractional_shares')
        self.assertIsNone(out['issuanceEvents'])
        self.assertEqual([(u['unitId'], u['fractionalShares']) for u in out['fractionalUnits']],
                         [('a', r(F(3, 7))), ('b', r(F(5, 7)))])
        # Principal 7 at price 7/2 converts to exactly 2 shares: nothing fractional, no cash.
        c['instruments'] = [instrument('a', '7', '3500')]
        c['holderMap'] = dict(a='ha')
        out = settle_conversions(c)
        self.assertEqual(out['computationStatus'], 'computed_provisional')
        self.assertEqual((out['totals']['wholeShares'], out['totals']['cashInLieuPostedMinor']), ('2', '0'))

    def test_cash_only_unit_is_retained_without_issuance_event(self):
        # Principal 3 at price 7/2: 6/7 share -> 0 whole, all 3 minor units paid as cash in lieu.
        c = config([instrument('a', '3', '3500'), instrument('b', '7', '3500')], dict(a='ha', b='hb'))
        out = settle_conversions(c)
        self.assertEqual(out['settlementUnits'][0]['issuanceStatus'], 'cash_only_no_whole_share')
        self.assertEqual(out['settlementUnits'][0]['cashInLieuPostedMinor'], '3')
        self.assertEqual([e['holderId'] for e in out['issuanceEvents']], ['hb'])

    def test_missing_policy_and_slice1_outcomes_block_settlement(self):
        c = pair()
        c['settlementPolicy'] = None
        out = settle_conversions(c)
        self.assertEqual(out['computationStatus'], 'blocked_settlement_policy_missing')
        self.assertIsNone(out['settlementUnits'])
        self.assertEqual(out['conversion']['instruments'][0]['conversionShares'], r(F(10, 7)))
        c = pair()
        c['instruments'][1]['qualifiedFinancingMinimumMinor'] = '401'
        out = settle_conversions(c)
        self.assertEqual((out['computationStatus'], out['blockingField']), ('blocked_qualified_financing_not_met', 'b'))
        # Two post-money SAFEs each 600 against cap 1000: sum amount/cap = 6/5 >= 1, no finite solution.
        c = config([instrument('x', '600', '1000', kind='post_money_safe'),
                    instrument('y', '600', '1000', kind='post_money_safe')], dict(x='h', y='h'))
        self.assertEqual(settle_conversions(c)['computationStatus'],
                         'blocked_circular_conversion_no_unique_finite_solution')
        c = pair()
        c['instruments'][0]['conversionRule'] = 'most_favoured_nation'
        self.assertEqual(settle_conversions(c)['computationStatus'], 'blocked_unresolved_conversion_clause')

    def test_invalid_inputs_raise_specific_codes(self):
        cases = [
            (lambda c: c['holderMap'].pop('b'), 'HOLDER_MAP_COVERAGE'),
            (lambda c: c['holderMap'].update(a='bad holder'), 'LEDGER_ID'),
            (lambda c: c['settlementPolicy'].update(rounding='round_half_up'), 'SETTLEMENT_POLICY'),
            (lambda c: c['settlementPolicy'].update(cashInLieuPrice='fair_value'), 'SETTLEMENT_POLICY'),
            (lambda c: c.pop('holderMap'), 'INPUT_FIELDS'),
            (lambda c: c['instruments'][0].update(discountPpm=1_000_000), 'INVALID_INTEGER'),
            (lambda c: c.update(requestedAssurance='maybe'), 'ASSURANCE_POLICY'),
        ]
        for mutate, code in cases:
            c = pair()
            mutate(c)
            with self.assertRaises(NumericalError) as raised:
                settle_conversions(c)
            self.assertEqual(raised.exception.code, code)

    def test_input_unchanged_and_proof_required_blocks(self):
        c = pair()
        before = copy.deepcopy(c)
        settle_conversions(c)
        self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        out = settle_conversions(c)
        self.assertEqual((out['computationStatus'], out['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        self.assertEqual((out['modelVersion'], out['experimentStatus']), ('conversion-settlement-1.0.0', 'not_run'))

    def test_versioned_reference_study_inputs_execute(self):
        for name, count in [('conversion-s04-2026-12-04', 7), ('conversion-settlement-2026-12-04', 8)]:
            spec = json.loads((STUDIES / (name + '-inputs.json')).read_text())
            self.assertEqual(spec['profile'], name)
            self.assertEqual(len(execute(spec)), count)


if __name__ == '__main__':
    unittest.main()
