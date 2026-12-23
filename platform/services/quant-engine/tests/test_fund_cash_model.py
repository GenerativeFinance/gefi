"""Independent fund cash, fee, NAV and irregular-date return references."""
from copy import deepcopy
from datetime import date,timedelta
from decimal import Decimal,localcontext
from fractions import Fraction as F
import unittest
from unittest.mock import patch
from gefi_quant.cash import NumericalError
from gefi_quant.fund_cash_model import fund_cash_model
from gefi_quant.fund_cash import fund_cash_flow


def config():
    periods=[]
    for a,b,call,portfolio,lp in [('2025-01-01','2026-01-01','10500','0','0'),('2026-01-01','2027-01-01','0','12000','11500')]:
        periods.append({'startDate':a,'endExclusive':b,'ordinaryCallMinor':call,'recallCallMinor':'0','expensesMinor':'0',
            'portfolioDistributionsMinor':portfolio,'lpDistributionsMinor':lp,'recallableLpDistributionsMinor':'0','retainedForRecyclingMinor':'0'})
    return {'mode':'deterministic','plan':{'currency':'USD','minorDigits':2,'startDate':'2025-01-01',
        'investmentPeriodEndExclusive':'2027-01-01','recyclingEndExclusive':'2027-01-01','recyclingLimitMinor':'0',
        'allocationPolicy':'remaining_uncalled_commitment_and_original_commitment_distributions','openingPolicy':'new_fund_zero_prior_activity',
        'lps':[{'id':'LP-A','commitmentMinor':'100000','callFulfillmentPpm':1_000_000}], 'periods':periods},
        'postingDates':['2025-01-01','2026-01-01'],
        'investmentDetails':[{'id':'initial-A','companyId':'A','kind':'initial','periodIndex':0,'amountMinor':'10000','recycledMinor':'0'}],
        'feeTerms':{'id':'fixture-explicit','version':'1','method':'explicit_amounts','annualRatePpm':None,'amountsMinor':['500','500']},
        'minimumLiquidityMinor':['0','0'],
        'valuation':{'date':'2027-01-01','sourceId':'fixture-marks','portfolioNavMinor':'0','otherAssetsMinor':'0','accruedLiabilitiesMinor':'0','accruedCarryMinor':'0'},
        'timing':None}


def q(r):return F(int(r['numerator']),int(r['denominator']))


def oracle(c):
    # Independent aggregate equations from the declared authored fixtures; one
    # LP. No accepted allocation, return, fee or NAV helper. Fraction.__round__
    # is Python's independent exact ties-to-even rational operation.
    commitments=sum(int(lp['commitmentMinor']) for lp in c['plan']['lps'])
    cash=called=paid_total=recycling=0;rows=[]
    for i,p in enumerate(c['plan']['periods']):
        if c['feeTerms']['method']=='explicit_amounts':fee=F(int(c['feeTerms']['amountsMinor'][i]))
        else:fee=F(commitments*c['feeTerms']['annualRatePpm']*(date.fromisoformat(p['endExclusive'])-date.fromisoformat(p['startDate'])).days,365_000_000)
        investments=sum(int(d['amountMinor']) for d in c['investmentDetails'] if d['periodIndex']==i)
        requested=int(p['ordinaryCallMinor'])+int(p['recallCallMinor'])
        paid=round(F(requested*c['plan']['lps'][0]['callFulfillmentPpm'],1_000_000));called+=int(p['ordinaryCallMinor']);paid_total+=paid
        cash+=paid+int(p['portfolioDistributionsMinor'])-investments-round(fee)-int(p['expensesMinor'])-int(p['lpDistributionsMinor'])
        recycled=sum(int(d['recycledMinor']) for d in c['investmentDetails'] if d['periodIndex']==i)
        recycling+=int(p['retainedForRecyclingMinor'])-recycled
        rows.append({'feesMinor':str(round(fee)),'closingCashMinor':str(cash),
            'paidCallsMinor':str(paid),'uncalledOriginalCommitmentMinor':str(commitments-called),
            'unpaidCallsMinor':str(called-paid_total),'unfundedOriginalCommitmentMinor':str(commitments-paid_total),
            'recyclingReserveMinor':str(recycling),'fundingGapMinor':str(max(0,recycling+int(c['minimumLiquidityMinor'][i])-cash))})
    v=c['valuation'];nav=int(v['portfolioNavMinor'])+int(v['otherAssetsMinor'])+cash-int(v['accruedLiabilitiesMinor'])-int(v['accruedCarryMinor'])
    return rows,nav


