"""Session 03 hand-derived reference cases for GF-M38 runway planning, GF-M17 regulatory change
detection and GF-M18 ESG materiality.

Expected values are derived independently in each case's reference text; no producer output is copied.
Specifications: gefi_quant/runway.py and gefi_quant/cash.py conventions (actual-day monthly proration,
half-even posting, month-end payment/receipt postings), and REGULATORY-ESG-HANDOFF.md for GF-M17/GF-M18.
"""
import copy, json
from hashlib import sha256
from pathlib import Path
from build_s02_reference_studies import case, mutate, error

TESTS = Path(__file__).parent


def fixture(name, index=0):
    data = json.loads((TESTS / f'{name}-fixtures.json').read_text())
    return copy.deepcopy(data['cases'][index]['input'])


def r(numerator, denominator):
    return {'numerator': str(numerator), 'denominator': str(denominator)}


def blocked_case(make):
    return case('proof-required-blocked', mutate(make, lambda c: c.update(requestedAssurance='proof_required')),
                'Complete-workload proof is unsupported (handoff: proof_required -> blocked/UNSUPPORTED_CAPABILITY).',
                computationStatus='blocked', code='UNSUPPORTED_CAPABILITY')


def outcome(model):
    return {'errorCode': 'controlled outcome code', 'field': 'input rejection field'} | (
        {'computationStatus': f'tagged {model} outcome', 'code': 'capability status code'} if model else {})


# ---------------------------------------------------------------- GF-M38 runway
def runway_base():
    return {
        'cash': {'currency': 'USD', 'minorDigits': 2, 'startDate': '2026-01-01', 'horizonMonths': 3,
                 'openingCashMinor': '100000', 'thresholdMinor': '60000', 'monthlyReceiptsMinor': '10000',
                 'monthlyPaymentsMinor': '30000', 'growthPpm': 0, 'collectionDelayDays': 0, 'events': []},
        'hires': [{'id': 'eng', 'startDate': '2026-01-16', 'endExclusive': None, 'monthlyCostMinor': '31000'},
                  {'id': 'ops', 'startDate': '2026-02-01', 'endExclusive': '2026-03-15', 'monthlyCostMinor': '6200'}],
        'funding': [{'id': 'seed', 'date': '2026-02-10', 'amountMinor': '50000'}],
        'fundingScenarioId': 'seed-50000', 'sourceObservedOn': '2025-12-28', 'maxAgeDays': 7, 'stalePolicy': 'block',
    }


