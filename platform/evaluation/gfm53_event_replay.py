"""Registered authored GF-M53 calendar replay over unchanged #386/#409 kernels.

Independent sequential references use only observed bars. Paper entry clocks
are distinct from the kernel's retrospective event-close outcome arithmetic.
"""
from copy import deepcopy
from datetime import datetime
from decimal import Decimal, localcontext, ROUND_HALF_EVEN
from fractions import Fraction as F
import hashlib
import json
from pathlib import Path
import platform
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
QUANT = ROOT / 'platform/services/quant-engine'
FIXTURE = HERE / 'fixtures/gfm53-event-replay-v1.json'
PROTOCOL = HERE / 'protocols/gfm53-event-replay-v1.json'
sys.path.insert(0, str(QUANT))
GROUPS = ('prior-level-errors', 'timing-errors', 'duplicate-errors', 'outcome-errors',
          'sensitivity-errors', 'paper-ledger-errors', 'coverage-control-errors', 'immutability-errors')
FROZEN = ('eventDate', 'direction', 'levelPrice', 'closePrice', 'distance', 'volumeRatio', 'volumeQualified', 'volatilityRegimeIndex')


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()


def sha(value):
    return hashlib.sha256(value).hexdigest()


def rehash(row):
    row['sha256'] = sha(canonical({k:v for k,v in row.items() if k!='sha256'}))


def dec(value, places=12):
    if value is None:
        return None
    value = F(value)
    with localcontext() as context:
        context.prec = 120
        result = (Decimal(value.numerator)/Decimal(value.denominator)).quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_EVEN)
        return format(abs(result) if result==0 else result, 'f')


def rational(value):
    value = F(value)
    return {'numerator':str(value.numerator), 'denominator':str(value.denominator)}


def number(value):
    return F(int(value['numerator']), int(value['denominator']))


def stamp(value):
    if not isinstance(value,str) or not value.endswith('Z'):
        raise ValueError('source_clock')
    return datetime.fromisoformat(value.replace('Z','+00:00'))


def source_bars(panel, cutoff=None):
    seen, previous, output = set(), None, []
    for row in panel['rows']:
        if row['id'] in seen or row['sha256'] != sha(canonical({k:v for k,v in row.items() if k!='sha256'})):
            raise ValueError('source_identity_or_digest')
        seen.add(row['id'])
        published, available = stamp(row['publishedAt']), stamp(row['availableAt'])
        if row['bar']['date'] != row['publishedAt'][:10] or available < published:
            raise ValueError('source_clock')
        if previous is not None and published <= previous:
            raise ValueError('source_order')
        previous = published
        if cutoff is None or published <= cutoff and available <= cutoff:
            output.append(deepcopy(row['bar']))
    return output


def config(data, panel, as_of=None, cutoff=None):
    return {**deepcopy(data['policy']), 'bars':source_bars(panel,cutoff), 'asOfIndex':as_of}


def produce(c):
    from gefi_quant.breakout import breakout_signals
    return breakout_signals(c)


def calculation_output(output):
    # Distinct full requests correctly have distinct configuration digests.
    # Check that digest separately against its own exact request; every other
    # field, including model/assurance metadata, must match in as-of controls.
    return {k:v for k,v in output.items() if k!='configurationSha256'}


def sensitivity(c, costs):
    from gefi_quant.breakout import breakout_sensitivity
    return breakout_sensitivity({**c, 'confirmationBarsGrid':[c['confirmationBars']],
        'outcomeHorizonBarsGrid':[c['outcomeHorizonBars']], 'costBpsRoundTripGrid':costs})


