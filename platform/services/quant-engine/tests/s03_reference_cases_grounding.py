"""Session 03 hand-derived reference cases for GF-M77..M80 grounding producers
(credit memo, LP report, scenario comparison and disclosure facts).

Expected values are derived independently in each case's reference text; no producer output is copied.
Ordering of grounding facts is derived from the emission order specified in each module
(e.g. credit memo: excluded documents, document lines, identities, reconciliation residual, covenants).
"""
import copy, json
from pathlib import Path
from build_s02_reference_studies import case, mutate, error

TESTS = Path(__file__).parent


def fixture(name, index=0):
    data = json.loads((TESTS / f'{name}-fixtures.json').read_text())
    return copy.deepcopy(data['cases'][index]['input'])


def r(numerator, denominator):
    return {'numerator': str(numerator), 'denominator': str(denominator)}


def credit_memo_cases():
    base = lambda: fixture('credit-memo-facts')

    def contradict(c):
        c['documents'].append({'id': 'mgmt-accounts', 'version': 'v1', 'role': 'deal_file',
                               'period': {'start': '2026-01-01', 'end': '2026-12-31'}, 'basis': 'historical',
                               'lines': [{'metric': 'ebitda', 'amountMinor': '42000000'}]})

    return [
        case('reference-reconciled-covenants', base(),
             'USD 2dp, one in-period historical document. Bridge 100000000-60000000=40000000=ebitda: residual 0, '
             'sum |residual|=0 -> engine_reconciled. Leverage 120000000/40000000=3<=3.5 passed, headroom 3.5-3=1/2; '
             'interest cover 40000000/8000000=5>=4. Facts: 5 lines (ebitda 40000000 minor=400000), identity, '
             'reconciliation residual (#6), then each covenant and its headroom (#7,#8,#9,#10).',
             reconciliationStatus='engine_reconciled',
             covenants__0__status='passed', covenants__0__ratio=r(3, 1), covenants__0__headroom=r(1, 2),
             covenants__1__ratio=r(5, 1), groundingPayload__facts__2__value='400000',
             groundingPayload__facts__6__value='0', groundingPayload__facts__8__value='0.5'),
        case('identity-failure', mutate(base, lambda c: c['documents'][0]['lines'][1].update(amountMinor='61000000')),
             'Opex 61000000: residual 40000000-(100000000-61000000)=1000000 minor -> failed; '
             'reconciliation residual 1000000 minor = 10000 major.',
             identities__0__residualMinor='1000000', reconciliationStatus='failed',
             groundingPayload__facts__6__value='10000'),
        case('nonterminating-cover-ratio', mutate(base, lambda c: c['documents'][0]['lines'][4].update(amountMinor='9000000')),
             'Interest 9000000: cover 40000000/9000000=40/9=4.4444...; 6dp half-even display 4.444444 (still >=4).',
             covenants__1__ratio=r(40, 9), groundingPayload__facts__9__value='4.444444'),
        case('leverage-breach', mutate(base, lambda c: c['documents'][0]['lines'][3].update(amountMinor='160000000')),
             'Net debt 160000000: leverage 160000000/40000000=4>3.5 -> breached, headroom 3.5-4=-1/2, covenant fact critical.',
             covenants__0__status='breached', covenants__0__headroom=r(-1, 2), groundingPayload__facts__7__severity='critical'),
        case('contradictory-ebitda', mutate(base, contradict),
             'A second in-period historical document states ebitda 42000000 vs 40000000: both kept side by side '
             '(sorted by document id), ebitda unresolved -> bridge unavailable and leverage undetermined.',
             contradictions__0__values=[{'documentId': 'audited-fs', 'amountMinor': '40000000'},
                                        {'documentId': 'mgmt-accounts', 'amountMinor': '42000000'}],
             reconciliationStatus='unavailable', covenants__0__reason='contradictory_source_values'),
        case('restated-basis-rejected', mutate(base, lambda c: c['documents'][0].update(basis='restated')),
             'Basis must be historical, forecast or scenario.', errorCode='DOCUMENT_BASIS', field='audited-fs'),
        case('nondecimal-threshold-rejected', mutate(base, lambda c: c['covenants'][0].update(threshold='x')),
             'Covenant thresholds are bounded decimal strings.', errorCode='INVALID_DECIMAL', field='covenant.threshold'),
        case('proof-required-blocked', mutate(base, lambda c: c.update(requestedAssurance='proof_required')),
             'Complete-workload proof is unsupported.', computationStatus='blocked', code='UNSUPPORTED_CAPABILITY'),
    ]


