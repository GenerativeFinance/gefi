import copy,json
from pathlib import Path
import unittest
from gefi_quant.liquidity_stress import liquidity_stress
from gefi_quant.cash import NumericalError
from reference_study import execute,replay


def flow(id,kind,value,date='2024-02-29',account='free'):
    return dict(id=id,currency='USD',settlementDate=date,kind=kind,account=account,amountMinor=str(value),sourceId='source-'+id,collateralId=None)


def asset(pledged=False,date='2024-02-29'):
    return dict(id='bond',currency='USD',faceMinor='100',pledged=pledged,maturityDate=date,monetizationDate=date,fundingSourceId='bond-principal')


def config():
    return dict(currency='USD',minorDigits=2,asOfDate='2024-02-28',horizonEndExclusive='2024-03-03',openingCashMinor='100',openingRestrictedMinor='40',
                flows=[flow('receipt','inflow',50),flow('bill','outflow',80),flow('later','outflow',60,'2024-03-01')],collateral=[],
                scenario=dict(id='s1',ownerId='analyst',sourceId='terms',effectiveDate='2024-02-28',inflowMultiplier='1',outflowMultiplier='1',inflowDelayDays=0,collateralHaircut='0'),
                settlementOrder='inflows_before_outflows',requestedAssurance='none')


class LiquidityTests(unittest.TestCase):
    def test_hand_leap_ladder_and_every_pool_identity(self):
        c=config();r=liquidity_stress(c)
        self.assertEqual([p['date'] for p in r['periods']],['2024-02-28','2024-02-29','2024-03-01','2024-03-02'])
        self.assertEqual([p['free']['closingMinor'] for p in r['periods']],['100','70','10','10'])
        for p in r['periods']:
            for account in ['free','restricted']:
                x=p[account];self.assertEqual(int(x['openingMinor'])+int(x['availableInflowsMinor'])-int(x['paidOutflowsMinor']),int(x['closingMinor']))
        self.assertEqual(r['closingRestrictedMinor'],'40')
        self.assertIsNone(r['regulatory']['LCR']);self.assertIsNone(r['regulatory']['NSFR'])

    def test_clustered_obligations_stop_before_indivisible_unfunded_payment(self):
        c=config();c['flows']=[flow('a','outflow',80),flow('b','outflow',40)]
        r=liquidity_stress(c)
        self.assertEqual(r['firstUnmetObligation']['gapMinor'],'20')
        self.assertEqual(r['firstUnmetObligation']['id'],'b')
        self.assertEqual(r['closingFreeMinor'],'20')
        self.assertEqual(r['periods'][-1]['free']['paidOutflowsMinor'],'80')
        self.assertEqual(r['daysCovered'],1)
        self.assertEqual([x['id'] for x in r['unprocessedEvents']],['b'])

    def test_delayed_inflow_and_within_day_order_are_explicit(self):
        c=config();c['flows']=[flow('receipt','inflow',50),flow('bill','outflow',120)]
        self.assertEqual(liquidity_stress(c)['closingFreeMinor'],'30')
        c['scenario']['inflowDelayDays']=1;r=liquidity_stress(c)
        self.assertEqual(r['firstUnmetObligation']['gapMinor'],'20')
        self.assertEqual(r['firstUnmetObligation']['date'],'2024-02-29')
        c=config();c['openingCashMinor']='0';c['flows']=[flow('i','inflow',50),flow('o','outflow',50)]
        self.assertIsNone(liquidity_stress(c)['firstUnmetObligation'])
        c['settlementOrder']='outflows_before_inflows'
        self.assertEqual(liquidity_stress(c)['firstUnmetObligation']['gapMinor'],'50')

    def test_pledged_late_and_once_only_collateral_capacity(self):
        c=config();c['openingCashMinor']='0';c['flows']=[flow('o','outflow',50)];c['collateral']=[asset(True)]
        self.assertEqual(liquidity_stress(c)['firstUnmetObligation']['gapMinor'],'50')
        c['collateral']=[asset()];c['scenario']['collateralHaircut']='0.2'
        r=liquidity_stress(c);self.assertEqual(r['closingFreeMinor'],'30');self.assertEqual(r['collateral'][0]['state'],'monetized_once')
        c['collateral']=[asset(date='2024-03-05')]
        r=liquidity_stress(c);self.assertEqual(r['collateral'][0]['state'],'after_horizon');self.assertEqual(r['closingFreeMinor'],'0')
        c['collateral']=[asset(),asset()]
        with self.assertRaises(NumericalError):liquidity_stress(c)
        c['collateral'][1]['id']='other'
        with self.assertRaises(NumericalError):liquidity_stress(c)
        c['collateral']=[asset()];c['flows'][0]['collateralId']='bond'
        with self.assertRaises(NumericalError):liquidity_stress(c)

    def test_restricted_release_adverse_coefficients_and_rounding(self):
        c=config();c['openingCashMinor']='0';c['flows']=[flow('r','release_restricted',30,account='restricted'),flow('o','outflow',20)]
        r=liquidity_stress(c);self.assertEqual((r['closingFreeMinor'],r['closingRestrictedMinor']),('10','10'))
        c=config();c['flows']=c['flows'][:2];c['scenario'].update(inflowMultiplier='0.5',outflowMultiplier='1.5')
        self.assertEqual(liquidity_stress(c)['closingFreeMinor'],'5')
        c['openingCashMinor']='0';c['flows']=[flow('i','inflow',5),flow('o','outflow',1)]
        r=liquidity_stress(c);self.assertEqual(r['closingFreeMinor'],'0');self.assertEqual(r['periods'][1]['free']['availableInflowsMinor'],'2')
        c['flows']=[];a=asset();a['faceMinor']='3';c['collateral']=[a];c['scenario'].update(inflowMultiplier='1',collateralHaircut='0.5')
        self.assertEqual(liquidity_stress(c)['closingFreeMinor'],'1')

    def test_zero_invalid_boundaries_overflow_and_input_immutability(self):
        c=config();c['openingCashMinor']='0';c['flows']=[flow('zero','outflow',0)];before=copy.deepcopy(c)
        self.assertEqual(liquidity_stress(c)['closingFreeMinor'],'0');self.assertEqual(c,before)
        for key,val in [('openingCashMinor','-1'),('asOfDate','2023-02-29'),('settlementOrder','unknown')]:
            x=config();x[key]=val
            with self.assertRaises(NumericalError):liquidity_stress(x)
        c=config();c['scenario']['effectiveDate']='2024-03-01'
        with self.assertRaises(NumericalError):liquidity_stress(c)
        c=config();c['scenario']['inflowMultiplier']='NaN'
        with self.assertRaises(NumericalError):liquidity_stress(c)
        c=config();c['openingCashMinor']='9223372036854775807'
        with self.assertRaises(NumericalError):liquidity_stress(c)
        c=config();c['requestedAssurance']='proof_required';self.assertEqual(liquidity_stress(c)['code'],'UNSUPPORTED_CAPABILITY')

    def test_independent_references_and_complete_replay(self):
        spec=json.loads(Path(__file__).with_name('reference_studies').joinpath('liquidity-2026-12-03-inputs.json').read_text())
        self.assertEqual(len(execute(spec)),10);self.assertEqual(len(replay('liquidity-2026-12-03')),10)
