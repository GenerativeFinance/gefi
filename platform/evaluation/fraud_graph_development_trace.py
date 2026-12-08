"""Synthetic paired development interventions, not a new held-out fraud comparison."""
from __future__ import annotations

import argparse
from collections import defaultdict, deque
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
QUANT=HERE.parent/'services/quant-engine'
if str(QUANT) not in sys.path:sys.path.insert(0,str(QUANT))
from gefi_quant import fraud_graph as graph, fraud_graph_eval as curves, fraud_graph_latency as separation  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
import gfm10_fraud_graph_experiment as retained  # noqa: E402

PLAN=HERE/'protocols/gfm10-development-trace-v1.json'
FIXTURE=HERE/'fixtures/gfm10-development-trace-v1.json'
FEATURES={'sharedDevice':'sharedDeviceLinks','sharedAccount':'sharedAccountLinks','fanOut':'fanOut','fanIn':'fanIn','componentSize':'componentSize'}
RETAINED_HASHES={'development-attempt-1.json':'9dd433c71166871dce5908e9c69f804c7e1faaa05ff362ef0c1bb0b179fbc0c6',
                 'final-attempt-1.json':'cc3471f885f248e164d58cc7a685ff4620d713f9e08e6148322a45a8e7125075'}


def canonical(v):return json.dumps(v,sort_keys=True,separators=(',',':'),allow_nan=False).encode()
def digest(v):return sha256(canonical(v)).hexdigest()
def ratio(n,d=1):
    if not d:return None
    f=Fraction(n,d);return {'numerator':str(f.numerator),'denominator':str(f.denominator)}
def fixture():return json.loads(FIXTURE.read_text())
def plain_edges(c):return [{k:v for k,v in e.items() if k!='confidence'} for e in c['edges']]


def retained_readback():
    protocol=json.loads(retained.PROTOCOL.read_text());rows=[]
    for name,expected in RETAINED_HASHES.items():
        raw=(retained.RESULTS/name).read_bytes();r=json.loads(raw)
        pins={k:sha256((QUANT/'gefi_quant'/(k.split('.')[-1]+'.py')).read_bytes()).hexdigest() for k in r['producerSha256']}
        valid=sha256(raw).hexdigest()==expected and r['contract']==retained.to_contract(protocol,r) and r['protocolSha256']==digest(protocol)
        valid=valid and r['seed']==(123 if name.startswith('final') else 12301) and r['contract']['states']['computation']=='failed' and pins==r['producerSha256']
        rows.append({'path':'results/gfm10-fraud-graph/'+name,'fileSha256':sha256(raw).hexdigest(),'unchangedFailedOutcome':valid,
                     'seed':r['seed'],'selectedProfile':r['selection']['chosen'],'averagePrecision':r['averagePrecision'],
                     'primaryMetric':r['metrics']['ap-difference'],'states':r['contract']['states'],
                     'scope':'retained historical synthetic study; no final generation, selection, bootstrap or scoring'})
    return rows


