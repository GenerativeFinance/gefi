"""GF-M75 registered synthetic mechanics; raw measurements pending shared admission.

No real trades, market returns, calibrated forecasts or authorized product runs.
The producer is unchanged. Independent oracles never read its residual verdicts.
"""
import argparse
from copy import deepcopy
from datetime import date, timedelta, datetime, timezone
from fractions import Fraction as F
from hashlib import sha256
import json
import math
from pathlib import Path
import platform
import random
import resource
import signal
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
PLATFORM = HERE.parent
REPO = PLATFORM.parent
PROTOCOL = HERE/'protocols/gfm75-cost-mechanics-v1.json'
sys.path.insert(0,str(PLATFORM/'services/quant-engine'))
from gefi_quant.cash import NumericalError
from gefi_quant.reference_common import ratio
from gefi_quant.strategy_nonlinear_costs import VERSION, construct_with_convex_costs
from gfm_experiments import canonical, evaluate, metric
from synthetic_strategy_books import generate, request_at


def fraction(value):
    return F(int(value['numerator']),int(value['denominator']))


def jsonable(value):
    if isinstance(value,F):
        return ratio(value)
    if isinstance(value,dict):
        return {k:jsonable(v) for k,v in value.items()}
    if isinstance(value,(list,tuple)):
        return [jsonable(v) for v in value]
    return value


def digest(value):
    return sha256(canonical(jsonable(value)).encode()).hexdigest()


def cost(quantity, price, adv, model):
    """Independent tier integration plus quadratic impact, exact Fraction arithmetic."""
    if model['impactExponent']!='2':
        raise ValueError('registered oracle is quadratic only')
    volume = abs(quantity)
    fee, previous = F(0), F(0)
    for band in model['tiers']:
        endpoint = F(volume) if band['upToParticipation'] is None else min(F(volume),F(band['upToParticipation'])*adv)
        fee += max(F(0),endpoint-previous)*F(band['marginalRate'])*price
        previous = endpoint
    return fee + F(model['impactCoefficient'])*price*volume*volume/adv


def terms(request, shares, execution_adv=None):
    c=request['construction']; nav=F(c['portfolio']['navMinor'])
    positions={p['assetId']:p for p in c['portfolio']['positions']}
    scores={s['assetId']:F(s['score']) for s in c['signals']}
    weights={a:F(shares[a])*F(p['priceMinor'])/nav for a,p in positions.items()}
    alpha=F(c['objective']['alphaScale'])*sum(weights[a]*scores.get(a,0) for a in positions)
    risk=F(c['objective']['riskAversion'])*sum((weights[a]*F(c['riskModel']['annualisedVol'][a]))**2 for a in positions)
    fee=sum(cost(shares[a]-int(p['currentShares']),F(p['priceMinor']),
                 F((execution_adv or c['costModel']['advShares'])[a]),request['convexCostModel']) for a,p in positions.items())
    turnover=sum(abs(shares[a]-int(p['currentShares']))*F(p['priceMinor']) for a,p in positions.items())/(2*nav)
    return {'weights':weights,'alpha':alpha,'risk':risk,'cost':fee,'net':alpha-risk-fee/nav,'turnover':turnover}


def feasible(request, shares):
    c=request['construction']; nav=F(c['portfolio']['navMinor']); k=c['constraints']
    weights={p['assetId']:F(shares[p['assetId']])*F(p['priceMinor'])/nav for p in c['portfolio']['positions']}
    return (all(F(k['lower'][a])<=w<=F(k['upper'][a]) for a,w in weights.items())
            and sum(map(abs,weights.values()))<=F(k['maxGross'])
            and F(k['minNet'])<=sum(weights.values())<=F(k['maxNet']))


