"""GF-M73-SYN1: registered conditional simulator study, never live execution.

Only this model-specific evaluator is new. Existing producers, generic Protocol
ledger, shared admission and historic results are unchanged. Verification of a
retained run never trains again or reuses its final holdout for candidate tuning.
"""
import argparse
import copy
from datetime import datetime,timezone,timedelta
from fractions import Fraction as F
import hashlib
import json
import math
from pathlib import Path
import platform
import random
import subprocess
import sys
import time

PLATFORM=Path(__file__).resolve().parents[1];ROOT=PLATFORM.parent
QUANT=PLATFORM/'services/quant-engine'
sys.path.insert(0,str(QUANT))
from harness import Protocol,ProtocolLedger,Sample,split

PROTOCOL=PLATFORM/'evaluation/protocols/gfm73-synthetic-execution-v1.json'
INPUTS=PLATFORM/'evaluation/protocols/gfm73-synthetic-execution-v1-inputs.json'
RESULTS=PLATFORM/'evaluation/results/gfm73-synthetic-execution-v1'
POLICIES=('learned','twap','vwap','arrival_front_loaded')


def canonical(x):return json.dumps(x,sort_keys=True,separators=(',',':'),allow_nan=False).encode()
def digest(x):return hashlib.sha256(canonical(x)).hexdigest()
def ratio(x):
    x=F(x);return {'numerator':str(x.numerator),'denominator':str(x.denominator)}
def fraction(x):return F(int(x['numerator']),int(x['denominator']))
def utc():return datetime.now(timezone.utc).isoformat().replace('+00:00','Z')


def generate_inputs(seed):
    """Untrained synthetic process; ordering/draws specified before final scoring."""
    rng=random.Random(seed)
    def scenario(sid,step,eta,gamma,family):
        mid=10000;rows=[]
        for t in range(8):
            mid+=rng.randint(-step,step)
            rows.append({'bucket':t,'marketVolume':1000+rng.randint(-100,100),'midPriceMinor':str(mid)})
        return {'id':sid,'buckets':rows,'temporaryImpact':eta,'permanentImpact':gamma,'impactFamily':family}
    train=[scenario(f'train-{i}',15,'0.01','0.002','linear') for i in range(4)]
    markets=[scenario(f'market-{i}',35,'0.015' if i<2 else '0.025','0.003','linear' if i<2 else 'square_root') for i in range(4)]
    cases=[]
    for i,m in enumerate(markets):
        prefix=m['id']
        cases.extend([{'id':prefix+'-base','market':prefix,'kind':'base'},
            {'id':prefix+'-shock','market':prefix,'kind':'market_shock','startBucket':4,'priceShockMinor':'200' if i%2==0 else '-200','volumeMultiplier':'0.5'},
            {'id':prefix+'-gap','market':prefix,'kind':'missing_liquidity','missingBuckets':[2,3]},
            {'id':prefix+'-unavailable','market':prefix,'kind':'missing_liquidity','missingBuckets':list(range(8))},
            {'id':prefix+'-thin','market':prefix,'kind':'market_shock','startBucket':0,'priceShockMinor':'0','volumeMultiplier':'0.2'}])
    return {'order':{'side':'buy','quantity':400,'arrivalPriceMinor':'10000','currency':'USD','minorDigits':2},
        'forecastVolumes':[1000]*8,'participationCap':'0.1','markets':markets,'cases':cases,'policies':[],
        'learnedPolicy':{'trainScenarios':train,'learning':{'seed':0,'episodes':500,'learningRate':'0.2','epsilon':'0.3',
            'remainingBins':5,'actionGrid':['0','0.25','0.5','1'],'curveChunk':100}},
        'completionPenaltyBps':'100','tailQuantile':'0.9','requestedAssurance':'none'}


def derived_cases(config):
    """Independent application of the registered shock/missing-data instructions."""
    markets={m['id']:m for m in config['markets']};out=[]
    for case in config['cases']:
        m=copy.deepcopy(markets[case['market']]);m['id']=case['id']
        for t,b in enumerate(m['buckets']):
            if case['kind']=='missing_liquidity' and t in case['missingBuckets']:b['marketVolume']=None
            elif case['kind']=='market_shock' and t>=case['startBucket']:
                b['midPriceMinor']=str(F(b['midPriceMinor'])+F(case['priceShockMinor']))
                if b['marketVolume'] is not None:b['marketVolume']=int(b['marketVolume']*F(case['volumeMultiplier']))
        out.append(m)
    return out