def reference_events(c, as_of=None):
    """Online state machine: update existing events using this close, then detect.

    No forward confirmation scan or producer detection/rounding helpers.
    """
    bars = c['bars'] if as_of is None else c['bars'][:as_of+1]
    prices = [{k:F(b[k]) for k in ('high','low','close','volume')} for b in bars]
    lb, confirm, horizon = c['lookbackBars'], c['confirmationBars'], c['outcomeHorizonBars']
    events, active, suppressed = [], {'up':None,'down':None}, 0
    for t in range(lb,len(bars)):
        close = prices[t]['close']
        for e in events:
            if e['signalState']=='pending':
                beyond = close>e['_level'] if e['direction']=='up' else close<e['_level']
                if not beyond:
                    e['signalState'], e['_resolved'] = 'failed',t
                elif t-e['_t']==confirm:
                    e['signalState'], e['_resolved'] = 'confirmed',t
                if e['_resolved'] is not None:
                    e['stateObservedAt'] = bars[t]['date']
            if t-e['_t']==horizon:
                gross = (1 if e['direction']=='up' else -1)*(close/e['_close']-1)
                e['outcome'] = {'availableAt':bars[t]['date'], 'directionalReturn':dec(gross),
                                'costAdjustedReturn':dec(gross-F(c['costBpsRoundTrip'],10000))}
        prior = prices[t-lb:t]
        levels = {'up':max(b['high'] for b in prior), 'down':min(b['low'] for b in prior)}
        for direction,level in levels.items():
            if not (close>level if direction=='up' else close<level):
                continue
            last = active[direction]
            if last is not None and (last['signalState']=='pending' or last['_resolved']==t):
                suppressed+=1
                continue
            mean_volume = sum(b['volume'] for b in prior)/lb
            ratio = prices[t]['volume']/mean_volume if mean_volume else None
            closes = [b['close'] for b in prior]+[close]
            returns = [(b-a)/a for a,b in zip(closes,closes[1:])]
            average = sum(returns)/len(returns)
            variance = sum((r-average)**2 for r in returns)/(len(returns)-1)
            regime = sum(variance>F(bound)**2 for bound in c['volatilityRegimeUpperBounds'])
            qualified = None if ratio is None or c['minimumVolumeRatio'] is None else ratio>=F(c['minimumVolumeRatio'])
            e = {'eventDate':bars[t]['date'], 'direction':direction, 'levelPrice':dec(level), 'closePrice':dec(close),
                 'distance':dec((close-level)/level), 'volumeRatio':dec(ratio), 'volumeQualified':qualified,
                 'signalState':'pending', 'stateObservedAt':None, 'volatilityRegimeIndex':regime, 'outcome':None,
                 '_t':t, '_resolved':None, '_level':level, '_close':close, '_variance':variance}
            events.append(e); active[direction]=e
    return events,suppressed


def public_events(events):
    return [{k:v for k,v in e.items() if not k.startswith('_')} for e in events]


def event_metrics(events):
    complete = [e for e in events if e['signalState']!='pending']
    confirmed = [e for e in complete if e['signalState']=='confirmed']
    outcomes = [F(e['outcome']['costAdjustedReturn']) for e in events if e['outcome'] is not None]
    delays = [(datetime.fromisoformat(e['stateObservedAt'])-datetime.fromisoformat(e['eventDate'])).days for e in confirmed]
    return {'events':len(events),'resolved':len(complete),'pending':len(events)-len(complete),
            'precision':dec(F(len(confirmed),len(complete))) if complete else None,
            'falseBreakoutRate':dec(F(len(complete)-len(confirmed),len(complete))) if complete else None,
            'meanConfirmationDelayBars':dec(F(sum(delays),len(delays))) if delays else None,
            'outcomesObserved':len(outcomes),'meanCostAdjustedReturn':dec(sum(outcomes)/len(outcomes)) if outcomes else None}


def exact_metrics(events, bars, cost, horizon):
    """Metrics from unrounded source returns, not the displayed 12-place values."""
    result = event_metrics(events)
    index = {b['date']:i for i,b in enumerate(bars)}
    values=[]
    for event in events:
        t=index[event['eventDate']]
        if t+horizon<len(bars):
            values.append((1 if event['direction']=='up' else -1)*(F(bars[t+horizon]['close'])/F(bars[t]['close'])-1)-cost)
    result['meanCostAdjustedReturn']=dec(sum(values)/len(values)) if values else None
    return result