def oracles(request, baseline=None):
    """Exact finite-grid oracles, independently implemented; no continuous optimum claim."""
    c=request['construction']; positions=c['portfolio']['positions']; nav=F(c['portfolio']['navMinor']); k=c['constraints']
    if len(positions)!=2 or any(p['lotSize']!=1 for p in positions):
        raise ValueError('registered two-asset, one-share lot population only')
    ids=[p['assetId'] for p in positions]
    # Separability is used only to cache exact candidate scores, not to skip joint constraints.
    tables={}; bounds={}
    for p in positions:
        a=p['assetId']; price=F(p['priceMinor']); held=int(p['currentShares'])
        bounds[a]=(math.ceil(F(k['lower'][a])*nav/price),math.floor(F(k['upper'][a])*nav/price))
        if bounds[a][1]-bounds[a][0]>160:
            raise ValueError('registered joint grid exceeded')
        score=F(next(s['score'] for s in c['signals'] if s['assetId']==a)); vol=F(c['riskModel']['annualisedVol'][a])
        table={}
        for s in range(bounds[a][0],bounds[a][1]+1):
            w=s*price/nav
            table[s]=F(c['objective']['alphaScale'])*w*score-F(c['objective']['riskAversion'])*(w*vol)**2-cost(
                s-held,price,F(c['costModel']['advShares'][a]),request['convexCostModel'])/nav
        tables[a]=table
    restricted={}
    if baseline is not None:
        for p in positions:
            a=p['assetId']; held=int(p['currentShares']); target=baseline[a]
            candidates=[s for s in range(min(held,target),max(held,target)+1) if s in tables[a]]
            restricted[a]=max(candidates,key=lambda s:(tables[a][s],-abs(s-held))) if candidates else None
    # Integer exposures implement exactly the same declared constraints, independent of producer slacks.
    prices=[F(p['priceMinor']) for p in positions]
    best=None; best_score=None; pairs=0
    for sa,va in tables[ids[0]].items():
        for sb,vb in tables[ids[1]].items():
            wa,wb=sa*prices[0]/nav,sb*prices[1]/nav
            if abs(wa)+abs(wb)>F(k['maxGross']) or not F(k['minNet'])<=wa+wb<=F(k['maxNet']):
                continue
            pairs+=1
            value=va+vb
            if best_score is None or value>best_score:
                best={ids[0]:sa,ids[1]:sb};best_score=value
    return {'restrictedShares':restricted,'jointShares':best,'jointObjective':best_score,'feasibleJointPairs':pairs}


def simulate(request, book, shares):
    """Constant-share marked prices; cash earns zero; one simulated execution charge."""
    nav=F(request['construction']['portfolio']['navMinor'])
    price={p['assetId']:F(p['priceMinor']) for p in request['construction']['portfolio']['positions']}
    initial=dict(price); daily=[]
    for row in book['outcomes']:
        daily.append(sum(shares[a]*price[a]*row['returns'][a] for a in price)/nav)
        price={a:p*(1+row['returns'][a]) for a,p in price.items()}
    gross=sum(shares[a]*(price[a]-initial[a]) for a in price)/nav
    expected=terms(request,shares);fee=terms(request,shares,book['executionAdvShares'])['cost']
    mean=sum(daily)/len(daily)
    variance=len(daily)*sum((v-mean)**2 for v in daily)/(len(daily)-1)
    predicted=len(daily)*sum((expected['weights'][a]*F(request['construction']['riskModel']['annualisedVol'][a]))**2 for a in price)/252
    return {'grossReturn':gross,'netReturn':gross-fee/nav,'simulatedCostMinor':fee,'dailyPnlReturns':daily,
            'alphaError':expected['alpha']-gross,'predictedHorizonVariance':predicted,'simulatedHorizonVariance':variance}


