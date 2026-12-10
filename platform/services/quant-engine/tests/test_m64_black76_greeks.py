"""Independent high-precision derivatives and fixed-context scenario accounting."""
import copy
import hashlib
import json
import math
from pathlib import Path
import unittest

from gefi_quant.black76_greeks import VERSION,GREEKS,black76_greeks
from gefi_quant.vol_arb import greeks as legacy_greeks
from gefi_quant.cash import NumericalError
from gefi_quant.quote_iv import black_forward_price

REFERENCE=Path(__file__).with_name('reference_studies')/'black76-greeks-independent-2026-12-07.json'
REFERENCE_SHA='2e9c913f8af27030692ec36f2eab29e46a89414c9134e7a48a8df2b5fdda6b8a'


def config(**changes):
    c={'currency':'USD','forward':'100','strike':'100','discountFactor':'0.95','yearFraction':'1',
        'volatility':'0.2','optionType':'call','contractMultiplier':'100','quantity':'2',
        'scenarios':[{'id':'same','forwardShift':'0','volatilityShift':'0','costPerUnit':'0.01'},
                     {'id':'down_wider','forwardShift':'-0.1','volatilityShift':'0.05','costPerUnit':'0.01'}],
        'requestedAssurance':'none'}
    c.update(changes);return c