def runway_cases():
    def delayed(c):
        c['cash']['collectionDelayDays'] = 15

    def half_even(c):
        c['hires'][1].update(startDate='2026-02-15', endExclusive=None, monthlyCostMinor='6201')

    def stale(policy):
        return lambda c: c.update(sourceObservedOn='2025-12-01', stalePolicy=policy)

    return [
        case('reference-hires-and-seed', runway_base(),
             'Actual-day proration over the calendar month. eng from Jan 16, open-ended, 31000/month: Jan 16/31*31000=16000, '
             'Feb 31000, Mar 31000. ops Feb 1 to Mar 15 exclusive, 6200/month: Feb 28/28 -> 6200, Mar 14/31*6200=2800. '
             'Hiring [16000, 37200, 33800]. Delay 0: receipts 10000 and payments 30000 post at each month end. '
             'Jan 100000+10000-30000-16000=64000; Feb 64000+50000(seed Feb 10)+10000-30000-37200=56800; '
             'Mar 56800+10000-30000-33800=3000. Daily points: Jan 31 64000 (not <60000), Feb 10 114000, Feb 28 56800 '
             '-> threshold date 2026-02-28; lowest closing 3000>0 -> zero cash not reached. Base net burn 30000-10000=20000, '
             'static runway 100000/20000. Observed Dec 28 -> age 4 <= 7 days.',
             hiringCostByPeriodMinor=['16000', '37200', '33800'], projection__periods__0__closingMinor='64000',
             projection__periods__1__closingMinor='56800', projection__periods__2__closingMinor='3000',
             projection__thresholdCrossing__date='2026-02-28', projection__zeroCashCrossing__status='not_reached',
             projection__currentNetBurnMinor='20000', projection__reconciliationResidualMinor='0', dataFreshness__ageDays=4),
        case('collection-delay-15-days', mutate(runway_base, delayed),
             'Receipts land month end + 15 days: Jan->Feb 15, Feb->Mar 15, Mar->Apr 15 (after the Apr 1 horizon end, '
             'pending 10000). Jan 100000-46000=54000 (<60000 on Jan 31); Feb 54000+50000+10000-67200=46800; '
             'Mar 46800+10000-63800=-7000 -> zero crossing on Mar 31.',
             projection__periods__2__closingMinor='-7000', projection__pendingReceiptsMinor='10000',
             projection__thresholdCrossing__date='2026-01-31', projection__zeroCashCrossing__date='2026-03-31'),
        case('no-funding-scenario', mutate(runway_base, lambda c: c.update(funding=[], fundingScenarioId='base')),
             'Without the 50000 seed: Feb 64000+10000-67200=6800; Mar 6800+10000-63800=-47000, first <=0 on Mar 31.',
             projection__periods__1__closingMinor='6800', projection__periods__2__closingMinor='-47000', projection__zeroCashCrossing__date='2026-03-31'),
        case('half-even-proration', mutate(runway_base, half_even),
             'ops from Feb 15 open-ended at 6201: Feb 14/28*6201=3100.5 -> half-even 3100; Mar full 6201. '
             'Hiring Feb 31000+3100=34100, Mar 31000+6201=37201.',
             hiringCostByPeriodMinor=['16000', '34100', '37201']),
        case('stale-allowed-with-warning', mutate(runway_base, stale('allow_with_warning')),
             'Observed 2025-12-01, start 2026-01-01: age 31 > 7 days; allow_with_warning keeps the run and tags it stale.',
             dataFreshness__ageDays=31, dataFreshness__status='stale', warnings=['stale_source_observation']),
        case('stale-blocked', mutate(runway_base, stale('block')),
             'Same 31-day-old observation under block policy is a controlled rejection.',
             **error('STALE_INPUT', 'sourceObservedOn')),
        case('zero-funding-rejected', mutate(runway_base, lambda c: c['funding'][0].update(amountMinor='0')),
             'A funding event must be strictly positive.', **error('FUNDING_AMOUNT', 'seed')),
    ]


# ---------------------------------------------------------------- GF-M17 regulatory change
def event_key(source, kind, subject, before, after):
    """Event key per handoff: domain digest of (source, kind, subject, before, after), canonical JSON v1."""
    body = json.dumps([source, kind, subject, before, after], sort_keys=True, separators=(',', ':'), ensure_ascii=False)
    return sha256(f'gefi/domain/v1/regulatory-change-event\0{body}'.encode()).hexdigest()


def text_sha(text):
    return sha256(text.encode('utf-8')).hexdigest()