def audit(request, observed):
    """Count independent arithmetic/constraint/charge mismatches, never engine verdicts."""
    if 'baseline' not in observed:
        return 1
    failures=0; c=request['construction'];nav=F(c['portfolio']['navMinor'])
    baseline=observed['baseline']; target=baseline.get('targets')
    if target is None:
        return int(observed['costAware']['targets'] is not None or observed['comparison'] is not None
                   or any(fraction(s['costChargedMinor'])!=0 for s in baseline['stages'].values())
                   or any(fraction(r['chargedMinor'])!=0 for r in observed['costChargeLedger']))
    base={r['assetId']:r['targetShares'] for r in target};base_terms=terms(request,base)
    failures+=fraction(observed['comparison']['baselineUnderConvexCost']['repricedCostMinor'])!=base_terms['cost']
    for name,out,shares in [('baseline',baseline,base),('costAware',observed['costAware'],None)]:
        if out.get('targets') is None:
            failures+=any(fraction(s['costChargedMinor'])!=0 for s in out['stages'].values())
            continue
        shares=shares or {r['assetId']:r['targetShares'] for r in out['targets']}
        expected=terms(request,shares)
        exposures=sum(F(p['priceMinor'])*shares[p['assetId']] for p in c['portfolio']['positions'])
        failures+=fraction(out['residualCashMinor'])+exposures!=nav
        failures+=fraction(out['oneWayTurnover'])!=expected['turnover']
        failures+=any(fraction(r['targetExposureMinor'])!=F(next(p['priceMinor'] for p in c['portfolio']['positions'] if p['assetId']==r['assetId']))*r['targetShares'] for r in out['targets'])
        if name=='costAware':
            failures+=not feasible(request,shares)
            failures+=fraction(out['stages']['costs']['totalCostMinor'])!=expected['cost']
            failures+=fraction(out['objective']['net'])!=expected['net']
            failures+=fraction(out['objective']['expectedAlpha'])!=expected['alpha']
            failures+=fraction(out['objective']['riskTerm'])!=expected['risk']
            failures+=fraction(out['objective']['costTerm'])!=expected['cost']/nav
            failures+=any(fraction(s['costChargedMinor'])!=0 for key,s in out['stages'].items() if key!='costs')
        else:
            linear=sum(abs(shares[p['assetId']]-int(p['currentShares']))*F(p['priceMinor'])*F(c['costModel']['proportionalRate']) for p in c['portfolio']['positions'])
            failures+=fraction(out['stages']['costs']['totalCostMinor'])!=linear
            failures+=fraction(out['objective']['expectedAlpha'])!=expected['alpha']
            failures+=fraction(out['objective']['riskTerm'])!=expected['risk']
            failures+=fraction(out['objective']['net'])!=expected['alpha']-expected['risk']-linear/nav
    charges=observed['costChargeLedger']
    failures+=len({r['run'] for r in charges})!=len(charges)
    for row in charges:
        out=baseline if row['run']=='baseline' else observed['costAware']
        failures+=fraction(row['chargedMinor'])!=fraction(out['stages']['costs']['costChargedMinor'])
        failures+=any(s!='costs' for s in row['stagesCharging'])
    return int(failures)


def plants(request, decision):
    variants=[]
    def put(name,fn,expected):
        c=deepcopy(request);fn(c);variants.append((name,c,expected))
    put('future_asof_rejected_LOOK_AHEAD',lambda c:c['construction']['signals'][0].update(asOf=(decision+timedelta(days=1)).isoformat()),'LOOK_AHEAD')
    put('all_stale_signals_unavailable',lambda c:[s.update(asOf=(decision-timedelta(days=10)).isoformat()) for s in c['construction']['signals']], 'not_run_baseline_unavailable_no_eligible_signal')
    put('all_incompatible_horizons_unavailable',lambda c:[s.update(horizonDays=21) for s in c['construction']['signals']], 'not_run_baseline_unavailable_no_eligible_signal')
    def impossible(c):
        for a in c['construction']['constraints']['lower']:
            c['construction']['constraints']['lower'][a]='0.8'
    put('impossible_bounds_no_targets',impossible,'not_run_baseline_infeasible_constraints')
    put('decreasing_tier_rates_rejected_COST_NOT_CONVEX',lambda c:c['convexCostModel']['tiers'][1].update(marginalRate='0'), 'COST_NOT_CONVEX')
    put('proof_required_blocked_UNSUPPORTED_CAPABILITY',lambda c:c.update(requestedAssurance='proof_required'),'UNSUPPORTED_CAPABILITY')
    return variants


