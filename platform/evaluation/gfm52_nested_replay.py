"""GF-M52 registered synthetic nested replay, not an execution service.

Preserve the accepted core/sensitivity. Independently audit point-in-time
selection, exact target/cash arithmetic, rank IC and unavailable borrow.
"""
from copy import deepcopy
from datetime import datetime
from decimal import Decimal as D, localcontext, ROUND_HALF_EVEN
from fractions import Fraction as F
import hashlib
import json
import math
from pathlib import Path
import platform
import subprocess
import sys
import time

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
QUANT=ROOT/'platform/services/quant-engine'
PROTOCOL=HERE/'protocols/gfm52-nested-replay-v1.json'
FIXTURE=HERE/'fixtures/gfm52-nested-replay-v1.json'
sys.path.insert(0,str(QUANT))
GROUPS=('nested-freeze-errors','lag-universe-errors','neutrality-errors','ledger-errors',
        'rank-reference-errors','borrow-gate-errors','half-life-errors','sensitivity-errors')


def canonical(v):return json.dumps(v,sort_keys=True,separators=(',',':'),allow_nan=False).encode()
def sha(v):return hashlib.sha256(v).hexdigest()
def rehash(row):row['sha256']=sha(canonical({k:v for k,v in row.items() if k!='sha256'}))
def dec(v,places=12):
    if v is None:return None
    v=F(v)
    with localcontext() as ctx:
        ctx.prec=120
        r=(D(v.numerator)/D(v.denominator)).quantize(D(1).scaleb(-places),rounding=ROUND_HALF_EVEN)
        return format(abs(r) if r==0 else r,'f')

def plain(v):
    if isinstance(v,F):return {'numerator':str(v.numerator),'denominator':str(v.denominator)}
    if isinstance(v,D):return str(v)
    if isinstance(v,dict):return {k:plain(x) for k,x in v.items()}
    if isinstance(v,(list,tuple)):return [plain(x) for x in v]
    return v


def compare(actual,expected,path,group,checks,tolerance=1e-10):
    if isinstance(expected,dict):
        if not isinstance(actual,dict):checks.append(dict(path=path,criterion=group,actual=plain(actual),expected=plain(expected),matches=False));return
        for k,v in expected.items():compare(actual.get(k),v,path+'.'+k,group,checks,tolerance)
    elif isinstance(expected,list):
        if not isinstance(actual,list) or len(actual)!=len(expected):checks.append(dict(path=path,criterion=group,actualCount=len(actual) if isinstance(actual,list) else None,expectedCount=len(expected),matches=False))
        else:
            for i,v in enumerate(expected):compare(actual[i],v,path+'.'+str(i),group,checks,tolerance)
    else:
        numeric=type(expected) in (F,D,float)
        try:delta=float(abs(F(str(actual)) - F(expected))) if numeric and actual is not None and not isinstance(actual,bool) else None
        except (ValueError,TypeError,OverflowError):delta=None
        match=delta is not None and math.isfinite(delta) and delta<=tolerance if numeric else type(actual) is type(expected) and actual==expected
        checks.append(dict(path=path,criterion=group,actual=plain(actual),expected=plain(expected),absoluteDifference=delta,absoluteTolerance=tolerance if numeric else 0,matches=bool(match)))


def sources(panel):
    prior=None;seen=set()
    for row in panel['rows']:
        if row['id'] in seen or row['sha256']!=sha(canonical({k:v for k,v in row.items() if k!='sha256'})):raise ValueError('source_identity_or_digest')
        seen.add(row['id'])
        if not row['publishedAt'].endswith('Z') or not row['availableAt'].endswith('Z'):raise ValueError('source_clock_or_order')
        pub=datetime.fromisoformat(row['publishedAt'].replace('Z','+00:00'));receipt=datetime.fromisoformat(row['availableAt'].replace('Z','+00:00'))
        if receipt<pub or row['snapshot']['date']!=row['publishedAt'][:10] or prior is not None and pub<=prior:raise ValueError('source_clock_or_order')
        prior=pub