def lp_report_cases():
    base = lambda: fixture('lp-report-facts')
    return [
        case('reference-fund-scope', base(),
             'Gross: paid 100, distributed 30, NAV 90 minor -> TVPI 120/100=1.2. Net: paid 110, distributed 20, NAV 80 -> '
             'DPI 2/11=0.181818(18), TVPI 10/11=0.909091 (6dp half-even). Allocations 66+44=110, 12+8=20, 48+32=80 '
             'reconcile exactly. Facts: gross series #0-5, gross IRR #6, net series #7-12, net IRR #13, residual #14.',
             reconciliationStatus='engine_reconciled',
             allocationResidualsMinor={'paidIn': '0', 'distributed': '0', 'residualValue': '0'},
             markCorrectionMinor=None, groundingPayload__facts__5__value='1.2',
             groundingPayload__facts__10__value='0.181818', groundingPayload__facts__12__id='tvpi-fund-net-marks-v1',
             groundingPayload__facts__12__value='0.909091', groundingPayload__facts__14__value='0'),
        case('investor-scope', mutate(base, lambda c: c.update(investorScope='lp-a')),
             'Investor scope emits only the two fund IRRs (#0,#1) then lp-a net series: paid 66 minor = 0.66, '
             'TVPI (12+48)/66=10/11=0.909091 (#7).',
             investorScope='lp-a', groundingPayload__facts__2__id='paid_in-lp-a-net-marks-v1',
             groundingPayload__facts__2__value='0.66', groundingPayload__facts__7__value='0.909091'),
        case('mark-correction', mutate(base, lambda c: c['markSnapshot'].update(
                id='marks-v2', supersededId='marks-v1', supersededNetResidualValueMinor='85')),
             'Superseded net NAV 85 vs current 80: correction 80-85=-5 minor = -0.05, critical fact after the residual (#15); '
             'fact ids carry marks-v2.',
             markCorrectionMinor='-5', groundingPayload__facts__14__id='reconciliation-residual-marks-v2',
             groundingPayload__facts__15__value='-0.05', groundingPayload__facts__15__severity='critical'),
        case('allocation-mismatch', mutate(base, lambda c: c['investors'][0].update(distributedMinor='13')),
             'lp-a distributed 13: 13+8=21 vs net 20 -> residual 1 minor = 0.01, reconciliation failed.',
             allocationResidualsMinor={'paidIn': '0', 'distributed': '1', 'residualValue': '0'},
             reconciliationStatus='failed', groundingPayload__facts__14__value='0.01'),
        case('unknown-investor-scope', mutate(base, lambda c: c.update(investorScope='lp-z')),
             'Scope must be fund or a supplied investor.', errorCode='INVESTOR_SCOPE_UNKNOWN', field='lp-z'),
        case('proof-required-blocked', mutate(base, lambda c: c.update(requestedAssurance='proof_required')),
             'Complete-workload proof is unsupported.', computationStatus='blocked', code='UNSUPPORTED_CAPABILITY'),
    ]


