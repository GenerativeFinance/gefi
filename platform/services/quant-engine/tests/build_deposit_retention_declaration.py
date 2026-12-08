"""Explicit grouped retention schemas, not schema inference from produced answers."""
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import sys
QUANT=Path(__file__).resolve().parents[1];PLATFORM=QUANT.parents[1]
sys.path.insert(0,str(QUANT))
from gefi_quant.deposit_retention import VERSION,deposit_retention
from test_deposit_retention import config


def obj(p):return {'type':'object','additionalProperties':False,'required':list(p),'properties':p}
def arr(s,lo,hi):return {'type':'array','items':s,'minItems':lo,'maxItems':hi}
def integer(lo,hi):return {'type':'integer','minimum':lo,'maximum':hi}
def nullable(s):return {'oneOf':[{'type':'null'},s]}
def const(v):return {'const':v}
ID={'type':'string','pattern':'^[A-Za-z0-9_-]{1,128}$'}
DATE={'type':'string','pattern':'^[0-9]{4}-[0-9]{2}-[0-9]{2}$','format':'date'}
RATIO=obj({'numerator':{'type':'string','pattern':'^(0|[1-9][0-9]*)$'},'denominator':{'type':'string','pattern':'^[1-9][0-9]*$'}})
ZERO_RATIO=const({'numerator':'0','denominator':'1'})
ONE_RATIO=const({'numerator':'1','denominator':'1'})
POSITIVE_RATIO={'properties':{'numerator':{'pattern':'^[1-9][0-9]*$'}}}


def when(field, value, properties):
    return {
        'if': {'properties': {field: const(value)}},
        'then': {'properties': properties},
    }