def metrics(c, events):
    cost=F(c['costBpsRoundTrip'],10000);h=c['outcomeHorizonBars']
    regimes=sorted({e['volatilityRegimeIndex'] for e in events})
    return {'all':exact_metrics(events,c['bars'],cost,h),
            'volumeQualified':None if c['minimumVolumeRatio'] is None else exact_metrics([e for e in events if e['volumeQualified']],c['bars'],cost,h),
            'byVolatilityRegime':[{'regimeIndex':r,**exact_metrics([e for e in events if e['volatilityRegimeIndex']==r],c['bars'],cost,h)} for r in regimes]}


def compare(actual, expected, path, group, checks):
    if isinstance(expected,dict):
        if not isinstance(actual,dict):
            checks.append({'path':path,'criterion':group,'actual':actual,'expected':expected,'matches':False});return
        for key,value in expected.items():
            compare(actual.get(key),value,path+'.'+key,group,checks)
    elif isinstance(expected,list):
        if not isinstance(actual,list) or len(actual)!=len(expected):
            checks.append({'path':path,'criterion':group,'actualCount':len(actual) if isinstance(actual,list) else None,'expectedCount':len(expected),'matches':False})
        else:
            for i,value in enumerate(expected):
                compare(actual[i],value,path+'.'+str(i),group,checks)
    else:
        checks.append({'path':path,'criterion':group,'actual':actual,'expected':expected,
                       'matches':type(actual) is type(expected) and actual==expected})


def paper_ledger(bars, events, horizon, policy, cost_bps):
    index={b['date']:i for i,b in enumerate(bars)};out=[]
    for event in events:
        t=index[event['eventDate']];exit_=t+horizon
        row={'eventDate':event['eventDate'],'direction':event['direction'],'policy':policy,'costBpsRoundTrip':cost_bps,
             'decisionDate':event['eventDate'] if policy=='rawEvent' else event['stateObservedAt'],
             'entryDate':None,'exitDate':bars[exit_]['date'] if exit_<len(bars) else None,
             'knownCost':rational(0),'gross':None,'cost':None,'net':None}
        if policy=='confirmedOnly' and event['signalState']!='confirmed':
            row['status']='awaiting_confirmation' if event['signalState']=='pending' else 'not_entered_failed'
        else:
            decision=index[row['decisionDate']];entry=decision+1
            if entry>=exit_:
                row['status']='not_entered_horizon_exhausted'
            elif entry>=len(bars):
                row['status']='awaiting_entry'
            else:
                row['entryDate']=bars[entry]['date']; row['knownCost']=rational(F(cost_bps,20000))
                if exit_>=len(bars):
                    row['status']='awaiting_outcome'
                else:
                    gross=(1 if event['direction']=='up' else -1)*(F(bars[exit_]['close'])/F(bars[entry]['close'])-1)
                    cost=F(cost_bps,10000)
                    row.update(status='complete',gross=rational(gross),cost=rational(cost),net=rational(gross-cost),knownCost=rational(cost))
        out.append(row)
    return out


