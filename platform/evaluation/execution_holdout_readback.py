"""Read-only admission handoff for GF-M73-SYN1; never train, score or admit a run."""
import copy
from datetime import datetime
import json

import execution_holdout_study as study


def verify_record(spec,base,summary,record,attempt_id,seed):
    expected=copy.deepcopy(base);expected['learnedPolicy']['learning']['seed']=seed
    p=study.shared_protocol(spec,base)
    if (record['attemptId'],record['seed'],record['protocolDigest'],record['sourceRevision'])!=(attempt_id,seed,study.digest(spec),summary['sourceRevision']):
        raise ValueError('attempt/protocol/source identity differs')
    if record['input']!=expected or record['inputDigest']!=study.digest(expected):raise ValueError('registered input/seed identity differs')
    if record['expectedCriteria']!=spec['criteria'] or record['sharedProtocolDigest']!=p.digest():raise ValueError('criteria/protocol identity differs')
    if record['split']!=study.population_manifest(p,base):raise ValueError('registered split differs')
    use=record['holdoutUse']
    if (use['protocol_id'],use['version'],use['attempt_id'],use['holdout_previously_used_by'])!=(p.id,p.version,attempt_id,[]):
        raise ValueError('holdout use differs')
    observed,trained=record['observed'],record['trainedPolicy']
    if observed['configurationSha256']!=study.digest(expected):raise ValueError('observed configuration differs')
    policy_cfg={'order':expected['order'],'forecastVolumes':expected['forecastVolumes'],'participationCap':expected['participationCap'],
        'trainScenarios':expected['learnedPolicy']['trainScenarios'],'heldOutScenarios':study.derived_cases(expected),
        'learning':expected['learnedPolicy']['learning'],'requestedAssurance':'none'}
    if trained['configurationSha256']!=study.digest(policy_cfg) or observed['learnedPolicyProvenance']['configurationSha256']!=study.digest(policy_cfg):
        raise ValueError('trained configuration differs')
    if (trained['training']['seed'],trained['training']['episodes'],observed['learnedPolicyProvenance']['seed'])!=(seed,500,seed):
        raise ValueError('trained attempt differs')
    ids=[case['id'] for case in base['cases']]
    if trained['heldOut']['scenarioIds']!=ids or [r['scenarioId'] for r in observed['policies']['learned']['runs']]!=ids:
        raise ValueError('scored population differs')
    if [r['learnedSchedule'] for r in trained['heldOut']['results']]!=[r['proposedSchedule'] for r in observed['policies']['learned']['runs']]:
        raise ValueError('learned schedule binding differs')
    if observed['modelVersion']!='execution-stress-1.0.0' or trained['modelVersion']!='execution-policy-1.0.0':raise ValueError('producer identity differs')
    if observed['experimentStatus']!='not_run' or trained['experimentStatus']!='not_run' or record['fullModelExperimentStatus']!='not_run':
        raise ValueError('full model scope changed')
    if record['processExitCode']!=0:raise ValueError('computation did not complete')
    instant=lambda s:datetime.fromisoformat(s.replace('Z','+00:00'))
    if not instant(spec['registeredAt'])<=instant(record['startedAt'])<=instant(record['completedAt']):raise ValueError('registration/execution times differ')
    measured=study.measure(expected,observed);outcome=study.decision(spec,measured['values'])
    if measured!=record['measurement'] or outcome!=record['decision']:raise ValueError('observations/decision differ')
    projected=next(r for r in summary['attempts'] if r['id']==attempt_id)
    if projected!={'id':attempt_id,'seed':seed,'status':outcome['status'],'criteria':outcome['criteria'],'metrics':measured['values']}:
        raise ValueError('summary projection differs')
    return outcome['status']


def verify():
    base_check=study.verify_retained();spec,inputs=study.load_registered()
    summary=json.loads((study.RESULTS/'summary.json').read_bytes())
    if json.loads((study.RESULTS/'registered-inputs.json').read_bytes())!=inputs:raise ValueError('retained snapshot differs')
    statuses=[]
    for aid,seed in zip(spec['attemptIds'],spec['learningSeeds']):
        r=json.loads((study.RESULTS/(aid+'.json')).read_bytes())
        statuses.append(verify_record(spec,inputs,summary,r,aid,seed))
    expected='failed' if 'failed' in statuses else 'passed'
    if expected!=summary['overallStatus']:raise ValueError('summary outcome differs')
    return {**base_check,'registeredAttemptIdentity':'verified','status':'verified_read_only','durableAdmission':'not_performed',
        'allAttemptStatuses':statuses,'fullModelExperimentStatus':'not_run'}


if __name__=='__main__':print(json.dumps(verify(),sort_keys=True))
