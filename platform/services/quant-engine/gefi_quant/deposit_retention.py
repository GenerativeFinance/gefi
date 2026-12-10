"""Exact grouped account retention, not a cash-runoff or predictive model.

Single-record cohorts observed from opening; independent/non-informative right
censoring is an unverified assumption. Tied events precede censor removals.
"""
from bisect import bisect_left,bisect_right
from collections import Counter
from fractions import Fraction as F
from hashlib import sha256
import json

from .cash import NumericalError,day,integer
from .grounding import gid
from .reference_common import fields

VERSION='deposit-retention-grouped-1.0.0'
MAX_ACCOUNTS=50000
MAX_EXACT_BITS=4096
MAX_RATIO_CHARS=4_000_000


class _ExactBudget:
    def __init__(self):self.chars=0
    def ratio(self,value):
        if max(abs(value.numerator).bit_length(),value.denominator.bit_length())>MAX_EXACT_BITS:
            raise NumericalError('EXACT_FRACTION_LIMIT','retention')
        n,d=str(value.numerator),str(value.denominator)
        self.chars+=len(n)+len(d)
        if self.chars>MAX_RATIO_CHARS:raise NumericalError('EXACT_OUTPUT_LIMIT','retention')
        return {'numerator':n,'denominator':d}


def _curve(table,horizons,include_migrations,budget):
    survival,greenwood=F(1),F(0);steps=[]
    def estimate():
        # When every remaining account exits, Greenwood's denominator is zero.
        # Preserve empirical S=0 but refuse to call its uncertainty zero/certain.
        return {'survival':budget.ratio(survival),'greenwoodSum':None if greenwood is None else budget.ratio(greenwood),
            'variance':None if greenwood is None else budget.ratio(survival*survival*greenwood),
            'uncertaintyStatus':'unavailable_all_at_risk_events' if greenwood is None else
                ('no_events_plugin_zero_not_certainty' if greenwood==0 else 'greenwood_plugin_unvalidated_censoring')}
    for row in table:
        events=row['customerClosures']+(row['internalMigrations'] if include_migrations else 0)
        if not events:continue
        n=row['atRisk'];survival*=F(n-events,n)
        greenwood=None if events==n else greenwood+F(events,n*(n-events))
        steps.append({'day':row['day'],'atRisk':n,'events':events,**estimate()})
    event_days=[s['day'] for s in steps];days=[r['day'] for r in table];out=[]
    initial={'survival':budget.ratio(F(1)),'greenwoodSum':budget.ratio(F(0)),'variance':budget.ratio(F(0)),
        'uncertaintyStatus':'no_events_plugin_zero_not_certainty'}
    for h in horizons:
        i=bisect_right(event_days,h)-1;j=bisect_left(days,h)
        e=steps[i] if i>=0 else initial
        risk=table[j]['atRisk'] if j<len(table) else 0
        out.append({'day':h,'atRisk':risk,'status':'estimated' if risk else 'beyond_follow_up',
            **{k:(budget.ratio(F(int(e[k]['numerator']),int(e[k]['denominator']))) if isinstance(e[k],dict) else e[k]) for k in initial}})
    return {'steps':steps,'atHorizons':out}