def project(panel,start,end):
    sources(panel)
    if not 0<=start<end<=len(panel['rows']):raise ValueError('source_range')
    cutoff=panel['rows'][end-1]['availableAt'];native=[];unknown=[];refs=[]
    for row in panel['rows'][start:end]:
        if row['availableAt']>cutoff:raise ValueError('unavailable_source_at_cutoff')
        assets=[]
        for a in row['snapshot']['assets']:
            if a['borrowAvailability'] not in ('available','unavailable','unknown'):raise ValueError('borrow_source_state')
            rec={k:deepcopy(v) for k,v in a.items() if k!='borrowAvailability'}
            rec['borrowable']=a['borrowAvailability']=='available';assets.append(rec)
            if a['borrowAvailability']=='unknown':unknown.append({'date':row['snapshot']['date'],'asset':a['id'],'sourceId':row['id'],'projectedBorrowable':False})
        native.append({'date':row['snapshot']['date'],'assets':assets})
        refs.append({k:row[k] for k in ('id','uri','publishedAt','availableAt','sha256')})
    return native,{'startIndex':start,'endExclusive':end,'cutoff':cutoff,'sources':refs,'unknownBorrowMappings':unknown}


def config(data,panel,candidate,origin,end):
    native,provenance=project(panel,origin-candidate['lookbackDates'],end)
    return {**deepcopy(data['policy']),**candidate,'panel':native},provenance


def produce(c):
    from gefi_quant.cross_sectional_reversion import cross_sectional_reversion
    return cross_sectional_reversion(c)


def ranks(values):
    return {a:F(1)+sum(w<v for w in values.values())+F(sum(w==v for w in values.values())-1,2) for a,v in values.items()}


def rank_ic(signal,realised):
    keys=sorted(signal.keys() & realised.keys())
    if len(keys)<3:return None
    a,b=ranks({k:signal[k] for k in keys}),ranks({k:realised[k] for k in keys})
    ma,mb=sum(a.values())/len(keys),sum(b.values())/len(keys)
    cov=sum((a[k]-ma)*(b[k]-mb) for k in keys);va=sum((a[k]-ma)**2 for k in keys);vb=sum((b[k]-mb)**2 for k in keys)
    if va==0 or vb==0:return None
    with localcontext() as ctx:
        ctx.prec=80
        return float(D(cov.numerator)/D(cov.denominator)/(D((va*vb).numerator)/D((va*vb).denominator)).sqrt())


def formation(c,t):
    rows=[{a['id']:a for a in p['assets']} for p in c['panel']];lb=c['lookbackDates'];cum={}
    if t-lb+1<1:return {},{},{},[],{},{},[]
    for aid,a in rows[t].items():
        history=[rows[s].get(aid) for s in range(t-lb+1,t+1)]
        if a['status']!='active' or any(r is None or r['status']!='active' or r['returnSincePrior'] is None for r in history):continue
        factor=F(1)
        for r in history:factor*=1+F(r['returnSincePrior'])
        cum[aid]=factor-1
    groups={}
    for aid in cum:groups.setdefault(rows[t][aid]['group'],[]).append(aid)
    deviations={}
    for group,members in groups.items():
        if len(members)>=c['minimumGroupSize']:
            center=sum(cum[a] for a in members)/len(members)
            deviations.update({a:cum[a]-center for a in members})
    raw={};flags=[]
    for group in sorted(groups):
        members=[a for a in groups[group] if a in deviations]
        if not members:continue
        proposed={a:-deviations[a] for a in members}
        excluded=sorted(a for a,w in proposed.items() if w<0 and not rows[t][a]['borrowable'])
        for a in excluded:proposed[a]=F(0)
        if excluded:flags.append({'group':group,'unborrowableShortsExcluded':excluded})
        positive=sum(w for w in proposed.values() if w>0);negative=-sum(w for w in proposed.values() if w<0)
        if not positive or not negative:flags.append({'group':group,'state':'no_neutral_pair'});continue
        size=min(positive,negative)
        raw.update({a:w*size/(positive if w>0 else negative) for a,w in proposed.items() if w})
    gross=sum(abs(w) for w in raw.values());weights={a:w/gross for a,w in raw.items()} if gross else {}
    group_net={};factors={}
    for aid,w in weights.items():
        group=rows[t][aid]['group'];group_net[group]=group_net.get(group,F(0))+w
        for name,loading in rows[t][aid]['factorLoadings'].items():factors[name]=factors.get(name,F(0))+w*F(loading)
    missing=sorted({f for a in weights for f in factors if f not in rows[t][a]['factorLoadings']})
    return deviations,weights,ranks(deviations),flags,group_net,factors,missing