def bootstrap(values, specification):
    if len(values)<specification['minimumComparableBooks']:
        return {'interval':None,'reason':'insufficient_comparable_books','books':len(values)}
    rng=random.Random(specification['seed']);means=[]
    for _ in range(specification['replications']):
        means.append(float(sum(rng.choice(values) for _ in values)/len(values)))
    means.sort(); alpha=(1-specification['level'])/2
    return {'interval':{'lower':means[max(0,math.ceil(alpha*len(means))-1)],
                        'upper':means[min(len(means)-1,math.ceil((1-alpha)*len(means))-1)],
                        'level':specification['level']},'books':len(values),'replications':len(means),
            'method':'paired-book-percentile-nearest-rank','descriptiveOnly':True}


def run(protocol, stage):
    if protocol['engines']['version']!=VERSION:
        raise ValueError('producer version mismatch')
    books=generate(protocol,stage); observations=[];errors=dict(accounting=0,oracle=0,plants=0,canary=0,population=0)
    calls=choices=plant_count=0; ids=set(); comparable=[]
    def invoke(c):
        nonlocal calls
        supplied=deepcopy(c);calls+=1
        try:
            out=construct_with_convex_costs(supplied)
        except NumericalError as error:
            out={'errorCode':error.code,'field':error.field}
        if supplied!=c:
            errors['population']+=1
        return out
    for book in books:
        if book['id'] in ids:
            errors['population']+=1
        ids.add(book['id']);decision=date.fromisoformat(book['decisionDate']);request=request_at(book,decision)
        out=invoke(request); replay=invoke(request)
        errors['population']+=out!=replay
        canary=deepcopy(book)
        for row in canary['signalVintages']:
            if date.fromisoformat(row['publishedOn'])>decision:
                row['score']='1000000'
        errors['canary']+=invoke(request_at(canary,decision))!=out
        errors['accounting']+=audit(request,out)
        baseline=out.get('baseline',{}).get('targets');base_shares=None if baseline is None else {r['assetId']:r['targetShares'] for r in baseline}
        oracle=oracles(request,base_shares)
        search=out['costAware']['stages']['search']
        if search.get('assets'):
            for row in search['assets']:
                if row['status']=='computed':
                    choices+=1;errors['oracle']+=row['chosenShares']!=oracle['restrictedShares'][row['assetId']]
        row={'id':book['id'],'regime':book['regime'],'request':request,'output':out,'oracle':oracle,
             'book':book,'plants':[],'simulation':None}
        for name,plant,expected in plants(request,decision):
            result=invoke(plant);plant_count+=1
            got=result.get('errorCode',result.get('code',result.get('computationStatus')))
            bad=got!=expected
            if 'baseline' in result:
                bad=bad or result['costAware'].get('targets') is not None
            errors['plants']+=bad
            row['plants'].append({'name':name,'expected':expected,'observed':got,'output':result})
        if out['costAware'].get('targets') is not None:
            shares={r['assetId']:r['targetShares'] for r in out['costAware']['targets']}
            held={p['assetId']:int(p['currentShares']) for p in request['construction']['portfolio']['positions']}
            simulated={'costAware':simulate(request,book,shares),'baseline':simulate(request,book,base_shares),
                       'noRebalance':simulate(request,book,held)}
            declared=terms(request,shares)
            simulated['declaredTurnover']=declared['turnover']
            simulated['maximumAbsoluteWeight']=max(map(abs,declared['weights'].values()))
            simulated['jointObjectiveRegret']=oracle['jointObjective']-declared['net']
            simulated['comparisonEligible']=feasible(request,base_shares)
            row['simulation']=simulated
            if simulated['comparisonEligible']:
                comparable.append(simulated['costAware']['netReturn']-simulated['baseline']['netReturn'])
        observations.append(row)
    errors['population']+=len(books)!=protocol['partitions'][stage]['books']
    values=[('accounting-violations',errors['accounting'],'violations',len(books)),
            ('restricted-oracle-mismatches',errors['oracle'] if choices else None,'choices',choices),
            ('plant-classification-errors',errors['plants'],'plants',plant_count),
            ('release-canary-mismatches',errors['canary'],'books',len(books)),
            ('population-or-replay-errors',errors['population'],'errors',len(books))]
    metrics=[metric(name,value,unit,denom) if value is not None else dict(id=name,value=None,unit=unit,denominator=None,interval=None) for name,value,unit,denom in values]
    status,outcomes=evaluate(protocol['criteria'],metrics)
    simulated=[r for r in observations if r['simulation'] is not None]
    paired=[r for r in simulated if r['simulation']['comparisonEligible']]
    def mean(values):return sum(values)/len(values) if values else None
    returns={}
    for name in ('costAware','baseline','noRebalance'):
        cases=[r['simulation'][name] for r in paired]
        mse=mean([x['alphaError']**2 for x in cases])
        returns[name]={'books':len(cases),'meanGrossReturn':mean([x['grossReturn'] for x in cases]),
                       'meanNetReturn':mean([x['netReturn'] for x in cases]),
                       'alphaMAE':mean([abs(x['alphaError']) for x in cases]),
                       'alphaRMSE':math.sqrt(float(mse)) if mse is not None else None,
                       'meanSimulatedCostMinor':mean([x['simulatedCostMinor'] for x in cases]),
                       'meanPredictedHorizonVariance':mean([x['predictedHorizonVariance'] for x in cases]),
                       'meanSimulatedHorizonVariance':mean([x['simulatedHorizonVariance'] for x in cases])}
    regimes={}
    for regime in range(4):
        rows=[r for r in observations if r['regime']==regime];pairs=[r['simulation'] for r in rows if r['simulation'] and r['simulation']['comparisonEligible']]
        regimes[str(regime)]={'allBooks':len(rows),'comparableBooks':len(pairs),
                              'meanSimulatedNetDifference':mean([x['costAware']['netReturn']-x['baseline']['netReturn'] for x in pairs])}
    return {'experimentId':protocol['experimentId'],'experimentVersion':protocol['experimentVersion'],
            'modelDefinitionId':protocol['modelDefinitionId'],'scope':protocol['scope'],'stage':stage,
            'status':status,'criteria':protocol['criteria'],'criterionOutcomes':outcomes,'metrics':metrics,
            'unavailableMetrics':({'restricted-oracle-mismatches':'no eligible search choices'} if not choices else {}),
            'population':{'books':len(books),'modelExecutions':calls,'plants':plant_count,'oracleChoices':choices,
                          'inputSha256':digest(books),'ids':sorted(ids)},
            'descriptive':{'computedBooks':len(simulated),'rejectedBooks':len(books)-len(simulated),
                           'comparableBooks':len(paired),'comparisonExcludedBaselineConstraintBreaches':len(simulated)-len(paired),
                           'jointFeasibleRejectedBooks':sum(r['simulation'] is None and r['oracle']['jointShares'] is not None for r in observations),
                           'meanJointObjectiveRegret':mean([r['simulation']['jointObjectiveRegret'] for r in simulated]),
                           'maximumJointObjectiveRegret':max((r['simulation']['jointObjectiveRegret'] for r in simulated),default=None),
                           'meanTurnover':mean([r['simulation']['declaredTurnover'] for r in simulated]),
                           'meanMaximumAbsoluteWeight':mean([r['simulation']['maximumAbsoluteWeight'] for r in simulated]),
                           'returns':returns,'regimes':regimes,'meanSimulatedNetDifference':mean(comparable),
                           'pairedBookBootstrap':bootstrap(comparable,protocol['uncertainty']),
                           'predictiveIntervalCoverage':None,'unavailableReasons':protocol['unavailable']},
            'observations':observations,'proof':'not_run','proofScope':protocol['proofStatus'],'privacy':'not_run',
            'execution':'simulation_only_no_real_trades','sharedAdmission':'pending_existing_owner_contract',
            'limitations':protocol['limitations']}