def regulatory_cases():
    base = lambda: fixture('regulatory-change', 0)
    withdrawn = lambda: fixture('regulatory-change', 1)

    def already_emitted(c):
        old, new = 'Firms must report X quarterly.', 'Firms must report X monthly.'
        c['emittedEventKeys'] = [event_key('reg-source-a', 'passage_modified', 'p1', text_sha(old), text_sha(new)),
                                 event_key('reg-source-a', 'status_changed', 'status', 'consultation', 'final')]

    def still_consultation(c):
        c['current'].update(status='consultation', adoptionDate=None, effectiveDate=None)

    def regression(c):
        c['predecessor']['status'] = 'withdrawn'
        still_consultation(c)

    return [
        case('reference-consultation-to-final', base(),
             'Passages p1..p5 in id order: p1 text changed (quarterly->monthly) -> passage_modified; p2 identical; p3 removed '
             'and p4 added with identical text -> renumbering p3->p4; p5 new -> passage_added. Then status '
             'consultation->final; publication unchanged; adoption null->2026-09-15; effective null->2027-01-01 (critical). '
             'Events: [modified p1, added p5, renumbered p4, status, adoption, effective]. p1 maps to policy-reporting '
             '(owner compliance-reporting), final -> policy_review; p5 unmapped -> map_change_to_obligations for the catalogue '
             'owner. As-of 2026-10-01 to 2027-01-01 = 31+30+31 = 92 days. Effective after adoption: no date findings.',
             events__0__afterText='Firms must report X monthly.', events__1__subject='p5',
             events__2__previousPassageId='p3', events__3__after='final', events__5__critical=True,
             reviewTasks__0__assignee='compliance-reporting', reviewTasks__1__kind='map_change_to_obligations',
             daysUntilEffective=92),
        case('withdrawn-no-policy-update', withdrawn(),
             'Current status withdrawn: changed passages carry no_policy_update_required_withdrawn and create no tasks; '
             'no effective date -> daysUntilEffective null.',
             events__0__policyAction='no_policy_update_required_withdrawn', reviewTasks=[]),
        case('duplicate-events-suppressed', mutate(base, already_emitted),
             'Keys for the p1 modification (sha256 of before/after text) and the consultation->final status change are '
             'pre-emitted, so 2 of 6 events are suppressed. Remaining: [added p5, renumbered p4, adoption, effective]; the p1 '
             'policy_review task disappears and only the p5 mapping task remains.',
             events__0__kind='passage_added', events__3__kind='effective_date_changed', reviewTasks__0__passageId='p5'),
        case('still-consultation-monitor', mutate(base, still_consultation),
             'Current remains a consultation with no adoption/effective dates: no status or date events; the mapped p1 change '
             'becomes monitor_consultation; no effective date -> daysUntilEffective null.',
             reviewTasks__0__kind='monitor_consultation', daysUntilEffective=None),
        case('retroactive-effective-date', mutate(base, lambda c: c['current'].update(effectiveDate='2026-09-01')),
             'Effective 2026-09-01 precedes adoption 2026-09-15 -> effective_before_adoption finding; '
             '2026-09-01 - 2026-10-01 = -30 days.',
             dateFindings=['effective_before_adoption'], daysUntilEffective=-30),
        case('status-regression-rejected', mutate(base, regression),
             'A withdrawn predecessor cannot move back to consultation.',
             **error('STATUS_REGRESSION', 'current.status')),
        case('snapshot-after-asof-rejected', mutate(base, lambda c: c.update(asOfDate='2026-09-01')),
             'Current snapshot retrieved 2026-09-20 is after the 2026-09-01 as-of date.',
             **error('SNAPSHOT_AFTER_ASOF', 'current.retrievedAt')),
        blocked_case(base),
    ]