class FundCashModelTests(unittest.TestCase):
    def test_gross_net_irregular_dates_and_exact_cash_bridge(self):
        c=config();before=deepcopy(c);r=fund_cash_model(c);self.assertEqual(c,before)
        rows,nav=oracle(c)
        for actual,expected in zip(r['cashFlowTable'],rows):
            for key,v in expected.items():self.assertEqual(actual[key],v)
        self.assertEqual(r['navBridge']['netAssetValueMinor'],str(nav));self.assertEqual(nav,0)
        gross,net=r['returns']['gross'],r['returns']['net']
        self.assertEqual(q(gross['tvpi']),F(6,5));self.assertEqual(q(net['tvpi']),F(23,21))
        self.assertEqual(gross['moic'],gross['tvpi']);self.assertEqual(net['moic'],net['tvpi'])
        self.assertAlmostEqual(gross['irr']['annualRate'],.2,places=11);self.assertAlmostEqual(net['irr']['annualRate'],F(2,21),places=11)
        self.assertEqual(r['lpPlan']['endingUnfundedOriginalCommitmentMinor'],'89500')
        self.assertEqual(r['liquidity']['planStatus'],'funded_plan')
        c['postingDates'][1]='2026-04-07';r=fund_cash_model(c)
        days=(date(2026,4,7)-date(2025,1,1)).days
        with localcontext() as ctx:
            ctx.prec=80;expected=(Decimal('1.2').ln()*Decimal(365)/days).exp()-1
        self.assertLess(abs(Decimal(str(r['returns']['gross']['irr']['annualRate']))-expected),Decimal('1e-12'))

    def test_fee_act365f_leap_year_and_half_even_are_independent(self):
        c=config();c['plan']['startDate']='2024-01-01';c['plan']['periods'][0]['startDate']='2024-01-01';c['postingDates'][0]='2024-01-01'
        # First original period covers731days, which is outside accepted bounds.
        with self.assertRaises(NumericalError):fund_cash_model(c)
        c=config();c['plan']['startDate']='2024-01-01';c['plan']['periods'][0].update(startDate='2024-01-01',endExclusive='2025-01-01')
        c['plan']['periods'][1].update(startDate='2025-01-01',endExclusive='2026-01-01');c['postingDates']=['2024-02-29','2025-01-01'];c['valuation']['date']='2026-01-01'
        c['feeTerms'].update(method='original_commitment_ACT365F',annualRatePpm=20000,amountsMinor=None)
        r=fund_cash_model(c);self.assertEqual(q(r['fees'][0]['exactMinor']),F(2000*366,365));self.assertEqual(r['fees'][0]['postedMinor'],'2005')
        # Exactly .5 and1.5 minor units under a full365day fee period.
        for n,expected in [('25','0'),('75','2')]:
            d=config();d['plan']['lps'][0]['commitmentMinor']=n;d['plan']['periods'][0]['ordinaryCallMinor']='0';d['investmentDetails']=[]
            d['feeTerms'].update(method='original_commitment_ACT365F',annualRatePpm=20000,amountsMinor=None)
            self.assertEqual(fund_cash_model(d)['fees'][0]['postedMinor'],expected)

    def test_nav_bridge_separates_portfolio_cash_other_assets_and_liabilities(self):
        c=config();c['valuation'].update(portfolioNavMinor='2500',otherAssetsMinor='400',accruedLiabilitiesMinor='300',accruedCarryMinor='200')
        r=fund_cash_model(c);self.assertEqual(r['navBridge']['netAssetValueMinor'],'2400')
        self.assertEqual(q(r['returns']['gross']['rvpi']),F(1,4));self.assertEqual(q(r['returns']['net']['rvpi']),F(8,35))
        c['valuation']['accruedLiabilitiesMinor']='9000';r=fund_cash_model(c)
        self.assertEqual(r['navBridge']['netAssetValueMinor'],'-6300');self.assertEqual(r['returns']['net']['tvpi']['status'],'unavailable')
        self.assertEqual(r['returns']['net']['irr']['reason'],'negative_fund_nav_requires_liability_allocation')

    def test_reserves_defaults_negative_cash_zero_paid_and_missing_distributions(self):
        c=config();c['minimumLiquidityMinor']=['100','0'];r=fund_cash_model(c)
        self.assertEqual(r['cashFlowTable'][0]['fundingGapMinor'],'100');self.assertEqual(r['liquidity']['planStatus'],'unfunded_plan')
        c['plan']['lps'][0]['callFulfillmentPpm']=0;r=fund_cash_model(c)
        self.assertEqual(r['cashFlowTable'][0]['closingCashMinor'],'-10500');self.assertEqual(r['cashFlowTable'][0]['unpaidCallsMinor'],'10500')
        self.assertEqual(r['lpPlan']['endingUnfundedOriginalCommitmentMinor'],'100000');self.assertEqual(r['returns']['net']['dpi']['reason'],'zero_paid_in')
        c=config();c['plan']['periods'][1].update(portfolioDistributionsMinor='0',lpDistributionsMinor='0');r=fund_cash_model(c)
        self.assertEqual(r['cashFlowTable'][1]['closingCashMinor'],'-500');self.assertEqual(r['liquidity']['maxFundingGapMinor'],'500')

    def test_follow_on_and_recycling_are_counted_once(self):
        c=config();p=c['plan']['periods'][1];p.update(portfolioDistributionsMinor='12000',lpDistributionsMinor='5000',retainedForRecyclingMinor='6000')
        c['plan']['recyclingLimitMinor']='3000';c['investmentDetails'].append({'id':'follow-A','companyId':'A','kind':'follow_on','periodIndex':1,'amountMinor':'3000','recycledMinor':'3000'})
        r=fund_cash_model(c);self.assertEqual(r['cashFlowTable'][1]['closingCashMinor'],'3500')
        self.assertEqual(r['cashFlowTable'][1]['recyclingReserveMinor'],'3000');self.assertEqual(r['cashFlowTable'][1]['fundingGapMinor'],'0')
        self.assertEqual(r['lpPlan']['endingUnfundedOriginalCommitmentMinor'],'89500')
        self.assertEqual(r['lpPlan']['periods'][-1]['cumulativeRecycledInvestmentMinor'],'3000')

    def test_nonconventional_irr_keeps_both_analytical_roots_unselected(self):
        c=config();c['feeTerms']['amountsMinor']=['0','0'];c['plan']['periods'][0]['ordinaryCallMinor']='10000'
        c['plan']['periods'][1].update(ordinaryCallMinor='13200',portfolioDistributionsMinor='23000',lpDistributionsMinor='23000')
        c['investmentDetails'].append({'id':'late-A','companyId':'A','kind':'follow_on','periodIndex':1,'amountMinor':'13200','recycledMinor':'0'})
        # Create a third annual period so the negative investment occurs after
        # the positive exit, with exact roots10% and20% on -100,+230,-132.
        p=deepcopy(c['plan']['periods'][1]);p.update(startDate='2027-01-01',endExclusive='2028-01-01',portfolioDistributionsMinor='0',lpDistributionsMinor='0')
        c['plan']['periods'][1]['ordinaryCallMinor']='0';c['investmentDetails'][-1]['periodIndex']=2
        c['plan']['periods'].append(p);c['plan']['investmentPeriodEndExclusive']='2028-01-01';c['plan']['recyclingEndExclusive']='2028-01-01'
        c['feeTerms']['amountsMinor'].append('0');c['postingDates'].append('2027-01-01');c['minimumLiquidityMinor'].append('0');c['valuation']['date']='2028-01-01'
        r=fund_cash_model(c)
        for rate in (F(1,10),F(1,5)):self.assertEqual(-100+230/(1+rate)-132/(1+rate)**2,0)
        self.assertEqual(r['returns']['gross']['irr']['reason'],'nonconventional_cashflows_require_all_root_method')

    def test_seeded_dates_late_exits_population_and_seed_identity(self):
        c=config();c.update(mode='seeded_timing',timing={'seed':'9007199254740993','scenarioCount':4,
            'investmentDelays':[{'delayPeriods':0,'weight':'1'}],
            'distributionDelays':[{'delayPeriods':1,'weight':'1'}],'quantiles':['0.5','1']})
        before=deepcopy(c);r=fund_cash_model(c);self.assertEqual(c,before);self.assertEqual(r,fund_cash_model(c))
        self.assertEqual(r['timing']['generator']['seed'],'9007199254740993');self.assertEqual(r['timing']['feasibleScenarioCount'],4)
        for s in r['scenarios']:
            self.assertEqual(s['beyondTerm']['droppedPortfolioDistributionsMinor'],'12000');self.assertEqual(s['liquidity']['maxFundingGapMinor'],'500')
            self.assertEqual(s['returns']['reason'],'terminal_marks_not_bound_to_timing_scenario')
        self.assertEqual(r['timing']['callDateDistributions'][0]['outcomes'][0]['frequency'],{'numerator':'1','denominator':'1'})
        c['timing']['seed']='9007199254740992';self.assertNotEqual(fund_cash_model(c)['configurationSha256'],r['configurationSha256'])
        # Independent counterexample: the initial purchase is delayed beyond
        # the retained follow-on. All such draws must remain visibly infeasible.
        c=config();c['plan']['periods'][1]['portfolioDistributionsMinor']='0';c['plan']['periods'][1]['lpDistributionsMinor']='0'
        c['investmentDetails'].append({'id':'follow','companyId':'A','kind':'follow_on','periodIndex':1,'amountMinor':'100','recycledMinor':'0'})
        c.update(mode='seeded_timing',timing={'seed':'1','scenarioCount':32,'investmentDelays':[{'delayPeriods':0,'weight':'0.5'},{'delayPeriods':2,'weight':'0.5'}],
            'distributionDelays':[{'delayPeriods':0,'weight':'1'}],'quantiles':['0.5']})
        r=fund_cash_model(c)
        crossed=[s for s in r['scenarios'] if s['sampledDelayPeriods'][:2]==[2,0]]
        self.assertTrue(crossed)
        for s in crossed:self.assertEqual(s['errorCode'],'FOLLOW_ON_BEFORE_INITIAL');self.assertIsNone(s['cashFlowTable'])

    def test_invalid_missing_currency_dates_fee_conflicts_and_input_immutability(self):
        changes=[lambda c:c.pop('valuation'),lambda c:c['plan'].update(currency='eur'),lambda c:c['postingDates'].__setitem__(0,'2026-01-01'),
            lambda c:c['valuation'].update(date='2026-12-31'),lambda c:c['feeTerms'].update(annualRatePpm=20000),
            lambda c:c['investmentDetails'][0].update(amountMinor='-1'),lambda c:c['investmentDetails'][0].update(kind='follow_on'),
            lambda c:c['investmentDetails'].append(deepcopy(c['investmentDetails'][0])),lambda c:c['minimumLiquidityMinor'].__setitem__(0,'-1'),
            lambda c:c['plan']['periods'][0].update(recallCallMinor='1')]
        for change in changes:
            c=config();change(c);before=deepcopy(c)
            with self.assertRaises(NumericalError):fund_cash_model(c)
            self.assertEqual(c,before)
        with patch('gefi_quant.fund_cash_model.MAX_OUTPUT_BYTES',1):
            with self.assertRaises(NumericalError) as error:fund_cash_model(config())
        self.assertEqual(error.exception.code,'FUND_OUTPUT_LIMIT')

if __name__=='__main__':unittest.main()