def reference(c):
    dates=[p['date'] for p in c['panel']];rows=[{a['id']:a for a in p['assets']} for p in c['panel']]
    lb,hold,lag=c['lookbackDates'],c['holdingDates'],c['signalToTradeLagDates'];reb=[];pending={}
    for t in range(lb,len(rows),hold):
        trade=t+lag
        if trade>=len(rows)-1:continue
        dev,weights,rr,flags,groups,factors,missing=formation(c,t);realised={};end=min(len(rows)-1,trade+hold)
        for aid in dev.keys()|weights.keys():
            factor=F(1);known=True
            for s in range(trade+1,end+1):
                a=rows[s].get(aid)
                if a is None or a['returnSincePrior'] is None:known=False;break
                factor*=1+F(a['returnSincePrior'])
                if a['status']=='delisted':break
            if known and end>trade:realised[aid]=factor-1
        ic=rank_ic({a:-v for a,v in dev.items()},realised)
        r={'formationDate':dates[t],'tradeDate':dates[trade],'eligibleAssets':len(dev),'weights':weights,'groupRelativeDeviations':dev,
           'ranks':{a:str(v) for a,v in rr.items()},'grossExposure':sum((abs(w) for w in weights.values()),F(0)),
           'netExposure':sum(weights.values(),F(0)),'groupNetExposure':groups,'factorExposure':factors,'factorLoadingsMissing':missing,
           'shortAvailability':{'shortCandidates':sum(v>0 for v in dev.values()),'shortsHeld':sum(v<0 for v in weights.values())},'rankIc':ic,'flags':flags}
        reb.append(r);pending[trade]=r
    curve,peak,maxdd,turnover=F(1),F(1),F(0),F(0);held={};dated=[];cash=[]
    for t in range(len(rows)-1):
        trade=F(0)
        if t in pending:
            target=pending[t]['weights'];trade=sum((abs(target.get(a,0)-held.get(a,0)) for a in held.keys()|target.keys()),F(0));held=dict(target)
        cost=trade*F(c['costBpsPerUnitTurnover'],10000);turnover+=trade
        gross=F(0);out=[]
        for aid,w in held.items():
            a=rows[t+1].get(aid)
            if a is None or a['returnSincePrior'] is None:raise ValueError('held_reference_return_missing')
            gross+=w*F(a['returnSincePrior'])
            if a['status']=='delisted':out.append(aid)
        short=-sum((w for w in held.values() if w<0),F(0));fee=F(c['borrowFeeBpsPerDate'],10000)*short
        before=curve;transaction=before*cost;after_trade=before-transaction;gross_cash=after_trade*gross;borrow_cash=after_trade*fee
        curve=after_trade+gross_cash-borrow_cash;factor=(1-cost)*(1+gross-fee)
        peak=max(peak,curve);maxdd=max(maxdd,1-curve/peak)
        cash.append({'startDate':dates[t],'endDate':dates[t+1],'held':dict(held),'before':before,'transactionCash':transaction,'grossCash':gross_cash,'borrowCash':borrow_cash,'after':curve,'shortGross':short})
        for aid in out:held.pop(aid)
        dated.append({'date':dates[t+1],'grossReturn':gross,'borrowFee':fee,'tradeCost':cost,'turnover':trade,'netReturn':factor-1,'netExposure':sum(held.values(),F(0)),'researchEquity':curve,'delisted':out})
    values=[r['rankIc'] for r in reb if r['rankIc'] is not None]
    return {'rebalances':reb,'dated':dated,'strategy':{'netReturn':curve-1,'maxDrawdown':maxdd,'turnover':turnover,
            'meanRankIc':sum(values)/len(values) if values else None,'rankIcObservations':len(values)},'cash':cash}


def half_reference(c):
    cfg=c['halfLife'];level={};xs=[];ys=[]
    if cfg is None:return {'status':'not_requested'}
    with localcontext() as ctx:
        ctx.prec=80
        for snap in c['panel'][1:]:
            groups={}
            for a in snap['assets']:
                if a['status']=='active' and a['returnSincePrior'] is not None:groups.setdefault(a['group'],[]).append(a)
            seen=set()
            for members in groups.values():
                if len(members)<2:continue
                mean=sum(D(a['returnSincePrior']) for a in members)/len(members)
                for a in members:
                    aid=a['id'];rel=(1+D(a['returnSincePrior'])).ln()-(1+mean).ln()
                    if aid in level:xs.append(level[aid]);ys.append(rel)
                    level[aid]=level.get(aid,D(0))+rel;seen.add(aid)
            level={a:v for a,v in level.items() if a in seen}
        n=len(xs);base={'observations':n}
        if n<cfg['minimumObservations']:return {**base,'status':'flagged_insufficient_observations','halfLifeDates':None}
        mx,my=sum(xs)/n,sum(ys)/n;sxx=sum((x-mx)**2 for x in xs)
        if not sxx:return {**base,'status':'flagged_degenerate_levels','halfLifeDates':None}
        beta=sum((x-mx)*(y-my) for x,y in zip(xs,ys))/sxx
        residual=sum((y-my-beta*(x-mx))**2 for x,y in zip(xs,ys));se=(residual/(n-2)/sxx).sqrt()
        ts=beta/se if se else None
        out={**base,'beta':beta,'tStatistic':ts}
        if not (-1<beta<0) or ts is not None and not ts<D(cfg['tStatisticThreshold']):return {**out,'status':'flagged_unsupported_stationarity','halfLifeDates':None}
        return {**out,'status':'estimated_conditional_on_declared_threshold','halfLifeDates':-D(2).ln()/(1+beta).ln()}


