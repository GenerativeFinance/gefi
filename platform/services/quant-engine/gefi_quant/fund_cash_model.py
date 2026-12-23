"""GF-M39 lifecycle forecast over preserved allocation/timing kernels.

Gross portfolio cash and LP-net cash are different bases. Nothing issues a
notice, moves money, fits exits or infers LPA, carry or financing terms.
"""
from copy import deepcopy
from fractions import Fraction as F
from hashlib import sha256
import json

from .cash import NumericalError,amount,checked,day,integer
from .dated_returns import dated_irr
from .fund_cash import fund_cash_flow
from .fund_cash_scenarios import fund_cash_scenarios
from .fund_cash_dispersion import _shifted,_spread,_landing_distribution
from .fund_cash_dispersion_text_seed import SEED
from .grounding import gid
from .reference_common import fields,posted,ratio

VERSION='fund-cash-model-1.0.0'
MAX_OUTPUT_BYTES=3_500_000
PERIOD_FIELDS='startDate endExclusive ordinaryCallMinor recallCallMinor expensesMinor portfolioDistributionsMinor lpDistributionsMinor recallableLpDistributionsMinor retainedForRecyclingMinor'
PLAN_FIELDS='currency minorDigits startDate investmentPeriodEndExclusive recyclingEndExclusive recyclingLimitMinor allocationPolicy openingPolicy lps periods'


def _nonnegative(value,field):
    v=amount(value,field)
    if v<0:raise NumericalError('NEGATIVE_DOMAIN',field)
    return v


def _prepare(c):
    fields(c,'mode plan postingDates investmentDetails feeTerms minimumLiquidityMinor valuation timing','fundCashModel')
    if c['mode'] not in ('deterministic','seeded_timing'):raise NumericalError('SCENARIO_MODE','mode')
    base=deepcopy(c['plan']);fields(base,PLAN_FIELDS,'plan')
    periods=base['periods'];lps=base['lps']
    if not isinstance(periods,list) or not 1<=len(periods)<=120:raise NumericalError('PERIOD_LIMIT','periods')
    if not isinstance(lps,list) or not 1<=len(lps)<=100 or len(lps)*len(periods)>2000:raise NumericalError('LP_PERIOD_WORK_LIMIT','plan')
    n=len(periods)
    for p in periods:fields(p,PERIOD_FIELDS,'period')
    for key in ('postingDates','minimumLiquidityMinor'):
        if not isinstance(c[key],list) or len(c[key])!=n:raise NumericalError('PERIOD_ALIGNMENT',key)
    for p,d in zip(periods,c['postingDates']):
        if not day(p['startDate'],'startDate')<=day(d,'postingDate')<day(p['endExclusive'],'endExclusive'):
            raise NumericalError('POSTING_DATE_OUTSIDE_PERIOD','postingDates')
    reserves=[_nonnegative(v,'minimumLiquidityMinor') for v in c['minimumLiquidityMinor']]
    fee=c['feeTerms'];fields(fee,'id version method annualRatePpm amountsMinor','feeTerms')
    gid(fee['id'],'feeTerms.id');gid(fee['version'],'feeTerms.version')
    # The accepted kernel validates every LP's fields, amount, ID and fulfillment.
    # Validate those fields here before using commitments as a contractual basis.
    commitment=0
    for lp in lps:
        fields(lp,'id commitmentMinor callFulfillmentPpm','lp');commitment+=_nonnegative(lp['commitmentMinor'],'commitmentMinor')
    checked(commitment,'commitmentMinor')
    if fee['method']=='original_commitment_ACT365F':
        ppm=integer(fee['annualRatePpm'],0,1_000_000,'annualRatePpm')
        if fee['amountsMinor'] is not None:raise NumericalError('CONTRADICTORY_FEE_TERMS','amountsMinor')
        exact=[F(commitment*ppm*(day(p['endExclusive'],'endExclusive')-day(p['startDate'],'startDate')).days,365_000_000) for p in periods]
    elif fee['method']=='explicit_amounts':
        if fee['annualRatePpm'] is not None or not isinstance(fee['amountsMinor'],list) or len(fee['amountsMinor'])!=n:
            raise NumericalError('CONTRADICTORY_FEE_TERMS','feeTerms')
        exact=[F(_nonnegative(v,'feeTerms.amountsMinor')) for v in fee['amountsMinor']]
    else:raise NumericalError('FEE_POLICY','feeTerms.method')
    fee_rows=[]
    for i,(p,value) in enumerate(zip(periods,exact)):
        if value<0:raise NumericalError('PERIOD_BOUNDARY','period')
        posted_fee=posted(value);p.update(feesMinor=str(posted_fee),investmentsMinor='0',recycledInvestmentMinor='0')
        fee_rows.append({'periodIndex':i,'exactMinor':ratio(value),'postedMinor':str(posted_fee),'roundingDeltaMinor':ratio(F(posted_fee)-value)})
    details=c['investmentDetails']
    if not isinstance(details,list) or len(details)>1000:raise NumericalError('INVESTMENT_DETAIL_LIMIT','investmentDetails')
    seen=set();initials={};investments=[]
    for row in details:
        fields(row,'id companyId kind periodIndex amountMinor recycledMinor','investment')
        identity=gid(row['id'],'investment.id');company=gid(row['companyId'],'companyId')
        if identity in seen:raise NumericalError('DUPLICATE_INVESTMENT',identity)
        seen.add(identity);index=integer(row['periodIndex'],0,n-1,'periodIndex')
        total=_nonnegative(row['amountMinor'],'investment.amountMinor');recycled=_nonnegative(row['recycledMinor'],'recycledMinor')
        if not total or recycled>total:raise NumericalError('INVESTMENT_TERMS',identity)
        if row['kind'] not in ('initial','follow_on'):raise NumericalError('INVESTMENT_KIND',identity)
        if row['kind']=='initial':
            if company in initials:raise NumericalError('DUPLICATE_INITIAL_INVESTMENT',company)
            initials[company]=index
        investments.append(row)
        p=periods[index];p['investmentsMinor']=str(checked(int(p['investmentsMinor'])+total));p['recycledInvestmentMinor']=str(checked(int(p['recycledInvestmentMinor'])+recycled))
    for row in investments:
        if row['kind']=='follow_on' and (row['companyId'] not in initials or initials[row['companyId']]>row['periodIndex']):
            raise NumericalError('FOLLOW_ON_BEFORE_INITIAL',row['id'])
    v=c['valuation'];fields(v,'date sourceId portfolioNavMinor otherAssetsMinor accruedLiabilitiesMinor accruedCarryMinor','valuation')
    gid(v['sourceId'],'valuation.sourceId')
    if day(v['date'],'valuation.date')!=day(periods[-1]['endExclusive'],'endExclusive'):raise NumericalError('VALUATION_HORIZON','valuation.date')
    for key in ('portfolioNavMinor','otherAssetsMinor','accruedLiabilitiesMinor','accruedCarryMinor'):_nonnegative(v[key],'valuation.'+key)
    # Validate all accepted scheduling, capacity, currency and recycling rules.
    plan=fund_cash_flow(base)
    return base,plan,reserves,fee_rows


