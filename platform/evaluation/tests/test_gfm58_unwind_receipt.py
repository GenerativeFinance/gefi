from copy import deepcopy
from fractions import Fraction as F
import json
import unittest
from gfm58_unwind_receipt import FIXTURE, canonical, check_unwind, post, run

class PairsUnwindReceiptTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cases={c['id']:c for c in json.loads(FIXTURE.read_bytes())['cases']}
    def case(self,id='long-exits-first'):
        return deepcopy(self.cases[id]['input'])

    def test_frozen_independent_cash_receipts_and_missing_controls(self):
        result=run()
        self.assertEqual(len(result['cases']),6)
        self.assertEqual([c['status'] for c in result['cases']],['passed']*4+['inconclusive']*2)

    def test_long_exit_stops_its_funding_while_short_borrow_continues(self):
        o=check_unwind(self.case())
        self.assertEqual(o['legs']['y']['fundingCost'],'201/5000')  # .02+.0202
        self.assertEqual(o['legs']['x']['borrowCost'],'97/250')  # .1+.098+.096+.094
        self.assertEqual(o['legs']['y']['closedAt'],'2028-01-03T21:00:00Z')
        self.assertEqual(o['legs']['x']['closedAt'],'2028-01-05T21:00:00Z')
        self.assertEqual(F(o['cashBalance']),F('1009.9793'))

    def test_short_exit_stops_its_borrow_before_the_long_exit(self):
        o=check_unwind(self.case('short-exits-first'))
        self.assertEqual(o['legs']['x']['borrowCost'],'99/500')  # .1+.098
        self.assertEqual(o['legs']['y']['fundingCost'],'51/625') # .02+.0202+.0206+.0208
        self.assertEqual(F(o['bookNetPnl']),F('5.1234'))

    def test_negative_hedge_two_short_legs_accrue_until_their_separate_exits(self):
        o=check_unwind(self.case('both-short-negative-hedge'))
        self.assertEqual(o['legs']['y']['initialQuantity'],'-1')
        self.assertEqual(o['legs']['x']['initialQuantity'],'-2')
        self.assertEqual(o['legs']['y']['borrowCost'],'201/1000')
        self.assertEqual(o['legs']['x']['borrowCost'],'97/250')
        self.assertEqual(o['legs']['y']['fundingCost'],o['legs']['x']['fundingCost'])
        self.assertEqual(F(o['bookNetPnl']),F('3.8185'))

    def test_residual_short_remains_a_liability_not_realized_cash_profit(self):
        o=check_unwind(self.case('residual-short'))
        self.assertFalse(o['unwindComplete']);self.assertEqual(o['legs']['x']['remainingQuantity'],'-1')
        self.assertIsNone(o['legs']['x']['closedAt'])
        self.assertEqual(o['legs']['x']['lastExitAt'],'2028-01-04T21:00:00Z')
        self.assertEqual(o['legs']['x']['accrualThrough'],o['asOf'])
        self.assertEqual(F(o['cashBalance']),F('1055.0938'))
        self.assertEqual(o['openPositionValue'],'-46')
        self.assertEqual(F(o['netAssetValue']),F('1009.0938'))
        self.assertEqual((o['realizedGrossPnl'],o['unrealizedGrossPnl']),('6','4'))
        self.assertEqual(F(o['bookNetPnl']),F('9.0938'))

    def test_partial_fill_changes_next_opening_notional_not_the_preceding_interval(self):
        o=check_unwind(self.case('residual-short'))
        self.assertEqual([r['borrowCostByLeg']['x'] for r in o['rows']],['0','1/10','49/500','12/125','47/1000'])
        self.assertEqual(o['legs']['x']['borrowCost'],'341/1000')
        for r in o['rows']:
            self.assertEqual(F(r['cashBalance'])+F(r['openPositionValue']),F(r['netAssetValue']))
        self.assertEqual(o['cashBridgeResidual'],o['equityBridgeResidual'])
        self.assertEqual(o['pnlSplitResidual'],'0')

    def test_missing_rate_after_its_own_exit_is_not_required_or_charged(self):
        c=self.case();c['terms']['y']['fundingPerBar'][2:]=[None,None]
        self.assertEqual(F(check_unwind(c)['cashBalance']),F('1009.9793'))
        c=self.case('short-exits-first');c['terms']['x']['borrowPerBar'][2:]=[None,None]
        self.assertEqual(F(check_unwind(c)['cashBalance']),F('1005.1234'))

    def test_missing_active_cost_withholds_verified_cash_but_preserves_open_units(self):
        o=check_unwind(self.case('missing-active-borrow'))
        self.assertEqual(o['checkStatus'],'unavailable_missing_input')
        self.assertIn('terms.x.borrowPerBar[3]',o['missingFields'])
        self.assertIsNone(o['cashBalance']);self.assertEqual(o['openPositionValue'],'-46')
        self.assertEqual(o['legs']['x']['remainingQuantity'],'-1')

    def test_missing_asof_open_mark_is_unavailable_not_zero_exposure(self):
        o=check_unwind(self.case('missing-open-mark'))
        self.assertFalse(o['unwindComplete']);self.assertEqual(o['legs']['x']['remainingQuantity'],'-1')
        self.assertIsNone(o['openPositionValue']);self.assertIsNone(o['netAssetValue'])
        self.assertIn('marks[4].x',o['missingFields'])

    def test_forged_flat_cash_profit_and_discounted_borrow_receipts_are_refused(self):
        for change in [lambda c:c['observedReceipt'].update(unwindComplete=True),
                       lambda c:c['observedReceipt']['remainingQuantities'].update(x='0'),
                       lambda c:c['observedReceipt'].update(netAssetValue='1055.0938'),
                       lambda c:c['observedReceipt']['borrowCostByLeg'].update(x='0.294')]:
            c=self.case('residual-short');change(c)
            with self.assertRaisesRegex(ValueError,'receipt_mismatch'):check_unwind(c)

    def test_exit_identity_clock_currency_and_position_flips_are_refused(self):
        for change in [lambda c:c['exits'].append(deepcopy(c['exits'][0])),
                       lambda c:c['exits'][1].update(quantity='3'),
                       lambda c:c['exits'][0].update(quantity='1'),
                       lambda c:c['exits'][1].update(at='2028-01-06T21:00:00Z'),
                       lambda c:c['exits'][0].update(price='104'),
                       lambda c:c['exits'][0].update(currency='EUR'),
                       lambda c:c['marks'].__setitem__(1,deepcopy(c['marks'][0]))]:
            c=self.case();change(c)
            with self.assertRaises(ValueError):check_unwind(c)

    def test_invalid_missing_negative_inputs_do_not_become_zero_cost(self):
        for change in [lambda c:c.update(feesBps='-1'),lambda c:c['terms']['x']['borrowPerBar'].__setitem__(0,'-0.001'),
                       lambda c:c['marks'][0].update(y='0'),lambda c:c['parent'].update(modelVersion='other'),
                       lambda c:c.update(initialCash=1),lambda c:c.update(currency=1),lambda c:c.update(minorDigits=True),
                       lambda c:c['parent'].update(decisionOn=c['parent']['entryOn']),lambda c:c.update(unexpected='hidden')]:
            c=self.case();change(c)
            with self.assertRaises(ValueError):check_unwind(c)

    def test_zero_and_negative_book_cash_stay_visible_without_invented_borrowing(self):
        for initial,cash,minor in [('0','9.9793','998'),('-1000','-990.0207','-99002')]:
            c=self.case();c['initialCash']=initial;c['observedReceipt'].update(cashBalance=cash,cashMinor=minor,netAssetValue=cash)
            o=check_unwind(c);self.assertEqual(F(o['bookNetPnl']),F('9.9793'));self.assertTrue(o['cashShortfallObserved'])

    def test_wide_posted_cash_survives_json_above_js_safe_integer(self):
        c=self.case();c['initialCash']='100000000000000.01';c['observedReceipt'].update(cashBalance='100000000000009.9893',netAssetValue='100000000000009.9893',cashMinor='10000000000000999')
        o=json.loads(json.dumps(check_unwind(c)))
        self.assertEqual(o['cashMinor'],'10000000000000999');self.assertNotEqual(int(float(o['cashMinor'])),int(o['cashMinor']))

    def test_zero_hedge_has_no_invented_second_leg_or_second_leg_cost(self):
        c=self.case();c['parent']['hedgeRatio']='0';c['exits']=c['exits'][:1]
        c['observedReceipt'].update(cashBalance='1002.6553',cashMinor='100266',netAssetValue='1002.6553',bookNetPnl='2.6553',grossPnl='3',realizedGrossPnl='3',transactionCost='0.203',slippageCost='0.1015')
        c['observedReceipt']['borrowCostByLeg']['x']='0'
        o=check_unwind(c);self.assertEqual(o['legs']['x']['initialQuantity'],'0');self.assertTrue(o['unwindComplete'])

    def test_same_close_entry_exit_has_fees_but_no_holding_cost(self):
        c=self.case()
        for e,price in zip(c['exits'],['100','50']):e.update(at=c['marks'][0]['at'],price=price)
        c['observedReceipt'].update(cashBalance='999.4',cashMinor='99940',netAssetValue='999.4',bookNetPnl='-0.6',grossPnl='0',realizedGrossPnl='0',transactionCost='0.4',slippageCost='0.2')
        c['observedReceipt']['borrowCostByLeg']['x']='0';c['observedReceipt']['fundingCostByLeg']['y']='0'
        o=check_unwind(c);self.assertEqual(F(o['bookNetPnl']),F('-0.6'))

    def test_signed_half_even_and_input_immutability(self):
        for v,expected in [('0.025','2'),('0.035','4'),('-0.025','-2'),('-0.035','-4'),('0','0')]:self.assertEqual(post(F(v),2),expected)
        c=self.case('residual-short');before=canonical(c);check_unwind(c);self.assertEqual(canonical(c),before)

    def test_per_bar_rates_are_not_silently_annualized_over_leap_or_gap_dates(self):
        c=self.case();old=[m['at'] for m in c['marks']]
        new=['2028-02-28T21:00:00Z','2028-02-29T21:00:00Z','2028-03-02T21:00:00Z','2028-03-05T21:00:00Z','2028-03-08T21:00:00Z']
        for m,at in zip(c['marks'],new):m['at']=at
        for e in c['exits']:e['at']=new[old.index(e['at'])]
        c['parent'].update(entryOn=new[0],decisionOn='2028-02-27T21:00:00Z')
        o=check_unwind(c);self.assertEqual(F(o['cashBalance']),F('1009.9793'));self.assertEqual(o['units']['rates'],'fraction_per_supplied_bar_opening_mark')

if __name__=='__main__':unittest.main()