def check_half(actual,expected,path,checks):
    for key in ('status','observations'):
        if key in expected:compare(actual[key],expected[key],path+'.'+key,'half-life-errors',checks)
    for key,tol in [('beta',1e-9),('tStatistic',.0001),('halfLifeDates',.001)]:
        if key in expected:compare(actual.get(key),expected[key],path+'.'+key,'half-life-errors',checks,tol)


def borrow_audit(panel,raw,oracle):
    mapping={r['snapshot']['date']:{a['id']:a for a in r['snapshot']['assets']} for r in panel['rows']};failures=[]
    for r in raw['rebalances']:
        for aid,w in r['weights'].items():
            if F(w)<0:
                rec=mapping[r['tradeDate']].get(aid);state=None if rec is None else rec['borrowAvailability']
                if state!='available':failures.append({'kind':'trade','date':r['tradeDate'],'formationDate':r['formationDate'],'asset':aid,'state':state})
    for row in oracle['cash']:
        for aid,w in row['held'].items():
            if w<0:
                rec=mapping[row['startDate']].get(aid);state=None if rec is None else rec['borrowAvailability']
                if state!='available':failures.append({'kind':'holding','date':row['startDate'],'asset':aid,'state':state})
    return {'status':'unavailable' if failures else 'passed_supplied_boolean_checks','failures':failures,
            'interpretation':'raw model return is a numerical diagnostic; unavailable borrow is not an executable or authorized strategy result'}


def audit(c,raw,path,checks):
    ref=reference(c)
    compare(raw['configurationSha256'],sha(canonical(c)),path+'.configuration','nested-freeze-errors',checks)
    compare(raw['modelVersion'],'cross-sectional-reversion-1.0.0',path+'.version','lag-universe-errors',checks)
    compare(raw['rebalances'],ref['rebalances'],path+'.rebalances','rank-reference-errors',checks)
    compare(raw['dated'],ref['dated'],path+'.dated','ledger-errors',checks)
    compare(raw['strategy'],ref['strategy'],path+'.strategy','ledger-errors',checks)
    dates=[p['date'] for p in c['panel']];bydate={p['date']:{a['id']:a for a in p['assets']} for p in c['panel']}
    mature=[];censored=[]
    for reb,expected in zip(raw['rebalances'],ref['rebalances']):
        fi,ti=dates.index(reb['formationDate']),dates.index(reb['tradeDate'])
        compare(ti-fi,c['signalToTradeLagDates'],path+'.lag.'+reb['formationDate'],'lag-universe-errors',checks)
        compare(all(v==0 for v in expected['groupNetExposure'].values()),True,path+'.exact-group-neutral','neutrality-errors',checks)
        compare(sum(expected['weights'].values(),F(0))==0,True,path+'.exact-dollar-neutral','neutrality-errors',checks)
        compare(expected['factorExposure'].get('market',F(0))==0,True,path+'.known-market-neutral','neutrality-errors',checks)
        compare(all(F(w)>=0 or bydate[reb['formationDate']][a]['borrowable'] for a,w in reb['weights'].items()),True,path+'.formation-borrow','borrow-gate-errors',checks)
        complete=ti+c['holdingDates']<len(dates)
        (mature if complete else censored).append({'formationDate':reb['formationDate'],'tradeDate':reb['tradeDate'],'nativeRankIc':reb['rankIc'],'completeHorizon':complete})
    for row in ref['cash']:
        compare(row['after']==row['before']-row['transactionCash']+row['grossCash']-row['borrowCash'],True,path+'.cash.'+row['endDate'],'ledger-errors',checks)
    check_half(raw['halfLife'],half_reference(c),path+'.half-life',checks)
    return ref,{'complete':mature,'censored':censored}


