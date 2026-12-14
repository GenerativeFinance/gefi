"""Exact signed-price, currency/unit, cutoff and monetary-rounding references."""
import copy
from fractions import Fraction as F
import unittest

from gefi_quant.futures_calendar_marks import VERSION,COSTS,futures_calendar_marks
from gefi_quant.cash import NumericalError


def config():
    c={'currency':'USD','minorDigits':2,'underlyingId':'synthetic-oil','underlyingUnit':'bbl',
        'entryDate':'2026-12-07','exitDate':'2026-12-09','maxAbsUnderlyingUnits':'10000',
        'costs':dict(zip(COSTS,['40','40','8','0','0','0'])),'requestedAssurance':'none'}
    shared={'underlyingId':c['underlyingId'],'underlyingUnit':c['underlyingUnit'],'currency':'USD','multiplier':'1000','priceBasis':'tradable_contract_price'}
    c['near']={**shared,'contractId':'near','sourceId':'synthetic-near','quantity':-1,'entryPrice':'70','exitPrice':'70.50',
        'expiryDate':'2026-12-31','deliveryStart':'2027-01-01','deliveryEnd':'2027-01-31','exitBeforeDate':'2026-12-20'}
    c['far']={**shared,'contractId':'far','sourceId':'synthetic-far','quantity':1,'entryPrice':'71','exitPrice':'72.30',
        'expiryDate':'2027-01-31','deliveryStart':'2027-02-01','deliveryEnd':'2027-02-28','exitBeforeDate':'2027-01-20'}
    return c


def exact(x):return F(int(x['numerator']),int(x['denominator']))