def paper_audit(bars, events, ledger, horizon, policy, cost_bps, checks, prefix):
    index={b['date']:i for i,b in enumerate(bars)}
    for event,row in zip(events,ledger):
        name=prefix+'.'+event['eventDate']+'.'+policy
        t=index[event['eventDate']];decision=t if policy=='rawEvent' else None if event['stateObservedAt'] is None else index[event['stateObservedAt']]
        if row['entryDate'] is not None:
            entry=index[row['entryDate']]
            compare(entry,decision+1,name+'.entry','paper-ledger-errors',checks)
            compare(policy!='confirmedOnly' or event['signalState']=='confirmed',True,name+'.known-confirmation','paper-ledger-errors',checks)
            compare(entry>decision,True,name+'.strictly-after-decision','paper-ledger-errors',checks)
        if row['status']=='complete':
            entry=index[row['entryDate']];exit_=index[row['exitDate']]
            compare(exit_,t+horizon,name+'.exit','paper-ledger-errors',checks)
            start,end=F(bars[entry]['close']),F(bars[exit_]['close'])
            gross=(end-start)*(1 if event['direction']=='up' else -1)/start
            cost=F(cost_bps,20000)+F(cost_bps,20000)
            compare(number(row['gross'])==gross,True,name+'.gross','paper-ledger-errors',checks)
            compare(number(row['cost'])==cost,True,name+'.cost','paper-ledger-errors',checks)
            compare(number(row['net'])==gross-cost,True,name+'.net','paper-ledger-errors',checks)
        elif row['status']=='awaiting_outcome':
            compare(t+horizon>=len(bars),True,name+'.censored','paper-ledger-errors',checks)
            compare(row['net'],None,name+'.no-fabricated-net','paper-ledger-errors',checks)
            compare(number(row['knownCost'])==F(cost_bps,20000),True,name+'.known-entry-cost','paper-ledger-errors',checks)
        elif row['entryDate'] is None:
            compare(number(row['knownCost'])==0,True,name+'.no-entry-cost','paper-ledger-errors',checks)


def sensitivity_reference(c, costs):
    reference,_=reference_events({**c,'costBpsRoundTrip':0})
    lb,h,k=c['lookbackBars'],c['outcomeHorizonBars'],c['confirmationBars'];bars=c['bars']
    unconditional=[F(bars[t+h]['close'])/F(bars[t]['close'])-1 for t in range(lb,len(bars)-h)]
    mean=sum(unconditional)/len(unconditional) if unconditional else None
    observed=[e for e in reference if e['outcome'] is not None]
    index={b['date']:i for i,b in enumerate(bars)}
    returns=[(1 if e['direction']=='up' else -1)*(F(bars[index[e['eventDate']]+h]['close'])/F(e['closePrice'])-1) for e in observed]
    gross=sum(returns)/len(returns) if returns else None
    excess=gross-sum(mean if e['direction']=='up' else -mean for e in observed)/len(observed) if observed and mean is not None else None
    cells=[{'confirmationBars':k,'outcomeHorizonBars':h,'costBpsRoundTrip':b,**exact_metrics(reference,bars,F(b,10000),h)} for b in costs]
    break_even={'status':'no_observed_outcomes','bpsRoundTrip':None} if gross is None else (
        {'status':'computed','bpsRoundTrip':dec(gross*10000,6)} if gross>0 else {'status':'no_positive_return_before_costs','bpsRoundTrip':None})
    return {'cells':cells,'breakEven':[{'confirmationBars':k,'outcomeHorizonBars':h,'outcomesObserved':len(observed),
            'meanDirectionalReturn':dec(gross),'breakEvenCost':break_even,
            'baseline':None if mean is None else {'observations':len(unconditional),'meanLongReturn':dec(mean),'meanShortReturn':dec(-mean)},
            'meanExcessOverDirectionMatchedBaseline':dec(excess)}]}


def provenance(panel, c, events):
    index={b['date']:i for i,b in enumerate(c['bars'])};result=[]
    for e in events:
        t=index[e['eventDate']];prior=panel['rows'][t-c['lookbackBars']:t]
        refs=[{k:r[k] for k in ('id','uri','publishedAt','availableAt','sha256')} for r in prior]
        definition={k:c[k] for k in ('lookbackBars','confirmationBars','outcomeHorizonBars','duplicatePolicy')}
        identity={'panel':panel['id'],'date':e['eventDate'],'direction':e['direction'],'definition':definition,
                  'priorSourceIds':[r['id'] for r in prior],'eventSourceSha256':panel['rows'][t]['sha256']}
        result.append({'eventId':sha(canonical(identity)),'eventDate':e['eventDate'],'direction':e['direction'],
                       'levelPrice':e['levelPrice'],'priorSources':refs,'eventSource':panel['rows'][t],
                       'stateObservedAt':e['stateObservedAt'],'outcomeAvailableAt':None if e['outcome'] is None else e['outcome']['availableAt']})
    return result


