"""Record hand-derived references; inputs/expected values never come from producer output."""
from copy import deepcopy
from datetime import datetime,timezone
from hashlib import sha256
import json
import math
from pathlib import Path
import platform
import subprocess
import sys

QUANT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(QUANT))
from gefi_quant.hft_exact_clock import hft_exact_clock,VERSION
from gefi_quant.cash import NumericalError
from test_m66_hft_exact_clock import N,high_clock,supplied
from test_m66_hft_signal import cases,base

DEST=QUANT/'tests/reference_studies/hft-exact-clock-2026-12-07'

def ratio(n,d=1):return {'numerator':str(n),'denominator':str(d)}
def get(v,path):
    for key in path.split('.'):v=v[int(key)] if isinstance(v,list) else v[key]
    return v

def records():
    rows=[]
    def add(id,c,formula,checks):rows.append({'id':id,'input':c,'referenceFormula':formula,'checks':[{'path':p,'expected':e} for p,e in checks]})
    add('high-clock-boundary',high_clock(),'At N only snapshot99x10/101x10: mid100, imbalance0. At N+1 bid100x30 -> mid100.5, imbalance1/2,micro100.75. Label0.5, zero forecast, squared loss1/4. Final horizonN+2 exceeds coverageN+1 and is excluded.',[
        ('signalByDelay.0.samples.0.sampleTimeNs',str(N)),('signalByDelay.0.samples.1.sampleTimeNs',str(N+1)),
        ('signalByDelay.0.samples.0.mid.exact',ratio(100)),('signalByDelay.0.samples.0.imbalance.exact',ratio(0)),
        ('signalByDelay.0.samples.0.label.midChange.exact',ratio(1,2)),('signalByDelay.0.samples.1.microprice.exact',ratio(403,4)),
        ('signalByDelay.0.samples.1.label',None),('signalByDelay.0.labelledCount',1),('signalByDelay.0.meanSquaredError.exact',ratio(1,4))])
    c=high_clock();c['dataCoverageEndNs']=str(N+2)
    add('declared-coverage-extends-flat-label',c,'Inside declared coverage the unchanged last book permits a zero label. Loss(1/4+0)/2=1/8; declaration is not verified feed completeness.',[
        ('signalByDelay.0.labelledCount',2),('signalByDelay.0.samples.1.label.midChange.exact',ratio(0)),('signalByDelay.0.meanSquaredError.exact',ratio(1,8))])
    c=high_clock();c['sampleTimesNs']=[str(N+1)]
    add('no-covered-labels',c,'Only final sample remains; its horizon is outside coverage. No observations => count0, lossesnull, not0.',[
        ('signalByDelay.0.labelledCount',0),('signalByDelay.0.meanSquaredError',None),('signalByDelay.0.zeroForecastMeanSquaredError',None)])
    c=high_clock();c['observationDelaysNs']=['1']
    add('one-nanosecond-delay',c,'At N+1 delayed cutoffN excludes future bid100; snapshot mid100 and imbalance0.',[
        ('signalByDelay.0.samples.1.observationCutoffNs',str(N)),('signalByDelay.0.samples.1.mid.exact',ratio(100)),('signalByDelay.0.samples.1.imbalance.exact',ratio(0))])
    # Reuse original hand-derived references, adjusting only encoded clocks/gap count.
    for case in cases():
        checks=[(r['path'],str(r['expected']) if r['path']=='replayDiagnostics.missingMessages' else r['expected']) for r in case['checks']]
        add('legacy-'+case['id'],supplied(case['input']),case['reference'],checks)
    c=base();c['hawkes']={'mu':'0.5','alpha':'0','beta':'1','windowStartNs':0,'windowEndNs':2000,'timeUnitNs':1000}
    add('hawkes-poisson-null',supplied(c),'One event in2 time units: Poisson MLE1/2, alpha0 gives log(.5)-1; intensity.5 at sample. No estimated model.',[
        ('hawkes.eventCount',1),('hawkes.intensityAtSamples.0.intensity',0.5),('hawkes.logLikelihood',math.log(.5)-1)])
    return rows


def main():
    DEST.mkdir(exist_ok=True)
    rows=records();observed=[];count=0
    for case in rows:
        out=hft_exact_clock(case['input']);checks=[]
        for check in case['checks']:
            value=get(out,check['path']);expected=check['expected'];diff=abs(value-expected) if isinstance(expected,float) else None
            passed=diff<=1e-14 if diff is not None else value==expected
            checks.append({**check,'observed':value,'absoluteDifference':diff,'tolerance':1e-14 if diff is not None else 0,'passed':passed})
            if not passed:raise AssertionError(check['path'])
            count+=1
        observed.append({'id':case['id'],'output':out,'checks':checks})
    def write(name,value):(DEST/name).write_text(json.dumps(value,indent=2,sort_keys=True,allow_nan=False)+'\n')
    write('inputs-and-independent-expectations.json',{'scope':'authored synthetic hand-derived conformance; no historical feed or statistical experiment','cases':rows})
    write('observed.json',{'producerVersion':VERSION,'status':'passed','caseCount':len(rows),'checkCount':count,'observations':observed})
    files=[p for p in DEST.iterdir() if p.is_file() and p.name not in ('manifest.json',)]
    declaration=json.loads((QUANT/'declarations'/f'{VERSION}.json').read_bytes())
    write('manifest.json',{'recordedAtUtc':datetime.now(timezone.utc).isoformat(),'python':sys.version,'platform':platform.platform(),
        'baseSha':subprocess.check_output(['git','rev-parse','HEAD'],cwd=QUANT,text=True).strip(),
        'scope':'independent numerical conformance only; full GF-M66 experiment not_run',
        'cases':len(rows),'checks':count,'exactTolerance':0,'floatingTolerance':1e-14,
        'command':'PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests /private/tmp/s03-phaseb-python/bin/python platform/services/quant-engine/tests/record_hft_exact_clock_reference.py',
        'producerPins':[declaration['producer'],*declaration['producer']['dependencies']],
        'fileSha256':{p.name:sha256(p.read_bytes()).hexdigest() for p in sorted(files)}})
    print(json.dumps({'status':'passed','cases':len(rows),'checks':count}))

if __name__=='__main__':main()