def _returns(contributions,distributions,nav,dates,asof,basis):
    paid=checked(sum(contributions));distributed=checked(sum(distributions));cash={}
    for d,a,b in zip(dates,contributions,distributions):
        when=day(d,'postingDate');cash[when]=checked(cash.get(when,0)+b-a)
    negative_nav=nav<0
    if not negative_nav:cash[asof]=checked(cash.get(asof,0)+nav)
    def multiple(value):
        if not paid:return {'status':'undefined','reason':'zero_paid_in','numerator':None,'denominator':None}
        if value is None:return {'status':'unavailable','reason':'negative_fund_nav_requires_liability_allocation','numerator':None,'denominator':None}
        return {'status':'finite',**ratio(F(value,paid))}
    return {'basis':basis,'paidInMinor':str(paid),'distributedMinor':str(distributed),'residualValueMinor':str(nav),
        'dpi':multiple(distributed),'rvpi':multiple(None if negative_nav else nav),
        'tvpi':multiple(None if negative_nav else checked(distributed+nav)),
        'moic':multiple(None if negative_nav else checked(distributed+nav)),
        'irr':{'status':'unavailable','reason':'negative_fund_nav_requires_liability_allocation','annualRate':None} if negative_nav else dated_irr(cash),
        'cashDates':[{'date':d.isoformat(),'netAmountMinor':str(v)} for d,v in sorted(cash.items())]}