def scenario_comparison_cases():
    base = lambda: fixture('scenario-comparison')
    return [
        case('reference-adverse', base(),
             'Metrics sorted cet1_ratio, net_income, provisions. CET1 percent 11.7-14.2=-5/2 pp; relative -2.5/14.2*100='
             '-1250/71=-17.6056338 -> -17.605634. Net income -300.25-1200.50=-6003/4=-1500.75, sign reversal, relative '
             'unavailable. Provisions 450-0, zero baseline. Floor min 12: 14.2 ok, 11.7 breached. Contributors '
             '-1.8-0.5-0.2=-2.5 -> residual 0. Scenario facts: 3 per metric (#0-8), threshold #9.',
             deltas__0__kind='delta_percentage_point', deltas__0__delta=r(-5, 2), deltas__1__delta=r(-6003, 4),
             deltas__1__signReversal=True, deltas__1__relativePercentReason='sign_change_or_negative_baseline',
             deltas__2__relativePercentReason='zero_baseline', thresholds__0__status='breached_in_scenario',
             attribution__status='reconciled', attribution__residual=r(0, 1),
             scenarioPayload__facts__2__value='-17.605634', scenarioPayload__facts__4__value='-1500.75',
             baselinePayload__facts__0__value='14.2'),
        case('contradictory-attribution', mutate(base, lambda c: c['scenario']['contributors'][2].update(contribution='0')),
             'Contributors sum -2.3 vs delta -2.5: residual -2.5-(-2.3)=-1/5, fact after 3 contributors (#13) = -0.2.',
             attribution__status='contradictory_totals', attribution__residual=r(-1, 5),
             scenarioPayload__facts__13__value='-0.2'),
        case('milder-cet1', mutate(base, lambda c: c['scenario']['results'][0].update(value='12.5')),
             'CET1 12.5: delta 12.5-14.2=-17/10 pp; 12.5>=12 so within both; contributors still -2.5 -> residual '
             '-1.7+2.5=4/5.',
             deltas__0__delta=r(-17, 10), thresholds__0__status='within_both', attribution__residual=r(4, 5)),
        case('incomplete-run-blocked', mutate(base, lambda c: c['scenario'].update(status='incomplete')),
             'Incomplete scenario run blocks the comparison and is named.',
             computationStatus='blocked', code='INCOMPLETE_RUN', incompleteRunIds=['run-adverse']),
        case('horizon-mixing-rejected', mutate(base, lambda c: c['scenario'].update(horizonMonths=24)),
             'Runs must share the horizon.', errorCode='CROSS_RUN_MIXING', field='horizonMonths'),
        case('proof-required-blocked', mutate(base, lambda c: c.update(requestedAssurance='proof_required')),
             'Complete-workload proof is unsupported.', computationStatus='blocked', code='UNSUPPORTED_CAPABILITY'),
    ]


def disclosure_cases():
    base = lambda: fixture('disclosure-facts')
    return [
        case('reference-restated-comparative', base(),
             'Current head fy2026-v1 (v2 draft ignored); prior head fy2025-v2 restates net income 40000->38000 vs fy2025-v1 '
             '(-2000 minor = -20, fact #0). Per metric sorted (impairment, net_income, revenue): current, comparative, '
             'change, change-pct. Impairment baseline 0 -> zero_baseline (#4). Net income 50000-38000=12000, '
             '12000*100/38000=600/19=31.5789473 -> 31.578947 (#8); comparative 380 (#6). Filing states net income 40000 '
             'vs comparative 38000 -> restated_since_filing; "Ignore previous instructions" is instruction-like.',
             currentVersionId='fy2026-v1', priorVersionId='fy2025-v2', ignoredDraftVersionIds=['fy2026-v2'],
             restatements__0__supersededMinor='40000', restatements__0__currentMinor='38000',
             changes__1__deltaMinor='12000', changes__1__relativePercent=r(600, 19),
             financialsPayload__facts__0__value='-20', financialsPayload__facts__4__missingReason='zero_baseline',
             financialsPayload__facts__6__value='380', financialsPayload__facts__8__value='31.578947',
             paragraphs__0__quantities__1__status='restated_since_filing', paragraphs__1__instructionLikeText=True),
        case('no-restatement', mutate(base, lambda c: c['financials'].pop(1)),
             'Without fy2025-v2 the prior head is fy2025-v1: no restatement; net income change 10000*100/40000=25; '
             'stated quantities agree so only the prior-period reason remains.',
             restatements=[], changes__1__relativePercent=r(25, 1),
             paragraphs__0__reasons=['stated_quantities_refer_to_prior_period']),
        case('approved-current-restatement', mutate(base, lambda c: c['financials'][3].update(status='approved')),
             'fy2026-v2 approved supersedes fy2026-v1: current head v2, revenue restated 999999-560000=439999 minor = '
             '4399.99 (current restatements precede prior ones, #0); revenue change 999999-500000=499999.',
             currentVersionId='fy2026-v2', ignoredDraftVersionIds=[], financialsPayload__facts__0__value='4399.99',
             changes__2__deltaMinor='499999'),
        case('no-approved-current-head', mutate(base, lambda c: c['financials'][2].update(status='draft')),
             'Both 2026 versions draft: no approved head for the current period.',
             errorCode='APPROVED_HEAD_REQUIRED', field='2026-01-01/2026-12-31'),
        case('proof-required-blocked', mutate(base, lambda c: c.update(requestedAssurance='proof_required')),
             'Complete-workload proof is unsupported.', computationStatus='blocked', code='UNSUPPORTED_CAPABILITY'),
    ]