def build():
    account=obj({'id':ID,'segment':ID,'openDate':DATE,'exit':nullable(obj({'date':DATE,'kind':{'enum':['customer_closure','internal_migration']}}))})
    inputs=obj({'cohortId':ID,'sourceId':ID,'informationCutoff':DATE,'retentionHorizonsDays':arr(integer(1,36500),1,16),
        'segments':arr(ID,1,32),'accounts':arr(account,0,50000)})
    estimate={'survival':RATIO,'greenwoodSum':nullable(RATIO),'variance':nullable(RATIO),'uncertaintyStatus':{'enum':[
        'unavailable_all_at_risk_events','no_events_plugin_zero_not_certainty','greenwood_plugin_unvalidated_censoring']}}
    uncertainty = {'allOf': [
        when('uncertaintyStatus', 'unavailable_all_at_risk_events', {
            'survival': ZERO_RATIO, 'greenwoodSum': const(None), 'variance': const(None),
        }),
        when('uncertaintyStatus', 'no_events_plugin_zero_not_certainty', {
            'survival': ONE_RATIO, 'greenwoodSum': ZERO_RATIO, 'variance': ZERO_RATIO,
        }),
        when('uncertaintyStatus', 'greenwood_plugin_unvalidated_censoring', {
            key: {'type': 'object', **POSITIVE_RATIO} for key in ('survival', 'greenwoodSum', 'variance')
        }),
    ]}
    step = obj({'day':integer(0,36500),'atRisk':integer(1,50000),'events':integer(1,50000),**estimate})
    horizon = obj({'day':integer(1,36500),'atRisk':integer(0,50000),
                   'status':{'enum':['estimated','beyond_follow_up']},**estimate})
    step['$ref'] = horizon['$ref'] = '#/$defs/uncertainty'
    horizon['allOf'] = [
        when('status', 'estimated', {'atRisk': integer(1, 50000)}),
        when('status', 'beyond_follow_up', {'atRisk': const(0)}),
    ]
    curve = obj({'steps': arr(step, 0, 36501), 'atHorizons': arr(horizon, 0, 16)})
    counts=obj({k:integer(0,50000) for k in ('inCohort','customerClosures','internalMigrations','openAtCutoff')})
    table=obj({'day':integer(0,36500),'atRisk':integer(1,50000),**{k:integer(0,50000) for k in
        ('customerClosures','internalMigrations','administrativeCensors','totalRemovals','remainingAfterDay')}})
    segment = obj({'segment':ID,'cohortStatus':{'enum':['observed','no_cohort']},'accounts':counts,'removalTable':arr(table,0,36501),
                   'customerRetention':curve,'migrationAsExitSensitivity':curve})
    empty_curve = const({'steps': [], 'atHorizons': []})
    segment['allOf'] = [
        when('cohortStatus', 'no_cohort', {
            'accounts': {'properties': {key: const(0) for key in counts['properties']}},
            'removalTable': const([]), 'customerRetention': empty_curve, 'migrationAsExitSensitivity': empty_curve,
        }),
        when('cohortStatus', 'observed', {'accounts': {'properties': {'inCohort': integer(1, 50000)}}}),
    ]
    outputs=obj({'model':const('GF-M83'),'modelVersion':const(VERSION),'configurationSha256':{'type':'string','pattern':'^[0-9a-f]{64}$'},
        'cohortId':ID,'sourceId':ID,'informationCutoff':DATE,'sourceIdentityStatus':const('caller_declared_not_registry_verified'),
        'computationStatus':const('computed_research'),'experimentStatus':const('not_run'),'experimentScope':const('unregistered_grouped_retention_supplement'),
        'target':const('account_count_retention_not_balance_runoff'),'timeConvention':const('calendar_age_days_from_opening_observed_at_cutoff'),
        'tieConvention':const('events_before_same_age_censor_removals'),'censoringAssumption':const('independent_noninformative_unverified'),
        'forecastAccuracy':const('not_evaluated_no_holdout'),'confidenceIntervals':const('not_computed'),
        'excludedAfterCutoff':obj({k:integer(0,50000) for k in ('accountsOpenedAfterCutoff','accountEvents')}),
        'segments':arr(segment,1,32),
        'resourceProfile':obj({'maximumAccounts':const(50000),'maximumObservedAgeDays':const(36500),'maximumExactBits':const(4096),
            'maximumRatioCharacters':const(4000000),'algorithm':const('grouped_age_removals_sorted_once_per_segment')}),
        'limitations':arr({'type':'string','minLength':1},4,4)})
    outputs['$defs'] = {'uncertainty': uncertainty}
    for s in (inputs,outputs):s['$schema']='https://json-schema.org/draft/2020-12/schema'
    spec=importlib.util.spec_from_file_location('retention_closure',PLATFORM/'ci/import_closure.py');closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
    def pin(p):return {'path':p.relative_to(PLATFORM).as_posix(),'sha256':sha256(p.read_bytes()).hexdigest()}
    producer=QUANT/'gefi_quant/deposit_retention.py'
    d={'declaration':'model-version-declaration','modelDefinitionId':'model-deposit-behavior-model','experimentId':'GF-M83','issue':195,
        'producer':pin(producer)|{'version':VERSION,'modelVersionId':VERSION.replace('.','_'),'module':'gefi_quant.deposit_retention',
            'entry':'gefi_quant.deposit_retention.deposit_retention','dependencies':[pin(QUANT/p) for p in closure.closure(QUANT,producer)]},
        'capability':'deterministic','operationScope':'grouped_account_count_retention_and_exact_Greenwood_plugin_variance_only',
        'units':'Counts are whole accounts, time is calendar age days from opening. Survival/Greenwood/variance are exact dimensionless rational strings, not money or cash runoff.',
        'horizon':'0..36500 observed age days,1..16 positive increasing horizons<=36500; at-risk includes events and censors at the horizon before removal. Future observations excluded at informationCutoff.',
        'rounding':'No numerical rounding. Grouped exact Fraction products and Greenwood sums; no floating-point normal quantile or confidence interval.',
        'missingValues':'Null exit means administratively censored at cutoff. Explicit no_cohort gives empty curves. Beyond-follow-up values remain descriptive carried steps with status, never supported forecasts. Terminal all-event Greenwood uncertainty is null, not fabricated zero.',
        'bounds':'At most50000 unique account records and32 segments. Exact numerators/denominators capped4096bits before conversion, cumulative ratio text capped4000000characters including horizon copies. Controlled errors refuse complete computation, no truncation. Structural schema does not replace runtime date/cross-field/budget controls.',
        'assumptions':'One record per account observed from its opening, no delayed entry/left truncation or recurrent events/weights/clustering. Non-informative independent censoring unverified; migration is censoring by default with separate migration-as-exit sensitivity.',
        'permittedUse':['Reproducible descriptive research on supplied account cohorts; no calibrated deposit forecast, cash-runoff stress, policy approval or regulatory certification.'],
        'limitations':['Existing deposit_behavior-1.0.0 pricing beta, balances, accepted declaration and registered7case12execution passed study remain unchanged.',
            'This separate producer experiment is not_run. Synthetic arithmetic checks do not establish institutional predictive performance or censoring adequacy.',
            'No authorized API, current snapshot rights, shared result admission or product availability is created. FZKML excluded.'],
        'references':[{'title':'NIST Kaplan-Meier risk sets and censoring convention','url':'https://www.itl.nist.gov/div898/handbook/apr/section2/apr215.htm'},
            {'title':'IMSL Kaplan-Meier, Greenwood and tied event/censor documentation','url':'https://help.imsl.com/c/cnlstat/current/kaplan_meier_estimates.htm'}],
        'inputSchema':inputs,'outputSchema':outputs}
    c=config();e={'scope':'Observed authored synthetic tie/censor example, not an independent oracle or authorized service run.','input':c,'output':deposit_retention(c)}
    for name,value in [(VERSION+'.json',d),(VERSION+'-example.json',e)]:
        (QUANT/'declarations'/name).write_text(json.dumps(value,indent=2,sort_keys=True,allow_nan=False)+'\n')

if __name__=='__main__':build()