def selected(events,c,data):
    index={b['date']:i for i,b in enumerate(c['bars'])}
    lo,hi=data['holdout']['eventIndexStart'],data['holdout']['eventIndexEnd']
    return [e for e in events if lo<=index[e['eventDate']]<hi]


def duplicate_controls(data,panel,checks):
    from gefi_quant.cash import NumericalError
    out=[];t=data['duplicateProbeIndex']
    for kind in ('identical','conflicting','out-of-order'):
        changed=deepcopy(panel)
        if kind=='out-of-order':
            changed['rows'][t-1],changed['rows'][t]=changed['rows'][t],changed['rows'][t-1]
        else:
            row=deepcopy(changed['rows'][t]);row['id']+='-retransmission'
            if kind=='conflicting':
                for field in ('high','low','close'):
                    row['bar'][field]=dec(F(row['bar'][field])+F('0.1'))
            rehash(row);changed['rows'].insert(t+1,row)
        source_error=None;producer_error=None
        try:source_bars(changed)
        except ValueError as error:source_error=str(error)
        raw={**deepcopy(data['policy']),'bars':[deepcopy(r['bar']) for r in changed['rows']],'asOfIndex':None}
        try:produce(raw)
        except NumericalError as error:producer_error=error.code
        compare(source_error,'source_order',kind+'.source-refusal','duplicate-errors',checks)
        compare(producer_error,'BAR_ORDER',kind+'.producer-refusal','duplicate-errors',checks)
        out.append({'kind':kind,'sourceRefusal':source_error,'producerRefusal':producer_error,'input':raw,'sourceRows':changed['rows']})
    return out