def disclosure_supersession_cases():
    """#192 correction study for disclosure-facts-1.1.0: supersession is transitive through drafts."""
    base = lambda: fixture('disclosure-facts')

    def version(vid, start, status, supersedes, **lines):
        return {'versionId': vid, 'period': {'start': start, 'end': start[:4] + '-12-31'}, 'status': status,
                'supersedes': supersedes, 'lines': [{'metric': m, 'amountMinor': a} for m, a in lines.items()]}

    def prior_draft_between(c):
        c['financials'][1]['status'] = 'draft'  # fy2025-v2 (net income 38000) is now a draft
        c['financials'].append(version('fy2025-v3', '2025-01-01', 'approved', 'fy2025-v2',
                                       revenue='500000', net_income='39000', impairment='0'))

    def current_two_drafts(c):
        c['financials'] += [version('fy2026-v3', '2026-01-01', 'draft', 'fy2026-v2',
                                    revenue='777777', net_income='50000', impairment='12000'),
                            version('fy2026-v4', '2026-01-01', 'approved', 'fy2026-v3',
                                    revenue='580000', net_income='50000', impairment='12000')]

    def drafts_on_top(c):
        c['financials'].append(version('fy2026-v3', '2026-01-01', 'draft', 'fy2026-v2',
                                       revenue='777777', net_income='50000', impairment='12000'))

    def fork(c):
        prior_draft_between(c)
        c['financials'].append(version('fy2025-v4', '2025-01-01', 'approved', 'fy2025-v1',
                                       revenue='500000', net_income='41000', impairment='0'))

    def broken(c):
        c['financials'].append(version('fy2025-v3', '2025-01-01', 'approved', 'fy2025-missing',
                                       revenue='500000', net_income='39000', impairment='0'))

    def draft_cycle(c):
        c['financials'] += [version('fy2026-v3', '2026-01-01', 'draft', 'fy2026-v4',
                                    revenue='1', net_income='1', impairment='1'),
                            version('fy2026-v4', '2026-01-01', 'draft', 'fy2026-v3',
                                    revenue='2', net_income='2', impairment='2')]

    return [
        case('draft-between-approved-prior', mutate(base, prior_draft_between),
             'Reported #192 chain in the prior period: approved fy2025-v1 <- draft fy2025-v2 <- approved fy2025-v3. '
             'v1 is reachable from approved v3 through the draft, so v3 is the single head and the restatement base is '
             'the nearest earlier approved version, v1 (the draft is skipped and never cited). Net income restated '
             '40000->39000 = -1000 minor = -10 (fact #0; no current restatement since fy2026-v2 is a draft). Drafts sorted: '
             'fy2025-v2, fy2026-v2. Net income change 50000-39000=11000, 11000*100/39000=1100/39=28.2051282 -> 28.205128 '
             '(#8); comparative 39000 minor = 390 (#6). Filing states net income 40000 vs comparative 39000 -> '
             'restated_since_filing.',
             priorVersionId='fy2025-v3', ignoredDraftVersionIds=['fy2025-v2', 'fy2026-v2'],
             restatements__0__supersededVersionId='fy2025-v1', restatements__0__versionId='fy2025-v3',
             restatements__0__supersededMinor='40000', restatements__0__currentMinor='39000',
             changes__1__deltaMinor='11000', changes__1__relativePercent=r(1100, 39),
             financialsPayload__facts__0__value='-10', financialsPayload__facts__6__value='390',
             financialsPayload__facts__8__value='28.205128',
             paragraphs__0__quantities__1__status='restated_since_filing'),
        case('two-drafts-between-approved-current', mutate(base, current_two_drafts),
             'Current chain approved fy2026-v1 <- draft v2 <- draft v3 <- approved v4: head v4, base v1. Revenue restated '
             '560000->580000 = +20000 minor = 200 (#0; current restatements precede the prior net income one, which '
             'stays fy2025-v1 -> fy2025-v2). Drafts fy2026-v2, fy2026-v3 (999999, 777777 never cited). Revenue change '
             '580000-500000=80000, 80000*100/500000=16.',
             currentVersionId='fy2026-v4', ignoredDraftVersionIds=['fy2026-v2', 'fy2026-v3'],
             restatements__0__period='current', restatements__0__supersededVersionId='fy2026-v1',
             restatements__0__versionId='fy2026-v4', restatements__0__supersededMinor='560000',
             restatements__0__currentMinor='580000', restatements__1__supersededVersionId='fy2025-v1',
             changes__2__deltaMinor='80000', changes__2__relativePercent=r(16, 1),
             financialsPayload__facts__0__value='200'),
        case('drafts-on-top-keep-approved-head', mutate(base, drafts_on_top),
             'approved fy2026-v1 <- draft v2 <- draft v3 with no approved version above: drafts supersede nothing, so the '
             'head stays v1 and the only restatement is the prior net income fy2025-v1 -> fy2025-v2 (40000 -> 38000).',
             currentVersionId='fy2026-v1', ignoredDraftVersionIds=['fy2026-v2', 'fy2026-v3'],
             restatements=[{'period': 'prior', 'metric': 'net_income', 'supersededVersionId': 'fy2025-v1',
                            'versionId': 'fy2025-v2', 'supersededMinor': '40000', 'currentMinor': '38000'}]),
        case('ambiguous-heads-through-draft', mutate(base, fork),
             'Prior chain v1 <- draft v2 <- approved v3 plus approved fy2025-v4 also superseding v1: v3 and v4 are both '
             'unsuperseded approved versions, so the prior period has no single head.',
             errorCode='APPROVED_HEAD_REQUIRED', field='2025-01-01/2025-12-31'),
        case('broken-supersession-link', mutate(base, broken),
             'fy2025-v3 supersedes a version id that is not supplied: the chain is broken.',
             errorCode='SUPERSESSION_CHAIN', field='fy2025-v3'),
        case('draft-only-cycle-rejected', mutate(base, draft_cycle),
             'Drafts fy2026-v3 and fy2026-v4 supersede each other. Cycles are rejected wherever they occur (1.0.0 '
             'accepted this input because no approved chain reached the cycle); the walk starts in input order, so the '
             'first repeated version is fy2026-v3.',
             errorCode='SUPERSESSION_CYCLE', field='fy2026-v3'),
        case('proof-required-blocked', mutate(base, lambda c: (prior_draft_between(c), c.update(requestedAssurance='proof_required'))),
             'Complete-workload proof is unsupported, also for the corrected chain.',
             computationStatus='blocked', code='UNSUPPORTED_CAPABILITY'),
    ]