def _table(base,plan,reserves,dates):
    rows=[]
    for i,(p,result,reserve) in enumerate(zip(base['periods'],plan['periods'],reserves)):
        required=checked(int(result['closingRecyclingReserveMinor'])+reserve)
        closing=int(result['closingCashMinor']);gap=checked(max(0,required-closing))
        rows.append({'periodIndex':i,'startDate':p['startDate'],'endExclusive':p['endExclusive'],'postingDate':dates[i],
            'ordinaryCallMinor':p['ordinaryCallMinor'],'recallCallMinor':p['recallCallMinor'],
            'paidCallsMinor':result['actualContributionsMinor'],
            **{k:p[k] for k in ('investmentsMinor','recycledInvestmentMinor','feesMinor','expensesMinor','portfolioDistributionsMinor','lpDistributionsMinor')},
            'grossPortfolioNetCashMinor':str(checked(int(p['portfolioDistributionsMinor'])-int(p['investmentsMinor']))),
            'lpNetCashMinor':str(checked(int(p['lpDistributionsMinor'])-int(result['actualContributionsMinor']))),
            'openingCashMinor':result['openingCashMinor'],'closingCashMinor':result['closingCashMinor'],
            'recyclingReserveMinor':result['closingRecyclingReserveMinor'],'minimumUnrestrictedLiquidityMinor':str(reserve),
            'requiredCashMinor':str(required),'fundingGapMinor':str(gap),
            'uncalledOriginalCommitmentMinor':str(sum(int(lp['uncalledOriginalCommitmentMinor']) for lp in result['lps'])),
            'unpaidCallsMinor':str(sum(int(lp['unpaidCallsMinor']) for lp in result['lps'])),
            'unfundedOriginalCommitmentMinor':str(sum(int(lp['unfundedOriginalCommitmentMinor']) for lp in result['lps'])),
            'cashResidualMinor':result['cashResidualMinor'],'recyclingResidualMinor':result['recyclingResidualMinor']})
    return rows


def _liquidity(table):
    gaps=[row for row in table if int(row['fundingGapMinor'])]
    return {'planStatus':'unfunded_plan' if gaps else 'funded_plan',
        'maxFundingGapMinor':str(max(int(r['fundingGapMinor']) for r in table)),
        'minClosingCashMinor':str(min(int(r['closingCashMinor']) for r in table)),
        'endingCashMinor':table[-1]['closingCashMinor'],'firstFundingGapDate':gaps[0]['endExclusive'] if gaps else None,
        'measurement':'period_close_only_no_intraperiod_or_notice_liquidity_claim'}