# ---------------------------------------------------------------- GF-M18 ESG materiality
def esg_cases():
    base = lambda: fixture('esg-materiality', 0)

    def ben_agrees(c):
        c['assessments'][3]['score'] = 5  # ben, climate impact

    return [
        case('reference-double-materiality', base(),
             'Industry utilities -> applicable climate, governance, labour, water (biodiversity is mining-only, e8 excluded). '
             'e9 (2025-12-01) outside boundary -> labour has no evidence on either axis -> insufficient_evidence. e6 m3 has no '
             'factor to megalitre -> unit error, excluded. Medians: climate fin (4,4)=4, impact (5,3)=4; water fin (2,1)=3/2<3; '
             'governance fin 2 (not material), impact 5 (material) -> either_axis material. Shared ana/ben items: (4,4),(5,3),(2,1): '
             'po=1/3; marginals overlap only at 4: pe=(1/3)(1/3)=1/9; kappa=(1/3-1/9)/(8/9)=1/4. e3 1.5 kt and e5 1.25 kt on '
             '2026-12-31 from two sources -> 1500 vs 1250 tCO2e conflict. Claim e4 decrease vs e2 1200 -> {1500,1250}: '
             'both increase -> inconsistency, measured increase. Composite 0.5/0.5: governance (2+5)/2=7/2. Impact coverage: '
             'climate, governance of 4 topics = 1/2.',
             topics__1__determination='material', topics__2__financial__status='insufficient_evidence',
             topics__3__financial__score=r(3, 2), interReviewerAgreement__0__cohenKappa=r(1, 4),
             interReviewerAgreement__0__exactAgreement=r(1, 3), flags__0__values=[r(1500, 1), r(1250, 1)],
             flags__1__measured='increase', compositeScore__scores__governance=r(7, 2),
             sourceCoverage__impact=r(1, 2)),
        case('both-axes-rule', mutate(base, lambda c: c['framework'].update(combination='both_axes')),
             'both_axes, three-valued AND: governance (F,T)->F not_material; water (F, unknown)->F not_material; '
             'labour (unknown, unknown)->unknown, undetermined (never immaterial by omission).',
             topics__1__determination='not_material', topics__3__determination='not_material',
             topics__2__determination='undetermined'),
        case('supplied-unit-factor', mutate(base, lambda c: c['unitConversions'].append({'from': 'm3', 'to': 'megalitre', 'factor': '0.001'})),
             'With a supplied m3->megalitre factor e6 (30 m3 = 3/100 ML) is in scope: water impact has evidence but no review '
             '-> awaiting_review; impact coverage climate, governance, water = 3/4.',
             topics__3__impact__status='awaiting_review', sourceCoverage__impact=r(3, 4)),
        case('conflicting-endpoints-ambiguous', mutate(base, lambda c: c['evidence'][4].update(value='1.1')),
             'e5 1.1 kt = 1100 < 1200 while e3 1500 > 1200: the two last-date endpoints disagree -> ambiguous flag listing '
             'both directions; conflict values 1500 vs 1100.',
             flags__1__kind='claim_trend_ambiguous_conflicting_measurements', flags__1__measured=['decrease', 'increase'],
             flags__0__values=[r(1500, 1), r(1100, 1)]),
        case('reviewer-agreement-kappa', mutate(base, ben_agrees),
             'ben climate impact 5: pairs (4,4),(5,5),(2,1): po=2/3; pe=(1/3)(1/3)+(1/3)(1/3)=2/9 (categories 4 and 5); '
             'kappa=(2/3-2/9)/(7/9)=4/7.',
             interReviewerAgreement__0__exactAgreement=r(2, 3), interReviewerAgreement__0__cohenKappa=r(4, 7)),
        case('weights-not-one-rejected', mutate(base, lambda c: c['framework']['weights'].update(impact='0.6')),
             'Weights 0.5+0.6=1.1 do not sum to one.', **error('WEIGHTS_SUM', 'weights')),
        case('cross-axis-citation-rejected', mutate(base, lambda c: c['assessments'][0].update(evidenceIds=['e2'])),
             'A climate financial score cannot cite e2, which is climate impact evidence.',
             **error('ASSESSMENT_EVIDENCE_MISMATCH', 'e2')),
        blocked_case(base),
    ]