def independent_features(c,payer,cutoff):
    before=[e for e in c['edges'] if e['at']<cutoff];adj=defaultdict(set);devices=defaultdict(set);users=defaultdict(set);links=defaultdict(set)
    outgoing=defaultdict(set);incoming=defaultdict(set);counts=defaultdict(int);amounts=defaultdict(int)
    for e in before:
        a,b=e['from'],e['to'];adj[a].add(b);adj[b].add(a)
        if e['kind']=='uses_device':devices[a].add(b);users[b].add(a)
        elif e['kind']=='account_link':links[a].add(b);links[b].add(a)
        else:outgoing[a].add(b);incoming[b].add(a);counts[a]+=1;amounts[a]+=int(e['amountMinor'])
    seen=payer in adj
    visited={payer};todo=[payer]
    while todo:
        a=todo.pop()
        for b in adj.get(a,set())-visited:visited.add(b);todo.append(b)
    shared=set().union(*(users[d] for d in devices[payer])) if devices[payer] else set()
    shared.discard(payer)
    f={'entity':payer,'entityType':'account','seen':seen,'degree':len(adj[payer]),'sharedDeviceLinks':len(shared),
       'sharedAccountLinks':len(links[payer]),'fanOut':len(outgoing[payer]),'fanIn':len(incoming[payer]),'componentSize':len(visited),
       'paymentsOut':counts[payer],'outflowMinor':str(amounts[payer])}
    contributions=[]
    for rule,field in FEATURES.items():
        met=f[field]>=c['ruleBaseline']['thresholds'][rule];weight=c['ruleBaseline']['weights'][rule]
        if rule=='sharedDevice':support=[e for e in before if e['kind']=='uses_device' and e['to'] in devices[payer]]
        elif rule=='sharedAccount':support=[e for e in before if e['kind']=='account_link' and payer in (e['from'],e['to'])]
        elif rule=='fanOut':support=[e for e in before if e['kind']=='payment' and e['from']==payer]
        elif rule=='fanIn':support=[e for e in before if e['kind']=='payment' and e['to']==payer]
        else:support=None
        contributions.append({'rule':'rule:'+rule,'feature':field,'value':f[field],'threshold':c['ruleBaseline']['thresholds'][rule],
                              'weight':weight,'met':met,'points':weight if met else 0,
                              'supportingEdgeIds':None if support is None else [e['id'] for e in sorted(support,key=lambda e:(e['at'],e['id']))]})
    return f,contributions


def budget_curve(ranking,budgets):
    fraud=[r for r in ranking if r['label']=='fraud'];fraud_amount=sum(int(r['amountMinor']) for r in fraud);rows=[]
    for budget in budgets:
        top=ranking[:budget];tp=sum(r['label']=='fraud' for r in top);fp=sum(r['label']=='legit' for r in top)
        rows.append({'budget':budget,'effectiveAlerts':len(top),'truePositives':tp,'falsePositiveReviewVolume':fp,
                     'alertedUnlabelled':sum(r['label'] is None for r in top),'precision':ratio(tp,tp+fp),
                     'recall':ratio(tp,len(fraud)),'fraudValueCapture':ratio(sum(int(r['amountMinor']) for r in top if r['label']=='fraud'),fraud_amount)})
    return rows


def edge_changes(base,c):
    old={e['id']:e for e in base['edges']};new={e['id']:e for e in c['edges']}
    return [{'edgeId':i,'before':old.get(i),'after':new.get(i)} for i in sorted(old.keys()|new.keys()) if old.get(i)!=new.get(i)]