def grid_reference(c,oracle,grid):
    expected=[]
    for cost in grid['costGridBps']:
        for fee in grid['borrowFeeGridBps']:
            equity,peak,dd=F(1),F(1),F(0)
            for d,cash in zip(oracle['dated'],oracle['cash']):
                equity*=(1-d['turnover']*F(cost,10000))*(1+d['grossReturn']-cash['shortGross']*F(fee,10000));peak=max(peak,equity);dd=max(dd,1-equity/peak)
            expected.append({'costBpsPerUnitTurnover':cost,'borrowFeeBpsPerDate':fee,'netReturn':equity-1,'maxDrawdown':dd,'turnover':oracle['strategy']['turnover']})
    with localcontext() as ctx:
        ctx.prec=80
        fee=D(c['borrowFeeBpsPerDate'])/10000
        def net(rate):
            value=D(1)
            for d,cash in zip(oracle['dated'],oracle['cash']):
                conv=lambda v:D(v.numerator)/D(v.denominator)
                factor=(1-conv(d['turnover'])*rate)*(1+conv(d['grossReturn'])-conv(cash['shortGross'])*fee)
                if factor<=0:return D(-1)
                value*=factor
            return value-1
        if net(D(0))<=0:root={'status':'no_positive_return_before_costs'}
        elif net(D(1))>0:root={'status':'above_declared_cap','capBps':10000}
        else:
            lo,hi=D(0),D(1)
            for _ in range(180):
                mid=(lo+hi)/2
                if net(mid)>0:lo=mid
                else:hi=mid
            root={'status':'computed','breakEvenBps':(lo+hi)*5000}
    return expected,root


def window_summary(c,raw,oracle,maturity,availability):
    complete=[r['nativeRankIc'] for r in maturity['complete'] if r['nativeRankIc'] is not None]
    cash=oracle['cash'];dates=[r for r in raw['dated'] if r['delisted']]
    return {'netReturn':raw['strategy']['netReturn'],'nativeMeanRankIC':raw['strategy']['meanRankIc'],
        'completeHorizonMeanRankIC':sum(complete)/len(complete) if complete else None,'completeHorizonICCount':len(complete),'censoredRebalances':len(maturity['censored']),
        'turnover':raw['strategy']['turnover'],'transactionRateSum':dec(sum((d['tradeCost'] for d in oracle['dated']),F(0))),
        'borrowRateSum':dec(sum((d['borrowFee'] for d in oracle['dated']),F(0))),
        'transactionCash':plain(sum((r['transactionCash'] for r in cash),F(0))),'borrowCash':plain(sum((r['borrowCash'] for r in cash),F(0))),
        'grossCash':plain(sum((r['grossCash'] for r in cash),F(0))),'borrowExecutionStatus':availability['status'],'borrowFailureCount':len(availability['failures']),
        'blockedShorts':sum(len(f.get('unborrowableShortsExcluded',[])) for r in raw['rebalances'] for f in r['flags']),
        'styleExposureStatus':'unavailable_missing_loadings' if any('style' in r['factorLoadingsMissing'] for r in raw['rebalances']) else 'computed_not_neutralized',
        'maxAbsPartialStyleExposure':max((abs(F(r['factorExposure'].get('style','0'))) for r in raw['rebalances']),default=F(0)),
        'postDelistingRows':dates,'maxAbsDatedNetExposure':dec(max((abs(d['netExposure']) for d in oracle['dated']),default=F(0)))}


