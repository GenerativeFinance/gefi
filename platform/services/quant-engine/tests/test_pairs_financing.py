"""Independent financing references on synthetic schedules; no empirical performance."""
import copy
from fractions import Fraction as F
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.pairs_trading import pairs_trading
from gefi_quant.pairs_financing import pairs_financing, _finance_schedule, VERSION
from test_pairs_trading import config as legacy_config


def config():
    s=legacy_config();n=len(s['y'])
    return {'signal':s,'currency':'USD','priceConvention':'caller_supplied_adjusted_prices_same_currency',
        'terms':{k:{'borrowAvailable':[True]*n,'borrowPerBar':['0.0002']*n,'fundingPerBar':['0.0001']*n} for k in ('y','x')},
        'maxEntryGrossNotional':'10000','slippageBps':'2','requestedAssurance':'none'}


def hand_inputs():
    return dict(y=[10.,10.,12.,11.,13.],x=[4.,4.,5.,6.,5.],
        schedule=[{'decisionBar':0,'entryBar':1,'exitBar':4,'direction':'long_spread','hedgeRatio':2.,'exitReason':'forced_end_of_evaluation'}],
        terms={k:{'borrowAvailable':[True]*5,'borrowPerBar':[.01]*5,'fundingPerBar':[.02]*5} for k in ('y','x')},
        start=0,end=5,fee=.01,slippage=.002,max_gross=100.)