def independent_run(config,market,schedule):
    """Reconcile executed quantities/shortfall without importing producer helpers."""
    order=config['order'];arrival=F(order['arrivalPriceMinor']);quantity=order['quantity'];cap=F(config['participationCap'])
    volume=sum(b['marketVolume'] or 0 for b in market['buckets'])
    eta,gamma=F(market['temporaryImpact']),F(market['permanentImpact'])
    filled=0;cost=F(0);violations=0;trajectory=[]
    if len(schedule)!=len(market['buckets']):raise ValueError('executed schedule horizon differs')
    for q,b in zip(schedule,market['buckets']):
        v=b['marketVolume'] or 0
        if type(q) is not int or q<0 or q>int(cap*v) or filled+q>quantity:violations+=1
        mid=F(b['midPriceMinor'])*(1+gamma*F(filled,volume)) if volume else F(b['midPriceMinor'])
        if q:
            if not v:raise ValueError('fill without liquidity')
            participation=F(q,v)
            impact=participation if market['impactFamily']=='linear' else F(math.isqrt(q*10**24//v),10**12)
            cost+=q*(mid*(1+eta*impact)-arrival)
        filled+=q;trajectory.append(filled)
    unfilled=quantity-filled
    last=F(market['buckets'][-1]['midPriceMinor'])
    terminal=last*(1+gamma*F(filled,volume)) if volume else last
    opportunity=unfilled*(terminal-arrival)
    total=cost+opportunity
    penalty=unfilled*arrival*F(config['completionPenaltyBps'])/10000
    capacity=sum(int(cap*(b['marketVolume'] or 0)) for b in market['buckets'])
    return {'filledShares':filled,'unfilledShares':unfilled,'quantityResidual':quantity-filled-unfilled,
        'completion':ratio(F(filled,quantity)),'opportunityCostMinor':ratio(opportunity),'totalShortfallMinor':ratio(total),
        'totalShortfallBps':ratio(10000*total/(arrival*quantity)),
        'completionPenaltyMinor':ratio(penalty),'penalisedShortfallMinor':ratio(total+penalty),
        'penalisedShortfallBps':ratio(10000*(total+penalty)/(arrival*quantity)),
        'executedConstraintViolations':violations,'completionTrajectory':trajectory,
        'feasible':capacity>=quantity,'capacityShares':capacity}


def tail(values,alpha):
    """Exact equally weighted expected shortfall including fractional VaR mass."""
    xs=sorted(values);n=len(xs);k=math.ceil(alpha*n);var=xs[k-1]
    es=var+sum((max(x-var,0) for x in xs),F(0))/((1-alpha)*n)
    return {'valueAtRiskBps':ratio(var),'conditionalValueAtRiskBps':ratio(es),'orderStatisticIndex':k,'scenarioCount':n,
            'tailResolution':'worst_scenario_only' if k==n else 'order_statistic'}


def measure(config,observed):
    markets=derived_cases(config);ids=[m['id'] for m in markets]
    population_bad=int([r['scenarioId'] for r in observed['scenarios']]!=ids or set(observed['policies'])!=set(POLICIES))
    references={};mismatches=0;violations=0;tail_bad=0
    for name in POLICIES:
        runs=observed['policies'][name]['runs']
        if [r['scenarioId'] for r in runs]!=ids:raise ValueError('scored population differs')
        refs=[]
        for market,run in zip(markets,runs):
            ref=independent_run(config,market,run['executedSchedule']);refs.append(ref)
            violations+=ref['executedConstraintViolations']
            mismatches+=sum(ref[k]!=run[k] for k in ('filledShares','unfilledShares','quantityResidual','completion','opportunityCostMinor',
                'totalShortfallMinor','totalShortfallBps','completionPenaltyMinor','penalisedShortfallMinor','penalisedShortfallBps'))
        for field in ('totalShortfallBps','penalisedShortfallBps'):
            expected=tail([fraction(r[field]) for r in refs],F(config['tailQuantile']))
            tail_bad+=int(expected!=observed['policies'][name]['summary']['tail'][field])
        references[name]=refs
    feasible=[i for i,r in enumerate(references['learned']) if r['feasible']]
    if not feasible:raise ValueError('empty feasible population')
    learned=references['learned']
    completion=F(sum(learned[i]['unfilledShares']==0 for i in feasible),len(feasible))
    differences={name:sum((fraction(learned[i]['penalisedShortfallBps'])-fraction(references[name][i]['penalisedShortfallBps'])
                         for i in feasible),F(0))/len(feasible) for name in POLICIES[1:]}
    access=observed['learnedPolicyProvenance']['scenarioAccess']
    expected_train={s['id'] for s in config['learnedPolicy']['trainScenarios']}
    leakage=int(set(access['training'])!=expected_train or set(access['training'])&set(ids)!=set())
    values={'population-mismatch-count':population_bad,'ledger-mismatch-count':mismatches,'tail-mismatch-count':tail_bad,
        'executed-constraint-violation-count':violations,'training-leakage-count':leakage,
        'feasible-completion-rate':float(completion),'paired-penalised-vs-twap-bps':float(differences['twap']),
        'paired-penalised-vs-vwap-bps':float(differences['vwap'])}
    return {'values':values,'feasiblePopulationIds':[ids[i] for i in feasible],
        'feasibleCompletionExact':ratio(completion),'pairedPenalisedBpsExact':{k:ratio(v) for k,v in differences.items()},
        'independentReferences':references,
        'descriptive':{'fullPopulationCaseCount':len(ids),'feasibleCaseCount':len(feasible),
            'unavailableOrInfeasiblePopulationIds':[ids[i] for i in range(len(ids)) if i not in feasible],
            'proposalClipsByPolicy':{name:observed['policies'][name]['summary']['violationsByType'] for name in POLICIES},
            'fullPopulationTail':{name:observed['policies'][name]['summary']['tail'] for name in POLICIES}}}


def decision(protocol,values):
    ops={'eq':lambda a,b:a==b,'gte':lambda a,b:a>=b,'lte':lambda a,b:a<=b}
    criteria={c['id']:'passed' if ops[c['operator']](values[c['metricId']],c['threshold']) else 'failed' for c in protocol['criteria']}
    return {'status':'failed' if 'failed' in criteria.values() else 'passed','criteria':criteria}


def shared_protocol(spec,inputs):
    ids=[s['id'] for s in inputs['learnedPolicy']['trainScenarios']]+[c['id'] for c in inputs['cases']]
    return Protocol(spec['id'],spec['version'],'2020-01-01T00:00:00Z','2021-01-01T00:00:00Z',
        '2022-01-01T00:00:00Z','2023-01-01T00:00:00Z',0,tuple(ids),
        'Synthetic split labels only; no actual market timestamps or corporate actions.',
        'Declared impact, zero spread/fees/latency/borrow;100bps unfilled penalty.',
        '8 synthetic buckets per order','bps of arrival notional','twap-vwap-arrival-front-loaded',tuple(spec['learningSeeds']))


def population_manifest(p,inputs):
    samples=[]
    for role,ids,year in [('train',[s['id'] for s in inputs['learnedPolicy']['trainScenarios']],2020),
                          ('test',[s['id'] for s in inputs['cases']],2022)]:
        for i,sid in enumerate(ids):
            at=datetime(year,6,1,tzinfo=timezone.utc)+timedelta(days=i)
            label=at+timedelta(minutes=8)
            samples.append(Sample(sid,sid,at.isoformat().replace('+00:00','Z'),at.isoformat().replace('+00:00','Z'),
                label.isoformat().replace('+00:00','Z'),'synthetic-'+role,(1000.,)*8,0.))
    result=split(samples,p)
    if result['excluded'] or result['splits']['validation'] or len(result['splits']['test'])!=20:raise ValueError('split population invalid')
    return result


def load_registered():
    spec=json.loads(PROTOCOL.read_bytes());inputs=json.loads(INPUTS.read_bytes())
    if spec['registration']!='registered' or digest(inputs)!=spec['inputCanonicalSha256']:raise ValueError('unregistered or changed inputs')
    for pin in spec['sourcePins']:
        if hashlib.sha256((ROOT/pin['path']).read_bytes()).hexdigest()!=pin['sha256']:raise ValueError('registered source changed: '+pin['path'])
    return spec,inputs


def run_final():
    if subprocess.check_output(['git','status','--porcelain'],cwd=ROOT):raise ValueError('final scoring requires a clean committed checkout')
    source=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
    spec,inputs=load_registered();p=shared_protocol(spec,inputs);manifest=population_manifest(p,inputs)
    ledger=ProtocolLedger();ledger.register(p,attempts=spec['attemptIds'])
    if RESULTS.exists():raise ValueError('retained final run exists; no automatic holdout rerun')
    RESULTS.mkdir(parents=True)
    (RESULTS/'registered-inputs.json').write_bytes(canonical(inputs)+b'\n')
    from gefi_quant.execution_stress import evaluate_execution_stress
    from gefi_quant.execution_policy import train_and_evaluate_policy
    attempts=[]
    for aid,seed in zip(spec['attemptIds'],spec['learningSeeds']):
        started=utc();t0=time.perf_counter();use=ledger.use_holdout(p,aid)
        c=copy.deepcopy(inputs);c['learnedPolicy']['learning']['seed']=seed
        with (RESULTS/(aid+'.started.json')).open('x') as f:
            json.dump({'attemptId':aid,'seed':seed,'sourceRevision':source,'protocolDigest':digest(spec),
                'inputDigest':digest(c),'startedAt':started,'holdoutUse':use},f,sort_keys=True);f.write('\n')
        # Both deterministic training executions and their equality check were preregistered.
        held=derived_cases(c)
        policy_config={'order':c['order'],'forecastVolumes':c['forecastVolumes'],'participationCap':c['participationCap'],
            'trainScenarios':c['learnedPolicy']['trainScenarios'],'heldOutScenarios':held,
            'learning':c['learnedPolicy']['learning'],'requestedAssurance':'none'}
        trained=train_and_evaluate_policy(policy_config)
        observed=evaluate_execution_stress(c)
        if trained['configurationSha256']!=observed['learnedPolicyProvenance']['configurationSha256']:
            raise ValueError('crosschecked training identity differs')
        if [r['learnedSchedule'] for r in trained['heldOut']['results']]!=[r['proposedSchedule'] for r in observed['policies']['learned']['runs']]:
            raise ValueError('crosschecked learned schedule differs')
        measured=measure(c,observed);outcome=decision(spec,measured['values'])
        record={'studyId':spec['id'],'studyScope':'registered_synthetic_simulator_only','fullModelExperimentStatus':'not_run',
            'experimentId':spec['experimentId'],'protocolDigest':digest(spec),'sharedProtocolDigest':p.digest(),'split':manifest,
            'attemptId':aid,'holdoutUse':use,'seed':seed,'sourceRevision':source,'inputDigest':digest(c),'startedAt':started,'completedAt':utc(),
            'wallSeconds':time.perf_counter()-t0,'processExitCode':0,'admission':'local_reference_only_not_durable',
            'expectedCriteria':spec['criteria'],'decision':outcome,'measurement':measured,'input':c,
            'observed':observed,'trainedPolicy':trained,'observedDigest':digest(observed),'trainedPolicyDigest':digest(trained),
            'runtime':{'python':sys.version,'platform':platform.platform()},'limitations':spec['limitations']}
        with (RESULTS/(aid+'.json')).open('x') as f:json.dump(record,f,sort_keys=True,allow_nan=False);f.write('\n')
        attempts.append(record)
    summary={'studyId':spec['id'],'protocolDigest':digest(spec),'sourceRevision':source,'attempts':[{'id':r['attemptId'],'seed':r['seed'],
        'status':r['decision']['status'],'criteria':r['decision']['criteria'],'metrics':r['measurement']['values']} for r in attempts],
        'overallStatus':'failed' if any(r['decision']['status']=='failed' for r in attempts) else 'passed',
        'uncertainty':{'scope':'Descriptive variation across5 predeclared seeds on the same4 related synthetic market clusters; no market confidence interval.',
            'seedRangeByMetric':{key:[min(r['measurement']['values'][key] for r in attempts),max(r['measurement']['values'][key] for r in attempts)] for key in attempts[0]['measurement']['values']}},
        'fullModelExperimentStatus':'not_run','scope':'registered_synthetic_simulator_only',
        'files':{x.name:hashlib.sha256(x.read_bytes()).hexdigest() for x in sorted(RESULTS.iterdir())}}
    with (RESULTS/'summary.json').open('x') as f:json.dump(summary,f,indent=2,sort_keys=True,allow_nan=False);f.write('\n')
    print(json.dumps(summary,indent=2))


def verify_retained():
    spec,_=load_registered();summary=json.loads((RESULTS/'summary.json').read_bytes())
    if summary['protocolDigest']!=digest(spec) or [a['id'] for a in summary['attempts']]!=spec['attemptIds']:raise ValueError('retained protocol/attempts differ')
    for name,sha in summary['files'].items():
        if hashlib.sha256((RESULTS/name).read_bytes()).hexdigest()!=sha:raise ValueError('retained bytes changed')
    for aid in spec['attemptIds']:
        record=json.loads((RESULTS/(aid+'.json')).read_bytes())
        if digest(record['observed'])!=record['observedDigest'] or digest(record['trainedPolicy'])!=record['trainedPolicyDigest']:raise ValueError('output identity differs')
        measured=measure(record['input'],record['observed'])
        if measured!=record['measurement'] or decision(spec,measured['values'])!=record['decision']:raise ValueError('retained measurement differs')
    return {'attempts':len(spec['attemptIds']),'status':'retained_measurements_verified','retrained':False,'summaryStatus':summary['overallStatus']}


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--run-final',action='store_true');parser.add_argument('--verify-retained',action='store_true')
    args=parser.parse_args()
    if args.run_final==args.verify_retained:parser.error('choose one explicit action')
    if args.run_final:
        try:run_final()
        except Exception as error:
            # Retain a crash as a failed execution, never erase/retry the holdout.
            path=RESULTS/'fatal-error.json'
            if RESULTS.is_dir() and not path.exists():
                with path.open('x') as f:
                    json.dump({'status':'failed','errorType':type(error).__name__,'error':str(error),'recordedAt':utc(),
                        'note':'Inspect immutable started records; no automatic holdout retry is allowed.'},f,sort_keys=True);f.write('\n')
            raise
    else:print(json.dumps(verify_retained()))


if __name__=='__main__':main()