def evaluate(data):
    original=canonical(data);checks=[];records=[];calls=0
    def run(c):
        nonlocal calls
        before=canonical(c);out=produce(c);calls+=1
        compare(canonical(c)==before,True,'input-immutability','nested-freeze-errors',checks)
        return out
    for panel in data['panels']:
        for window in data['windows']:
            path=panel['id']+'.'+window['id'];trials=[]
            for candidate in data['candidates']:
                c,refs=config(data,panel,candidate,window['innerStart'],window['outerStart']);out=run(c)
                oracle,maturity=audit(c,out,path+'.inner.'+str(candidate['lookbackDates']),checks)
                score=F(out['strategy']['netReturn']);reference_score=F(dec(oracle['strategy']['netReturn']))
                compare(score==reference_score,True,path+'.selection-score','nested-freeze-errors',checks)
                trials.append({'candidate':candidate,'score':out['strategy']['netReturn'],'input':c,'output':out,'provenance':refs,'maturity':maturity,'referenceScore':dec(oracle['strategy']['netReturn'])})
            best=max(range(len(trials)),key=lambda i:(F(trials[i]['score']),-i));candidate=trials[best]['candidate']
            changed=deepcopy(panel)
            for row in changed['rows'][window['outerStart']:]:
                for a in row['snapshot']['assets']:
                    if a['returnSincePrior'] is not None:a['returnSincePrior']='0.300000'
                    a['borrowAvailability']='unknown';a['factorLoadings']={'market':'9'}
                rehash(row)
            canary_scores=[]
            for trial in trials:
                c,refs=config(data,changed,trial['candidate'],window['innerStart'],window['outerStart']);canary=run(c)
                compare(c,trial['input'],path+'.future-inner-input','nested-freeze-errors',checks)
                compare(canary,trial['output'],path+'.future-inner-output','nested-freeze-errors',checks)
                canary_scores.append(F(canary['strategy']['netReturn']))
            compare(max(range(len(trials)),key=lambda i:(canary_scores[i],-i)),best,path+'.frozen-selection','nested-freeze-errors',checks)
            c,refs=config(data,panel,candidate,window['outerStart'],window['outerEnd']);out=run(c);oracle,maturity=audit(c,out,path+'.outer',checks)
            availability=borrow_audit(panel,out,oracle)
            compare(availability['status']=='unavailable',bool(availability['failures']),path+'.borrow-gate','borrow-gate-errors',checks)
            for reb in out['rebalances']:
                global_t=next(i for i,r in enumerate(panel['rows']) if r['snapshot']['date']==reb['formationDate'])
                prefix,prefix_refs=config(data,panel,candidate,global_t,global_t+3);prefix_out=run(prefix)
                first=prefix_out['rebalances'][0]
                for key in ('formationDate','tradeDate','weights','groupRelativeDeviations','ranks','groupNetExposure','factorExposure','factorLoadingsMissing','shortAvailability','flags'):
                    compare(first[key],reb[key],path+'.formation-prefix.'+reb['formationDate']+'.'+key,'nested-freeze-errors',checks)
            base,base_refs=config(data,panel,data['candidates'][0],window['outerStart'],window['outerEnd']);base_out=run(base);base_oracle,base_maturity=audit(base,base_out,path+'.fixed-baseline',checks)
            diagnostics={}
            for role,end in [('training',window['outerStart']),('postWindow',window['outerEnd'])]:
                native,source_refs=project(panel,0,end);diag={**deepcopy(data['policy']),**data['candidates'][0],'panel':native};diag_out=run(diag)
                independent=half_reference(diag);check_half(diag_out['halfLife'],independent,path+'.'+role,checks)
                diagnostics[role]={'input':diag,'sourceRefs':source_refs,'actual':diag_out['halfLife'],'independent':plain(independent),'cutoff':source_refs['cutoff']}
            grid={**deepcopy(c),'costGridBps':data['costGridBps'],'borrowFeeGridBps':data['borrowFeeGridBps']}
            from gefi_quant.cross_sectional_reversion import reversion_cost_sensitivity
            grid_before=canonical(grid);sensitivity=reversion_cost_sensitivity(grid);calls+=1
            compare(canonical(grid)==grid_before,True,path+'.grid-input','sensitivity-errors',checks)
            cells,root=grid_reference(c,oracle,data)
            compare(sensitivity['grid'],cells,path+'.grid','sensitivity-errors',checks)
            compare(sensitivity['breakEvenTradingCost'].get('status'),root['status'],path+'.root-status','sensitivity-errors',checks)
            if root['status']=='computed':compare(sensitivity['breakEvenTradingCost']['breakEvenBps'],root['breakEvenBps'],path+'.root','sensitivity-errors',checks,.0001)
            records.append({'panel':panel['id'],'window':window,'innerTrials':trials,'selectedIndex':best,'selected':candidate,
                'input':c,'provenance':refs,'output':out,'independent':plain(oracle),'maturity':maturity,'borrowAvailability':availability,
                'fixedBaseline':{'input':base,'provenance':base_refs,'output':base_out,'summary':plain(window_summary(base,base_out,base_oracle,base_maturity,borrow_audit(panel,base_out,base_oracle)))},
                'halfLifeDiagnostics':diagnostics,'sensitivity':sensitivity,'summary':plain(window_summary(c,out,oracle,maturity,availability))})
    short,_=project(data['panels'][0],0,4);small={**deepcopy(data['policy']),**data['candidates'][0],'panel':short};small_out=run(small)
    compare(small_out['halfLife']['status'],'flagged_insufficient_observations','short-half-life-control','half-life-errors',checks)
    compare(small_out['halfLife']['halfLifeDates'],None,'short-half-life-null','half-life-errors',checks)
    compare(any(r['borrowAvailability']['status']=='unavailable' for r in records),True,'borrow-unavailability-present','borrow-gate-errors',checks)
    compare(any(r['summary']['postDelistingRows'] for r in records),True,'delisting-settlement-present','lag-universe-errors',checks)
    compare(any(r['halfLifeDiagnostics']['training']['actual']['status']!='estimated_conditional_on_declared_threshold' for r in records),True,'unsupported-half-life-present','half-life-errors',checks)
    compare(canonical(data)==original,True,'source-immutability','nested-freeze-errors',checks)
    errors={g:sum(not c['matches'] for c in checks if c['criterion']==g) for g in GROUPS}
    return {'windows':records,'checks':checks,'errors':errors,'publicProducerCalls':calls,'shortHalfLifeControl':{'input':small,'output':small_out}}


