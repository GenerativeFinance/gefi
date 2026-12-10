"""Explicit closed numerical interface and separately labeled observed example."""
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

QUANT=Path(__file__).resolve().parents[1];PLATFORM=QUANT.parents[1]
sys.path.insert(0,str(QUANT))
from gefi_quant.black76_greeks import VERSION,GREEKS,black76_greeks
from test_m64_black76_greeks import config


def obj(p):return {'type':'object','additionalProperties':False,'required':list(p),'properties':p}
def arr(s,hi=16):return {'type':'array','items':s,'maxItems':hi}
def nullable(s):return {'anyOf':[s,{'type':'null'}]}
NUM={'type':'number'};NN={'type':'number','minimum':0}
DEC={'type':'string','pattern':r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
ID={'type':'string','pattern':r'^[A-Za-z0-9_.:-]{1,128}$'}
HASH={'type':'string','pattern':'^[a-f0-9]{64}$'}


def build():
    inputs=obj({'currency':{'type':'string','pattern':'^[A-Z]{3}$'},
        **{k:DEC for k in ['forward','strike','discountFactor','yearFraction','volatility','contractMultiplier','quantity']},
        'optionType':{'enum':['call','put']},'scenarios':arr(obj({'id':ID,'forwardShift':DEC,'volatilityShift':DEC,'costPerUnit':DEC})),
        'requestedAssurance':{'enum':['none','proof_required']}})
    meta={'model':{'const':'GF-M64'},'modelVersion':{'const':VERSION},'configurationSha256':HASH,
        'experimentStatus':{'const':'not_run'},'assurance':{'const':'unsupported_complete_workload'},'sourceIdentityStatus':{'const':'caller_declared_not_registry_verified'}}
    units={'price':'common_currency_per_underlying_unit','position':'quantity_times_contractMultiplier_underlying_units',
        'delta':'pv_change_per_forward_currency_unit','gamma':'pv_change_per_squared_forward_currency_unit',
        'vega':'pv_change_per_unit_annualized_decimal_volatility','theta':'pv_change_per_calendar_year_at_fixed_forward_and_discount',
        'discountSensitivity':'pv_change_per_unit_discount_factor','scenarioPnl':'common_currency_present_value'}
    computed=obj(meta|{'computationStatus':{'const':'computed_provisional'},'executionStatus':{'const':'simulated_only'},
        'currency':{'type':'string','pattern':'^[A-Z]{3}$'},'method':{'const':'black76_forward_greeks_direct_complementary_normal_tails'},
        'pricePerUnit':NN,'positionPv':NUM,'greekStatus':{'enum':['computed','unavailable_at_zero_time_or_volatility']},
        'greeksPerUnit':obj({k:nullable(NUM) for k in GREEKS}),'positionGreeks':obj({k:nullable(NUM) for k in GREEKS}),
        'precisionWarnings':arr({'const':'binary64_normal_tail_underflow'},1),
        'scenarios':arr(obj({'id':ID,'forward':NN,'volatility':NN,'pricePerUnit':NN,'positionOptionPnl':NUM,
            'fixedInitialPvDeltaHedgePnl':nullable(NUM),'transactionCost':NN,'hedgedNetPnl':nullable(NUM)})),
        'units':obj({k:{'const':v} for k,v in units.items()}),'permittedUse':{'const':'numerical_research_only'},
        'limitations':arr({'type':'string','minLength':1},30)})
    outputs={'oneOf':[computed,obj(meta|{'computationStatus':{'const':'blocked'},'code':{'const':'UNSUPPORTED_CAPABILITY'}})]}
    for s in (inputs,outputs):s['$schema']='https://json-schema.org/draft/2020-12/schema'
    spec=importlib.util.spec_from_file_location('closure',PLATFORM/'ci/import_closure.py')
    closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
    def pin(p):return {'path':p.relative_to(PLATFORM).as_posix(),'sha256':hashlib.sha256(p.read_bytes()).hexdigest()}
    producer=QUANT/'gefi_quant/black76_greeks.py'
    declaration={'declaration':'model-version-declaration','modelDefinitionId':'model-options-vol-arb-engine','experimentId':'GF-M64','issue':176,
        'producer':pin(producer)|{'version':VERSION,'modelVersionId':'black76-forward-greeks-1_0_0','module':'gefi_quant.black76_greeks',
            'entry':'gefi_quant.black76_greeks.black76_greeks','dependencies':[pin(QUANT/p) for p in closure.closure(QUANT,producer)]},
        'capability':'deterministic','operationScope':'numerical_black76_forward_greeks_and_fixed_context_scenarios_not_surface_calibration',
        'units':units,'horizon':{'time':'Explicit remaining year fraction0..50; no date/day-count inference.',
            'scenarios':'At most16 simultaneous forward/volatility shocks holding time and discount fixed; not simulated future paths.'},
        'rounding':{'method':'Binary64, no monetary posting. Direct complementary normal tails; ATM price uses exact erf difference identity.',
            'oracle':'12 independently specified inputs:80-digit mpmath numerical derivatives;4 direct payoff quadratures. Expected values never read from GeFi output.',
            'tolerance':'Relative5e-12 for Greeks,1e-9 for prices, absolute1e-300; tail comparisons cannot disappear under a broad absolute tolerance.',
            'underflow':'Normal tails that round to0 are labeled; no arbitrary-precision promise for untested extremes.'},
        'missingValues':{'inputs':'All fields explicit; absent/null/invalid values refused. Decimal strings including explicit zeros.',
            'boundaries':'Zero time/volatility has intrinsic price with all per-unit Greeks unavailable. A zero-size position has zero position sensitivities.',
            'scenarios':'Unavailable initial hedge derivative makes hedge/net scenario PnL null, while option PnL and declared costs remain inspectable.'},
        'permittedUse':['Caller-authorized offline numerical research only; no executable price or trade recommendation.'],
        'limitations':['Supplied European Black76 context only; not spot Greeks, a calibrated surface, empirical market outcome or verified dataset.',
            'Theta excludes rate/discount/forward drift. Initial PV delta hedge at fixed context is not an intertemporal cash strategy.',
            'Costs are declared; no queue, partial fills, borrow, margin, latency or market calibration.',
            'Existing quote-IV/vol-arb/SVI producers and historic receipts remain unchanged. Full GF-M64 study not_run and workload proof unsupported.'],
        'runtimeValidation':['Closed input/output shape; positive forward/strike/discount/multiplier; volatility0..5,time0..50, bounded signed quantity and shifts.',
            'Unique scenario IDs; invalid shifted forward/volatility refused. No shared admission, entitlement or API route is added.'],
        'evidence':{'independentOracle':pin(QUANT/'tests/reference_studies/black76-greeks-independent-2026-12-07.json'),
                    'independentBuilder':pin(QUANT/'tests/build_black76_greeks_reference.py')},
        'references':['https://mpmath.org/doc/1.3.0/calculus/differentiation.html',
            'https://raw.githubusercontent.com/lballabio/QuantLib/v1.40/ql/pricingengines/blackformula.hpp'],
        'inputSchema':inputs,'outputSchema':outputs}
    c=config();example={'scope':'Observed synthetic numerical interface example, not an oracle, authorized run or empirical attempt.',
        'input':c,'output':black76_greeks(c)}
    for name,value in [(VERSION+'.json',declaration),(VERSION+'-example.json',example)]:
        (QUANT/'declarations'/name).write_text(json.dumps(value,indent=2,sort_keys=True,allow_nan=False)+'\n')


if __name__=='__main__':build()