def trace_case(case):
    c=case['input'];observed=curves.evaluate_alert_curves(c);issues=[]
    def eq(a,b,field):
        if a!=b:issues.append({'field':field,'expected':b,'actual':a})
    eq({r['transactionId']:r['ruleScore'] for r in observed['ranking']},case['expected']['scores'],'hand.scores')
    eq([r['transactionId'] for r in observed['ranking']],case['expected']['graphOrder'],'hand.graphOrder')
    eq({r['transactionId']:r['label'] for r in observed['ranking']},case['expected']['labels'],'hand.labels')
    cutoff=case['probe']['admissionCutoff'];raw=plain_edges(c)
    feature_cfg={k:c[k] for k in ('tenantId','currency','minorDigits','labels','ruleBaseline','requestedAssurance')}
    feature_cfg.update(edges=raw,decisionCutoff=cutoff)
    entity_result=graph.build_graph_features(feature_cfg);entities={r['entity']:r for r in entity_result['entities']}
    by_id={e['id']:e for e in c['edges']};evidence={r['transactionId']:r for r in observed['evidence']}
    label_by_id={r['transactionId']:r for r in c['labels']};targets=[]
    profile=json.loads(retained.PROTOCOL.read_text())['ruleGrid'][0]
    eq(c['ruleBaseline'],{k:profile[k] for k in ('weights','thresholds')},'profile.original')
    eq((c['minLinkConfidence'],c['replayPolicy'],c['deviceAccountCap']),('0','reject',None),'profile.admission')
    for row in observed['ranking']:
        event=by_id[row['transactionId']];f,terms=independent_features(c,event['from'],event['at']);score=sum(t['points'] for t in terms)
        eq(row['ruleScore'],score,'feature.score')
        entity=entities.get(event['from'])
        if entity:
            eq({k:entity[k] for k in f},f,'feature.values')
            eq(entity['ruleScore'],score,'feature.entityScore')
        else:eq(f['seen'],False,'feature.unseenOrigin')
        eq(row['payerHistory'],'established' if f['seen'] else 'new','feature.payerHistory')
        ev=evidence[row['transactionId']];fired=[t for t in terms if t['met']]
        eq(ev['reasonCodes'],[t['rule'] for t in fired],'feature.reasonCodes')
        actual_reason={r['reasonCode']:r['supportingEdgeIds'] for r in ev['reasons']}
        eq(actual_reason,{t['rule']:t['supportingEdgeIds'] for t in fired},'evidence.reasonSources')
        for eid in ev['evidenceSubgraph']['edgeIds']:
            eq(by_id[eid]['at']<event['at'],True,'future.subgraph')
        for reason in ev['reasons']:
            for eid in reason['supportingEdgeIds'] or []:eq(by_id[eid]['at']<event['at'],True,'future.reason')
        lab=label_by_id.get(row['transactionId']);visible=lab['label'] if lab and lab['labelledAt']<c['evaluationEnd'] else None
        eq(row['label'],visible,'label.availability')
        targets.append({'transactionId':row['transactionId'],'payer':event['from'],'at':event['at'],'amountMinor':row['amountMinor'],
                        'score':row['ruleScore'],'payerHistory':row['payerHistory'],'labelAvailable':row['label'] is not None,
                        'featureOrigin':'admitted_history' if entity else 'unseen_default_not_observed','features':f,
                        'pointContributions':terms,'evidence':ev})
    graph_curve=budget_curve(observed['ranking'],c['alertBudgets'])
    for expected,actual in zip(graph_curve,observed['precisionRecallCurve']):eq({k:actual[k] for k in expected},expected,'workload.curve')
    amount_rank=sorted(observed['ranking'],key=lambda r:(-int(r['amountMinor']),by_id[r['transactionId']]['at'],r['transactionId']))
    eq([r['transactionId'] for r in amount_rank],case['expected']['amountOrder'],'hand.amountOrder')
    probe_cfg={'tenantId':c['tenantId'],'edges':raw,**case['probe'],'requestedAssurance':'none'}
    probe=separation.check_disconnected_holdout(probe_cfg)
    eq([x['holdoutEntity'] for x in probe['violations']],case['expected']['identityViolations'],'identity.violations')
    eq([x['holdoutEntity'] for x in probe['connectedOnlyViaWithheldEdges']],case['expected']['connectedOnlyViaFuture'],'identity.futureOnly')
    end_probe=separation.check_disconnected_holdout({**probe_cfg,'admissionCutoff':c['evaluationEnd']})
    return {'caseId':case['id'],'inputConfigurationSha256':observed['configurationSha256'],'observed':observed,'issues':issues,
            'targets':targets,'amountOrder':[r['transactionId'] for r in amount_rank],'amountBudgetCurve':budget_curve(amount_rank,c['alertBudgets']),
            'identitySeparationProbe':probe,'laterIdentityProbe':end_probe,
            'probeScope':'explicit structural development fixture; not a newly scored holdout'}