def summary(result,data):
    rows=[]
    for panel in data['panels']:
        windows=[r for r in result['windows'] if r['panel']==panel['id']]
        halves=[d['actual'] for r in windows for d in r['halfLifeDiagnostics'].values()]
        estimated=[h['halfLifeDates'] for h in halves if h['status']=='estimated_conditional_on_declared_threshold']
        mixed=len({h['status'] for h in halves})>1;ratio=max(estimated)/min(estimated) if len(estimated)>1 else None
        rows.append({'panel':panel['id'],'halfLifeStatuses':[h['status'] for h in halves],'estimatedRatio':ratio,
                     'halfLifeInstability':mixed or ratio is not None and ratio>float(data['halfLifeInstabilityRatio']),
                     'windows':[{'id':r['window']['id'],'selected':r['selected'],**r['summary']} for r in windows]})
    return {'panels':rows,'cashBaseline':{'netReturn':'0','turnover':'0','cost':'0'},'interpretation':'Each episode starts flat and is marked through observed end; no cross-window compounding or executable-performance claim. Unavailable borrow windows retain raw numerical diagnostics separately.'}


def accepted_references():
    sys.path.insert(0,str(QUANT/'tests'))
    from record_model_evidence import assert_subset
    from gefi_quant.cross_sectional_reversion import reversion_cost_sensitivity
    rows=[]
    for name,fn in [('cross-sectional-reversion',produce),('reversion-cost-sensitivity',reversion_cost_sensitivity)]:
        cases=json.loads((QUANT/'tests'/f'{name}-fixtures.json').read_bytes())['cases'];archive=json.loads((QUANT/'tests'/f'{name}-observed.json').read_bytes())['cases']
        for case in cases:
            out=fn(case['input']);assert_subset(case['expected'],out,0);old=next(v for v in archive if v['id']==case['id']);assert_subset(old['observed'],out,0)
            rows.append({'profile':name,'id':case['id'],'input':case['input'],'expected':case['expected'],'actual':out,'status':'passed'})
    return rows


def load_registered():
    spec=json.loads(PROTOCOL.read_bytes())
    if sha(FIXTURE.read_bytes())!=spec['population']['sha256']:raise ValueError('registered fixture changed')
    for name,digest in spec['producer']['sourcePins'].items():
        if sha((QUANT/'gefi_quant'/name).read_bytes())!=digest:raise ValueError('accepted producer changed: '+name)
    for name,digest in spec['acceptedEvidence']['pins'].items():
        if sha((QUANT/name).read_bytes())!=digest:raise ValueError('original evidence changed: '+name)
    return spec,json.loads(FIXTURE.read_bytes())