def deposit_retention(c):
    fields(c,'cohortId sourceId informationCutoff retentionHorizonsDays segments accounts','depositRetention')
    gid(c['cohortId'],'cohortId');gid(c['sourceId'],'sourceId')
    cutoff=day(c['informationCutoff'],'informationCutoff')
    horizons=c['retentionHorizonsDays'];segments=c['segments'];accounts=c['accounts']
    if not isinstance(horizons,list) or not 1<=len(horizons)<=16:raise NumericalError('HORIZONS','retentionHorizonsDays')
    horizons=[integer(h,1,36500,'retentionHorizonsDays') for h in horizons]
    if horizons!=sorted(set(horizons)):raise NumericalError('HORIZONS','retentionHorizonsDays')
    if not isinstance(segments,list) or not 1<=len(segments)<=32:raise NumericalError('SEGMENTS','segments')
    segments=[gid(s,'segment') for s in segments]
    if len(set(segments))!=len(segments):raise NumericalError('SEGMENTS','segments')
    if not isinstance(accounts,list) or len(accounts)>MAX_ACCOUNTS:raise NumericalError('ACCOUNT_LIMIT','accounts')
    groups={s:Counter() for s in segments};seen=set();future_open=future_event=0
    for a in accounts:
        fields(a,'id segment openDate exit','account');aid=gid(a['id'],'account.id');segment=gid(a['segment'],'account.segment')
        if aid in seen or segment not in groups:raise NumericalError('ACCOUNT_TERMS',aid)
        seen.add(aid);opened=day(a['openDate'],'account.openDate');end=None;kind=None
        if a['exit'] is not None:
            fields(a['exit'],'date kind','exit');end=day(a['exit']['date'],'exit.date');kind=a['exit']['kind']
            if kind not in ('customer_closure','internal_migration') or end<opened:raise NumericalError('EXIT_TERMS',aid)
        if opened>cutoff:future_open+=1;continue
        if end is not None and end>cutoff:future_event+=1;end=None;kind=None
        age=(end or cutoff)-opened
        duration=integer(age.days,0,36500,'account.observedAgeDays')
        groups[segment][duration,kind]+=1
    budget=_ExactBudget();outputs=[]
    for segment in segments:
        counts=groups[segment];by_day={}
        for (duration,kind),n in counts.items():
            by_day.setdefault(duration,Counter())[kind]+=n
        n=sum(counts.values());risk=n;table=[]
        for duration in sorted(by_day):
            values=by_day[duration];total=sum(values.values())
            table.append({'day':duration,'atRisk':risk,'customerClosures':values['customer_closure'],
                'internalMigrations':values['internal_migration'],'administrativeCensors':values[None],
                'totalRemovals':total,'remainingAfterDay':risk-total})
            risk-=total
        closures=sum(v for (d,k),v in counts.items() if k=='customer_closure')
        migrations=sum(v for (d,k),v in counts.items() if k=='internal_migration')
        outputs.append({'segment':segment,'cohortStatus':'observed' if n else 'no_cohort',
            'accounts':{'inCohort':n,'customerClosures':closures,'internalMigrations':migrations,'openAtCutoff':n-closures-migrations},
            'removalTable':table,'customerRetention':_curve(table,horizons,False,budget) if n else {'steps':[],'atHorizons':[]},
            'migrationAsExitSensitivity':_curve(table,horizons,True,budget) if n else {'steps':[],'atHorizons':[]}})
    return {'model':'GF-M83','modelVersion':VERSION,'configurationSha256':sha256(json.dumps(c,sort_keys=True,separators=(',',':'),allow_nan=False).encode()).hexdigest(),
        'cohortId':c['cohortId'],'sourceId':c['sourceId'],'informationCutoff':cutoff.isoformat(),
        'sourceIdentityStatus':'caller_declared_not_registry_verified','computationStatus':'computed_research',
        'experimentStatus':'not_run','experimentScope':'unregistered_grouped_retention_supplement',
        'target':'account_count_retention_not_balance_runoff','timeConvention':'calendar_age_days_from_opening_observed_at_cutoff',
        'tieConvention':'events_before_same_age_censor_removals','censoringAssumption':'independent_noninformative_unverified',
        'forecastAccuracy':'not_evaluated_no_holdout','confidenceIntervals':'not_computed',
        'excludedAfterCutoff':{'accountsOpenedAfterCutoff':future_open,'accountEvents':future_event},'segments':outputs,
        'resourceProfile':{'maximumAccounts':MAX_ACCOUNTS,'maximumObservedAgeDays':36500,'maximumExactBits':MAX_EXACT_BITS,
            'maximumRatioCharacters':MAX_RATIO_CHARS,'algorithm':'grouped_age_removals_sorted_once_per_segment'},
        'limitations':['Single record per account observed from opening; no left truncation, recurrent events, sampling weights or clustered-account variance.',
            'Greenwood plug-in variance is not calibrated uncertainty; no-events zero is not certainty, terminal all-event uncertainty is unavailable.',
            'Beyond-follow-up values are carried descriptive step values, not supported forecasts. Internal migration censoring may be informative; sensitivity is not a validated assumption.',
            'No monetary runoff, balance/interest-rate model, empirical holdout, authoritative snapshot or authorized execution/registry admission is created.']}
