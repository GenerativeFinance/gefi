"""Opt-in retained Criterion/Metric projection using existing shared strict rules.

Not an ExperimentResult or admission: archived attempts have no actual start
instant and must never gain an invented historical execution timestamp.
"""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import credit_mortgage_retained_acceptance as legacy

VERSION='credit-mortgage-strict-projection-2'
HERE=Path(__file__).resolve().parent


def project(protocol,report):
    metrics=report['metrics'];criteria=[];need_interval=set();point_only=set()
    for c in protocol['criteria']:
        m=metrics[c['metricId']];base={'id':c['id'],'metricId':c['metricId'],'unit':m['unit'],
            'description':'Registered full-final criterion; original stage decision and historical contract retained separately.'}
        op=c['operator']
        if op=='eq':
            if m.get('interval') is not None:raise ValueError('eq projection requires a point metric')
            criteria.append({**base,'operator':'eq','threshold':c['threshold']});point_only.add(c['metricId'])
        elif op=='interval_within':
            need_interval.add(c['metricId'])
            for suffix,operator,threshold in zip(('lower','upper'),('gte','lte'),c['threshold']):
                criteria.append({**base,'id':c['id']+'-'+suffix,'operator':operator,'threshold':threshold})
        elif op in ('interval_below_zero','interval_above_zero'):
            if c['threshold']!=0:raise ValueError('registered zero comparator cannot adopt another threshold')
            need_interval.add(c['metricId']);criteria.append({**base,'operator':'lt' if op=='interval_below_zero' else 'gt','threshold':0})
        else:raise ValueError('unsupported registered comparator')
    if point_only & need_interval:raise ValueError('metric reused with incompatible point and interval criteria')
    out=[];unavailable=[]
    for identifier,m in sorted(metrics.items()):
        interval=m.get('interval');value=m['value']
        if identifier in need_interval and interval is None and value is not None:
            # The registered criterion requires an interval. Never let a point
            # fallback turn missing uncertainty into evidence of strict superiority.
            unavailable.append({'metricId':identifier,'reason':'registered_interval_unavailable','sourceValue':value});value=None
        out.append({'id':identifier,'value':value,'unit':m['unit'],'denominator':None,
            'interval':[interval['lower'],interval['upper']] if interval is not None and value is not None else None})
    return {'scope':'full_final_plan_strict_projection_not_admission','criteria':criteria,'metrics':out,
        'unavailableProjectionMetrics':unavailable,'unmeasuredMetricIds':[m['id'] for m in out if m['value'] is None]}


def boundary_cases():
    intervals=[(-.2,-.1),(-.2,0),(-.2,.1),(0,0),(0,.1),(.1,.2),(-5e-324,0),(0,5e-324)]
    rows=[]
    for operator in ('interval_below_zero','interval_above_zero'):
        for i,(lo,hi) in enumerate(intervals):
            p={'criteria':[{'id':'criterion','metricId':'difference','operator':operator,'threshold':0}]}
            m={'difference':{'value':(lo+hi)/2,'unit':'probability','interval':{'lower':lo,'upper':hi}}}
            expected=('passed' if hi<0 else 'failed' if lo>0 else 'inconclusive') if operator=='interval_below_zero' else ('passed' if lo>0 else 'failed' if hi<0 else 'inconclusive')
            rows.append({'id':f'{operator}-{i}','projection':project(p,{'metrics':m}),'expectedSharedStatus':expected})
    p={'criteria':[{'id':'criterion','metricId':'difference','operator':'interval_below_zero','threshold':0}]}
    rows.append({'id':'missing-required-interval','projection':project(p,{'metrics':{'difference':{'value':-1,'unit':'probability','interval':None}}}),'expectedSharedStatus':'inconclusive'})
    return rows


def build_readback():
    assessed=legacy.build_assessment();studies=[]
    for study in assessed['studies']:
        records=[]
        for a in study['attempts']:
            raw=(HERE.parent/a['reportPath']).read_bytes();report=json.loads(raw)
            module=legacy.credit if study['experimentId']=='GF-M06' else legacy.mortgage
            protocol=json.loads(module.PROTOCOL.read_bytes())
            records.append({'attemptId':a['id'],'stage':a['stage'],'registeredStatus':a['status'],
                'sourceReportPath':a['reportPath'],'sourceReportSha256':sha256(raw).hexdigest(),
                'sourceProtocolSha256':study['protocolSha256'],'legacyContractSha256':a.get('contractSha256'),
                'recordedExecutionStartedAt':a['recordedExecutionStartedAt'],
                'expectedSharedStatus':'inconclusive' if a['stage']=='development' else a['status'],
                'projection':project(protocol,report)})
        studies.append({'experimentId':study['experimentId'],'producerVersion':study['producerVersion'],
            'population':deepcopy(study['population']),'attempts':records})
    return {'projectionVersion':VERSION,'scope':'retained_synthetic_strict_criteria_readback_not_admission',
        'newModelExecution':'not_run','durableAdmission':'not_executed','historicalContracts':'unchanged',
        'sharedOperators':'existing_lt_gt_no_epsilon','sharedCohortSupport':'existing_time_entity_entity_and_time',
        'studies':studies,'boundaryCases':boundary_cases(),
        'limitations':['Historical start times remain null; no ExperimentResult or protected holdout attempt is fabricated.',
            'Existing strict and cohort primitives are available; historical model-specific dataset/source/rights/attempt/receipt adoption remains unexecuted.',
            'Development projections use the full final plan and retain missing observations; development outcomes cannot imply final performance.',
            'Original reports/protocols/contracts/producer versions/population membership hashes remain unchanged; no fitting, prediction or final scoring.']}


if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('output',type=Path);args=parser.parse_args()
    data=(json.dumps(build_readback(),indent=2,sort_keys=True,allow_nan=False)+'\n').encode()
    with args.output.open('xb') as target:target.write(data)
    print(json.dumps({'bytes':len(data),'sha256':sha256(data).hexdigest()}))