class FuturesCalendarMarksTests(unittest.TestCase):
    def test_independent_positive_price_reference_and_complete_money_identity(self):
        out=futures_calendar_marks(config());s=out['summary']
        # -1000*(70.50-70)+1000*(72.30-71) = -500+1300=800;
        # four .02 crossing costs/unit and four2USD fees =80+8=88, net712.
        self.assertEqual(exact(out['legs']['near']['grossPnlMajor']),-500)
        self.assertEqual(exact(out['legs']['far']['grossPnlMajor']),1300)
        self.assertEqual((exact(s['exactGrossMajor']),exact(s['exactCostsMajor']),exact(s['exactNetMajor'])),(800,88,712))
        self.assertEqual((s['roundedGrossMinor'],s['roundedCostsMinor'],s['roundedNetMinor']),('80000','8800','71200'))
        self.assertEqual(exact(out['spreadChangePerUnit']),F(4,5))
        self.assertEqual(out['entryCurve']['logCarry']['status'],'available')
        self.assertEqual((out['expiryGapDays'],out['holdingDays']),(31,2))
        self.assertEqual(out['modelVersion'],VERSION)

    def test_negative_and_zero_marks_are_retained_without_log_shift_or_omission(self):
        c=config();c['near'].update(entryPrice='-37.63',exitPrice='-30');c['far'].update(entryPrice='20',exitPrice='21')
        out=futures_calendar_marks(c)
        self.assertEqual(exact(out['entryCurve']['spreadPerUnit']),F(5763,100))
        self.assertEqual(exact(out['exitCurve']['spreadPerUnit']),51)
        self.assertEqual(exact(out['summary']['exactGrossMajor']),-6630)
        self.assertEqual(exact(out['summary']['exactNetMajor']),-6718)
        for curve in ('entryCurve','exitCurve'):
            self.assertEqual(out[curve]['logCarry'],{'status':'unavailable','value':None,'reason':'NONPOSITIVE_FUTURES_PRICE'})
        c['near'].update(entryPrice='0',exitPrice='0');out=futures_calendar_marks(c)
        self.assertEqual(exact(out['entryCurve']['spreadPerUnit']),20)
        self.assertIsNone(out['entryCurve']['logCarry']['value'])
        c['near'].update(entryPrice='-20');c['far']['entryPrice']='-10'
        self.assertIsNone(futures_calendar_marks(c)['entryCurve']['logCarry']['value']) # positive ratio alone is not enough

    def test_half_even_each_leg_rounding_is_reported_and_reconciles_for_both_directions(self):
        c=config();c['near'].update(multiplier='1',entryPrice='0',exitPrice='0.005')
        c['far'].update(multiplier='1',entryPrice='1',exitPrice='1.015');c['costs']={k:'0' for k in COSTS}
        out=futures_calendar_marks(c);s=out['summary']
        self.assertEqual((out['legs']['near']['roundedPnlMinor'],out['legs']['far']['roundedPnlMinor']),('0','2'))
        self.assertEqual(exact(s['exactNetMajor']),F(1,100));self.assertEqual(s['roundedNetMinor'],'2')
        self.assertEqual(exact(s['roundingResidualMinor']),1) # visible line rounding, never a balancing plug
        c['near']['quantity']=1;c['far']['quantity']=-1
        s=futures_calendar_marks(c)['summary'];self.assertEqual(s['roundedNetMinor'],'-2');self.assertEqual(exact(s['roundingResidualMinor']),-1)

    def test_explicit_cost_components_round_individually_and_missing_is_not_zero(self):
        c=config();c['near'].update(multiplier='1',entryPrice='0',exitPrice='0')
        c['far'].update(multiplier='1',entryPrice='1',exitPrice='1');c['costs']={k:'0' for k in COSTS}
        c['costs'].update(feesMajor='0.015',slippageMajor='0.005')
        out=futures_calendar_marks(c);self.assertEqual(out['costs']['feesMajor']['roundedMinor'],'2')
        self.assertEqual(out['costs']['slippageMajor']['roundedMinor'],'0');self.assertEqual(out['summary']['roundedNetMinor'],'-2')
        c['costs'].pop('marginFundingMajor')
        with self.assertRaises(NumericalError):futures_calendar_marks(c)

    def test_quantity_multiplier_mismatch_refuses_then_balanced_integer_quantities_recover(self):
        c=config();c['near']['multiplier']='500'
        with self.assertRaises(NumericalError) as e:futures_calendar_marks(c)
        self.assertEqual(e.exception.code,'UNIT_MISMATCH')
        c['near']['quantity']=-2;out=futures_calendar_marks(c)
        self.assertEqual(exact(out['summary']['exactGrossMajor']),800)
        c['maxAbsUnderlyingUnits']='999'
        with self.assertRaises(NumericalError) as e:futures_calendar_marks(c)
        self.assertEqual(e.exception.code,'UNDERLYING_EXPOSURE_LIMIT')

    def test_exclusive_exit_cutoff_and_delivery_boundaries_are_enforced(self):
        c=config();c['near']['exitBeforeDate']=c['exitDate']
        with self.assertRaises(NumericalError):futures_calendar_marks(c)
        c['near']['exitBeforeDate']='2026-12-10';self.assertEqual(futures_calendar_marks(c)['holdingDays'],2)
        c['far']['deliveryStart']=c['near']['deliveryEnd']
        with self.assertRaises(NumericalError) as e:futures_calendar_marks(c)
        self.assertEqual(e.exception.code,'DELIVERY_WINDOW_OVERLAP')

    def test_leap_day_and_actual_365_fixed_denominator_are_explicit(self):
        c=config();c.update(entryDate='2028-02-28',exitDate='2028-02-29')
        c['near'].update(exitBeforeDate='2028-03-20',expiryDate='2028-03-31',deliveryStart='2028-04-01',deliveryEnd='2028-04-30')
        c['far'].update(exitBeforeDate='2028-04-20',expiryDate='2028-04-30',deliveryStart='2028-05-01',deliveryEnd='2028-05-31')
        out=futures_calendar_marks(c);self.assertEqual((out['holdingDays'],out['expiryGapDays']),(1,30))
        self.assertEqual(out['dayCount'],'ACT/365F')
        self.assertEqual(exact(out['entryCurve']['priceSlopePerCalendarYear']),F(365,30))
        c['exitDate']='2027-02-29'
        with self.assertRaises(NumericalError):futures_calendar_marks(c)

    def test_invalid_context_missing_bool_negative_cost_and_adjusted_prices_refused(self):
        mutations=[lambda c:c['far'].update(currency='EUR'),lambda c:c['far'].update(underlyingUnit='mmbtu'),
            lambda c:c['far'].update(underlyingId='other'),lambda c:c['near'].update(priceBasis='back_adjusted_continuous'),
            lambda c:c['near'].update(quantity=True),lambda c:c['near'].update(quantity=0),lambda c:c['costs'].update(feesMajor='-1'),
            lambda c:c.update(maxAbsUnderlyingUnits='0'),lambda c:c['far'].update(entryPrice=None),lambda c:c['near'].update(entryPrice='NaN'),
            lambda c:c.update(extra=True),lambda c:c['far'].update(extra=True)]
        for mutate in mutations:
            c=config();mutate(c)
            with self.assertRaises(NumericalError):futures_calendar_marks(c)

    def test_immutability_rounding_identities_and_trade_permission_never_inferred(self):
        c=config();before=copy.deepcopy(c);out=futures_calendar_marks(c);self.assertEqual(c,before)
        s=out['summary'];self.assertEqual(int(s['roundedNetMinor']),int(s['roundedGrossMinor'])-int(s['roundedCostsMinor']))
        self.assertEqual(exact(s['unitResidual']),0);self.assertEqual(exact(s['grossIdentityResidualMajor']),0)
        self.assertEqual(out['executionAvailability'],'unavailable_contract_marks_only')
        self.assertEqual(out['marginAvailability'],'unavailable_not_assessed');self.assertEqual(out['experimentStatus'],'not_run')
        c['requestedAssurance']='proof_required';self.assertEqual(futures_calendar_marks(c)['code'],'UNSUPPORTED_CAPABILITY')


if __name__=='__main__':unittest.main()
