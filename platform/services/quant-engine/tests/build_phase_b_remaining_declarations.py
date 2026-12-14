"""Explicit consumer schemas for four unchanged Phase B kernels, not schema inference."""
import hashlib
import importlib
import importlib.util
import json
from pathlib import Path
import sys
QUANT=Path(__file__).resolve().parents[1];PLATFORM=QUANT.parents[1]
sys.path.insert(0,str(QUANT))


def obj(p):return {'type':'object','additionalProperties':False,'required':list(p),'properties':p}
def arr(s,lo=0,hi=20000):return {'type':'array','items':s,'minItems':lo,'maxItems':hi}
def const(s):return {'const':s}
def nullable(s):return {'oneOf':[{'type':'null'},s]}
def integer(lo=0,hi=20000):return {'type':'integer','minimum':lo,'maximum':hi}
DEC={'type':'string','pattern':r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
NOTIONAL={'type':'string','pattern':r'^(0|[1-9][0-9]{0,15})(\.[0-9]{1,6})?$'}
ID={'type':'string','pattern':'^[A-Za-z0-9_.:-]{1,128}$'}
DATE={'type':'string','format':'date','pattern':'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'}
HASH={'type':'string','pattern':'^[a-f0-9]{64}$'}
NUM={'type':'number'};BOOL={'type':'boolean'}
RATIO=obj({'numerator':{'type':'string','pattern':'^(0|-?[1-9][0-9]*)$'},'denominator':{'type':'string','pattern':'^[1-9][0-9]*$'}})
VALUE=obj({'exact':RATIO,'value':NUM})
ASSURANCE={'enum':['none','proof_required']}
STRINGS=arr({'type':'string','minLength':1},1,30)


def convertible():
    terms=obj({'face':DEC,'conversionRatio':DEC,'coupons':arr(obj({'timeYears':DEC,'amount':DEC}),0,400),
        'maturityYears':DEC,**{k:nullable(obj({'price':DEC,'fromYears':DEC})) for k in ('call','put')}})
    inputs=obj({'bond':terms,'market':obj({k:nullable(DEC) if k=='marketPrice' else DEC for k in ('spot','volatility','riskFreeRate','creditSpread','dividendYield','marketPrice')}),
        'model':obj({'steps':integer(3,1000),'finiteDifferenceBump':DEC}),
        'hedge':obj({k:DEC for k in ('stockCostBps','convertibleCostBps')}),
        'tolerances':obj({k:DEC for k in ('deltaRelative','gammaRelative','continuitySlack')}),
        'scenarios':arr(obj({'id':ID,**{k:DEC for k in ('stockMove','spreadShiftBps','elapsedYears')}}),1,20),'requestedAssurance':ASSURANCE})
    outputs={'units':obj({k:const(v) for k,v in {'prices':'currency_per_bond','spot':'currency_per_share','rates':'continuous_annual','time':'years','delta':'bond_value_per_unit_spot'}.items()}),
        'method':const('tsiveriotis_fernandes_crr_odd_even_averaged'),'steps':arr(integer(3,1001),2,2),
        'finiteDifference':obj({'bumpFraction':NUM,'delta':const('central_difference_of_value'),'gamma':const('central_difference_of_tree_delta')}),
        'roundingPolicy':const('coupons_discounted_at_r_plus_spread_to_preceding_tree_step; unrounded_float_outputs'),
        'missingValuePolicy':const('null_market_price_omits_pricing_residual; null_call_put_means_absent'),
        'permittedUse':const('research_valuation_and_hedge_analysis_not_execution'),'computationStatus':const('computed_provisional'),
        **{k:NUM for k in ('value','equityComponent','debtComponent')},'pricingResidual':nullable(NUM),'hedgeRatioShares':nullable(NUM),
        'checks':obj({**{k:NUM for k in ('bondFloor','parity','treeDelta','finiteDifferenceDelta','treeGamma','finiteDifferenceGamma','maxSlope','minSlope')},
            **{k:BOOL for k in ('valueAtLeastParity','deltaConsistent','gammaConsistent','continuity')}}),
        'scenarios':arr(obj({'id':ID,**{k:NUM for k in ('stock','creditSpread','elapsedYears','convertibleValue','stockHedgePnl','hedgedPnlBeforeCosts','hedgedPnlAfterCosts','decompositionResidual')},
            'decomposition':obj({k:NUM for k in ('timeAndCoupon','equityHedgeError','credit','transactionCosts')})}),1,20),'limitations':STRINGS}
    return inputs,outputs,{
        'units':{'value':'Currency per one bond, unrounded binary64; no currency code or minor digit is supplied.',
            'spot':'Currency/share; conversionRatio shares/bond. checks.treeDelta is actual shares/bond used in scenario stock hedge.',
            'legacyHedgeRatioShares':'Despite the legacy name, hedgeRatioShares=treeDelta/conversionRatio is a normalised fraction, NOT actual hedge shares/bond; null at ratio0.',
            'timeRates':'Years, continuous annual rates/spread/dividend; volatility annual standard deviation; spreadShiftBps in basis points.'},
        'horizon':{'bounds':'Maturity(0,50] years; steps3..1000 (paired N+1<=1001); coupons<=400, scenarios1..20; runtime rejects invalid CRR probability.',
            'scenarios':'Elapsed must remain strictly below maturity; stockMove[-.99,10], credit shift[-5000,5000]bps with nonnegative resulting spread.'},
        'rounding':{'policy':'Binary64 CRR tree and odd/even price average. Coupons discounted from exact date at r+spread to preceding tree step. No financial posting.',
            'greeks':'Tree delta/gamma; value delta uses central finite difference, gamma uses central difference of tree delta. User tolerances are diagnostics, not experiment thresholds.'},
        'missingValues':{'policy':'Null marketPrice gives null pricingResidual; null call/put absent; zero conversionRatio gives null normalised hedge diagnostic; other fields required.'},
        'limitations':['No soft-call triggers, notices, resets, dilution, stochastic default/recovery, calibrated credit curve, financing/borrow availability or realised hedging.',
            'Reported bondFloor is straight-bond comparator, not a universal lower bound with issuer calls. Constant parameter scenarios and deterministic transaction costs are conditional research.',
            'No implied-volatility inversion/gap or rate sensitivity output exists; no empirically calibrated hedge, feed, dataset or return is admitted.']}


def fixed_income():
    bond=obj({'id':ID,'couponRate':DEC,'frequency':{'enum':[1,2,4],'type':'integer'},'maturity':DATE,'dayCount':{'enum':['30/360','ACT/ACT_ICMA']}})
    rate_fields=('longYield','shortYield','repoRate','reverseRepoRate','longHaircut','shortHaircut')
    inputs=obj({'long':bond,'short':bond,'settlement':DATE,
        'entry':obj({'longFace':NOTIONAL,**{k:DEC for k in (*rate_fields,'targetSpreadBps')}}),
        'hedgeLotFace':NOTIONAL,'costs':obj({k:DEC for k in ('entryBpsOfPrice','exitBpsOfPrice')}),
        'paths':arr(obj({'id':ID,'marks':arr(obj({'date':DATE,**{k:DEC for k in rate_fields}}),1,500)}),1,20),'requestedAssurance':ASSURANCE})
    leg={'id':ID,**{k:NUM for k in ('face','dirtyPrice','cleanPrice','dv01Per100')},'accruedPer100':RATIO,'accruedFraction':RATIO,'nextCoupon':DATE}
    outputs={'units':obj({k:const(v) for k,v in {'prices':'per_100_face','amounts':'currency','dv01':'currency_per_bp','yields':'annual_street_convention','repo':'ACT/360_simple'}.items()}),
        'roundingPolicy':const('exact_rational_accrued_interest; hedge_face_rounded_half_even_to_lot'),
        'missingValuePolicy':const('all_fields_required; no_interpolated_marks'),'permittedUse':const('research_relative_value_analysis_not_execution'),
        'legs':obj({'long':obj(leg|{'cashFlowSign':const(1)}),'short':obj(leg|{'exactHedgeFace':NUM,'lots':{'type':'integer','minimum':0},'cashFlowSign':const(-1)})}),
        'hedge':obj({'method':const('dv01_neutral_face'),'residualDv01':NUM,'lotFace':NUM}),
        **{k:NUM for k in ('entrySpreadBps','targetSpreadBps','initialMarginDemand','entryCost')},'computationStatus':const('computed_provisional'),
        'paths':arr(obj({'id':ID,'marks':arr(obj({'date':DATE,**{k:NUM for k in ('spreadBps','dirtyLong','dirtyShort','dirtyValueChange','couponCashToDate','financingToDate','cumulativePnl','marginDemand','marginCall','residualDv01')}}),1,500),
            'cashFlows':arr(obj({'date':DATE,'leg':{'enum':['long','short']},'amount':NUM}),0,80000),
            'decomposition':obj({k:NUM for k in ('dirtyPriceChange','couponCarry','repoFinancing','entryCost','exitCost')}),
            **{k:NUM for k in ('netOutcome','maxDrawdown','peakMarginDemand','maxAbsResidualDv01')},
            'convergence':{'enum':['converged','non_convergence_widened','non_convergence_partial']}}),1,20),'limitations':STRINGS}
    return inputs,outputs,{
        'units':{'price':'Per100face, currency implicit and common across both legs; yields annual street convention with stated frequency.',
            'accrual':'Exact rational coupon accrued per100 and fraction; 30/360 uses the producer days360 function (including its February handling), or ACT/ACT_ICMA.',
            'amounts':'Binary64 currency PnL/cost/margin/DV01 (currency/bp), not minor-unit postings; face/lot input positive decimal <=10^15.',
            'funding':'ACT/360 simple; positive repo is a long cost, reverseRepoRate is short-cash income, including negative caller rates.'},
        'horizon':{'bounds':'1..20 paths,1..500 strictly increasing marks per path; settlement and every mark strictly before both maturities.',
            'policy':'Initial fixed faces; no rehedging, borrowing renewal, default, forced liquidation or capital-availability decision.'},
        'rounding':{'policy':'Exact accrued fraction; street price/DV01 and cash use binary64. Hedge lots Python round-half-even on floating exactHedgeFace/lot; no decimal cash rounding.',
            'financing':'Interval rates are set at prior mark. Long principal=initial dirty cash*(1-initial long haircut); short principal=initial dirty cash. Subsequent haircuts change margin, NOT funding principal.'},
        'missingValues':{'policy':'All fields explicit; no interpolated marks. Zero lot-rounded short face is permitted. Zero costs/rates are assumptions, not measured real-market absence.'},
        'limitations':['Only two fixed-coupon bullets and supplied yield paths; not a general swap/curve, credit, maturity cash-flow or futures-delivery system.',
            'Price change already includes accrued-interest change; coupons add only payments in (previous,current]. MarginCall is demand minus initial margin, not a cash payment.',
            'No repo commitment/availability, collateral reinvestment, margin-funded interest or refinancing is specified. Widening/non-convergence remains possible.']}


def merger():
    from gefi_quant.merger_arbitrage import EVENT_KINDS,OUTCOMES
    stock=nullable({'oneOf':[obj({'type':const('fixed_ratio'),'exchangeRatio':DEC}),obj({'type':const('fixed_value_collar'),'stockValue':DEC,'lowerAcquirerPrice':DEC,'upperAcquirerPrice':DEC})]})
    event=obj({'id':ID,'date':DATE,'kind':{'enum':list(EVENT_KINDS)},'sourceId':ID})
    inputs=obj({'currency':{'type':'string','pattern':'^[A-Z]{3}$'},'minorDigits':integer(0,6),'dealId':ID,'targetId':ID,'acquirerId':ID,
        'informationCutoff':DATE,'maxQuoteAgeDays':integer(0,31),'maxTermsAgeDays':integer(1,3660),
        'termsVersions':arr(obj({'id':ID,'effectiveDate':DATE,'publishedDate':DATE,'sourceId':nullable(ID),'cashPerShare':DEC,'stockConsideration':stock}),1,32),
        'market':obj({'targetPrice':DEC,'acquirerPrice':nullable(DEC),'quoteDate':DATE,'sourceId':nullable(ID)}),
        'expectedCloseDate':DATE,'outsideDate':DATE,'discountFactorToClose':DEC,
        'failureScenarios':arr(obj({'id':ID,'targetFailurePrice':DEC,'sourceId':ID}),1,16),'events':arr(event,0,256),
        'outcome':obj({'status':{'enum':list(OUTCOMES)},'labelDate':nullable(DATE),'sourceId':nullable(ID)}),'requestedAssurance':ASSURANCE})
    common={'artifactType':const('merger_arbitrage_spread'),'artifactVersion':const(1),'currency':inputs['properties']['currency'],'dealId':ID,'informationCutoff':DATE,
        'priceUnit':const('currency_per_target_share_unrounded'),'spreadPercentUnit':const('decimal_fraction_of_target_price'),
        'annualisationConvention':const('simple_ACT/365F_to_expected_close'),'minorDigitsPolicy':const('display_context_only_not_posted_cash'),
        'activeTermsId':nullable(ID),'futureTermsExcluded':arr(ID,0,32),'timeline':arr(event,0,256),'eventsAfterCutoffExcluded':arr(ID,0,256),
        'outcome':obj({'status':{'enum':list(OUTCOMES)},'labelDate':nullable(DATE),
            'visibility':{'enum':['pending','known_at_cutoff','evaluation_only_after_cutoff']},'usedInSignal':const(False)}),
        'permittedUse':const('research_signal_only_no_execution'),'limitations':STRINGS,'input':inputs}
    spread=obj({**{k:VALUE for k in ('considerationPerShare','cashPerShare','stockValuePerShare','targetPrice','spreadPerShare','spreadPercent','annualisedSpreadToExpectedClose','annualisedSpreadToOutsideDate')},
        'daysToExpectedClose':integer(1,3660000),'daysToOutsideDate':integer(1,3660000)})
    scenario=obj({'id':ID,'sourceId':ID,**{k:VALUE for k in ('targetFailurePrice','downsidePerShare','downsidePercent')},
        'upsideToDownsideRatio':nullable(VALUE),'breakevenCompletionLevel':nullable(VALUE),
        'breakevenInterpretation':const('conditional_on_supplied_failure_value_and_discount_not_probability'),'breakevenInsideUnitInterval':BOOL})
    computed=common|{'signalStatus':const('computed_provisional'),'suspensionReasons':arr(ID,0,0),'considerationRegime':{'enum':['cash_only','fixed_ratio','below_collar_fixed_ratio','above_collar_fixed_ratio','inside_collar_fixed_value']},
        'spread':spread,'scenarios':arr(scenario,1,16),'acquirerExposure':obj({'acquirerSharesPerTargetShare':VALUE,'considerationSensitivityPerAcquirerPriceUnit':VALUE,
            'hedgeInterpretation':const('short_acquirer_shares_per_long_target_share_to_neutralise_first_order_stock_consideration'),'acquirerPriceUsed':nullable(VALUE)})}
    suspended=common|{'signalStatus':const('suspended'),'suspensionReasons':arr({'type':'string','minLength':1},1,40),'spread':{'type':'null'},'scenarios':arr(scenario,0,0),'acquirerExposure':{'type':'null'}}
    return inputs,[computed,suspended],{
        'units':{'prices':'Currency/target share, exact rational plus binary64 diagnostic; minorDigits display context only, no posted cash.',
            'percent':'Decimal fraction of target price; simple ACT/365F annualisation, not annual compound investment return.',
            'exposure':'Acquirer shares/target share and separate local consideration sensitivity; inside floating-ratio collar sensitivity0 despite nonzero share ratio.'},
        'horizon':{'bounds':'1..32 terms,1..16 failure scenarios,0..256 events; cutoff<expectedClose<=outsideDate, strictly positive target price and discount(0,1].',
            'causality':'Only published terms/events at or before cutoff enter signal. Later outcome labels are evaluation targets only; known resolution suspends.'},
        'rounding':{'policy':'Exact Fractions for consideration/spreads/conditional breakeven, no currency rounding. Simple annualised spreads are descriptive only.'},
        'missingValues':{'policy':'Missing source/stale quotes or terms/missing required acquirer mark => suspended with null spread/exposure and empty scenarios.',
            'conditionalBreakeven':'Null if consideration=failure value; may lie outside[0,1], never clipped or labelled calibrated completion probability.',
            'other':'All top-level fields required; null call-time source/label values have the documented suspension/pending meaning, no fabricated zero.'},
        'limitations':['No calibrated completion model/Brier result, stock borrow, dividends, taxes, financing or realised cost-adjusted trading PnL.',
            'Source IDs are caller-declared and not authenticated public filings. These are versioned numerical terms, not an announcement-data service.',
            'Fixed-value collar uses one supplied acquirer price, no averaging period or collar-boundary differentiability guarantee.']}


def market_making():
    head={'seq':integer(0,2**53),'time':DEC,'price':DEC}
    event={'oneOf':[obj(head|{'type':const('mid')}),obj(head|{'type':const('trade'),'side':{'enum':['buy','sell']},'quantity':integer(1,10000000)})]}
    inputs=obj({'instrumentId':ID,'tickSize':DEC,'quoteSize':integer(1,1000000),'inventoryLimit':integer(0,10000000),
        **{k:DEC for k in ('riskAversion','volatility','liquidityK','horizonSeconds','markoutSeconds','initialCash')},
        'initialInventory':integer(-10000000,10000000),'events':arr(event,1,20000),
        'variants':arr(obj({'id':ID,'cancelLatencySeconds':DEC,'fillPolicy':{'enum':['touch','through']}}),1,8),'requestedAssurance':ASSURANCE})
    qid={'type':'string','pattern':'^[A-Za-z0-9_.:-]{1,150}$'}
    quote={'id':qid,'side':{'enum':['bid','ask']},'price':VALUE,'size':integer(1,1000000),'unfilled':integer(0,1000000),
        'postedAt':VALUE,'reservationPrice':NUM,'optimalSpread':NUM,'endedAt':nullable(VALUE)}
    states=['filled','cancelled','unfilled_at_end','suppressed_inventory_limit','rejected_invalid_price','rejected_self_cross']
    # At most2*N accepted quotes can finish; each trade can additionally end
    # with one partial fill. Thus fill/markout rows <=3*N, not2*N.
    variant=obj({'id':ID,'cancelLatencySeconds':VALUE,'fillPolicy':{'enum':['touch','through']},'finalCash':VALUE,
        'finalInventory':integer(-10000000,10000000),'finalMid':VALUE,'cashConservationResidual':VALUE,'inventoryConservationResidual':integer(-20000000,20000000),
        'pnl':obj({**{k:VALUE for k in ('total','spreadCapture','inventory','adverseSelectionCost')},'markoutsUnavailable':integer(0,60000)}),
        'fillRate':nullable(VALUE),'tail':obj({'maxAbsInventory':integer(0,10000000),'maxMarkToMidDrawdown':VALUE}),
        'fills':arr(obj({'quoteId':qid,'eventSeq':integer(0,2**53),'time':VALUE,'side':{'enum':['bid','ask']},'price':VALUE,'quantity':integer(1,10000000),'midAtFill':VALUE}),0,60000),
        'quotes':arr(obj(quote|{'state':{'enum':states}}),0,40000),'quoteStateCounts':obj({k:integer(0,40000) for k in states})})
    outputs={'artifactType':const('market_making_simulation'),'artifactVersion':const(1),'executionStatus':const('simulated_no_orders_transmitted'),
        'priceUnit':const('currency_per_unit'),'positionUnit':const('instrument_units'),'timeUnit':const('seconds'),
        'roundingPolicy':const('bid_floor_ask_ceiling_to_tick_min_one_tick_spread'),'selfCrossPolicy':const('reject_new_quote_crossing_any_live_own_quote'),
        'computationStatus':const('computed_provisional'),'variants':arr(variant,1,8),'permittedUse':const('research_simulation_only'),'limitations':STRINGS,'input':inputs}
    return inputs,outputs,{
        'units':{'price':'Implicit currency/instrument unit; tick is same unit, inventory integer instrument units, time seconds from caller origin.',
            'cash':'Exact rational currency cash and marked equity with float diagnostics; no currency code or posted minor digits.',
            'parameters':'Supplied risk aversion, annualisation-free model volatility per sqrt(second), liquidityK; no historical estimation.'},
        'horizon':{'bounds':'1..20000 ordered events,1..8 unique variants; strictly increasing seq<=2^53, nondecreasing decimal time; quote size1..10^6, inventory limit0..10^7.',
            'policy':'Horizon stops NEW quoting, not existing fills. Caller events may continue after horizon; pending cancellation/quotes remain until simulated expiry/fill/end.',
            'compatibility':'Legacy permits negative event times and initial cash; this declaration preserves that relative-clock/margin-unconstrained domain. No physical-clock or cash solvency assertion.'},
        'rounding':{'policy':'Reservation/spread binary64 AS formula, bid floor/ask ceiling exact tick, at least one tick spread; cash/inventory exact Fraction accounting.'},
        'missingValues':{'policy':'Null fillRate if no accepted posted quantity; unavailable future markouts are counted, not imputed zero measurements.',
            'diagnostic':'AdverseSelectionCost is a separate covered-markout diagnostic; totalPnL already equals spreadCapture+inventory. Do not subtract adverse diagnostic again.'},
        'limitations':['Deterministic touch/through fills and price/time priority among own quotes; event quantity permits partial fills, but no exchange queue, hidden liquidity or routing response delay.',
            'Only cancellation delay is modelled; no transmission latency, fees, borrow, funding, capital/margin limits, terminal liquidation or calibrated fill probability.',
            'Marked final inventory is retained, not liquidated. Resource complexity depends on live quotes; per-array limits are not a measured throughput/job SLA.',
            'Application adapters must handle the seq integer domain explicitly; this is not an exact string clock adapter or a live broker.']}


MODELS=[('GF-M59',171,'convertible-arbitrage-modeler','convertible_arb',convertible,'convertible-arb'),
        ('GF-M60',172,'fixed-income-arbitrage-engine','fixed_income_arb',fixed_income,'fixed-income-arb'),
        ('GF-M61',173,'merger-arbitrage-tracker','merger_arbitrage',merger,'merger-arbitrage'),
        ('GF-M65',177,'market-making-engine','market_making',market_making,'market-making')]


def configs():
    from test_convertible_arb import config as cb
    from test_fixed_income_arb import config as fi
    from test_m61_merger_arbitrage import base as ma
    from test_m65_market_making import base as mm
    c=cb(ratio='0');c['model']['steps']=10
    return {'GF-M59':c,'GF-M60':fi(),'GF-M61':ma(),'GF-M65':mm()}


def build():
    spec=importlib.util.spec_from_file_location('remaining_closure',PLATFORM/'ci/import_closure.py')
    closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
    def pin(p):return {'path':p.relative_to(PLATFORM).as_posix(),'sha256':hashlib.sha256(p.read_bytes()).hexdigest()}
    for experiment,issue,slug,module,builder,study in MODELS:
        producer=QUANT/f'gefi_quant/{module}.py';m=importlib.import_module('gefi_quant.'+module);version=m.VERSION
        inputs,branches,details=builder();branches=branches if isinstance(branches,list) else [branches]
        meta={'model':const(experiment),'modelVersion':const(version),'configurationSha256':HASH,
            'experimentStatus':const('not_run'),'assurance':const('unsupported_complete_workload'),'sourceIdentityStatus':const('caller_declared_not_registry_verified')}
        outputs={'oneOf':[obj(meta|{'computationStatus':const('blocked'),'code':const('UNSUPPORTED_CAPABILITY')}),*[obj(meta|b) for b in branches]]}
        for s in (inputs,outputs):s['$schema']='https://json-schema.org/draft/2020-12/schema'
        d={'declaration':'model-version-declaration','modelDefinitionId':'model-'+slug,'experimentId':experiment,'issue':issue,
            'producer':pin(producer)|{'version':version,'modelVersionId':version.replace('.','_'),'module':'gefi_quant.'+module,
                'entry':'gefi_quant.'+module+'.'+module,'dependencies':[pin(QUANT/p) for p in closure.closure(QUANT,producer)]},
            'capability':'deterministic','operationScope':'unchanged_bounded_numerical_research_not_empirical_acceptance_or_authorized_execution',
            **details,'permittedUse':['Caller-authorized research/simulation only; no real order or guarantee of convergence/profit.'],
            'runtimeValidation':['Closed JSON shape plus source domain/range/date/ordering/identity checks. Schemas do not replace runtime cross-field checks.',
                'Decimal inputs use the existing parser (abs<=10^6 except explicit positive notional<=10^15); no missing-value defaults.',
                'No shared API/schema/CI/UI change, model activation, tenant grant or durable result admission is created.'],
            'evidence':{label:pin(QUANT/'tests/reference_studies'/f'{study}-2026-12-04-{suffix}.json') for label,suffix in [('inputs','inputs'),('historicalObservation','observed')]},
            'inputSchema':inputs,'outputSchema':outputs}
        d['limitations'] += ['Full '+experiment+' experiment not_run; workload proof unsupported. Existing source/version and historical outcomes are unchanged.']
        c=configs()[experiment];example={'scope':'Authored public synthetic observed integration example, not an oracle, historical data, activated API or empirical experiment.','input':c,'output':getattr(m,module)(c)}
        for name,value in [(version+'.json',d),(version+'-example.json',example)]:
            (QUANT/'declarations'/name).write_text(json.dumps(value,indent=2,sort_keys=True,allow_nan=False)+'\n')

if __name__=='__main__':build()
