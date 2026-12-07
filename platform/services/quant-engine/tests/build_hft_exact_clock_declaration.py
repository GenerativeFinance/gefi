"""Source-specified closed schemas; worked producer output is not a reference oracle."""
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
QUANT=Path(__file__).resolve().parents[1];PLATFORM=QUANT.parents[1]
sys.path.insert(0,str(QUANT))
from gefi_quant.hft_exact_clock import VERSION,MAX_WORK,MAX_SNAPSHOT_LEVELS,hft_exact_clock
from gefi_quant.hft_signal import VERSION as UPSTREAM
from test_m66_hft_exact_clock import high_clock


def obj(p):return {'type':'object','additionalProperties':False,'required':list(p),'properties':p}
def arr(s,lo=0,hi=20000):return {'type':'array','items':s,'minItems':lo,'maxItems':hi}
def const(s):return {'const':s}
def nullable(s):return {'oneOf':[{'type':'null'},s]}
def integer(lo=0,hi=20000):return {'type':'integer','minimum':lo,'maximum':hi}
CLOCK={'type':'string','pattern':'^(0|[1-9][0-9]{0,18})$'}
DEC={'type':'string','pattern':r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
ID={'type':'string','pattern':'^[A-Za-z0-9_.:-]{1,128}$'}
HASH={'type':'string','pattern':'^[a-f0-9]{64}$'}
NUM={'type':'number'}
BOOL={'type':'boolean'}
RATIO=obj({'numerator':{'type':'string','pattern':'^(0|-?[1-9][0-9]*)$'},'denominator':{'type':'string','pattern':'^[1-9][0-9]*$'}})
VALUE=obj({'exact':RATIO,'value':NUM})


def build():
    header={'seq':CLOCK,'timestampNs':CLOCK}
    level=obj({'price':DEC,'size':integer(1,10**12)})
    message={'oneOf':[obj(header|{'type':const('snapshot'),'bids':arr(level),'asks':arr(level)}),
        obj(header|{'type':const('level'),'side':{'enum':['bid','ask']},'price':DEC,'size':integer(0,10**12)}),
        obj(header|{'type':const('trade')})]}
    inputs=obj({'venueId':ID,'instrumentId':ID,'clockSource':ID,'depthLevels':integer(1,50),
        'observationDelaysNs':arr(CLOCK,1,16),'labelHorizonNs':CLOCK,'sampleTimesNs':arr(CLOCK,1,1000),
        'forecastCoefficient':DEC,'messages':arr(message,1),'dataCoverageEndNs':CLOCK,
        'hawkes':nullable(obj({**{k:DEC for k in ('mu','alpha','beta')},**{k:CLOCK for k in ('windowStartNs','windowEndNs','timeUnitNs')}})),
        'requestedAssurance':{'enum':['none','proof_required']}})
    label=obj({'horizonNs':CLOCK,'midChange':VALUE,'forecast':VALUE})
    sample_header={'sampleTimeNs':CLOCK,'observationCutoffNs':CLOCK}
    emitted=sample_header|{'status':const('emitted'),**{k:VALUE for k in ('bestBid','bestAsk','mid','spread','imbalance','microprice')}}
    sample={'oneOf':[obj({'sampleTimeNs':CLOCK,'status':const('no_observation_before_delay')}),
        obj(sample_header|{'status':{'enum':['unreliable_book_awaiting_snapshot','crossed_book_suppressed','one_sided_book']}}),
        obj(emitted|{'label':label,'labelStatus':const('observed_horizon_inside_declared_coverage')}),
        obj(emitted|{'label':{'type':'null'},'labelStatus':{'enum':['unavailable_declared_coverage_end','unavailable_book_at_label_horizon']}})]}
    loss_fields={'observationDelayNs':CLOCK,'samples':arr(sample,1,1000),'emittedCount':integer(0,1000)}
    delay={'oneOf':[obj(loss_fields|{'labelledCount':const(0),'meanSquaredError':{'type':'null'},'zeroForecastMeanSquaredError':{'type':'null'}}),
        obj(loss_fields|{'labelledCount':integer(1,1000),'meanSquaredError':VALUE,'zeroForecastMeanSquaredError':VALUE})]}
    hawkes=nullable(obj({'timeUnitNs':CLOCK,'eventCount':integer(),'branchingRatio':NUM,'stationary':BOOL,
        'logLikelihood':NUM,'poissonMleRate':NUM,'poissonLogLikelihood':NUM,
        'intensityAtSamples':arr(obj({'sampleTimeNs':CLOCK,'intensity':NUM}),0,1000),'parameterSource':const('supplied_not_estimated')}))
    meta={'model':const('GF-M66'),'modelVersion':const(VERSION),'configurationSha256':HASH,
        'experimentStatus':const('not_run'),'assurance':const('unsupported_complete_workload'),
        'sourceIdentityStatus':const('caller_declared_not_registry_verified')}
    computed=meta|{'computationStatus':const('computed_provisional'),'artifactType':const('hft_signal_research'),'artifactVersion':const(2),
        'venueId':ID,'clockSource':ID,'timeUnit':const('nanoseconds_decimal_string_caller_clock'),
        'imbalanceUnit':const('dimensionless_in_[-1,1]'),'priceUnit':const('currency_per_unit'),
        'replayPolicy':const('drop_duplicates_drop_out_of_order_gaps_unreliable_until_snapshot'),
        'causality':const('features_use_messages_with_timestamp_le_sample_minus_delay_labels_separate'),
        'replayDiagnostics':obj({**{k:integer() for k in ('applied','duplicates','outOfOrder','gaps','snapshots','messagesReceived')},
            'missingMessages':{'type':'string','pattern':'^(0|[1-9][0-9]*)$'},'finalBookReliable':BOOL,'finalBookCrossed':BOOL}),
        'signalByDelay':arr(delay,1,16),'hawkes':hawkes,'permittedUse':const('research_only_no_execution_or_latency_claim'),
        'limitations':arr({'type':'string','minLength':1},1,20),'input':inputs,
        'upstreamConfigurationSha256':HASH,'upstreamModelVersion':const(UPSTREAM),
        'clockEncoding':const('canonical_unsigned_decimal_string'),'dataCoverageEndNs':CLOCK,'dataCoverageStatus':const('caller_declared_not_verified'),
        'workBound':obj({'estimatedUnits':integer(1,MAX_WORK),'maximumUnits':const(MAX_WORK),
            'snapshotLevels':integer(0,MAX_SNAPSHOT_LEVELS),'maximumSnapshotLevels':const(MAX_SNAPSHOT_LEVELS),
            'scope':const('replay_level_visits_sort_comparisons_hawkes_visits_not_wall_time')})}
    outputs={'oneOf':[obj(meta|{'computationStatus':const('blocked'),'code':const('UNSUPPORTED_CAPABILITY')}),obj(computed)]}
    for s in (inputs,outputs):s['$schema']='https://json-schema.org/draft/2020-12/schema'
    spec=importlib.util.spec_from_file_location('hft_closure',PLATFORM/'ci/import_closure.py')
    closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
    def pin(p):return {'path':p.relative_to(PLATFORM).as_posix(),'sha256':hashlib.sha256(p.read_bytes()).hexdigest()}
    producer=QUANT/'gefi_quant/hft_exact_clock.py'
    declaration={'declaration':'model-version-declaration','modelDefinitionId':'model-hft-signal-research-engine','experimentId':'GF-M66','issue':178,
        'producer':pin(producer)|{'version':VERSION,'modelVersionId':'l2-replay-exact-clock-1_0_0','module':'gefi_quant.hft_exact_clock',
            'entry':'gefi_quant.hft_exact_clock.hft_exact_clock','dependencies':[pin(QUANT/p) for p in closure.closure(QUANT,producer)]},
        'capability':'deterministic','operationScope':'bounded_exact_clock_adapter_over_unchanged_l2_replay_not_execution_or_empirical_calibration',
        'units':{'clocks':'All seq and Ns fields canonical unsigned decimal strings; missingMessages also string because gap sums may exceed 2^53-1.',
            'price':'Caller currency per unit; exact rational plus binary64 diagnostic. No cash PnL or monetary posting.',
            'features':'Dimensionless depth imbalance; best-price microprice; future mid-change in price units.',
            'loss':'Mean squared price-unit errors, using only available in-coverage labels. Zero coefficient is an explicit zero forecast.',
            'hawkes':'Supplied mu/alpha/beta per declared timeUnitNs; likelihood and intensity use binary64, parameters not estimated.'},
        'horizon':{'clocks':'0..2^62 seq/time/coverage; horizon1..10^12 ns, delays0..10^12 ns; timeUnit1..10^12 ns.',
            'coverage':'Every message/sample and Hawkes window within caller dataCoverageEndNs; horizon label allowed only sample+horizon<=coverage.',
            'bounds':'1..20000 messages,1..1000 unique increasing samples,1..16 ordered delays,1..50 depth; <=20000 total snapshot levels.',
            'work':'B=N+snapshotLevels; B*(1+2*S*D)+2*S*D*B*bit_length(B)+T*(2+S) if Hawkes, else no last term; <=2000000 units. Refused before legacy replay.',
            'caveat':'Bound counts replay/level visits, conservative book sort comparisons and Hawkes visits; not wall time, transport size, process memory or worker isolation.'},
        'rounding':{'policy':'Integer clocks/seq never pass through binary64. Rational features/loss exact; value fields are binary64 diagnostics.',
            'cash':'No financial postings or trading profit; no currency rounding inferred.'},
        'missingValues':{'inputs':'All fields explicit; hawkes may be null. Numeric/boolean/noncanonical clocks, missing coverage, invalid prices/sizes are errors.',
            'labels':'Unavailable beyond coverage or on unreliable/crossed/one-sided future book; labelledCount excludes them, both loss outputs null if count0.',
            'coverage':'Declared coverage does not prove no missing updates; legacy last-known-book labels inside it remain conditional on the supplied feed.'},
        'permittedUse':['Caller-authorized numerical/synthetic or permitted historical research only; no orders, queue model or measured latency claim.'],
        'limitations':['Full GF-M66 experiment remains not_run; predictive calibration, latency decay, real throughput and resource measurements are not supplied.',
            'No historical feed, clock synchronisation, dataset rights, trained Hawkes fit, calibrated fills or cross-venue sequencing is verified.',
            'Old l2-replay-imbalance-hawkes-1.0.0 and its owner-reference receipts unchanged; no retroactive historical result rewrite.',
            'No shared registry admission, API activation, tenant authorization, result envelope or UI capability is established. Complete-workload proof unsupported.'],
        'runtimeValidation':['Closed shapes plus canonical string ranges, chronology, positive prices/sizes, Hawkes domain and aggregate operation bounds.',
            'JSON schema describes per-array limits; runtime additionally enforces cross-field coverage, total levels, work and sample order.'],
        'inputSchema':inputs,'outputSchema':outputs}
    c=high_clock();example={'scope':'Authored synthetic high-clock observed output, not an independent oracle, historical feed or authorized API run.','input':c,'output':hft_exact_clock(c)}
    for name,value in [(VERSION+'.json',declaration),(VERSION+'-example.json',example)]:
        (QUANT/'declarations'/name).write_text(json.dumps(value,indent=2,sort_keys=True,allow_nan=False)+'\n')

if __name__=='__main__':build()