def evaluate(data):
    original=canonical(data);checks=[];panels=[];calls=0
    for panel in data['panels']:
        c=config(data,panel);before=canonical(c);raw=produce(c);calls+=1
        compare(canonical(c)==before,True,panel['id']+'.input','immutability-errors',checks)
        compare(raw['configurationSha256'],sha(canonical(c)),panel['id']+'.request-binding','immutability-errors',checks)
        expected,suppressed=reference_events(c)
        compare(raw['events'],public_events(expected),panel['id']+'.events','outcome-errors',checks)
        compare(raw['metrics'],metrics(c,public_events(expected)),panel['id']+'.metrics','outcome-errors',checks)
        compare(raw['suppressedDuplicateCrossings'],suppressed,panel['id']+'.suppressed','duplicate-errors',checks)
        compare(raw['modelVersion'],'breakout-1.0.0',panel['id']+'.version','outcome-errors',checks)
        citations=provenance(panel,c,raw['events'])
        index={b['date']:i for i,b in enumerate(c['bars'])}
        for event,record in zip(raw['events'],citations):
            t=index[event['eventDate']];prior=c['bars'][t-c['lookbackBars']:t]
            level=max(F(b['high']) for b in prior) if event['direction']=='up' else min(F(b['low']) for b in prior)
            compare(event['levelPrice'],dec(level),panel['id']+'.'+event['eventDate']+'.prior-level','prior-level-errors',checks)
            compare(all(stamp(r['availableAt'])<stamp(record['eventSource']['publishedAt']) for r in record['priorSources']),True,
                    panel['id']+'.'+event['eventDate']+'.prior-clock','prior-level-errors',checks)
        prefixes=[]
        for cut in range(c['lookbackBars'],len(c['bars'])):
            call={**deepcopy(c),'asOfIndex':cut};observed=produce(call);calls+=1
            compare(observed['configurationSha256'],sha(canonical(call)),panel['id']+f'.asof.{cut}.request-binding','immutability-errors',checks)
            oracle,dups=reference_events(c,cut);path=panel['id']+f'.asof.{cut}'
            compare(observed['events'],public_events(oracle),path+'.events','timing-errors',checks)
            compare(observed['asOf'],c['bars'][cut]['date'],path+'.asof-date','timing-errors',checks)
            compare(observed['metrics'],metrics({**c,'bars':c['bars'][:cut+1]},public_events(oracle)),path+'.metrics','timing-errors',checks)
            compare(observed['suppressedDuplicateCrossings'],dups,path+'.duplicates','duplicate-errors',checks)
            late=[e for e in raw['events'] if index[e['eventDate']]<=cut]
            compare([{k:e[k] for k in FROZEN} for e in observed['events']], [{k:e[k] for k in FROZEN} for e in late],path+'.frozen-fields','prior-level-errors',checks)
            prefix_record={'asOfIndex':cut,'requestSha256':sha(canonical(call)),'output':observed,'outputSha256':sha(canonical(observed))}
            if cut in data['canaryCuts']:
                projected=config(data,panel,cutoff=stamp(panel['rows'][cut]['availableAt']))
                direct=produce(projected);calls+=1
                compare(direct['configurationSha256'],sha(canonical(projected)),path+'.projected-request-binding','immutability-errors',checks)
                compare(calculation_output(direct),calculation_output(observed),path+'.source-prefix','timing-errors',checks)
                future=deepcopy(c)
                for b in future['bars'][cut+1:]:
                    for field in ('high','low','close'):b[field]=dec(F(b[field])*F(3,2))
                    b['volume']='99999'
                future['asOfIndex']=cut;mutated=produce(future);calls+=1
                compare(mutated['configurationSha256'],sha(canonical(future)),path+'.mutated-request-binding','immutability-errors',checks)
                compare(calculation_output(mutated),calculation_output(observed),path+'.future-canary','immutability-errors',checks)
                prefix_record.update(projectedInput=projected,projectedInputSha256=sha(canonical(projected)),futureInput=future,futureInputSha256=sha(canonical(future)))
            prefixes.append(prefix_record)
        grid=sensitivity(c,data['costGridBpsRoundTrip']);calls+=1
        compare(grid,sensitivity_reference(c,data['costGridBpsRoundTrip']),panel['id']+'.sensitivity','sensitivity-errors',checks)
        held=selected(raw['events'],c,data)
        paper={}
        for policy in ('rawEvent','confirmedOnly'):
            paper[policy]={}
            for cost in data['paperCostBpsRoundTrip']:
                ledger=paper_ledger(c['bars'],held,c['outcomeHorizonBars'],policy,cost)
                paper_audit(c['bars'],held,ledger,c['outcomeHorizonBars'],policy,cost,checks,panel['id']+f'.{cost}')
                paper[policy][str(cost)]=ledger
        panels.append({'id':panel['id'],'config':c,'configSha256':sha(canonical(c)),'output':raw,'outputSha256':sha(canonical(raw)),
                       'provenance':citations,'prefixes':prefixes,'sensitivity':grid,'heldoutEvents':held,'paper':paper})
    duplicate=duplicate_controls(data,data['panels'][0],checks);calls+=3
    suppressed=sum(p['output']['suppressedDuplicateCrossings'] for p in panels)
    high_failed=sum(e['volatilityRegimeIndex']==1 and e['signalState']=='failed' for p in panels for e in p['heldoutEvents'])
    overlaps=0
    for p in panels:
        index={b['date']:i for i,b in enumerate(p['config']['bars'])};events=p['heldoutEvents'];h=p['config']['outcomeHorizonBars']
        overlaps+=sum(index[b['eventDate']]<=index[a['eventDate']]+h for i,a in enumerate(events) for b in events[i+1:])
    for name,count in [('suppressed',suppressed),('high-vol-failed',high_failed),('overlapping-outcome-pairs',overlaps)]:
        compare(count>0,True,name+'.plant-present','coverage-control-errors',checks)
    compare(canonical(data)==original,True,'source-immutability','immutability-errors',checks)
    errors={g:sum(not v['matches'] for v in checks if v['criterion']==g) for g in GROUPS}
    return {'panels':panels,'duplicateControls':duplicate,'checks':checks,'errors':errors,'producerCalls':calls,
            'coverage':{'suppressedCrossings':suppressed,'highVolFailedHeldout':high_failed,'overlappingHeldoutOutcomePairs':overlaps}}