def fund_cash_model(c):
    base,plan,reserves,fee_rows=_prepare(c);table=_table(base,plan,reserves,c['postingDates']);v=c['valuation']
    nav=checked(int(v['portfolioNavMinor'])+int(v['otherAssetsMinor'])+int(table[-1]['closingCashMinor'])-int(v['accruedLiabilitiesMinor'])-int(v['accruedCarryMinor']))
    gross=_returns([int(p['investmentsMinor']) for p in base['periods']],[int(p['portfolioDistributionsMinor']) for p in base['periods']],
        int(v['portfolioNavMinor']),c['postingDates'],day(v['date'],'valuation.date'),'portfolio_before_fund_fees_expenses_carry')
    net=_returns([int(p['actualContributionsMinor']) for p in plan['periods']],[int(p['lpDistributionsMinor']) for p in base['periods']],
        nav,c['postingDates'],day(v['date'],'valuation.date'),'investor_after_supplied_paid_fees_expenses_and_accrued_carry')
    scenarios=[];timing_result=None
    if c['mode']=='deterministic':
        if c['timing'] is not None:raise NumericalError('TIMING_NOT_APPLICABLE','timing')
    else:
        t=c['timing'];fields(t,'seed scenarioCount investmentDelays distributionDelays quantiles','timing')
        if not isinstance(t['seed'],str) or not SEED.fullmatch(t['seed']):raise NumericalError('INVALID_SEED','timing.seed')
        seed=integer(int(t['seed']),0,2**63-1,'timing.seed');count=integer(t['scenarioCount'],1,32,'scenarioCount')
        if count*len(base['periods'])>1500:raise NumericalError('SCENARIO_PERIOD_WORK_LIMIT','timing')
        if not isinstance(t['quantiles'],list) or len(t['quantiles'])>10:raise NumericalError('QUANTILES','timing.quantiles')
        source=fund_cash_scenarios({'requestedAssurance':'none','mode':'seeded_timing','base':base,'timing':{**t,'seed':seed}})
        internal=[];items=source['timingItems'];starts=[p['startDate'] for p in base['periods']]
        for row in source['scenarios']:
            shifted,landing=_shifted(base,items,row['sampledDelayPeriods'])
            moved={item['periodIndex']:item['periodIndex']+delay for item,delay in zip(items,row['sampledDelayPeriods']) if item['kind']=='investment_call'}
            sequence={}
            for detail in c['investmentDetails']:
                target=moved[detail['periodIndex']]
                if detail['kind']=='initial':sequence[detail['companyId']]=target
            invalid=any(d['kind']=='follow_on' and moved[d['periodIndex']]<sequence[d['companyId']] and moved[d['periodIndex']]<len(base['periods']) for d in c['investmentDetails'])
            if row['status']!='computed' or invalid:
                code='FOLLOW_ON_BEFORE_INITIAL' if invalid else row['errorCode'];s_table=None;metrics=None
            else:
                s_table=_table(shifted,fund_cash_flow(shifted),reserves,c['postingDates']);metrics=_liquidity(s_table);code=None
            status='computed' if s_table is not None else 'infeasible_shifted_plan'
            internal.append({'status':status,'landing':landing})
            scenarios.append({'scenarioIndex':row['scenarioIndex'],'status':status,'errorCode':code,
                'sampledDelayPeriods':row['sampledDelayPeriods'],'beyondTerm':row['beyondTerm'],
                'cashFlowTable':s_table,'liquidity':metrics,
                'returns':{'status':'unavailable','reason':'terminal_marks_not_bound_to_timing_scenario'}})
        feasible=[r for r in scenarios if r['status']=='computed'];quantiles=[(text,F(text)) for text in t['quantiles']]
        timing_result={'generator':{**source['generator'],'seed':t['seed']},'scenarioCount':count,'feasibleScenarioCount':len(feasible),
            'infeasibleScenarioCount':count-len(feasible),'population':'lifecycle_feasible_scenarios_only_for_liquidity_all_draws_for_call_dates',
            'callDateDistributions':[_landing_distribution(item,slot,internal,starts,quantiles) for slot,item in enumerate(i for i in items if i['kind']=='investment_call')],
            'liquidityDispersion':{'status':'computed','scenarioCount':len(feasible),
                **{key:_spread([int(s['liquidity'][key]) for s in feasible],quantiles) for key in ('maxFundingGapMinor','minClosingCashMinor','endingCashMinor')}} if feasible else {'status':'unavailable_no_feasible_scenarios','scenarioCount':0}}
    result={'model':'GF-M39','modelVersion':VERSION,'computationStatus':'computed','experimentStatus':'not_run',
        'configurationSha256':sha256(json.dumps(c,sort_keys=True,separators=(',',':'),allow_nan=False).encode()).hexdigest(),
        'currency':base['currency'],'minorDigits':base['minorDigits'],'mode':c['mode'],
        'assumptionStatus':'caller_supplied_not_lpa_approved','noticeStatus':'simulation_only_not_issued',
        'sourceIdentityStatus':'caller_declared_not_registry_verified','cashTimingConvention':'caller_posting_date_same_day_netting_period_close_liquidity',
        'reservePolicy':'minimum_unrestricted_cash_additional_to_recycling_reserve','feeTerms':deepcopy(c['feeTerms']),'fees':fee_rows,
        'investmentDetails':deepcopy(c['investmentDetails']),'cashFlowTable':table,'lpPlan':plan,'liquidity':_liquidity(table),
        'returns':{'gross':gross,'net':net},
        'navBridge':{**deepcopy(v),'closingFundCashMinor':table[-1]['closingCashMinor'],'netAssetValueMinor':str(nav),'residualMinor':str(int(v['portfolioNavMinor'])+int(v['otherAssetsMinor'])+int(table[-1]['closingCashMinor'])-int(v['accruedLiabilitiesMinor'])-int(v['accruedCarryMinor'])-nav),
            'status':'negative_nav_requires_liability_allocation' if nav<0 else 'computed'},
        'timing':timing_result,'scenarios':scenarios,
        'forecastError':{'status':'unavailable','reason':'no_permitted_realised_observations_in_this_run'},
        'limitations':['A fund forecast, never an issued notice or executed investment. Unfunded paths remain visible, not financeable instructions.',
            'Gross is portfolio cash; net is LP cash after supplied costs. No inferred LPA waterfall, paid carry or financing model.',
            'Residual marks and liabilities are caller-supplied baseline assumptions, not prices generated for shifted exits. Negative net NAV is not assigned as an LP liability.',
            'Timing frequencies are sampled assumption scenarios, not calibrated probabilities or predictive intervals. Period-close liquidity does not establish intraperiod solvency.']}
    if len(json.dumps(result,sort_keys=True,separators=(',',':'),allow_nan=False).encode())>MAX_OUTPUT_BYTES:raise NumericalError('FUND_OUTPUT_LIMIT','result')
    return result