def run():
    data=fixture();plan=json.loads(PLAN.read_text());rows=[]
    for case in data['cases']:
        try:r=trace_case(case)
        except NumericalError as error:
            got={'code':error.code,'field':error.field}
            r={'caseId':case['id'],'error':got,'issues':[] if case.get('expectedError')==got else [{'field':'unexpectedRefusal','actual':got}]}
        if 'expectedError' in case and 'error' not in r:r['issues'].append({'field':'expectedRefusalMissing'})
        rows.append(r)
    base=next(r for r in rows if r['caseId']=='base');base_case=data['cases'][0]['input'];base_targets={t['transactionId']:t for t in base['targets']}
    cases={c['id']:c for c in data['cases']}
    for r in rows:
        if 'error' in r:continue
        r['mechanicalIntervention']={'changedEdges':edge_changes(base_case,cases[r['caseId']]['input']),
                                     'changedLabels':[l for l in cases[r['caseId']]['input']['labels'] if l not in base_case['labels']],
                                     'targets':[{'transactionId':t['transactionId'],'scoreDelta':t['score']-base_targets[t['transactionId']]['score'],
                                                 'amountBefore':base_targets[t['transactionId']]['amountMinor'],'amountAfter':t['amountMinor'],
                                                 'featureChanges':{k:{'before':base_targets[t['transactionId']]['features'][k],'after':v}
                                                                   for k,v in t['features'].items() if base_targets[t['transactionId']]['features'][k]!=v},
                                                 'pointChanges':[{'rule':a['rule'],'before':b['points'],'after':a['points']} for a,b in zip(t['pointContributions'],base_targets[t['transactionId']]['pointContributions']) if a['points']!=b['points']]}
                                                for t in r['targets']],
                                     'meaning':'mechanical rule/input attribution only, not a causal explanation of fraud'}
    original=retained_readback()
    values={'expected-panel-mismatch-count':sum(bool(r['issues']) for r in rows),
            'feature-score-mismatch-count':sum(any(i['field'].startswith(('feature.','profile.')) for i in r['issues']) for r in rows),
            'future-evidence-leak-count':sum(sum(i['field'].startswith('future.') for i in r['issues']) for r in rows),
            'workload-mismatch-count':sum(any(i['field'].startswith('workload.') for i in r['issues']) for r in rows),
            'archive-change-count':sum(not r['unchangedFailedOutcome'] for r in original)}
    metrics=[{'id':c['metricId'],'value':values[c['metricId']],'unit':'count','denominator':None,'interval':None} for c in plan['criteria']]
    contract={'criteria':plan['criteria'],'metrics':metrics,'criterionOutcomes':{c['id']:retained.criterion_outcome(c,next(m for m in metrics if m['id']==c['metricId'])) for c in plan['criteria']},
              'states':{'computation':retained.contract_status(plan['criteria'],metrics),'proof':'not_run','privacy':'not_run','review':'unreviewed'},'limitations':plan['limitations']}
    return {'profile':plan['id'],'dataKind':'synthetic_development','stage':'paired_development_diagnostic_only',
            'protocolSha256':sha256(PLAN.read_bytes()).hexdigest(),'fixtureSha256':sha256(FIXTURE.read_bytes()).hexdigest(),
            'contract':contract,'counts':{'panels':len(rows),'computed':sum('error' not in r for r in rows),'typedRefusals':sum('error' in r for r in rows),
                                        'targets':sum(len(r.get('targets',[])) for r in rows),'exactPanels':sum(not r['issues'] for r in rows)},
            'originalFailedStudies':original,'rows':rows,'candidateDecision':{'featurePromoted':False,'newHoldoutOpened':False,
            'reason':'Paired mechanical diagnostics only. Any availability/recency/amount-aware candidate requires a separate registered method and fresh independent disconnected holdout before scoring.'}}


def verify_result(report):
    if report!=run():raise ValueError('development graph trace/source mismatch')


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--out',type=Path,required=True);args=parser.parse_args();result=run()
    with args.out.open('x') as f:json.dump(result,f,indent=2,allow_nan=False);f.write('\n')
    print(json.dumps({'counts':result['counts'],'states':result['contract']['states'],'issues':{r['caseId']:r['issues'] for r in result['rows'] if r['issues']}}))
    raise SystemExit(0 if result['contract']['states']['computation']=='passed' else 1)


if __name__=='__main__':main()