def summarize(result):
    events=[e for p in result['panels'] for e in p['heldoutEvents']]
    out={}
    for regime in ('all',0,1):
        rows=events if regime=='all' else [e for e in events if e['volatilityRegimeIndex']==regime]
        delays=[(datetime.fromisoformat(e['stateObservedAt'])-datetime.fromisoformat(e['eventDate'])).days for e in rows if e['signalState']=='confirmed']
        out[str(regime)]={**event_metrics(rows),'confirmed':sum(e['signalState']=='confirmed' for e in rows),'failed':sum(e['signalState']=='failed' for e in rows),
                          'confirmationDelayValues':delays,'leadToNativeOutcomeValues':[6-v for v in delays]}
    paper={}
    for policy in ('rawEvent','confirmedOnly'):
        paper[policy]={}
        for cost in ('20','60'):
            rows=[r for p in result['panels'] for r in p['paper'][policy][cost]];complete=[r for r in rows if r['status']=='complete']
            paper[policy][cost]={'complete':len(complete),'statusCounts':{s:sum(r['status']==s for r in rows) for s in sorted({r['status'] for r in rows})},
                **{key:rational(sum((number(r[key]) for r in complete),F(0))) for key in ('gross','cost','net')},
                'openEntryCosts':rational(sum((number(r['knownCost']) for r in rows if r['status']=='awaiting_outcome'),F(0)))}
    return {'heldoutEvents':len(events),'eventMetrics':out,'paper':paper,'noTradeBaseline':{'gross':'0','cost':'0','net':'0'},
            'nativeOutcomeNote':'Kernel arithmetic uses event-close entry; summary native means average displayed rounded outputs; exact aggregate mean checked per panel in output.metrics.',
            'paperNote':'Independent overlapping unit-notional alert outcomes, not capital-constrained portfolio returns; incomplete entries/outcomes remain unrealized.'}


def accepted_references():
    sys.path.insert(0,str(QUANT/'tests'))
    from record_model_evidence import assert_subset
    retained=[]
    for prefix,entry in [('breakout',produce),('breakout-sensitivity',lambda c: __import__('gefi_quant.breakout',fromlist=['breakout_sensitivity']).breakout_sensitivity(c))]:
        fixture=json.loads((QUANT/'tests'/f'{prefix}-fixtures.json').read_bytes())
        archive=json.loads((QUANT/'tests'/f'{prefix}-observed.json').read_bytes())
        for case in fixture['cases']:
            observed=entry(case['input']);assert_subset(case['expected'],observed,0)
            old=next(c for c in archive['cases'] if c['id']==case['id'])
            assert_subset(old['observed'],observed,0)
            retained.append({'profile':prefix,'id':case['id'],'status':'passed','input':case['input'],'expected':case['expected'],'actual':observed})
    return retained


def load_registered():
    spec=json.loads(PROTOCOL.read_bytes())
    if sha(FIXTURE.read_bytes())!=spec['population']['sha256']:raise ValueError('registered fixture changed')
    for name,digest in spec['producer']['sourcePins'].items():
        if sha((QUANT/'gefi_quant'/name).read_bytes())!=digest:raise ValueError('accepted producer changed: '+name)
    for name,digest in spec['acceptedEvidence']['pins'].items():
        if sha((QUANT/name).read_bytes())!=digest:raise ValueError('original evidence changed: '+name)
    return spec,json.loads(FIXTURE.read_bytes())