def describe(path):
    """Reformat retained observations only; no new producer or holdout run."""
    report=json.loads(path.read_bytes());windows=[]
    number=lambda v:F(int(v['numerator']),int(v['denominator']))
    for row in report['windows']:
        s=row['summary'];diagnostics=row['halfLifeDiagnostics']
        windows.append({'panel':row['panel'],'window':row['window']['id'],'selected':row['selected'],
            'innerScores':[t['score'] for t in row['innerTrials']],
            'rawDiagnosticNetReturn':s['netReturn'],
            'borrowCheckedPaperReturn':s['netReturn'] if s['borrowExecutionStatus']=='passed_supplied_boolean_checks' else None,
            'borrowExecutionStatus':s['borrowExecutionStatus'],'borrowFailureCount':s['borrowFailureCount'],
            'nativeMeanRankIC':s['nativeMeanRankIC'],'completeHorizonMeanRankIC':s['completeHorizonMeanRankIC'],
            'completeHorizonICCount':s['completeHorizonICCount'],'censoredRebalances':s['censoredRebalances'],
            'turnover':s['turnover'],'transactionRateSum':s['transactionRateSum'],'borrowRateSum':s['borrowRateSum'],
            'transactionCash':dec(number(s['transactionCash'])),'borrowCash':dec(number(s['borrowCash'])),'grossCash':dec(number(s['grossCash'])),
            'blockedShorts':s['blockedShorts'],'maxAbsDatedNetExposure':s['maxAbsDatedNetExposure'],'styleExposureStatus':s['styleExposureStatus'],
            'trainingHalfLife':diagnostics['training']['actual'],'postWindowHalfLife':diagnostics['postWindow']['actual'],
            'fixedCandidateNetReturn':row['fixedBaseline']['summary']['netReturn'],
            'breakEvenTradingCost':row['sensitivity']['breakEvenTradingCost']})
    return {'scope':'post_observation_description_of_retained_attempt_no_new_scoring_or_tuning',
        'sourceAttemptSha256':sha(path.read_bytes()),'sourceRevision':report['sourceRevision'],
        'note':'Borrow-checked paper return is still a synthetic diagnostic, not authorized or real execution. Unavailable borrow remains null, with raw calculations separately retained.',
        'windows':windows,'halfLifeInstability':[{'panel':p['panel'],'statuses':p['halfLifeStatuses'],'unstable':p['halfLifeInstability'],'estimatedRatio':p['estimatedRatio']} for p in report['summary']['panels']]}


def main():
    target=Path(sys.argv[1])
    if target.exists():raise SystemExit('refusing retained attempt overwrite')
    if subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip():raise SystemExit('commit source before scoring')
    spec,data=load_registered();rel=str(PROTOCOL.relative_to(ROOT));registration=subprocess.check_output(['git','log','--reverse','--diff-filter=A','--format=%H','--',rel],cwd=ROOT,text=True).splitlines()[0]
    if subprocess.check_output(['git','show',registration+':'+rel],cwd=ROOT)!=PROTOCOL.read_bytes():raise SystemExit('preregistration changed')
    started=time.monotonic();result=evaluate(data);old=accepted_references();elapsed=time.monotonic()-started
    status='passed' if not any(result['errors'].values()) and elapsed<=spec['computeBounds']['wallSeconds'] and result['publicProducerCalls']<=spec['computeBounds']['maxPublicProducerCalls'] else 'failed'
    report={'experimentId':spec['experimentId'],'status':status,'scope':spec['scope'],'fullModelExperimentStatus':'not_run','admission':'not_admitted',
        'protocolSha256':sha(PROTOCOL.read_bytes()),'fixtureSha256':sha(FIXTURE.read_bytes()),'registrationCommit':registration,
        'sourceRevision':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),'environment':{'python':sys.version,'platform':platform.platform()},
        'command':' '.join(sys.argv),'wallSeconds':elapsed,**result,'summary':summary(result,data),'acceptedReferenceReplays':old,
        'metrics':[{'id':g,'value':v,'unit':'violations','denominator':sum(c['criterion']==g for c in result['checks']),'interval':None} for g,v in result['errors'].items()],
        'criterionOutcomes':{g:'passed' if not v else 'failed' for g,v in result['errors'].items()},'limitations':spec['unmeasured'],
        'sources':{str(p.relative_to(ROOT)):sha(p.read_bytes()) for p in [Path(__file__),PROTOCOL,FIXTURE]+[QUANT/'gefi_quant'/n for n in spec['producer']['sourcePins']]}}
    target.parent.mkdir(parents=True,exist_ok=True)
    with target.open('x') as f:f.write(canonical(report).decode()+'\n')
    print(json.dumps({'status':status,'checks':len(result['checks']),'errors':result['errors'],'publicProducerCalls':result['publicProducerCalls'],'windows':len(result['windows']),'artifact':str(target)},sort_keys=True))
    if status!='passed':raise SystemExit(1)


if __name__=='__main__':
    if sys.argv[1:2]==['--describe']:print(json.dumps(describe(Path(sys.argv[2])),indent=2))
    else:main()
