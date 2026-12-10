"""Bounded synthetic scenario selection; unchanged startup/model-to-runway mapping."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import sys
PLATFORM=Path(__file__).resolve().parents[1]
QUANT=PLATFORM/'services/quant-engine'
sys.path.insert(0,str(QUANT))
from gefi_quant.startup import startup_model
SPEC=PLATFORM/'evaluation/fixtures/startup-funding-comparison-v1.json'


def encode(value):
    return json.dumps(value,indent=2,ensure_ascii=False)+'\n'


def blob(value):
    raw=encode(value)
    return {'json':raw,'sha256':sha256(raw.encode()).hexdigest()}


def source_config(spec):
    return {'currency':spec['currency'],'minorDigits':spec['minorDigits'],'startDate':spec['startDate'],
            'openingCashMinor':spec['openingCashMinor'],'thresholdMinor':spec['thresholdMinor'],
            'openingInvoices':[],'openingCustomers':0,'monthlyPriceMinor':'100','churnPpm':0,'grossMarginPpm':1000000,
            'collectionDelayDays':0,'periods':[{'leads':0,'conversionPpm':0,'operatingExpenseMinor':'300'} for _ in range(3)],
            'hires':[],'funding':[],'scenarioId':'base','sourceObservedOn':spec['sourceObservedOn'],
            'maxAgeDays':0,'stalePolicy':'block','contractPolicy':'monthly_postpaid_no_deferred_revenue',
            'financingPolicy':'equity_only_no_debt'}


def select_funding(spec,policy):
    result=[]
    for fund in spec['fundraising']:
        if fund['currency']!=spec['currency'] or fund['date']<spec['startDate']:
            raise ValueError('funding source context mismatch')
        if fund['date']>=spec['endExclusive']:
            reason='outside_modeled_horizon'
        elif fund['status']=='uncommitted' and not policy['includeUncommitted']:
            reason='uncommitted_excluded'
        else:
            reason='conditional_uncommitted_close' if fund['status']=='uncommitted' else 'committed_fixture_assumption'
        result.append({**fund,'included':reason in ('conditional_uncommitted_close','committed_fixture_assumption'),'treatment':reason})
    return result


def execute(spec,policy,scenario):
    source=source_config(spec)
    source['scenarioId']=scenario['id']
    for p in source['periods']:p['operatingExpenseMinor']=scenario['monthlyExpenseMinor']
    treatment=select_funding(spec,policy)
    source['funding']=[{k:f[k] for k in ('id','date','amountMinor')} for f in treatment if f['included']]
    untouched=deepcopy(source)
    output=startup_model(source)
    if source!=untouched:raise ValueError('producer changed input')
    return source,output,treatment


def build():
    raw=SPEC.read_bytes();spec=json.loads(raw)
    pairs=[]
    for policy in spec['assumptions']:
        cases=[]
        for scenario in spec['scenarios']:
            supplied,observed,treatment=execute(spec,policy,scenario)
            cases.append({'id':scenario['id'],'input':blob(supplied),'output':blob(observed)})
        pairs.append({'id':policy['id'],'revision':policy['revision'],'fundingTreatment':treatment,'cases':cases})
    paths=['services/quant-engine/gefi_quant/startup.py','services/quant-engine/gefi_quant/runway.py','services/quant-engine/gefi_quant/cash.py','evaluation/startup_funding_comparison.py']
    original=QUANT/'tests/reference_studies/startup-2026-12-04-observed.json'
    return {'schema':'gefi.public.startup-funding-comparison.v1','scope':spec['scope'],'spec':{'json':raw.decode(),'sha256':sha256(raw).hexdigest()},
            'modelSourceRevision':'6625746095e8f4ce96f0085d9c2d002ed41f4d4f','originalStudySha256':sha256(original.read_bytes()).hexdigest(),
            'startupDeclarationSha256':sha256((QUANT/'declarations/startup-1.0.0.json').read_bytes()).hexdigest(),
            'python':sys.version,'sourceSha256':{p:sha256((PLATFORM/p).read_bytes()).hexdigest() for p in paths},'pairs':pairs}


if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--output',type=Path,required=True);args=p.parse_args()
    args.output.write_text(encode(build()));print(sha256(args.output.read_bytes()).hexdigest())