def describe_paper(path):
    """Descriptive regrouping of retained bytes only; no new producer calls."""
    report=json.loads(path.read_bytes());rows=[]
    for policy in ('rawEvent','confirmedOnly'):
        for cost in ('20','60'):
            for regime in ('all',0,1):
                trades=[]
                for panel in report['panels']:
                    groups={(e['eventDate'],e['direction']):e['volatilityRegimeIndex'] for e in panel['heldoutEvents']}
                    trades.extend(r for r in panel['paper'][policy][cost] if regime=='all' or groups[(r['eventDate'],r['direction'])]==regime)
                complete=[r for r in trades if r['status']=='complete']
                totals={key:sum((number(r[key]) for r in complete),F(0)) for key in ('gross','cost','net')}
                rows.append({'policy':policy,'costBpsRoundTrip':int(cost),'regime':regime,'complete':len(complete),
                    'statusCounts':{s:sum(r['status']==s for r in trades) for s in sorted({r['status'] for r in trades})},
                    'completeTotals':{k:{'exact':rational(v),'decimal12':dec(v)} for k,v in totals.items()},
                    'meanNetPerCompleteAlert':None if not complete else dec(totals['net']/len(complete)),
                    'openEntryCosts':rational(sum((number(r['knownCost']) for r in trades if r['status']=='awaiting_outcome'),F(0)))})
    return {'scope':'post_observation_description_of_retained_paper_ledger_no_new_scoring_or_tuning',
            'sourceAttemptSha256':sha(path.read_bytes()),'sourceRevision':report['sourceRevision'],
            'units':'independent unit-notional per-alert outcomes, not a capital-constrained portfolio return', 'rows':rows}


def main():
    target=Path(sys.argv[1])
    if target.exists():raise SystemExit('refusing retained attempt overwrite')
    if subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip():raise SystemExit('commit source before scoring')
    spec,data=load_registered();relative=str(PROTOCOL.relative_to(ROOT))
    registration=subprocess.check_output(['git','log','--reverse','--diff-filter=A','--format=%H','--',relative],cwd=ROOT,text=True).splitlines()[0]
    if subprocess.check_output(['git','show',registration+':'+relative],cwd=ROOT)!=PROTOCOL.read_bytes():raise SystemExit('preregistration changed')
    started=time.monotonic();result=evaluate(data);old=accepted_references();elapsed=time.monotonic()-started
    status='passed' if not any(result['errors'].values()) and elapsed<=spec['computeBounds']['wallSeconds'] and result['producerCalls']<=spec['computeBounds']['maxNewProducerCalls'] else 'failed'
    report={'experimentId':spec['experimentId'],'status':status,'scope':spec['scope'],'fullModelExperimentStatus':'not_run','admission':'not_admitted',
        'protocolSha256':sha(PROTOCOL.read_bytes()),'fixtureSha256':sha(FIXTURE.read_bytes()),'registrationCommit':registration,
        'sourceRevision':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),
        'environment':{'python':sys.version,'platform':platform.platform()},'command':' '.join(sys.argv),'wallSeconds':elapsed,
        **result,'summary':summarize(result),'acceptedReferenceReplays':old,
        'metrics':[{'id':g,'value':v,'unit':'violations','denominator':sum(c['criterion']==g for c in result['checks']),'interval':None} for g,v in result['errors'].items()],
        'criterionOutcomes':{g:'passed' if not v else 'failed' for g,v in result['errors'].items()},'limitations':spec['unmeasured'],
        'sources':{str(p.relative_to(ROOT)):sha(p.read_bytes()) for p in [Path(__file__),PROTOCOL,FIXTURE]+[QUANT/'gefi_quant'/n for n in spec['producer']['sourcePins']]}}
    target.parent.mkdir(parents=True,exist_ok=True)
    with target.open('x') as output:output.write(canonical(report).decode()+'\n')
    print(json.dumps({'status':status,'checks':len(result['checks']),'errors':result['errors'],'producerCalls':result['producerCalls'],'coverage':result['coverage'],'summary':report['summary']},sort_keys=True))
    if status!='passed':raise SystemExit(1)


if __name__=='__main__':
    if sys.argv[1:2]==['--summarize-paper']:
        print(json.dumps(describe_paper(Path(sys.argv[2])),indent=2))
    else:main()
