"""Closed model-local controls contract; observed example is not the oracle."""
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import sys
QUANT=Path(__file__).resolve().parents[1];PLATFORM=QUANT.parents[1]
sys.path.insert(0,str(QUANT))
from gefi_quant.basel_rwa_controls import VERSION,basel_rwa_controls
from test_basel_rwa_controls import config


def obj(p):return {'type':'object','additionalProperties':False,'required':list(p),'properties':p}
def arr(s,lo,hi):return {'type':'array','items':s,'minItems':lo,'maxItems':hi}
def mapping(s,hi):return {'type':'object','additionalProperties':s,'maxProperties':hi}
def nullable(s):return {'oneOf':[{'type':'null'},s]}
def const(v):return {'const':v}
ID={'type':'string','pattern':'^[A-Za-z0-9_.:-]{1,128}$'}
DATE={'type':'string','format':'date','pattern':'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'}
MONEY={'type':'string','pattern':'^(0|-?[1-9][0-9]*)$'}
NONNEG={'type':'string','pattern':'^(0|[1-9][0-9]*)$'}
INPUT_MONEY={'type':'string','pattern':'^(0|-?[1-9][0-9]{0,18})$'}
INPUT_NONNEG={'type':'string','pattern':'^(0|[1-9][0-9]{0,18})$'}
DEC={'type':'string','pattern':r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
RATIO=obj({'numerator':MONEY,'denominator':{'type':'string','pattern':'^[1-9][0-9]*$'}})
NONNEG_RATIO=obj({'numerator':NONNEG,'denominator':{'type':'string','pattern':'^[1-9][0-9]*$'}})
BOOL={'type':'boolean'}
CLASSES={'enum':['sovereign','bank','corporate','retail_regulatory','residential_mortgage']}
TEXT={'type':'string','minLength':1,'maxLength':128}


def build():
    irb=obj({k:DEC for k in ('lgdSeniorUnsecured','maturityYears','pdFloor','scalingFactor')})
    minimums=obj({k:DEC for k in ('cet1','tier1','total')})
    pack=obj({'id':ID,'version':ID,'jurisdiction':ID,'effectiveFrom':DATE,'effectiveUntil':nullable(DATE),
        'references':mapping(TEXT,2048),'saRiskWeights':mapping(mapping(DEC,256),5),
        'ltvBands':arr(obj({'maxLtv':nullable(DEC),'riskWeight':DEC}),1,64),
        'defaultedRiskWeight':DEC,'ccf':mapping(DEC,64),'collateralHaircuts':mapping(DEC,64),'fxHaircut':DEC,
        'irbFoundationCorporate':irb,'capitalMinimums':minimums})
    deduction=obj({'id':ID,'amountMinor':INPUT_NONNEG})
    exposure=obj({'id':ID,'exposureClass':CLASSES,'approach':{'enum':['sa','irb_foundation']},'grade':nullable(ID),
        'ltv':nullable(DEC),'defaulted':BOOL,'onBalanceMinor':INPUT_NONNEG,
        'offBalance':arr(obj({'type':ID,'amountMinor':INPUT_NONNEG}),0,64),
        'collateral':arr(obj({'type':ID,'valueMinor':INPUT_NONNEG,'currencyMismatch':BOOL}),0,64),
        'guarantee':nullable(obj({'guarantorClass':{'enum':['sovereign','bank','corporate']},'guarantorGrade':ID,'coveredMinor':INPUT_NONNEG})),
        'pd':nullable(DEC)})
    inputs=obj({'requestedAssurance':const('none'),'currency':{'type':'string','pattern':'^[A-Z]{3}$'},
        'minorDigits':{'type':'integer','minimum':0,'maximum':6},'reportingDate':DATE,'rulePack':pack,
        'approvals':arr(obj({'approach':const('irb_foundation'),'exposureClass':const('corporate'),'approvalId':ID}),0,8),
        'exposures':arr(exposure,1,5000),'capital':obj({'cet1GrossMinor':INPUT_MONEY,'at1Minor':INPUT_NONNEG,
            'tier2Minor':INPUT_NONNEG,'deductions':arr(deduction,0,256)})})
    base_row={'id':ID,'exposureClass':CLASSES,'eadMinor':NONNEG,'rwaMinor':NONNEG}
    sa=obj(base_row|{'approach':const('sa'),'exposureAfterCollateral':NONNEG_RATIO,'coveredByGuarantee':NONNEG_RATIO,
        'obligorRiskWeight':NONNEG_RATIO,'guarantorRiskWeight':nullable(NONNEG_RATIO),'rwaExact':NONNEG_RATIO})
    irb_row=obj(base_row|{'approach':const('irb_foundation'),'pdUsed':NONNEG_RATIO,
        'riskWeightFloat':{'type':'number','minimum':0},'arithmetic':const('float_normal_cdf')})
    cap_ratio={'oneOf':[obj({'status':const('unavailable'),'reason':{'enum':['unresolved_classifications','zero_rwa']}}),
        obj({'status':const('computed'),'numeratorMinor':MONEY,'denominatorRwaMinor':NONNEG,
            'ratio':RATIO,'minimum':NONNEG_RATIO,'meetsMinimum':BOOL})]}
    exceptions={'oneOf':[obj({'exposureId':ID,'code':const('GUARANTEE_NOT_BENEFICIAL')}),
        obj({'exposureId':ID,'code':const('INELIGIBLE_COLLATERAL_NOT_RECOGNISED'),'type':ID})]}
    outputs=obj({'model':const('GF-M84'),'modelVersion':const(VERSION),
        'configurationSha256':{'type':'string','pattern':'^[0-9a-f]{64}$'},'experimentStatus':const('not_run'),
        'assurance':const('unsupported_complete_workload'),'sourceIdentityStatus':const('caller_declared_not_registry_verified'),
        'computationStatus':{'enum':['computed','incomplete_unresolved_classifications']},
        'currency':inputs['properties']['currency'],'minorDigits':inputs['properties']['minorDigits'],
        'rulePack':obj({k:pack['properties'][k] for k in ('id','version','jurisdiction','effectiveFrom','effectiveUntil')}|
            {'sha256':{'type':'string','pattern':'^[0-9a-f]{64}$'}}),
        'exposures':arr({'oneOf':[sa,irb_row]},0,5000),'rwaByClassMinor':mapping(NONNEG,5),'totalRwaMinor':NONNEG,
        'allocationResidualMinor':const('0'),
        'unresolvedClassifications':arr(obj({'exposureId':ID,'exposureClass':CLASSES,
            'reason':{'enum':['ltv_missing','grade_not_in_rule_pack','guarantor_grade_not_in_rule_pack']}}),0,5000),
        'dataExceptions':arr(exceptions,0,25000),
        'capitalBridgeMinor':obj({k:MONEY for k in ('cet1Gross','cet1','tier1','total')}|
            {'at1':NONNEG,'tier2':NONNEG,'deductions':arr(obj({'id':ID,'amountMinor':NONNEG}),0,256)}),
        'capitalRatios':obj({k:cap_ratio for k in ('cet1','tier1','total')}),
        'sourceReferences':obj({'rulesUsed':arr(TEXT,0,2048),'missing':arr(TEXT,0,2048),
            'completeness':nullable(NONNEG_RATIO),'citations':mapping(TEXT,2048)}),
        'approachAuthorisations':arr(TEXT,0,8),'regulatoryStatus':const('rule_pack_supplied_not_reviewed'),
        'comparativeScenarios':const('analytical_only'),'upstreamModelVersion':const('basel-rwa-1.0.0'),
        'validationScope':const('bounded_arithmetic_input_controls_only'),
        'capitalAdjustmentContract':const('nonnegative_deduction_lines_no_reversal_or_addition_inference'),
        'capitalArithmeticStatus':{'enum':['negative_cet1_visible','nonnegative_cet1']},
        'eligibilityStatus':const('not_assessed'),'experimentScope':const('unregistered_input_controls_supplement'),
        'controlCounts':obj({'exposures':{'type':'integer','minimum':1,'maximum':5000},
            'nestedRows':{'type':'integer','minimum':1,'maximum':20000},'maximumNestedRows':const(20000)})})
    for s in (inputs,outputs):s['$schema']='https://json-schema.org/draft/2020-12/schema'
    spec=importlib.util.spec_from_file_location('controls_closure',PLATFORM/'ci/import_closure.py')
    closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
    def pin(p):return {'path':p.relative_to(PLATFORM).as_posix(),'sha256':sha256(p.read_bytes()).hexdigest()}
    producer=QUANT/'gefi_quant/basel_rwa_controls.py'
    d={'declaration':'model-version-declaration','modelDefinitionId':'model-basel-rwa-capital-calculator','experimentId':'GF-M84','issue':196,
        'producer':pin(producer)|{'version':VERSION,'modelVersionId':VERSION.replace('.','_'),'module':'gefi_quant.basel_rwa_controls',
            'entry':'gefi_quant.basel_rwa_controls.basel_rwa_controls','dependencies':[pin(QUANT/p) for p in closure.closure(QUANT,producer)]},
        'capability':'deterministic','operationScope':'bounded_arithmetic_input_controls_over_unchanged_supplied_pack_rwa_kernel',
        'units':'One currency, explicit minorDigits, canonical signed64 input minor-unit strings; aggregate money strings may exceed signed64. Exact SA ratios use numerator/positive-denominator strings. IRB retains float normal-CDF arithmetic.',
        'horizon':'Single reporting date within caller pack effectiveFrom inclusive/effectiveUntil exclusive. No projection, PD calibration or dated default/recovery cashflow model.',
        'rounding':'Unchanged upstream half-even per exposure RWA; aggregate is sum of posted exposure rows. Capital is exact integer addition/subtraction; ratios exact rational over total posted RWA.',
        'missingValues':'Unresolved grades/guarantor grades/LTV remain excluded from supplied-book RWA with all capital ratios unavailable; zero RWA also unavailable. No invented classification, floor or approval.',
        'arithmeticDomain':'Nonnegative guarantee coverage, unique nonnegative deduction-only capital lines, nonnegative AT1/Tier2. Signed gross/net CET1 deficits remain visible. IRB floor<1, LGD<=1, positive maturity and nonnegative maturity multiplier; these are numerical controls, not legal parameters.',
        'bounds':'1..5000 exposures,0..8 caller approvals,0..256 deductions,64 offbalance and64 collateral rows/exposure. At most20000 nested deduction/approval/LTV/offbalance/collateral/guarantee rows. Runtime validates decimal/rate/amount bounds, cross-field semantics and finite nonnegative RWA; JSON Schema is structural, not an alternative policy validator.',
        'permittedUse':['Deterministic supplied-pack research only; no regulatory certification, credit decision, qualified-capital determination or production approval.'],
        'limitations':['Caller-provided rule packs, references, approval IDs and eligibility remain unverified. No current authorized API execution, tenant snapshot rights or registry admission is created.',
            'No jurisdictional legal pack, operational/market RWA, leverage ratio, aggregate floor, capital conservation/countercyclical/systemic buffers, conversion/currency/maturity mismatch or legal CRM eligibility is added.',
            'Original GF-M84 eight-case/26-execution registered numerical result stays unchanged. This distinct supplement experiment is not_run, not a predictive or regulatory validation.',
            'Capital reversals/additions require a different explicit contract; they cannot be represented as negative deductions. No FZKML work is included.'],
        'references':[{'title':'Historical BCBS CRE22 guarantee protected/unprotected context, not an effective jurisdictional policy',
            'url':'https://www.bis.org/committees/bcbs/basel-framework/standard/cre/22/inforce/2019-12-15/published/2019-12-15'}],
        'inputSchema':inputs,'outputSchema':outputs}
    c=config();example={'scope':'Observed authored synthetic SA input/output; illustrative weights/minima, not legal policy or independent oracle.','input':c,'output':basel_rwa_controls(c)}
    for name,value in [(VERSION+'.json',d),(VERSION+'-example.json',example)]:
        (QUANT/'declarations'/name).write_text(json.dumps(value,indent=2,sort_keys=True,allow_nan=False)+'\n')

if __name__=='__main__':build()
