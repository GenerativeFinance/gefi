"""Explicit gap-ledger schemas; observed example is never an independent oracle."""
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import sys
QUANT=Path(__file__).resolve().parents[1];PLATFORM=QUANT.parents[1]
sys.path.insert(0,str(QUANT))
from gefi_quant.irrbb_gap_ledger import VERSION,METHODS,irrbb_gap_ledger
from test_irrbb_gap_ledger import config


def obj(p):return {'type':'object','additionalProperties':False,'required':list(p),'properties':p}
def arr(s,lo,hi):return {'type':'array','items':s,'minItems':lo,'maxItems':hi}
def integer(lo,hi):return {'type':'integer','minimum':lo,'maximum':hi}
def nullable(s):return {'oneOf':[{'type':'null'},s]}
def const(s):return {'const':s}
ID={'type':'string','pattern':'^[A-Za-z0-9_.:-]{1,128}$'}
DATE={'type':'string','format':'date','pattern':'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'}
MONEY={'type':'string','pattern':'^(0|-?[1-9][0-9]*)$'}
UNSIGNED={'type':'string','pattern':'^(0|[1-9][0-9]*)$'}
POSITIVE={'type':'string','pattern':'^[1-9][0-9]{0,18}$'}
DEC={'type':'string','pattern':r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
RATIO=obj({'numerator':MONEY,'denominator':{'type':'string','pattern':'^[1-9][0-9]*$'}})
NONNEG_RATIO=obj({'numerator':UNSIGNED,'denominator':{'type':'string','pattern':'^[1-9][0-9]*$'}})
ZERO_RATIO=obj({'numerator':const('0'),'denominator':const('1')})
NAMES=['assetsMinor','liabilitiesMinor','gapMinor','cumulativeGapMinor']


def build():
    policy=obj({**{k:ID for k in ('id','version','ownerId','sourceId','jurisdiction')},'method':{'enum':list(METHODS)},
        'effectiveFrom':DATE,'effectiveUntil':nullable(DATE)})
    instrument_common={'id':ID,'sourceId':ID,'side':{'enum':['asset','liability']},'notionalMinor':POSITIVE,'maturityPeriods':integer(1,120)}
    instrument={'oneOf':[obj(instrument_common|{'kind':{'enum':['fixed','floating']},'amortisation':{'enum':['bullet','linear']},'runOffProfile':{'type':'null'}}),
        obj(instrument_common|{'kind':const('nmd'),'amortisation':{'type':'null'},'runOffProfile':arr(DEC,1,120)})]}
    inputs=obj({'currency':{'type':'string','pattern':'^[A-Z]{3}$'},'minorDigits':integer(0,6),'reportingDate':DATE,
        'periodsPerYear':{'type':'integer','enum':[1,2,4,12]},'maximumPeriod':integer(1,120),
        'bucketEnds':arr(integer(1,120),1,32),'postingPolicy':policy,'instruments':arr(instrument,0,500)})
    money_totals=obj({'assetsMinor':UNSIGNED,'liabilitiesMinor':UNSIGNED,'netMinor':MONEY})
    outputs=obj({'model':const('GF-M82'),'modelVersion':const(VERSION),'configurationSha256':{'type':'string','pattern':'^[a-f0-9]{64}$'},
        'computationStatus':const('computed_research'),'experimentStatus':const('not_run'),'experimentScope':const('unregistered_gap_ledger_supplement'),
        **{k:inputs['properties'][k] for k in ('currency','minorDigits','reportingDate','periodsPerYear')},
        'postingPolicy':policy,'policyStatus':const('caller_supplied_not_approved'),
        'sourceIdentityStatus':const('caller_declared_not_registry_verified'),'coverage':const('supplied_positions_only'),
        'repricingConvention':const('fixed_runoff_floating_next_period_nmd_supplied_profile_terminal_residual'),
        'allocationLevel':const('portfolio_side_bucket_not_instrument_postings'),
        'largestRemainderTieBreak':const('earlier_bucket_first_including_overflow_last'),
        'opening':money_totals,'postedTotals':money_totals,'totalRoundingDeltaMinor':obj({k:MONEY for k in ('assets','liabilities','net')}),
        'exactPrincipalResidualMinor':obj({'asset':ZERO_RATIO,'liability':ZERO_RATIO}),
        'buckets':arr(obj({'index':integer(0,32),'afterPeriod':integer(0,120),'upToPeriod':nullable(integer(1,120)),
            'exact':obj({k:NONNEG_RATIO if k in ('assetsMinor','liabilitiesMinor') else RATIO for k in NAMES}),'posted':obj({k:UNSIGNED if k in ('assetsMinor','liabilitiesMinor') else MONEY for k in NAMES}),'roundingDelta':obj({k:RATIO for k in NAMES})}),2,33),
        'instruments':arr(obj({'id':ID,'sourceId':ID,'side':{'enum':['asset','liability']},'notionalMinor':POSITIVE,'exactBuckets':arr(NONNEG_RATIO,2,33)}),0,500),
        'input':inputs,'limitations':arr({'type':'string','minLength':1},1,20)})
    for s in (inputs,outputs):s['$schema']='https://json-schema.org/draft/2020-12/schema'
    spec=importlib.util.spec_from_file_location('gap_closure',PLATFORM/'ci/import_closure.py')
    closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
    def pin(p):return {'path':p.relative_to(PLATFORM).as_posix(),'sha256':sha256(p.read_bytes()).hexdigest()}
    producer=QUANT/'gefi_quant/irrbb_gap_ledger.py'
    d={'declaration':'model-version-declaration','modelDefinitionId':'model-irrbb-alm-modeler','experimentId':'GF-M82','issue':194,
        'producer':pin(producer)|{'version':VERSION,'modelVersionId':VERSION.replace('.','_'),'module':'gefi_quant.irrbb_gap_ledger',
            'entry':'gefi_quant.irrbb_gap_ledger.irrbb_gap_ledger','dependencies':[pin(QUANT/p) for p in closure.closure(QUANT,producer)]},
        'capability':'deterministic','operationScope':'supplied_principal_repricing_quotas_and_explicit_minor_unit_allocation_only',
        'units':{'money':'Input notionals/posted outputs are currency minor-unit integer strings; exact quotas and rounding differences are rational MINOR units.',
            'time':'1..120 periods, explicitly1/2/4/12 periods per year. No calendar-day mapping or implied reset dates.',
            'side':'Asset and liability quotas nonnegative; gap=assets-liabilities, cumulative=sum gap. No currency conversion.'},
        'horizon':{'bounds':'0..500 instruments,1..32 increasing inclusive bucket ends; final overflow bucket always visible. Instrument maturity<=maximumPeriod<=120.',
            'conventions':'Fixed bullet/linear accepted principal schedule; floating full notional in period1; NMD supplied profile with all residual at terminal maturity.'},
        'rounding':{'method':'REQUIRED versioned caller policy, no default. Source/owner/jurisdiction/effective dates are caller claims, not approval.',
            'halfEven':'Half-even each portfolio-side bucket; net and cumulative derived from posted sides. Total differences vs opening remain visible, never plugged.',
            'largestRemainder':'Floor each nonnegative portfolio-side bucket quota; apportion remaining known whole minor units by descending fractional remainder, earlier-bucket tie. Side totals exactly match known opening.',
            'scope':'Allocation depends on declared bucket partition and aggregates within each side BEFORE rounding; it is not an instrument-level journal or fabricated economic cash.',
            'wideIntegers':'Each input uses existing signed64-bit amount domain, strictly positive; aggregate posted totals may exceed it and remain exact decimal strings.'},
        'missingValues':{'policy':'Missing/unknown posting policy, invalid chronology/shape/side/profile, negative/zero notional or excessive dimensions are errors; no invented zero or policy.',
            'emptyBook':'Explicit empty supplied book gives exact zero totals; coverage remains supplied_positions_only, not a complete institution.'},
        'permittedUse':['Analytical research under caller-supplied policy only; not approved accounting, financial advice or regulatory certification.'],
        'limitations':['Not a supervisory rulepack, IRRBB shock calibration, outlier test, EVE/NII, cash ladder, options/behavioural calibration or off-balance-sheet classification.',
            'No current authorized project execution, snapshot rights, shared result admission or genuine product availability is created.',
            'The original six-case/12-execution GF-M82 experiment and separate33-case NMD supplement remain unchanged; their results do not validate this new producer.',
            'This new supplement experiment is not_run. No FZKML capability or work is included.'],
        'references':[{'title':'BCBS SRP98.44 context: repricing gap differs from risk measurement; not authority for our allocation policy',
            'url':'https://www.bis.org/committees/bcbs/basel-framework/standard/srp/98/inforce/2026-01-01/published/2024-07-16'}],
        'inputSchema':inputs,'outputSchema':outputs}
    c=config();example={'scope':'Observed authored synthetic one-minor worked input/output, not the independent oracle or an authorized service run.','input':c,'output':irrbb_gap_ledger(c)}
    for name,value in [(VERSION+'.json',d),(VERSION+'-example.json',example)]:
        (QUANT/'declarations'/name).write_text(json.dumps(value,indent=2,sort_keys=True,allow_nan=False)+'\n')

if __name__=='__main__':build()