class PairsFinancingTests(unittest.TestCase):
    def test_independent_rational_fixed_quantity_notional_and_cost_reference(self):
        trades,rows=_finance_schedule(**hand_inputs());t=trades[0]
        # q_y=1,q_x=-2; gross=(13-10)-2*(5-4)=1.
        # Entry/exit gross18/23; fees41/100; slippage41/500;
        # borrow(8+10+12)/100=3/10; funding(10+12+11)/50=33/50.
        expected={'entryGrossNotional':F(18),'exitGrossNotional':F(23),'grossPnl':F(1),
                  'entryCost':F(18,100),'exitCost':F(23,100),'entrySlippage':F(18,500),
                  'exitSlippage':F(23,500),'borrowCost':F(3,10),'fundingCost':F(33,50),'netPnl':F(-113,250)}
        for key,value in expected.items():self.assertAlmostEqual(t[key],float(value),delta=1e-13,msg=key)
        self.assertEqual(t['quantities'],{'y':1.,'x':-2.})
        self.assertEqual(t['barsHeld'],3)
        self.assertAlmostEqual(sum(r['netPnl'] for r in rows),float(F(-113,250)),delta=1e-13)
        self.assertEqual([r['borrowCost'] for r in rows],[0.,0.,.08,.1,.12])

    def test_borrow_recall_earns_prior_interval_then_liquidates_once(self):
        args=hand_inputs();args['terms']['x']['borrowAvailable'][3]=False
        trades,rows=_finance_schedule(**args);t=trades[0]
        self.assertEqual((t['exitBar'],t['exitReason'],t['recalledLegs']),(3,'borrow_recalled',['x']))
        self.assertEqual(t['grossPnl'],-3.)
        self.assertAlmostEqual(t['borrowCost'],float(F(18,100)),delta=1e-13)
        self.assertAlmostEqual(t['fundingCost'],float(F(44,100)),delta=1e-13)
        self.assertAlmostEqual(t['netPnl'],float(F(-514,125)),delta=1e-13)
        self.assertEqual(rows[4]['netPnl'],0.)
        args['terms']['x']['borrowAvailable']=[True]*4+[False]
        t=_finance_schedule(**args)[0][0]
        self.assertEqual(t['exitReason'],'forced_end_of_evaluation')

    def test_entry_borrow_and_gross_refusal_create_no_cash_or_replacement(self):
        for kind in ('borrow','exposure'):
            args=hand_inputs()
            if kind=='borrow':args['terms']['x']['borrowAvailable'][1]=False
            else:args['max_gross']=17.99
            trades,rows=_finance_schedule(**args)
            self.assertEqual(len(trades),1)
            self.assertEqual(trades[0]['status'],'refused_'+kind)
            self.assertNotIn('netPnl',trades[0])
            self.assertEqual(sum(r['turnover']+abs(r['netPnl']) for r in rows),0.)
        args=hand_inputs();args['max_gross']=18
        self.assertEqual(_finance_schedule(**args)[0][0]['status'],'simulated_closed')

    def test_negative_and_zero_hedges_finance_actual_signed_legs(self):
        args=hand_inputs();args['schedule'][0]['hedgeRatio']=-2.
        t=_finance_schedule(**args)[0][0]
        self.assertEqual(t['quantities'],{'y':1.,'x':2.})
        self.assertEqual(t['borrowCost'],0.)
        self.assertAlmostEqual(t['fundingCost'],1.26,delta=1e-13)
        self.assertAlmostEqual(t['netPnl'],3.248,delta=1e-13)
        args['schedule'][0]['direction']='short_spread'
        t=_finance_schedule(**args)[0][0]
        self.assertEqual(t['fundingCost'],0.)
        self.assertAlmostEqual(t['borrowCost'],.63,delta=1e-13)
        self.assertAlmostEqual(t['netPnl'],-6.122,delta=1e-13)
        args['schedule'][0].update(direction='long_spread',hedgeRatio=0.)
        args['terms']['x']['borrowAvailable']=[False]*5
        self.assertEqual(_finance_schedule(**args)[0][0]['status'],'simulated_closed')

    def test_zero_terms_reproduce_existing_accepted_schedule_and_net_pnl(self):
        c=config();legacy=pairs_trading(c['signal']);c['slippageBps']='0'
        for t in c['terms'].values():t.update(borrowPerBar=['0']*120,fundingPerBar=['0']*120)
        out=pairs_financing(c)
        self.assertEqual(len(out['trades']),len(legacy['heldOut']['trades']))
        for a,b in zip(out['trades'],legacy['heldOut']['trades']):
            for k in ('decisionBar','entryBar','exitBar','direction','hedgeRatio'):self.assertEqual(a[k],b[k])
            self.assertAlmostEqual(a['netPnl'],b['netPnl'],delta=1e-12)
        self.assertAlmostEqual(out['summary']['netPnl'],legacy['heldOut']['netPnl'],delta=1e-12)

    def test_current_entry_and_recall_availability_recovery_against_real_signal(self):
        c=config();r=pairs_financing(c);t=r['trades'][0];short=next(k for k,q in t['quantities'].items() if q<0)
        c['terms'][short]['borrowAvailable'][t['entryBar']]=False
        r=pairs_financing(c);self.assertEqual(r['summary']['refusedTrades'],1);self.assertEqual(r['summary']['netPnl'],0.)
        c['terms'][short]['borrowAvailable'][t['entryBar']]=True
        c['terms'][short]['borrowAvailable'][t['entryBar']+1]=False
        r=pairs_financing(c);self.assertEqual(r['summary']['recalledTrades'],1)
        self.assertEqual(r['trades'][0]['exitBar'],t['entryBar']+1)
        self.assertEqual(r['signalSource']['schedulePolicy'],'frozen_baseline_no_replacement_after_refusal_or_recall')

    def test_future_prices_do_not_change_earlier_rows_and_delay_is_preserved(self):
        c=config();d=copy.deepcopy(c)
        d['signal']['y'][90:]=[f'{float(v)*1.1:.6f}' for v in d['signal']['y'][90:]]
        a,b=pairs_financing(c),pairs_financing(d)
        self.assertEqual([r for r in a['rows'] if r['bar']<90],[r for r in b['rows'] if r['bar']<90])
        self.assertTrue(all(t['entryBar']>=t['decisionBar']+1 for t in a['trades']))

    def test_bar_trade_identities_input_immutability_and_unsupported_proof(self):
        c=config();before=copy.deepcopy(c);r=pairs_financing(c)
        self.assertEqual(c,before);self.assertEqual(r['modelVersion'],VERSION);self.assertEqual(r['experimentStatus'],'not_run')
        for row in r['rows']:
            self.assertAlmostEqual(row['netPnl'],row['grossPnl']-row['transactionCost']-row['slippageCost']-row['borrowCost']-row['fundingCost'],delta=1e-12)
        self.assertAlmostEqual(r['summary']['netPnl'],sum(t['netPnl'] for t in r['trades'] if t['status']=='simulated_closed'),delta=1e-12)
        c['requestedAssurance']='proof_required';self.assertEqual(pairs_financing(c)['code'],'UNSUPPORTED_CAPABILITY')

    def test_missing_zero_negative_bool_duplicate_and_budget_inputs(self):
        changes=[lambda c:c['terms']['y'].pop('fundingPerBar'),lambda c:c['terms']['y']['borrowAvailable'].__setitem__(71,1),
            lambda c:c['terms']['x']['borrowPerBar'].__setitem__(70,'-0.1'),lambda c:c['terms']['x']['fundingPerBar'].pop(),
            lambda c:c.update(maxEntryGrossNotional='0'),lambda c:c.update(slippageBps='-1'),lambda c:c.update(currency='usd'),
            lambda c:c['signal']['formation'].update(extra=1),lambda c:c['signal']['controlPairs'].append(copy.deepcopy(c['signal']['controlPairs'][0])),
            lambda c:c['signal'].update(requestedAssurance='proof_required'),lambda c:c['signal']['y'].__setitem__(70,'NaN')]
        for mutate in changes:
            c=config();mutate(c)
            with self.assertRaises(NumericalError):pairs_financing(c)
        c=config();c['signal'].update(y=['100']*3000,x=['100']*3000,lookbackBars=1000,evaluation={'start':1000,'end':3000})
        with self.assertRaises(NumericalError) as error:pairs_financing(c)
        self.assertEqual(error.exception.code,'REPLAY_WORK_BOUND')


if __name__=='__main__':unittest.main()
