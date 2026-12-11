"""Mortgage-specific, point-in-time metadata conformance; no fit/prediction.

Origination membership, per-origin feature/history availability and evaluation
label availability are separate facts. Unknown/censored outcomes stay null.
"""
from collections import Counter
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import sys

QUANT=Path(__file__).resolve().parents[1]/'services/quant-engine'
if str(QUANT) not in sys.path:
    sys.path.insert(0,str(QUANT))
from gefi_quant.cash import NumericalError
from gefi_quant.forecast_common import rows, utc
from gefi_quant.reference_common import fields, identity

VERSION='mortgage-origin-cutoffs-1.0.0'


def fixture_input(fixture):
    """Remove independently authored expected results, never used by the audit."""
    c=deepcopy(fixture);c.pop('expected')
    for origin in c['origins']:
        origin.pop('expected')
    return c


def audit_origins(c):
    fields(c,'profile scope evaluationAsOf laterOriginationFrom futureOriginFrom heldOutServicers requiredFeatures loans features servicing origins','mortgageOriginAudit')
    if c['profile']!=VERSION or c['scope']!='synthetic_metadata_conformance_not_forecast_performance':
        raise NumericalError('UNSUPPORTED_ORIGIN_PROFILE','profile')
    as_of=utc(c['evaluationAsOf'],'evaluationAsOf')
    vintage_cutoff=utc(c['laterOriginationFrom'],'laterOriginationFrom')
    future_cutoff=utc(c['futureOriginFrom'],'futureOriginFrom')
    held={identity(x) for x in rows(c['heldOutServicers'],'heldOutServicers',100,1)}
    required={identity(x) for x in rows(c['requiredFeatures'],'requiredFeatures',30,1)}
    if len(required)!=len(c['requiredFeatures']) or len(held)!=len(c['heldOutServicers']):
        raise NumericalError('DUPLICATE_ID','profile')
    loans={}
    for loan in rows(c['loans'],'loans',1000,1):
        fields(loan,'loanId servicerId originationAt','loan')
        name=identity(loan['loanId']);identity(loan['servicerId']);utc(loan['originationAt'],'loan.originationAt')
        if name in loans:raise NumericalError('DUPLICATE_LOAN','loanId')
        loans[name]=loan
    features={};panels={k:[] for k in loans};record_ids=set()
    for kind,source in [('feature',rows(c['features'],'features',10000,1)),('servicing',rows(c['servicing'],'servicing',10000,1))]:
        for r in source:
            fields(r,'id loanId name eventTime availableAt value' if kind=='feature' else 'id loanId eventTime availableAt status',kind)
            rid=identity(r['id']);loan_id=identity(r['loanId'])
            if rid in record_ids or loan_id not in loans:raise NumericalError('RECORD_IDENTITY','id')
            record_ids.add(rid)
            event,available=utc(r['eventTime'],'eventTime'),utc(r['availableAt'],'availableAt')
            if event<utc(loans[loan_id]['originationAt'],'originationAt') or available<event:
                raise NumericalError('AVAILABILITY_ORDER','record')
            if kind=='feature':
                identity(r['name'])
                if not isinstance(r['value'],str):raise NumericalError('FEATURE_VALUE','value')
                features[rid]=r
            else:
                if r['status'] not in ('current','default','prepaid','censored'):
                    raise NumericalError('OUTCOME_STATUS','status')
                panels[loan_id].append(r)
    for loan_id,panel in panels.items():
        panel.sort(key=lambda r:r['eventTime']);terminal=False;seen_times=set()
        for r in panel:
            if r['eventTime'] in seen_times:raise NumericalError('DUPLICATE_SERVICING_TIME',loan_id)
            seen_times.add(r['eventTime'])
            if terminal:raise NumericalError('EVENT_AFTER_TERMINAL',loan_id)
            terminal=r['status']!='current'
    output=[];seen_origins=set()
    for origin in rows(c['origins'],'origins',1000,1):
        fields(origin,'id loanId originAt horizonEnd features declaredCohort','origin')
        oid=identity(origin['id']);loan_id=identity(origin['loanId'])
        if oid in seen_origins or loan_id not in loans:raise NumericalError('ORIGIN_IDENTITY','origin')
        seen_origins.add(oid)
        at,end=utc(origin['originAt'],'originAt'),utc(origin['horizonEnd'],'horizonEnd')
        loan=loans[loan_id];origination=utc(loan['originationAt'],'originationAt')
        if not origination<=at<end<=as_of:raise NumericalError('ORIGIN_WINDOW','origin')
        dimensions={'laterOrigination':origination>=vintage_cutoff,'heldOutServicer':loan['servicerId'] in held,'futureOrigin':at>=future_cutoff}
        cohort=('later_vintage_held_out_servicer' if dimensions['laterOrigination'] and dimensions['heldOutServicer'] else
                'later_vintage' if dimensions['laterOrigination'] else 'held_out_servicer' if dimensions['heldOutServicer'] else
                'future_time' if dimensions['futureOrigin'] else None)
        if cohort is None or origin['declaredCohort']!=cohort:
            raise NumericalError('ORIGINATION_COHORT_MISMATCH',oid)
        selected=rows(origin['features'],'origin.features',30)
        if len(set(selected))!=len(selected):raise NumericalError('DUPLICATE_FEATURE',oid)
        selected_rows=[]
        for rid in selected:
            identity(rid)
            if rid not in features or features[rid]['loanId']!=loan_id:
                raise NumericalError('CROSS_LOAN_FEATURE',oid)
            selected_rows.append(features[rid])
        if len({r['name'] for r in selected_rows})!=len(selected_rows):raise NumericalError('DUPLICATE_FEATURE',oid)
        unavailable=[r['id'] for r in selected_rows if utc(r['eventTime'],'eventTime')>at or utc(r['availableAt'],'availableAt')>at]
        panel=panels[loan_id]
        known=[r for r in panel if utc(r['availableAt'],'availableAt')<=as_of]
        history=[r for r in known if utc(r['eventTime'],'eventTime')<=at and utc(r['availableAt'],'availableAt')<=at]
        # Outcomes observed by evaluation may follow prediction; they may not be
        # substituted for history available when that prediction was made.
        before=[r for r in known if utc(r['eventTime'],'eventTime')<=at and r['status'] in ('default','prepaid')]
        window=[r for r in known if at<utc(r['eventTime'],'eventTime')<=end]
        terminal=next((r for r in window if r['status'] in ('default','prepaid')),None)
        censor=next((r for r in known if r['status']=='censored' and utc(r['eventTime'],'eventTime')<=end),None)
        coverage=next((r for r in known if r['status']=='current' and utc(r['eventTime'],'eventTime')>=end),None)
        late=[r['id'] for r in panel if at<utc(r['eventTime'],'eventTime')<=end and utc(r['availableAt'],'availableAt')>as_of]
        label=None;observed_event=None
        if required-{r['name'] for r in selected_rows}:
            state='missing_required_feature'
        elif unavailable:
            state='feature_unavailable_at_origin'
        elif before:
            state='terminal_before_origin'
        elif not history:
            state='history_unavailable_at_origin'
        elif terminal:
            state='included';observed_event={'recordId':terminal['id'],'eventTime':terminal['eventTime'],'status':terminal['status']}
            label={'survival':0,'default':int(terminal['status']=='default'),'prepaid':int(terminal['status']=='prepaid')}
        elif censor:
            state='right_censored'
        elif coverage:
            state='included';label={'survival':1,'default':0,'prepaid':0}
        else:
            state='outcome_unavailable_by_as_of' if late else 'insufficient_followup'
        output.append({'originId':oid,'loanId':loan_id,'servicerId':loan['servicerId'],'originationAt':loan['originationAt'],
                       'originAt':origin['originAt'],'horizonEnd':origin['horizonEnd'],'evaluationAsOf':c['evaluationAsOf'],
                       'cohort':cohort,'dimensions':dimensions,'state':state,'label':label,'observedTerminalEvent':observed_event,
                       'availableFeatureIds':[r['id'] for r in selected_rows if r['id'] not in unavailable],
                       'unavailableFeatureIds':unavailable,'knownHistoryIds':[r['id'] for r in history],
                       'availableOutcomeIds':[r['id'] for r in window],'withheldOutcomeIds':late})
    labels=Counter()
    for r in output:
        if r['label']:
            labels.update(r['label'])
    return {'version':VERSION,'inputSha256':hashlib.sha256(json.dumps(c,sort_keys=True,separators=(',',':')).encode()).hexdigest(),
            'origins':output,'counts':{'origins':len(output),'included':sum(r['state']=='included' for r in output),
                                     'excluded':sum(r['state']!='included' for r in output)},
            'cohortMembership':dict(sorted(Counter(r['cohort'] for r in output).items())),
            'exclusions':dict(sorted(Counter(r['state'] for r in output if r['state']!='included').items())),
            'includedLabels':dict(labels),'forecastExecution':'not_run','sharedAdmission':'not_executed',
            'limitations':['Synthetic provider-declared metadata; no authentic servicing source or forecast accuracy established.',
                           'Labels are observed fixture indicators, not predicted probabilities. Unknown/censored labels are null.',
                           'First censor boundary is unobserved; terminal events end exposure without reallocating to the other cause.',
                           'No historical hazard fit, final projection, study outcome change or authorized admission receipt.']}