STUDIES = {
    'runway': {
        'module': 'runway', 'entry': 'plan_runway', 'cases': runway_cases,
        'experiment': 'GF-M38',
        'universe': 'Synthetic three-month USD runway with two prorated hires and one seed raise, with collection-delay, '
                    'no-funding, half-even proration, stale-source and invalid-funding perturbations.',
        'costs': 'Exact integer minor units; hiring prorated by actual days and posted half-even; no fees, FX or interest.',
        'horizon': 'Three calendar months from the 2026-01-01 projection start; as-of is the projection start date.',
        'baseline': 'session03-independent-runway-hand-reference',
        'cutoff': lambda c: c['cash']['startDate'],
        'vintage': lambda c: c['fundingScenarioId'] + '@' + c['sourceObservedOn'],
        'units': {
            'hiringCostByPeriodMinor': 'USD posted minor units by month',
            'projection.periods.0.closingMinor': 'USD posted minor units',
            'projection.periods.1.closingMinor': 'USD posted minor units',
            'projection.periods.2.closingMinor': 'USD posted minor units',
            'projection.thresholdCrossing.date': 'ISO calendar date',
            'projection.zeroCashCrossing.date': 'ISO calendar date',
            'projection.zeroCashCrossing.status': 'tagged crossing status',
            'projection.currentNetBurnMinor': 'USD posted minor units per month',
            'projection.reconciliationResidualMinor': 'USD posted minor units',
            'projection.pendingReceiptsMinor': 'USD posted minor units',
            'dataFreshness.ageDays': 'calendar days',
            'dataFreshness.status': 'tagged freshness status',
            'warnings': 'tagged warning codes',
            **outcome(None),
        },
    },
    'regulatory-change': {
        'module': 'regulatory_change', 'entry': 'regulatory_change', 'cases': regulatory_cases,
        'experiment': 'GF-M17',
        'universe': 'Synthetic paired consultation/final snapshots of one illustrative source with a two-entry obligation '
                    'catalogue, with withdrawn, duplicate-key, consultation, retroactive-date and invalid-order perturbations.',
        'costs': 'Exact text and calendar-date comparison; no numeric costs, scoring or language generation.',
        'horizon': 'Single comparison as of the 2026 as-of date; days until effective counted in calendar days.',
        'baseline': 'session03-independent-regulatory-change-hand-reference',
        'cutoff': lambda c: c['asOfDate'],
        'vintage': lambda c: c['current']['snapshotId'],
        'units': {
            'events.0.afterText': 'regulatory passage text',
            'events.0.kind': 'tagged change event kind',
            'events.3.kind': 'tagged change event kind',
            'events.0.policyAction': 'tagged policy action',
            'events.1.subject': 'passage identifier',
            'events.2.previousPassageId': 'passage identifier',
            'events.3.after': 'tagged document status',
            'events.5.critical': 'boolean criticality flag',
            'reviewTasks': 'review task list',
            'reviewTasks.0.kind': 'tagged review task kind',
            'reviewTasks.1.kind': 'tagged review task kind',
            'reviewTasks.0.assignee': 'policy owner identifier',
            'reviewTasks.0.passageId': 'passage identifier',
            'daysUntilEffective': 'calendar days',
            'dateFindings': 'tagged date findings',
            **outcome('regulatory change'),
        },
    },
    'esg-materiality': {
        'module': 'esg_materiality', 'entry': 'esg_materiality', 'cases': esg_cases,
        'experiment': 'GF-M18',
        'universe': 'Synthetic utility-company FY2026 evidence set over a five-topic illustrative taxonomy with two reviewers, '
                    'with combination-rule, unit-factor, conflicting-endpoint, reviewer-score and invalid-input perturbations.',
        'costs': 'Exact rational medians, agreement, kappa, coverage and composite scores; unit conversion by supplied factors only.',
        'horizon': 'Reporting boundary 2026-01-01 to 2026-12-31; as-of is the boundary period end.',
        'baseline': 'session03-independent-esg-materiality-hand-reference',
        'cutoff': lambda c: c['boundary']['periodEnd'],
        'vintage': lambda c: c['taxonomy']['id'] + '@' + c['taxonomy']['version'],
        'units': {
            'topics.1.determination': 'tagged materiality determination',
            'topics.2.determination': 'tagged materiality determination',
            'topics.3.determination': 'tagged materiality determination',
            'topics.2.financial.status': 'tagged axis evidence status',
            'topics.3.impact.status': 'tagged axis evidence status',
            'topics.3.financial.score': 'framework score points exact rational',
            'interReviewerAgreement.0.cohenKappa': 'dimensionless exact rational',
            'interReviewerAgreement.0.exactAgreement': 'dimensionless exact rational',
            'flags.0.values': 'tCO2e exact rationals',
            'flags.1.kind': 'tagged flag kind',
            'flags.1.measured': 'tagged measured trend direction',
            'compositeScore.scores.governance': 'framework score points exact rational',
            'sourceCoverage.impact': 'dimensionless exact rational',
            **outcome('ESG materiality'),
        },
    },
}
