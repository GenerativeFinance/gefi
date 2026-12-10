"""Record independently specified contract references and unchanged owner admissions."""
from copy import deepcopy
from datetime import datetime,timezone
from fractions import Fraction
from hashlib import sha256
import importlib
import json
import math
from pathlib import Path
import platform
import subprocess
import sys

QUANT=Path(__file__).resolve().parents[1];PLATFORM=QUANT.parents[1]
for path in (QUANT,QUANT/'tests',PLATFORM/'evaluation'):sys.path.insert(0,str(path))
from build_phase_b_remaining_declarations import MODELS,configs
from s06_model_references import run_s06_model_reference
from s07_model_references import run_s07_model_reference
from fixed_income_declaration_reference import compare as decimal_compare
DEST=QUANT/'tests/reference_studies/phase-b-declarations-2026-12-07'

def f(n,d=1):return {'numerator':str(n),'denominator':str(d)}
def get(v,path):
    for key in path.split('.'):v=v[int(key)] if isinstance(v,list) else v[key]
    return v


def main():
    DEST.mkdir(exist_ok=True);configurations=configs();records=[];checks=0
    for experiment,issue,slug,module,builder,study in MODELS:
        c=deepcopy(configurations[experiment]);m=importlib.import_module('gefi_quant.'+module);run=getattr(m,module)
        if experiment=='GF-M59':
            c['market']['marketPrice']=None
            expected=[('value',sum(5*math.exp(-.05*t) for t in range(1,6))+100*math.exp(-.25)),('equityComponent',0),('checks.treeDelta',0),('hedgeRatioShares',None),('pricingResidual',None)]
            formula='Zero conversion, no call/put: remaining coupons5*sum(exp(-.05*t),t1..5)+100exp(-.05*5); equity/delta0, normalised hedge null and null observed market price gives null residual.'
        elif experiment=='GF-M60':
            b={'id':'long','couponRate':'0.06','frequency':2,'maturity':'2031-05-15','dayCount':'30/360'}
            c['long']=b;c['short']=b|{'id':'short'};c['settlement']='2026-05-15';c['hedgeLotFace']='1000'
            c['entry'].update(longFace='1000000',longYield='0.06',shortYield='0.06',repoRate='0.04',reverseRepoRate='0.03',longHaircut='0.1',shortHaircut='0.2')
            c['costs']={'entryBpsOfPrice':'0','exitBpsOfPrice':'0'}
            def mark(date,repo,reverse):return {'date':date,'longYield':'0.06','shortYield':'0.06','repoRate':repo,'reverseRepoRate':reverse,'longHaircut':'0.5','shortHaircut':'0.4'}
            c['paths']=[{'id':'funding','marks':[mark('2026-06-14','0.1','0.02'),mark('2026-07-14','0.9','0.9')]}]
            expected=[('legs.long.dirtyPrice',100.0),('legs.short.face',1000000.0),('initialMarginDemand',300000.0),
                ('paths.0.marks.0.financingToDate',-500.0),('paths.0.decomposition.repoFinancing',float(-Fraction(19000,3))),('paths.0.netOutcome',float(-Fraction(19000,3)))]
            formula='Identical6% coupon/yield bullets at coupon date: dirty100, equal DV01 -> equal1m faces. Initial margin1m*(.1+.2)=300k. First30days: -900k*.04/12+1m*.03/12=-500. Next30days rates.1/.02 on SAME initial principals: -900k*.1/12+1m*.02/12=-17500/3. Total-19000/3; identical mark changes cancel, no coupon or cost. Mark haircuts change margin, not funded principal.'
        elif experiment=='GF-M61':
            expected=[('spread.considerationPerShare.exact',f(50)),('spread.spreadPerShare.exact',f(2)),('spread.spreadPercent.exact',f(1,24)),
                ('spread.annualisedSpreadToExpectedClose.exact',f(73,576)),('scenarios.0.breakevenCompletionLevel.exact',f(173,198))]
            formula='20+.5*60=50; 50-48=2; 2/48=1/24;120day simple annualisation365/120 ->73/576. Solve .99*(p*50+(1-p)*38)=48 ->173/198, conditional not calibrated.'
        else:
            expected=[('variants.0.finalCash.exact',f(2023,20)),('variants.0.finalInventory',-1),('variants.0.pnl.total.exact',f(13,20)),
                ('variants.0.pnl.spreadCapture.exact',f(23,20)),('variants.0.pnl.inventory.exact',f(-1,2)),('variants.0.pnl.adverseSelectionCost.exact',f(1,2)),
                ('variants.0.cashConservationResidual.exact',f(0)),('variants.0.inventoryConservationResidual',0)]
            formula='AS initial r100, spread1+20log(16/15) => outward ticks98.85/101.15. Buy aggressor fills ask101.15: cash101.15, inventory-1. Final mid100.5 =>PnL.65=spread1.15+inventory(-.5); markout cost.5 is separate, not subtracted again.'
        output=run(c);rows=[]
        for path,value in expected:
            observed=get(output,path);diff=abs(observed-value) if isinstance(value,float) else None
            tolerance=1e-8 if diff is not None else 0;passed=diff<=tolerance if diff is not None else observed==value
            if not passed:raise AssertionError((path,value,observed))
            rows.append({'path':path,'expected':value,'observed':observed,'absoluteDifference':diff,'tolerance':tolerance,'passed':passed});checks+=1
        owner=run_s07_model_reference(study+'-2026-12-04') if experiment in ('GF-M59','GF-M60') else run_s06_model_reference(study)
        if owner['status']!='passed' or owner['experiment_status']!='not_run':raise AssertionError(owner['status'])
        records.append({'experiment':experiment,'issue':issue,'producerVersion':m.VERSION,'input':c,'referenceFormula':formula,'output':output,'checks':rows})
        (DEST/(study+'-owner-replay.json')).write_text(json.dumps(owner,indent=2,sort_keys=True,allow_nan=False)+'\n')
    data={'scope':'authored public synthetic numerical contract conformance; four full model experiments not_run','status':'passed','caseCount':len(records),'checkCount':checks,'cases':records}
    (DEST/'worked-reference-observations.json').write_text(json.dumps(data,indent=2,sort_keys=True,allow_nan=False)+'\n')
    from gefi_quant.fixed_income_arb import fixed_income_arb
    original=json.loads((QUANT/'declarations/fixed-income-arb-1.0.0-example.json').read_bytes())
    rows=decimal_compare(original['input'],fixed_income_arb(original['input']))
    (DEST/'fixed-income-decimal-reference.json').write_text(json.dumps({'scope':'independent60-digit input-derived reference, every binary64 financial output; no archived float answer as oracle','precisionDigits':60,'comparisonCount':len(rows),'comparisons':rows},indent=2,sort_keys=True)+'\n')
    pins={'evaluation/fixed_income_declaration_reference.py':sha256((PLATFORM/'evaluation/fixed_income_declaration_reference.py').read_bytes()).hexdigest()}
    for experiment,issue,slug,module,builder,study in MODELS:
        m=importlib.import_module('gefi_quant.'+module);d=json.loads((QUANT/'declarations'/f'{m.VERSION}.json').read_bytes())
        for pin in [d['producer'],*d['producer']['dependencies'],*d['evidence'].values()]:pins[pin['path']]=pin['sha256']
    manifest={'recordedAtUtc':datetime.now(timezone.utc).isoformat(),'baseSha':subprocess.check_output(['git','rev-parse','HEAD'],cwd=QUANT,text=True).strip(),
        'python':sys.version,'platform':platform.platform(),'workedCases':len(records),'workedChecks':checks,'ownerCases':22,'ownerChecks':66,
        'sourceAndHistoricalPins':pins,'fileSha256':{p.name:sha256(p.read_bytes()).hexdigest() for p in sorted(DEST.iterdir()) if p.is_file() and p.name!='manifest.json'},
        'command':'/private/tmp/s03-phaseb-python/bin/python platform/services/quant-engine/tests/record_phase_b_remaining_declarations.py',
        'scope':'source-preserved research contracts, numerical conformance; no API activation or new registered empirical experiment'}
    (DEST/'manifest.json').write_text(json.dumps(manifest,indent=2,sort_keys=True,allow_nan=False)+'\n')
    print(json.dumps({k:data[k] for k in ('status','caseCount','checkCount')}))

if __name__=='__main__':main()
