"""Explicit closed interface and observed example; never infer a schema from model answers."""
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

QUANT=Path(__file__).resolve().parents[1]
PLATFORM=QUANT.parents[1]
sys.path.insert(0,str(QUANT))
from gefi_quant.pairs_financing import VERSION,pairs_financing
from test_pairs_financing import config


def obj(p):return {'type':'object','additionalProperties':False,'required':list(p),'properties':p}
def arr(s,lo=0,hi=10000):return {'type':'array','items':s,'minItems':lo,'maxItems':hi}
def nullable(s):return {'anyOf':[s,{'type':'null'}]}

NUM={'type':'number'}
NN={'type':'number','minimum':0}
BOOL={'type':'boolean'}
COUNT={'type':'integer','minimum':0,'maximum':10000}
BAR={'type':'integer','minimum':0,'maximum':10000}
DEC={'type':'string','pattern':r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
ID={'type':'string','pattern':r'^[A-Za-z0-9_.:-]{1,128}$'}
RANGE=obj({'start':BAR,'end':BAR})
MEAN=obj({'count':COUNT,'mean':nullable(NUM),'standardError':nullable(NN)})
REASONS={'enum':['exit','stop','forced_end_of_evaluation']}
FORMATION=obj({'intercept':nullable(NUM),'hedgeRatio':nullable(NUM),'adfStatistic':nullable(NUM),
    'declaredCriticalValue':NUM,'rejectsUnitRoot':BOOL,'statistic':{'const':'engle_granger_residual_dickey_fuller_no_constant_lag0'}})
STABILITY=obj({'decisions':COUNT,**{k:nullable(NUM) for k in ['meanHedgeRatio','hedgeRatioStd','minHedgeRatio','maxHedgeRatio']}})
FALSE_DISCOVERY=obj({'controls':arr(obj({'id':ID,'adfStatistic':nullable(NUM),'rejectsUnitRoot':BOOL}),hi=100),'controlRejectionRate':nullable({'type':'number','minimum':0,'maximum':1})})
TRADE_BASE={'decisionBar':BAR,'entryBar':BAR,'scheduledExitBar':BAR,'scheduledExitReason':REASONS,
    'hedgeRatio':NUM,'direction':{'enum':['long_spread','short_spread']},'quantities':obj({'y':NUM,'x':NUM}),
    'entryGrossNotional':NN,'unavailableBorrowLegs':arr({'enum':['y','x']},hi=2)}
TRADE={'oneOf':[obj(TRADE_BASE|{'status':{'enum':['refused_borrow','refused_exposure']}}),
    obj(TRADE_BASE|{'status':{'const':'simulated_closed'},'exitBar':BAR,'exitReason':{'enum':['exit','stop','forced_end_of_evaluation','borrow_recalled']},
        'recalledLegs':arr({'enum':['y','x']},hi=2),'barsHeld':COUNT,'exitGrossNotional':NN,
        **{k:NN for k in ['entryCost','exitCost','entrySlippage','exitSlippage','borrowCost','fundingCost']},
        'grossPnl':NUM,'netPnl':NUM,'netReturnOnEntryGross':NUM})]}
ROW=obj({'bar':BAR,**{k:NUM if k in ['grossPnl','netPnl'] else NN for k in ['grossPnl','transactionCost','slippageCost','borrowCost','fundingCost','turnover','netPnl']}})


def build():
    signal=obj({'y':arr(DEC,10),'x':arr(DEC,10),'formation':RANGE,'evaluation':RANGE,
        'lookbackBars':{'type':'integer','minimum':5,'maximum':1000},
        'thresholds':obj({k:DEC for k in ['entryZ','exitZ','stopZ']}),
        'fillDelayBars':{'type':'integer','minimum':1,'maximum':20},'costPerUnitGross':DEC,'adfCriticalValue':DEC,
        'controlPairs':arr(obj({'id':ID,'y':arr(DEC,10,20000),'x':arr(DEC,10,20000)}),hi=100),
        'requestedAssurance':{'const':'none'}})
    terms=obj({k:obj({'borrowAvailable':arr(BOOL,10),'borrowPerBar':arr(DEC,10),'fundingPerBar':arr(DEC,10)}) for k in ['y','x']})
    inputs=obj({'currency':{'type':'string','pattern':'^[A-Z]{3}$'},'priceConvention':{'const':'caller_supplied_adjusted_prices_same_currency'},
        'signal':signal,'terms':terms,'maxEntryGrossNotional':{'type':'string','pattern':r'^(0|[1-9][0-9]{0,15})(\.[0-9]{1,6})?$'},
        'slippageBps':DEC,'requestedAssurance':{'enum':['none','proof_required']}})
    meta={'model':{'const':'GF-M58'},'modelVersion':{'const':VERSION},'configurationSha256':{'type':'string','pattern':'^[a-f0-9]{64}$'},
        'experimentStatus':{'const':'not_run'},'assurance':{'const':'unsupported_complete_workload'},'sourceIdentityStatus':{'const':'caller_declared_not_registry_verified'}}
    outputs={'oneOf':[obj(meta|{'computationStatus':{'const':'blocked'},'code':{'const':'UNSUPPORTED_CAPABILITY'}}),
        obj(meta|{'computationStatus':{'const':'computed_provisional'},'executionStatus':{'const':'simulated_only'},
            'currency':{'type':'string','pattern':'^[A-Z]{3}$'},
            'signalSource':obj({'modelVersion':{'const':'pairs-trading-1.0.0'},'configurationSha256':{'type':'string','pattern':'^[a-f0-9]{64}$'},
                'schedulePolicy':{'const':'frozen_baseline_no_replacement_after_refusal_or_recall'}}),
            'formation':FORMATION,'relationshipStability':STABILITY,'falseDiscovery':FALSE_DISCOVERY,'trades':arr(TRADE),
            'rows':arr(ROW,1),'summary':obj({**{k:COUNT for k in ['scheduledTrades','acceptedTrades','refusedTrades','recalledTrades']},
                **{k:NUM if k in ['grossPnl','netPnl'] else NN for k in ['grossPnl','transactionCost','slippageCost','borrowCost','fundingCost','netPnl','turnover']},
                'perBarNetPnl':MEAN,'maxDrawdown':NN}),
            'units':obj({k:{'const':v} for k,v in {'prices':'common_currency_per_asset_unit','pnl':'common_currency_for_one_unit_y_and_locked_x_hedge',
                'notionalsAndTurnover':'common_currency','rates':'fraction_per_supplied_bar','slippage':'basis_points_of_entry_and_exit_gross_notional'}.items()}),
            'permittedUse':{'const':'conditional_schedule_research_only'},'limitations':arr({'type':'string','minLength':1},1,30)})]}
    for s in (inputs,outputs):s['$schema']='https://json-schema.org/draft/2020-12/schema'
    spec=importlib.util.spec_from_file_location('closure',PLATFORM/'ci/import_closure.py')
    closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
    def pin(p):return {'path':p.relative_to(PLATFORM).as_posix(),'sha256':hashlib.sha256(p.read_bytes()).hexdigest()}
    producer=QUANT/'gefi_quant/pairs_financing.py'
    declaration={'declaration':'model-version-declaration','modelDefinitionId':'model-pairs-trading-engine','experimentId':'GF-M58','issue':170,
        'producer':pin(producer)|{'version':VERSION,'modelVersionId':'pairs-financing-ledger-1_0_0','module':'gefi_quant.pairs_financing',
            'entry':'gefi_quant.pairs_financing.pairs_financing','dependencies':[pin(QUANT/p) for p in closure.closure(QUANT,producer)]},
        'capability':'deterministic','operationScope':'conditional_frozen_pair_schedule_financing_numerical_replay',
        'units':{'prices':'Caller-adjusted same-currency closes per asset unit. No FX/adjustment inference.',
            'positions':'One unit y and locked quantity -direction*hedgeRatio of x; not dollar-neutral or volatility-targeted.',
            'cash':'Major common-currency amounts, without posting to a cash ledger. No implicit currency minor digits.',
            'rates':'Declared fraction per supplied bar, independently for each leg; zero short-proceeds rebate.',
            'slippage':'Adverse proportional cash cost in bps of entry plus exit gross, separate from the baseline turnover fee.'},
        'horizon':{'bars':'10..10000 input closes; one declared formation and later evaluation range; work cap2,000,000.',
            'signal':'Reuses pairs-trading-1.0.0 strictly-prior rolling OLS and delayed entry/exit schedule.',
            'financing':'Opening marked notionals over [entry,actualExit); rates t accrue to close t+1. Recall exits at its first observed close.',
            'policy':'No replacement schedule decisions after refusal/recall. Entry gross cap does not imply continuous margin or capital feasibility.'},
        'rounding':{'method':'Binary64 computation, no money posting/rounding. Hand-rational comparisons absolute1e-13.',
            'reconciliation':'Trade/bar net sum absolute tolerance1e-12 times max(1,sum absolute gross plus all costs).',
            'portability':'Observed interface replay rel1e-12/abs1e-13; discrete decisions and non-numeric identities remain exact.'},
        'missingValues':{'prices':'Missing, zero or nonpositive closes refused; no interpolation/delisting model.',
            'terms':'Explicit same-length availability booleans and decimal rates for both legs; absent/null differs from zero.',
            'diagnostics':'Degenerate rolling fits skip decisions; undefined formation/mean/stability remain null.'},
        'permittedUse':['Caller-authorized offline conditional schedule research. No order routing, recommendation or live broker.'],
        'limitations':['Frozen baseline schedule, not a separately optimized or adaptive financing-aware signal policy.',
            'Caller inputs/rights and bar durations unverified; no licensed historical performance or market calibration.',
            'Full fills at supplied closes with proportional slippage only; no quote depth, queue, latency uncertainty, partial fills, impact or recall failure.',
            'No daily rebalance, margin, short rebate, compounding, cash interest or continuous risk cap.',
            'Full GF-M58 experiment not_run; no multiple-testing calibration or complete-workload proof.'],
        'runtimeValidation':['Closed schemas plus runtime range/dimension/chronology/unique control/work checks.',
            'No shared admission, durable attempt, activation, tenant entitlement or UI capability is created.'],
        'inputSchema':inputs,'outputSchema':outputs}
    c=config();example={'scope':'Observed public synthetic interface example; not independent oracle, market result or registered attempt.',
                         'input':c,'output':pairs_financing(c)}
    for name,value in [(VERSION+'.json',declaration),(VERSION+'-example.json',example)]:
        (QUANT/'declarations'/name).write_text(json.dumps(value,indent=2,sort_keys=True,allow_nan=False)+'\n')


if __name__=='__main__':build()