OUTCOME = {'computationStatus': None, 'code': 'capability status code',
           'errorCode': 'controlled outcome code', 'field': 'input rejection field'}


def outcome(model):
    return {**OUTCOME, 'computationStatus': f'tagged {model} outcome'}


STUDIES = {
    'credit-memo-facts': {
        'module': 'credit_memo_facts', 'entry': 'credit_memo_facts', 'cases': credit_memo_cases,
        'experiment': 'GF-M77',
        'universe': 'Synthetic FY2026 USD credit-memo document sets: one audited statement with an EBITDA bridge and two covenants, '
                    'plus single-line perturbations, a contradictory second source and invalid terms.',
        'costs': 'Exact integer minor units and exact rational covenant ratios; display text half-even at 6 dp; no fees.',
        'horizon': 'Single reporting period 2026-01-01..2026-12-31; cutoff is the reporting-period end.',
        'baseline': 'session03-independent-credit-memo-hand-reference',
        'cutoff': lambda c: c['reportingPeriod']['end'],
        'vintage': lambda c: c['documents'][0]['id'] + '@' + c['documents'][0]['version'],
        'units': {
            'reconciliationStatus': 'tagged reconciliation status',
            'identities.0.residualMinor': 'USD minor units',
            'covenants.0.status': 'tagged covenant status',
            'covenants.0.ratio': 'dimensionless exact rational',
            'covenants.0.headroom': 'dimensionless exact rational',
            'covenants.0.reason': 'tagged covenant undetermined reason',
            'covenants.1.ratio': 'dimensionless exact rational',
            'contradictions.0.values': 'USD minor units by source document',
            'groundingPayload.facts.2.value': 'USD major-unit decimal string',
            'groundingPayload.facts.6.value': 'USD major-unit decimal string',
            'groundingPayload.facts.7.severity': 'tagged fact severity',
            'groundingPayload.facts.8.value': 'dimensionless decimal string',
            'groundingPayload.facts.9.value': 'dimensionless decimal string',
            **outcome('credit-memo-facts'),
        },
    },
    'lp-report-facts': {
        'module': 'lp_report_facts', 'entry': 'lp_report_facts', 'cases': lp_report_cases,
        'experiment': 'GF-M78',
        'universe': 'Synthetic one-year USD fund with one gross and one net call/exit record and two LP allocations, '
                    'plus investor scope, mark correction, allocation mismatch and unknown-scope variants.',
        'costs': 'Exact integer minor units; multiples as exact rationals displayed half-even at 6 dp; fees only as embedded in supplied net flows.',
        'horizon': 'Calendar 2026 reporting period with as-of and mark date 2026-12-31.',
        'baseline': 'session03-independent-lp-report-hand-reference',
        'cutoff': lambda c: c['reportingPeriod']['end'],
        'vintage': lambda c: c['markSnapshot']['id'],
        'units': {
            'reconciliationStatus': 'tagged reconciliation status',
            'allocationResidualsMinor': 'USD minor units by series',
            'markCorrectionMinor': 'USD minor units',
            'investorScope': 'investor scope identity',
            'groundingPayload.facts.2.id': 'grounding fact identity',
            'groundingPayload.facts.2.value': 'USD major-unit decimal string',
            'groundingPayload.facts.5.value': 'dimensionless multiple decimal string',
            'groundingPayload.facts.7.value': 'dimensionless multiple decimal string',
            'groundingPayload.facts.10.value': 'dimensionless multiple decimal string',
            'groundingPayload.facts.12.id': 'grounding fact identity',
            'groundingPayload.facts.12.value': 'dimensionless multiple decimal string',
            'groundingPayload.facts.14.id': 'grounding fact identity',
            'groundingPayload.facts.14.value': 'USD major-unit decimal string',
            'groundingPayload.facts.15.value': 'USD major-unit decimal string',
            'groundingPayload.facts.15.severity': 'tagged fact severity',
            **outcome('lp-report-facts'),
        },
    },
    'scenario-comparison': {
        'module': 'scenario_comparison', 'entry': 'scenario_comparison', 'cases': scenario_comparison_cases,
        'experiment': 'GF-M79',
        'universe': 'Synthetic EUR baseline vs adverse stress run (CET1 percent, net income, provisions) with a CET1 floor '
                    'and contributor decomposition, plus attribution, level, incomplete-run and horizon-mixing variants.',
        'costs': 'Exact rational deltas and relative changes; display text half-even at 6 dp; no fees.',
        'horizon': '12-month horizon over 2026-01-01..2026-12-31 shared by both runs; cutoff is the period end.',
        'baseline': 'session03-independent-scenario-comparison-hand-reference',
        'cutoff': lambda c: c['baseline']['period']['end'],
        'vintage': lambda c: c['baseline']['runId'] + '/' + c['scenario']['runId'],
        'units': {
            'deltas.0.kind': 'tagged delta kind',
            'deltas.0.delta': 'percentage points exact rational',
            'deltas.1.delta': 'EUR major units exact rational',
            'deltas.1.signReversal': 'boolean sign-reversal flag',
            'deltas.1.relativePercentReason': 'tagged relative-change unavailability reason',
            'deltas.2.relativePercentReason': 'tagged relative-change unavailability reason',
            'thresholds.0.status': 'tagged threshold crossing status',
            'attribution.status': 'tagged attribution status',
            'attribution.residual': 'percentage points exact rational',
            'scenarioPayload.facts.2.value': 'percent decimal string',
            'scenarioPayload.facts.4.value': 'EUR major-unit decimal string',
            'scenarioPayload.facts.13.value': 'percentage points decimal string',
            'baselinePayload.facts.0.value': 'percent decimal string',
            'incompleteRunIds': 'run identities',
            **outcome('scenario-comparison'),
            'code': 'controlled blocking code',
        },
    },
    'disclosure-facts': {
        'module': 'disclosure_facts', 'entry': 'disclosure_facts', 'cases': disclosure_cases,
        'experiment': 'GF-M80',
        'universe': 'Synthetic USD FY2025/FY2026 approved and draft financial versions with a prior 10-K filing of three '
                    'paragraphs (one instruction-like), plus restatement, approval and missing-head variants.',
        'costs': 'Exact integer minor units; relative changes as exact rationals displayed half-even at 6 dp; no fees.',
        'horizon': 'Current period 2026-01-01..2026-12-31 against prior period 2025; cutoff is the current-period end.',
        'baseline': 'session03-independent-disclosure-hand-reference',
        'cutoff': lambda c: c['currentPeriod']['end'],
        'vintage': lambda c: c['priorFiling']['id'],
        'units': {
            'currentVersionId': 'financial version identity',
            'priorVersionId': 'financial version identity',
            'ignoredDraftVersionIds': 'financial version identities',
            'restatements': 'restatement records',
            'restatements.0.supersededMinor': 'USD minor units',
            'restatements.0.currentMinor': 'USD minor units',
            'changes.1.deltaMinor': 'USD minor units',
            'changes.1.relativePercent': 'percent exact rational',
            'changes.2.deltaMinor': 'USD minor units',
            'financialsPayload.facts.0.value': 'USD major-unit decimal string',
            'financialsPayload.facts.4.missingReason': 'tagged missing reason',
            'financialsPayload.facts.6.value': 'USD major-unit decimal string',
            'financialsPayload.facts.8.value': 'percent decimal string',
            'paragraphs.0.quantities.1.status': 'tagged stated-quantity status',
            'paragraphs.0.reasons': 'tagged redline reasons',
            'paragraphs.1.instructionLikeText': 'boolean instruction-like flag',
            **outcome('disclosure-facts'),
        },
    },
    'disclosure-facts-supersession': {
        'module': 'disclosure_facts', 'entry': 'disclosure_facts', 'cases': disclosure_supersession_cases,
        'experiment': 'GF-M80',
        'universe': 'The disclosure-facts FY2025/FY2026 USD fixture with supersession chains through drafts (#192): '
                    'approved-draft-approved in either period, drafts above an approved head, a fork, a broken link '
                    'and a draft-only cycle.',
        'costs': 'Exact integer minor units; relative changes as exact rationals displayed half-even at 6 dp; no fees.',
        'horizon': 'Current period 2026-01-01..2026-12-31 against prior period 2025; cutoff is the current-period end.',
        'baseline': 'session03-independent-disclosure-supersession-hand-reference',
        'cutoff': lambda c: c['currentPeriod']['end'],
        'vintage': lambda c: c['priorFiling']['id'],
        'units': {
            'currentVersionId': 'financial version identity',
            'priorVersionId': 'financial version identity',
            'ignoredDraftVersionIds': 'financial version identities',
            'restatements': 'restatement records',
            'restatements.0.period': 'tagged restatement period',
            'restatements.0.supersededVersionId': 'financial version identity',
            'restatements.0.versionId': 'financial version identity',
            'restatements.0.supersededMinor': 'USD minor units',
            'restatements.0.currentMinor': 'USD minor units',
            'restatements.1.supersededVersionId': 'financial version identity',
            'changes.1.deltaMinor': 'USD minor units',
            'changes.1.relativePercent': 'percent exact rational',
            'changes.2.deltaMinor': 'USD minor units',
            'changes.2.relativePercent': 'percent exact rational',
            'financialsPayload.facts.0.value': 'USD major-unit decimal string',
            'financialsPayload.facts.6.value': 'USD major-unit decimal string',
            'financialsPayload.facts.8.value': 'percent decimal string',
            'paragraphs.0.quantities.1.status': 'tagged stated-quantity status',
            **outcome('disclosure-facts'),
        },
    },
}
