"""Explicit signed-futures observation schema; observed example is not an oracle."""
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

QUANT=Path(__file__).resolve().parents[1];PLATFORM=QUANT.parents[1]
sys.path.insert(0,str(QUANT))
from gefi_quant.futures_calendar_marks import VERSION,COSTS,futures_calendar_marks
from test_m63_futures_calendar_marks import config


def obj(p):return {'type':'object','additionalProperties':False,'required':list(p),'properties':p}
def arr(s,lo=0,hi=30):return {'type':'array','items':s,'minItems':lo,'maxItems':hi}
DEC={'type':'string','pattern':r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
INT={'type':'string','pattern':'^(0|-?[1-9][0-9]{0,18})$'}
ID={'type':'string','pattern':'^[A-Za-z0-9_.:-]{1,128}$'}
CUR={'type':'string','pattern':'^[A-Z]{3}$'}
DATE={'type':'string','format':'date','pattern':r'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'}
NUM={'type':'number'}
RATIO=obj({'numerator':{'type':'string','pattern':'^(0|-?[1-9][0-9]*)$'},'denominator':{'type':'string','pattern':'^[1-9][0-9]*$'}})
QTY={'type':'integer','minimum':-100000,'maximum':100000,'not':{'const':0}}
LOG={'oneOf':[obj({'status':{'const':'available'},'value':NUM,'reason':{'type':'null'}}),
               obj({'status':{'const':'unavailable'},'value':{'type':'null'},'reason':{'const':'NONPOSITIVE_FUTURES_PRICE'}})]}
CURVE=obj({'spreadPerUnit':RATIO,'priceSlopePerCalendarYear':RATIO,'logCarry':LOG})


def build():
    leg=obj({'contractId':ID,'underlyingId':ID,'underlyingUnit':ID,'currency':CUR,'multiplier':DEC,'quantity':QTY,
        'entryPrice':DEC,'exitPrice':DEC,'priceBasis':{'const':'tradable_contract_price'},'sourceId':ID,
        **{k:DATE for k in ['expiryDate','deliveryStart','deliveryEnd','exitBeforeDate']}})
    inputs=obj({'currency':CUR,'minorDigits':{'type':'integer','minimum':0,'maximum':6},'underlyingId':ID,'underlyingUnit':ID,
        'entryDate':DATE,'exitDate':DATE,'near':leg,'far':leg,'maxAbsUnderlyingUnits':DEC,'costs':obj({k:DEC for k in COSTS}),
        'requestedAssurance':{'enum':['none','proof_required']}})
    meta={'model':{'const':'GF-M63'},'modelVersion':{'const':VERSION},'configurationSha256':{'type':'string','pattern':'^[a-f0-9]{64}$'},
        'experimentStatus':{'const':'not_run'},'assurance':{'const':'unsupported_complete_workload'},'sourceIdentityStatus':{'const':'caller_declared_not_registry_verified'}}
    output_leg=obj({'contractId':ID,'sourceId':ID,'quantity':QTY,'underlyingUnits':RATIO,'grossPnlMajor':RATIO,'roundedPnlMinor':INT})
    outputs={'oneOf':[obj(meta|{'computationStatus':{'const':'blocked'},'code':{'const':'UNSUPPORTED_CAPABILITY'}}),
        obj(meta|{'computationStatus':{'const':'computed_provisional'},'executionStatus':{'const':'simulated_only'},
            'method':{'const':'signed_futures_marks_exact_unit_neutral_reconciliation'},'currency':CUR,'minorDigits':{'type':'integer','minimum':0,'maximum':6},
            'underlyingId':ID,'underlyingUnit':ID,'entryDate':DATE,'exitDate':DATE,
            'expiryGapDays':{'type':'integer','minimum':1,'maximum':3660000},'holdingDays':{'type':'integer','minimum':1,'maximum':3660000},
            'dayCount':{'const':'ACT/365F'},'direction':{'enum':['long_far_short_near','short_far_long_near']},
            'entryCurve':CURVE,'exitCurve':CURVE,'spreadChangePerUnit':RATIO,'legs':obj({'near':output_leg,'far':output_leg}),
            'costs':obj({k:obj({'exactMajor':RATIO,'roundedMinor':INT}) for k in COSTS}),
            'summary':obj({**{k:RATIO for k in ['exactGrossMajor','exactCostsMajor','exactNetMajor','roundingResidualMinor','unitResidual','grossIdentityResidualMajor']},
                **{k:INT for k in ['roundedGrossMinor','roundedCostsMinor','roundedNetMinor']}}),
            'roundingPolicy':{'const':'half_even_each_leg_pnl_and_each_cost_then_sum;residual_vs_exact_reported'},
            'executionAvailability':{'const':'unavailable_contract_marks_only'},'marginAvailability':{'const':'unavailable_not_assessed'},
            'permittedUse':{'const':'descriptive_signed_futures_research_only'},'limitations':arr({'type':'string','minLength':1},1)})]}
    for s in (inputs,outputs):s['$schema']='https://json-schema.org/draft/2020-12/schema'
    spec=importlib.util.spec_from_file_location('closure',PLATFORM/'ci/import_closure.py')
    closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
    def pin(p):return {'path':p.relative_to(PLATFORM).as_posix(),'sha256':hashlib.sha256(p.read_bytes()).hexdigest()}
    producer=QUANT/'gefi_quant/futures_calendar_marks.py'
    declaration={'declaration':'model-version-declaration','modelDefinitionId':'model-calendar-spread-optimizer','experimentId':'GF-M63','issue':175,
        'producer':pin(producer)|{'version':VERSION,'modelVersionId':'futures-calendar-marks-1_0_0','module':'gefi_quant.futures_calendar_marks',
            'entry':'gefi_quant.futures_calendar_marks.futures_calendar_marks','dependencies':[pin(QUANT/p) for p in closure.closure(QUANT,producer)]},
        'capability':'deterministic','operationScope':'retrospective_signed_futures_marks_and_unit_neutral_pnl_not_carry_pricing_or_optimization',
        'units':{'prices':'Signed common-currency major units per underlying unit, same actual contract at entry and exit.',
            'positions':'Signed integer contracts times positive multiplier; exact opposing underlying units, explicit absolute-unit cap.',
            'pnl':'Exact currency major Fractions; financial outputs are rational/decimal strings, not JS floating cash.',
            'costs':'Explicit total-position major-unit amounts for each of6 lines; no per-contract fee inference.',
            'curve':'Far-minus-near price; signed slope per calendar year uses ACT/365F; log(Ffar/Fnear)/expiryGapYears only when both positive.'},
        'horizon':{'holding':'Date-only entry<exit. Exit strictly before BOTH caller-provided exclusive exitBeforeDate; cutoff<=expiry<=deliveryStart<=deliveryEnd.',
            'contracts':'Near expiry<far expiry and near deliveryEnd<far deliveryStart; distinct same-underlying/unit/currency contracts.',
            'bounds':'2 contracts; prices/multiplier/cap/costs bounded by existing decimal parser, quantity-100000..100000 excluding0, minorDigits0..6.'},
        'rounding':{'policy':'Half-even each leg gross PnL and each explicit cost into minor units; sum rounded legs/costs then subtract. Signed64-bit minor checks.',
            'reconciliation':'Exact gross=sum leg PnL=far signed underlying units*change in far-minus-near spread. Rounded net=sum rounded legs-sum rounded costs exactly.',
            'residual':'roundedNetMinor-exactNetMajor*10^minorDigits is a visible rational rounding diagnostic, never an economic balancing plug.',
            'logCarry':'Binary64 log diagnostic only; no shifted-price substitute or percentage/margin-return claim.'},
        'missingValues':{'inputs':'Every price, cost, unit, date and cutoff explicit; missing/null is refused, zero/negative marks preserved.',
            'logCarry':'Unavailable/null NONPOSITIVE_FUTURES_PRICE when either mark<=0, even if their ratio is positive.',
            'execution':'Contract marks alone never establish executable quotes or margin/funding feasibility; availability remains explicitly unavailable.'},
        'permittedUse':['Caller-authorized retrospective numerical/synthetic research only; no order, trade approval or registered empirical result.'],
        'limitations':['Not a carry pricer, strategy forecast, optimizer, return-on-margin or decision-time signal.',
            'No licensed market data or verified contract master/rights/source/time/cutoff; sourceIdentityStatus remains caller-declared.',
            'Cost amounts are declared scenarios; zero means an excluded input, not measured absence of real costs.',
            'No calibrated bid/ask/latency/fill/impact, settlement, variation-margin or capital feasibility; physical unit neutrality is not risk neutrality.',
            'Legacy calendar_spread1.0.1/roll-attribution/reference evidence are unchanged. Full GF-M63 experiment not_run; workload proof unsupported.'],
        'runtimeValidation':['Closed shape plus exact context/quantity/exposure/chronology/delivery/positive multiplier/nonnegative cost checks.',
            'No shared schema, API, tenant grant, durable result admission or UI capability is added.'],
        'references':['https://github.com/GenerativeFinance/gefi/blob/a3c4532852e1758840f34309544a97fcfb77ed2a/platform/docs/financial/calendar-spread-optimizer-research.md'],
        'inputSchema':inputs,'outputSchema':outputs}
    c=config();c['near'].update(entryPrice='-37.63',exitPrice='-30');c['far'].update(entryPrice='20',exitPrice='21')
    example={'scope':'Observed authored synthetic signed-mark example, not an independent oracle, historical dataset, authorized execution or final experiment.',
        'input':c,'output':futures_calendar_marks(c)}
    for name,value in [(VERSION+'.json',declaration),(VERSION+'-example.json',example)]:
        (QUANT/'declarations'/name).write_text(json.dumps(value,indent=2,sort_keys=True,allow_nan=False)+'\n')


if __name__=='__main__':build()
