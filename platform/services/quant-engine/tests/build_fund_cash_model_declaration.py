"""Closed lifecycle schemas; accepted base shape reused, expected results not inferred."""
from copy import deepcopy
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import sys
QUANT=Path(__file__).resolve().parents[1];PLATFORM=QUANT.parents[1]
sys.path.insert(0,str(QUANT))
from gefi_quant.fund_cash_model import VERSION,fund_cash_model
from test_fund_cash_model import config


def obj(p):return {'type':'object','additionalProperties':False,'required':list(p),'properties':p}
def arr(s,lo,hi):return {'type':'array','items':s,'minItems':lo,'maxItems':hi}
def integer(lo,hi):return {'type':'integer','minimum':lo,'maximum':hi}
def const(v):return {'const':v}
def nullable(s):return {'oneOf':[{'type':'null'},s]}
ID={'type':'string','pattern':'^[A-Za-z0-9_-]{1,128}$'}
DATE={'type':'string','format':'date','pattern':'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'}
MONEY={'type':'string','pattern':'^(0|-?[1-9][0-9]{0,18})$'}
UNSIGNED={'type':'string','pattern':'^(0|[1-9][0-9]{0,18})$'}
DECIMAL={'type':'string','pattern':r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
TEXT={'type':'string','minLength':1,'maxLength':512}
HASH={'type':'string','pattern':'^[a-f0-9]{64}$'}
RATIO=obj({'numerator':{'type':'string','pattern':'^(0|-?[1-9][0-9]*)$'},'denominator':{'type':'string','pattern':'^[1-9][0-9]*$'}})


def build():
    old=json.loads((QUANT/'declarations/fund-cash-dispersion-1.1.0.json').read_bytes())
    base=deepcopy(old['inputSchema']['properties']['base'])
    period=base['properties']['periods']['items']
    for key in ('feesMinor','investmentsMinor','recycledInvestmentMinor'):
        period['required'].remove(key);period['properties'].pop(key)
    investment=obj({'id':ID,'companyId':ID,'kind':{'enum':['initial','follow_on']},'periodIndex':integer(0,119),'amountMinor':UNSIGNED,'recycledMinor':UNSIGNED})
    fee=obj({'id':ID,'version':ID,'method':{'enum':['explicit_amounts','original_commitment_ACT365F']},
        'annualRatePpm':nullable(integer(0,1000000)),'amountsMinor':nullable(arr(UNSIGNED,1,120))})
    valuation=obj({'date':DATE,'sourceId':ID,**{k:UNSIGNED for k in ('portfolioNavMinor','otherAssetsMinor','accruedLiabilitiesMinor','accruedCarryMinor')}})
    timing=deepcopy(old['inputSchema']['properties']['timing']);timing['properties']['scenarioCount']=integer(1,32);timing['properties']['quantiles']['maxItems']=10
    inputs=obj({'mode':{'enum':['deterministic','seeded_timing']},'plan':base,'postingDates':arr(DATE,1,120),'investmentDetails':arr(investment,0,1000),
        'feeTerms':fee,'minimumLiquidityMinor':arr(UNSIGNED,1,120),'valuation':valuation,'timing':nullable(timing)})
    table=obj({'periodIndex':integer(0,119),'startDate':DATE,'endExclusive':DATE,'postingDate':DATE,
        **{k:UNSIGNED for k in ('ordinaryCallMinor','recallCallMinor','paidCallsMinor','investmentsMinor','recycledInvestmentMinor','feesMinor','expensesMinor','portfolioDistributionsMinor','lpDistributionsMinor','recyclingReserveMinor','minimumUnrestrictedLiquidityMinor','requiredCashMinor','fundingGapMinor','uncalledOriginalCommitmentMinor','unpaidCallsMinor','unfundedOriginalCommitmentMinor')},
        **{k:MONEY for k in ('grossPortfolioNetCashMinor','lpNetCashMinor','openingCashMinor','closingCashMinor')},
        'cashResidualMinor':const('0'),'recyclingResidualMinor':const('0')})
    liquidity=obj({'planStatus':{'enum':['funded_plan','unfunded_plan']},'maxFundingGapMinor':UNSIGNED,'minClosingCashMinor':MONEY,'endingCashMinor':MONEY,
        'firstFundingGapDate':nullable(DATE),'measurement':const('period_close_only_no_intraperiod_or_notice_liquidity_claim')})
    lp_row=obj({'lpId':ID,**{k:UNSIGNED for k in ('ordinaryCallMinor','recallCallMinor','actualContributionMinor','distributionMinor','unfundedOriginalCommitmentMinor','uncalledOriginalCommitmentMinor','unpaidCallsMinor','recallableUncalledMinor')},'commitmentResidualMinor':const('0')})
    lp_period=obj({'startDate':DATE,'endExclusive':DATE,'openingCashMinor':MONEY,'actualContributionsMinor':UNSIGNED,'closingCashMinor':MONEY,
        'closingRecyclingReserveMinor':UNSIGNED,'fundingGapMinor':UNSIGNED,'lps':arr(lp_row,1,100),'cumulativeRecycledInvestmentMinor':UNSIGNED,
        'cashResidualMinor':const('0'),'recyclingResidualMinor':const('0')})
    lp_plan=obj({'model':const('GF-M39'),'modelVersion':const('fund-cash-1.0.0'),'experimentStatus':const('not_run'),'assurance':const('unsupported_complete_workload'),
        'currency':base['properties']['currency'],'minorDigits':integer(0,6),'periods':arr(lp_period,1,120),
        'computationStatus':{'enum':['funded_plan','unfunded_plan']},'endingUnfundedOriginalCommitmentMinor':UNSIGNED,'endingRecallableUncalledMinor':UNSIGNED,
        'forecastError':obj({'status':const('unavailable'),'reason':const('no_realised_observations')}),'noticeStatus':const('simulation_only_not_issued')})
    multiple={'oneOf':[obj({'status':const('finite'),**RATIO['properties']}),
        obj({'status':const('undefined'),'reason':const('zero_paid_in'),'numerator':{'type':'null'},'denominator':{'type':'null'}}),
        obj({'status':const('unavailable'),'reason':const('negative_fund_nav_requires_liability_allocation'),'numerator':{'type':'null'},'denominator':{'type':'null'}})]}
    null_rate={'annualRate':{'type':'null'}}
    irr={'oneOf':[
        obj({'status':const('unique'),'annualRate':{'type':'number','minimum':-1,'maximum':100000000000000},'dayCount':const('ACT/365F'),
            **{k:TEXT for k in ('lowerAnnualRate','upperAnnualRate','npvResidualMinor')},'iterations':integer(1,256),
            'rateAbsoluteTolerance':const('1e-12'),'npvAbsoluteToleranceMinor':const('1e-8'),'logOnePlusRateBounds':{'const':['-32','32']}}),
        obj({'status':const('undefined'),'reason':{'enum':['identically_zero_cashflows','no_opposite_sign_cashflows']},**null_rate}),
        obj({'status':const('inconclusive'),'reason':{'enum':['root_outside_declared_log_rate_bounds','iteration_or_residual_limit']},**null_rate}),
        obj({'status':const('unavailable'),'reason':const('nonconventional_cashflows_require_all_root_method'),'signChanges':integer(2,241),**null_rate}),
        obj({'status':const('unavailable'),'reason':const('negative_fund_nav_requires_liability_allocation'),**null_rate})]}
    performance=obj({'basis':{'enum':['portfolio_before_fund_fees_expenses_carry','investor_after_supplied_paid_fees_expenses_and_accrued_carry']},
        'paidInMinor':UNSIGNED,'distributedMinor':UNSIGNED,'residualValueMinor':MONEY,'dpi':multiple,'rvpi':multiple,'tvpi':multiple,'moic':multiple,'irr':irr,
        'cashDates':arr(obj({'date':DATE,'netAmountMinor':MONEY}),0,121)})
    quantile= obj({'p':DECIMAL,'rank':integer(1,32),'value':MONEY})
    spread=obj({'min':MONEY,'max':MONEY,'range':UNSIGNED,'mean':RATIO,'nonzeroCount':integer(0,32),'quantiles':arr(quantile,1,10)})
    landing={'oneOf':[DATE,const('beyond_term')]}
    call_dates=obj({'itemIndex':integer(0,239),'plannedPeriodIndex':integer(0,119),'plannedCallDate':DATE,'scenarioCount':integer(1,32),
        'outcomes':arr(obj({'callDate':landing,'count':integer(1,32),'feasibleCount':integer(0,32),'frequency':RATIO}),1,32),
        'quantiles':arr(obj({'p':DECIMAL,'rank':integer(1,32),'callDate':landing}),1,10)})
    generator=obj({'algorithm':const('lcg64'),'multiplier':const('6364136223846793005'),'increment':const('1442695040888963407'),
        'modulus':const('2^64'),'seed':timing['properties']['seed'],'drawRule':TEXT,'drawOrder':TEXT})
    timing_output=obj({'generator':generator,'scenarioCount':integer(1,32),'feasibleScenarioCount':integer(0,32),'infeasibleScenarioCount':integer(0,32),
        'population':const('lifecycle_feasible_scenarios_only_for_liquidity_all_draws_for_call_dates'),'callDateDistributions':arr(call_dates,0,120),
        'liquidityDispersion':{'oneOf':[obj({'status':const('computed'),'scenarioCount':integer(1,32),**{k:spread for k in ('maxFundingGapMinor','minClosingCashMinor','endingCashMinor')}}),
            obj({'status':const('unavailable_no_feasible_scenarios'),'scenarioCount':const(0)})]}})
    beyond=obj({'investmentCallItems':integer(0,120),'distributionExitItems':integer(0,120),
        **{k:UNSIGNED for k in ('droppedCallMinor','droppedInvestmentsMinor','droppedPortfolioDistributionsMinor','droppedLpDistributionsMinor')}})
    scenario=obj({'scenarioIndex':integer(0,31),'status':{'enum':['computed','infeasible_shifted_plan']},'errorCode':nullable({'type':'string','pattern':'^[A-Z_]+$'}),
        'sampledDelayPeriods':arr(integer(0,120),0,240),'beyondTerm':beyond,'cashFlowTable':nullable(arr(table,1,120)),
        'liquidity':nullable(liquidity),'returns':obj({'status':const('unavailable'),'reason':const('terminal_marks_not_bound_to_timing_scenario')})})
    outputs=obj({'model':const('GF-M39'),'modelVersion':const(VERSION),'computationStatus':const('computed'),'experimentStatus':const('not_run'),
        'configurationSha256':HASH,'currency':base['properties']['currency'],'minorDigits':integer(0,6),'mode':inputs['properties']['mode'],
        'assumptionStatus':const('caller_supplied_not_lpa_approved'),'noticeStatus':const('simulation_only_not_issued'),
        'sourceIdentityStatus':const('caller_declared_not_registry_verified'),'cashTimingConvention':const('caller_posting_date_same_day_netting_period_close_liquidity'),
        'reservePolicy':const('minimum_unrestricted_cash_additional_to_recycling_reserve'),'feeTerms':fee,
        'fees':arr(obj({'periodIndex':integer(0,119),'exactMinor':RATIO,'postedMinor':UNSIGNED,'roundingDeltaMinor':RATIO}),1,120),
        'investmentDetails':arr(investment,0,1000),'cashFlowTable':arr(table,1,120),'lpPlan':lp_plan,'liquidity':liquidity,'returns':obj({'gross':performance,'net':performance}),
        'navBridge':obj({**valuation['properties'],'closingFundCashMinor':MONEY,'netAssetValueMinor':MONEY,'residualMinor':const('0'),
            'status':{'enum':['computed','negative_nav_requires_liability_allocation']}}),
        'timing':nullable(timing_output),'scenarios':arr(scenario,0,32),
        'forecastError':obj({'status':const('unavailable'),'reason':const('no_permitted_realised_observations_in_this_run')}),
        'limitations':arr(TEXT,4,4)})
    inputs['$defs']=deepcopy(old['inputSchema']['$defs'])
    for schema in (inputs,outputs):schema['$schema']='https://json-schema.org/draft/2020-12/schema'
    spec=importlib.util.spec_from_file_location('fund_model_closure',PLATFORM/'ci/import_closure.py');closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
    def pin(p):return {'path':p.relative_to(PLATFORM).as_posix(),'sha256':sha256(p.read_bytes()).hexdigest()}
    producer=QUANT/'gefi_quant/fund_cash_model.py'
    declaration={'declaration':'model-version-declaration','modelDefinitionId':'model-fund-cash-flow-modeler','experimentId':'GF-M39','issue':151,
        'producer':pin(producer)|{'version':VERSION,'modelVersionId':VERSION.replace('.','_'),'module':'gefi_quant.fund_cash_model',
            'entry':'gefi_quant.fund_cash_model.fund_cash_model','dependencies':[pin(QUANT/p) for p in closure.closure(QUANT,producer)]},
        'capability':'deterministic','units':'One currency, explicit minorDigits. Canonical signed64 monetary strings; exact rational minor-unit fees/multiples. Rates in annual PPM. Seed canonical string0..9223372036854775807.',
        'horizon':'1..120 contiguous periods, each1..366days. Caller posting dates within each half-open period; liquidity measured at period close, terminal marks at final endExclusive. ACT/365F dated returns.',
        'rounding':'Accepted LP largest-remainder allocation/ID ties and half-even fulfillment. Fee half-even per period; reserve/NAV bridges exact integer. IRR uses existing70digit Decimal bounded unique-root method, rate1e-12/NPV1e-8minor; multiple-sign roots unavailable.',
        'missingValues':'No inferred fee/carry/LPA policy or financing. Zero paid-in multiples undefined. Negative fund NAV is visible with net residual multiple/IRR unavailable pending liability allocation. Missing exits retain shortfalls; unbound scenario terminal marks cannot create returns.',
        'bounds':'LP*period<=2000; scenarioCount1..32 and count*period<=1500; investment details<=1000,quantiles<=10. Model output<=3500000UTF8bytes, API artifact4MiB. Existing worker has10s wall and bounded stdout; CPU/RSS not OS-isolated.',
        'permittedUse':['Caller-assumption private-fund planning/research forecasts only, not issued notices or executed investments.'],
        'historicalEvidence':{'scope':'Original22case/129handcheck/99reconciliation synthetic conformance applies to preserved older producers, not this composite.',
            'report':pin(PLATFORM/'evaluation/results/gfm39-fund-cash-conformance/final-attempt-1.json')},
        'limitations':['No live LP notice, payment, calibrated exit probabilities, realized forecast accuracy or LPA/regulatory certification. No FZKML/proof/federation work.',
            'Gross is portfolio cash before fund costs; net is actual-fulfillment LP cash in the supplied forecast with explicit cost/NAV adjustments. Same-day netting is not intraperiod solvency.',
            'Scenario cash feasibility also requires initial/follow-on sequence. Calls beyond term remain counted; infeasible paths stay visible and excluded from feasible liquidity dispersion.',
            'Original model versions and retained study remain unchanged. This version requires its own reviewed conformance, current project activation, environment, source and receipts.'],
        'references':[{'title':'Microsoft ACT/365 dated IRR equation','url':'https://learn.microsoft.com/en-us/dax/xirr-function-dax'},
            {'title':'ILPA performance-method distinction; no claim of template compliance','url':'https://ilpa.org/industry-guidance/templates-standards-model-documents/ilpa-templates-hub/ilpa-performance-template/'}],
        'inputSchema':inputs,'outputSchema':outputs}
    c=config();example={'scope':'Authored synthetic baseline; observed output not an independent oracle.','input':c,'output':fund_cash_model(c)}
    for filename,value in [(VERSION+'.json',declaration),(VERSION+'-example.json',example)]:
        (QUANT/'declarations'/filename).write_text(json.dumps(value,indent=2,sort_keys=True,allow_nan=False)+'\n')

if __name__=='__main__':build()