class Black76GreekTests(unittest.TestCase):
    def test_seventy_two_frozen_high_precision_price_and_derivative_references(self):
        raw=REFERENCE.read_bytes();self.assertEqual(hashlib.sha256(raw).hexdigest(),REFERENCE_SHA)
        oracle=json.loads(raw);self.assertEqual((oracle['engineVersion'],oracle['decimalDigits']),('1.3.0',80))
        self.assertEqual(len(oracle['cases']),12)
        for case in oracle['cases']:
            c=config(**case['input']);out=black76_greeks(c)
            for field,text in case['expected80Digits'].items():
                actual=out['pricePerUnit'] if field=='pricePerUnit' else out['greeksPerUnit'][field]
                expected=float(text);tol=oracle['tolerances']
                self.assertTrue(math.isclose(actual,expected,rel_tol=tol['priceRelative' if field=='pricePerUnit' else 'greekRelative'],abs_tol=tol['absolute']),
                                (case['id'],field,expected,actual))
            self.assertEqual(out['greekStatus'],'computed')
        self.assertEqual(sum(c['directPayoffQuadrature80Digits'] is not None for c in oracle['cases']),4)

    def test_direct_put_tail_preserves_nonzero_delta_lost_by_legacy_subtraction(self):
        c=config(forward='600',optionType='put',scenarios=[]);out=black76_greeks(c)
        old=legacy_greeks(600,100,.95,1,.2,'put')['deltaForward']
        self.assertEqual(old,0.)
        self.assertLess(out['greeksPerUnit']['deltaForward'],0.)
        self.assertGreater(out['greeksPerUnit']['deltaForward'],-1e-18)
        self.assertEqual(out['precisionWarnings'],[])
        c['forward']='1000000';c['volatility']='0.000001'
        self.assertEqual(black76_greeks(c)['precisionWarnings'],['binary64_normal_tail_underflow'])

    def test_put_call_pv_and_derivative_parity(self):
        for f in ('20','100','600'):
            call=black76_greeks(config(forward=f,optionType='call',scenarios=[]))
            put=black76_greeks(config(forward=f,optionType='put',scenarios=[]))
            self.assertAlmostEqual(call['pricePerUnit']-put['pricePerUnit'],.95*(float(f)-100),delta=1e-12)
            self.assertAlmostEqual(call['greeksPerUnit']['deltaForward']-put['greeksPerUnit']['deltaForward'],.95,delta=1e-15)
            for key in ('gammaForward','vegaPerUnitVol','thetaPerYearFixedForwardDiscount'):
                self.assertEqual(call['greeksPerUnit'][key],put['greeksPerUnit'][key])

    def test_double_finite_differences_check_all_five_derivative_conventions(self):
        g=black76_greeks(config(scenarios=[]))['greeksPerUnit']
        price=lambda f=100.,d=.95,t=1.,v=.2:black_forward_price(f,100.,d,t,v,'call')
        h=.01
        expected={'deltaForward':(price(f=100+h)-price(f=100-h))/(2*h),
            'gammaForward':(price(f=100+h)-2*price()+price(f=100-h))/(h*h),
            'vegaPerUnitVol':(price(v=.20001)-price(v=.19999))/.00002,
            'thetaPerYearFixedForwardDiscount':-(price(t=1.0001)-price(t=.9999))/.0002,
            'discountFactorSensitivity':(price(d=.95001)-price(d=.94999))/.00002}
        for key,value in expected.items():self.assertTrue(math.isclose(g[key],value,rel_tol=1e-5,abs_tol=1e-10),(key,g[key],value))

    def test_boundary_intrinsic_unavailable_greeks_and_zero_position(self):
        for key in ('yearFraction','volatility'):
            c=config(forward='120',**{key:'0'});out=black76_greeks(c)
            self.assertEqual(out['pricePerUnit'],19.)
            self.assertEqual(out['greekStatus'],'unavailable_at_zero_time_or_volatility')
            self.assertTrue(all(v is None for v in out['greeksPerUnit'].values()))
            self.assertTrue(all(s['hedgedNetPnl'] is None for s in out['scenarios']))
            c['quantity']='0';out=black76_greeks(c)
            self.assertTrue(all(v==0 for v in out['positionGreeks'].values()))
            self.assertTrue(all(s['hedgedNetPnl']==0 for s in out['scenarios']))

    def test_position_scale_signed_hedge_and_adverse_cost_are_separate(self):
        c=config(quantity='-2');out=black76_greeks(c)
        for key in GREEKS:self.assertEqual(out['positionGreeks'][key],-200*out['greeksPerUnit'][key])
        same=out['scenarios'][0]
        self.assertEqual((same['positionOptionPnl'],same['fixedInitialPvDeltaHedgePnl'],same['transactionCost'],same['hedgedNetPnl']),(0.,0.,2.,-2.))
        shock=out['scenarios'][1]
        self.assertAlmostEqual(shock['fixedInitialPvDeltaHedgePnl'],-out['positionGreeks']['deltaForward']*(90-100),delta=1e-12)
        self.assertAlmostEqual(shock['hedgedNetPnl'],shock['positionOptionPnl']+shock['fixedInitialPvDeltaHedgePnl']-shock['transactionCost'],delta=1e-12)

    def test_missing_zero_negative_invalid_duplicate_and_immutable_inputs(self):
        changes=[lambda c:c.pop('quantity'),lambda c:c.update(forward='0'),lambda c:c.update(discountFactor='-1'),
            lambda c:c.update(volatility=None),lambda c:c.update(yearFraction=True),lambda c:c.update(contractMultiplier='0'),
            lambda c:c.update(optionType='american'),lambda c:c.update(currency='usd'),lambda c:c.update(volatility='NaN'),
            lambda c:c['scenarios'][0].update(extra=1),lambda c:c['scenarios'][0].update(costPerUnit='-1'),
            lambda c:c['scenarios'][0].update(volatilityShift='-1'),lambda c:c['scenarios'].append(copy.deepcopy(c['scenarios'][0])),
            lambda c:c.update(scenarios=c['scenarios']*9)]
        for mutate in changes:
            c=config();mutate(c)
            with self.assertRaises(NumericalError):black76_greeks(c)
        c=config();before=copy.deepcopy(c);out=black76_greeks(c)
        self.assertEqual(c,before);self.assertEqual(out['modelVersion'],VERSION);self.assertEqual(out['experimentStatus'],'not_run')
        c['requestedAssurance']='proof_required';self.assertEqual(black76_greeks(c)['code'],'UNSUPPORTED_CAPABILITY')


if __name__=='__main__':unittest.main()