def git(*args):
    return subprocess.check_output(['git',*args],cwd=REPO,text=True).strip()


def registration_info():
    if git('rev-parse','--is-shallow-repository')=='true':
        raise ValueError('full registration history required; fetch branch history before a study attempt')
    path=str(PROTOCOL.relative_to(REPO));implementation=str(Path(__file__).resolve().relative_to(REPO))
    registration=git('log','--diff-filter=A','--format=%H','--',path).splitlines()[-1]
    introduced=git('log','--diff-filter=A','--format=%H','--',implementation).splitlines()
    if not introduced or introduced[-1]==registration:
        raise ValueError('registration must precede implementation commit')
    if subprocess.run(['git','merge-base','--is-ancestor',registration,introduced[-1]],cwd=REPO).returncode:
        raise ValueError('registration not ancestral to implementation')
    registered=subprocess.check_output(['git','show',registration+':'+path],cwd=REPO)
    if registered!=PROTOCOL.read_bytes():
        raise ValueError('protocol changed after registration; new version required')
    return {'commit':registration,'committedAt':git('show','-s','--format=%cI',registration),
            'protocolSha256':sha256(registered).hexdigest()}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stage',choices=('development','final'),required=True)
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--development-report',type=Path)
    args=parser.parse_args()
    if git('status','--porcelain'):
        parser.error('clean committed checkout required')
    if args.out.exists():
        parser.error('attempt output exists; never overwrite')
    protocol=json.loads(PROTOCOL.read_bytes());registration=registration_info()
    sources=[Path(__file__),HERE/'synthetic_strategy_books.py',HERE/'gfm_experiments.py',
             PLATFORM/'services/quant-engine/gefi_quant/strategy_nonlinear_costs.py',
             PLATFORM/'services/quant-engine/gefi_quant/strategy_construction.py',
             PLATFORM/'services/quant-engine/gefi_quant/reference_common.py',
             PLATFORM/'services/quant-engine/gefi_quant/cash.py',
             PLATFORM/'services/quant-engine/gefi_quant/__init__.py']
    hashes={str(p.relative_to(PLATFORM)):sha256(p.read_bytes()).hexdigest() for p in sources}
    if args.stage=='final':
        if args.development_report is None:
            parser.error('final requires retained development report')
        development=json.loads(args.development_report.read_bytes())
        if (development['stage']!='development' or development['registration']!=registration
                or development['sourceSha256']!=hashes):
            parser.error('development protocol/source identity differs')
    source=git('rev-parse','HEAD');started=datetime.now(timezone.utc).isoformat();begin=time.monotonic()
    def timeout(*_):raise TimeoutError('registered wall budget exceeded')
    signal.signal(signal.SIGALRM,timeout);signal.alarm(protocol['computeBounds']['wallSeconds'])
    try:
        report=run(protocol,args.stage)
    except (TimeoutError,MemoryError) as error:
        report={'experimentId':'GF-M75','experimentVersion':protocol['experimentVersion'],'stage':args.stage,
                'status':'blocked','reason':type(error).__name__,'metrics':[],
                'sharedAdmission':'pending_existing_owner_contract'}
    finally:
        signal.alarm(0)
    if git('status','--porcelain') or git('rev-parse','HEAD')!=source or any(sha256(p.read_bytes()).hexdigest()!=hashes[str(p.relative_to(PLATFORM))] for p in sources):
        raise ValueError('source changed during execution')
    peak=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    report.update(sourceRevision=source,sourceSha256=hashes,registration=registration,
                  startedAt=started,completedAt=datetime.now(timezone.utc).isoformat(),
                  environment={'python':platform.python_version(),'platform':platform.platform()},
                  resources={'wallSeconds':time.monotonic()-begin,'wallEnforcement':'SIGALRM',
                             'peakProcessRSS':peak,'peakProcessRSSUnits':'bytes' if sys.platform=='darwin' else 'KiB',
                             'memoryBudgetBytes':protocol['computeBounds']['memoryBytes'],
                             'memoryEnforcement':'not_established_observed_RSS_only'},
                  developmentReportSha256=sha256(args.development_report.read_bytes()).hexdigest() if args.development_report else None)
    with args.out.open('x') as target:
        json.dump(jsonable(report),target,indent=2,allow_nan=False);target.write('\n')
    print(json.dumps({'stage':args.stage,'status':report['status'],'population':report.get('population'),
                      'wallSeconds':report['resources']['wallSeconds']}))


if __name__=='__main__':
    main()
