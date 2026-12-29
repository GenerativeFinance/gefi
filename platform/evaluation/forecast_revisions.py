"""Cash forecast edits: a linked revision log, and a fair comparison of adjusted and original forecasts (#1559).

A synthetic reference, not a product route. It stores nothing, calls no producer and reads no company data.
The log functions return a new log and never change the one they are given. Amounts are integer minor units.
"""
from copy import deepcopy
from fractions import Fraction as F
from hashlib import sha256
from itertools import combinations_with_replacement
import json
from math import factorial

from gefi_quant.cash import NumericalError, amount, day, integer
from gefi_quant.forecast_common import text, utc
from gefi_quant.reference_common import fields, identity

KINDS = ('data_correction', 'new_information', 'scenario', 'executed_action')
FORECAST = 'forecastId companyId preparedBy informationCutoff currency weeks'
EDIT = 'revisionId baseDigest kind reason actor proposedAt informationCutoff evidence changes action'
ACTION = 'type amountMinor warningAt decisionAt settlementAt'
CASE = 'caseId companyId kind targetDate minimumCashMinor original baselineRerun adjusted outcome action reviewMinutes'
VERSION = 'valueMinor informationCutoff horizonWeeks targetVintage'
MAX_COMPANIES = 10  # the interval below lists every resample, which stays small up to here


def digest(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()


def _refuse(condition, code, field):
    if condition:
        raise NumericalError(code, field)


def _sentence(value, field):
    _refuse(not isinstance(value, str) or not value.strip() or len(value) > 500, 'REASON_REQUIRED', field)


def _action(action):
    fields(action, ACTION, 'action')
    _refuse(action['type'] != 'facility_draw', 'UNSUPPORTED_ACTION', 'action.type')
    _refuse(amount(action['amountMinor'], 'action.amountMinor') <= 0, 'ACTION_AMOUNT', 'action.amountMinor')
    warned, decided, settled = (utc(action[k], f'action.{k}') for k in ('warningAt', 'decisionAt', 'settlementAt'))
    _refuse(not warned <= decided <= settled, 'ACTION_ORDER', 'action')
    return settled


# ------------------------------------------------------------------------------------------------ revision log
def new_log(forecast, approval_required=KINDS[:2] + KINDS[3:]):
    """A log with one version. `approval_required` lists the kinds of edit that need an independent approver."""
    fields(forecast, FORECAST, 'forecast')
    for key in ('forecastId', 'companyId', 'preparedBy', 'currency'):
        identity(forecast[key], f'forecast.{key}')
    utc(forecast['informationCutoff'], 'forecast.informationCutoff')
    weeks = forecast['weeks']
    _refuse(not isinstance(weeks, dict) or not 1 <= len(weeks) <= 104, 'WEEK_LIMIT', 'forecast.weeks')
    for week, value in weeks.items():
        day(week, 'forecast.weeks')
        amount(value, 'forecast.weeks')
    _refuse(not set(approval_required) <= set(KINDS), 'APPROVAL_POLICY', 'approvalRequired')
    return {'approvalRequired': sorted(approval_required), 'versions': [{'digest': digest(forecast), 'previousDigest': None, 'forecast': deepcopy(forecast), 'authors': [forecast['preparedBy']]}],
            'revisions': [], 'signOffs': []}


def current(log):
    return log['versions'][-1]


def signed(log, version_digest):
    """Who signed this exact version. A later version starts with no signature."""
    return [s['actor'] for s in log['signOffs'] if s['digest'] == version_digest]


def sign(log, version_digest, actor, at):
    known = {v['digest']: v for v in log['versions']}
    _refuse(version_digest not in known, 'UNKNOWN_VERSION', 'digest')
    _refuse(identity(actor, 'actor') in known[version_digest]['authors'], 'INDEPENDENT_APPROVER_REQUIRED', 'actor')
    _refuse(utc(at, 'at') < utc(known[version_digest]['forecast']['informationCutoff'], 'informationCutoff'), 'SIGNED_BEFORE_CUTOFF', 'at')
    return {**deepcopy(log), 'signOffs': [*deepcopy(log['signOffs']), {'digest': version_digest, 'actor': actor, 'at': at}]}


def _next_digest(previous_digest, result):
    """Covers the version it was made from. Undoing an edit then gives a new version, not the old one with its signatures."""
    return digest({'previousDigest': previous_digest, 'forecast': result})


def _version(base, author, result):
    return {'digest': _next_digest(base['digest'], result), 'previousDigest': base['digest'], 'forecast': deepcopy(result), 'authors': sorted({*base['authors'], author})}


def propose(log, edit):
    """Append an edit. Status: pending, applied, scenario, or conflict when the edited version is no longer current."""
    fields(edit, EDIT, 'edit')
    identity(edit['revisionId'], 'edit.revisionId'); identity(edit['actor'], 'edit.actor'); _sentence(edit['reason'], 'edit.reason')
    _refuse(edit['revisionId'] in {r['revisionId'] for r in log['revisions']}, 'DUPLICATE_REVISION', 'edit.revisionId')
    _refuse(edit['kind'] not in KINDS, 'EDIT_KIND', 'edit.kind')
    base = next((v['forecast'] for v in log['versions'] if v['digest'] == edit['baseDigest']), None)
    _refuse(base is None, 'UNKNOWN_VERSION', 'edit.baseDigest')
    proposed, cutoff = utc(edit['proposedAt'], 'edit.proposedAt'), utc(edit['informationCutoff'], 'edit.informationCutoff')
    _refuse(not utc(base['informationCutoff'], 'informationCutoff') <= cutoff <= proposed, 'CUTOFF_ORDER', 'edit.informationCutoff')
    _refuse(not isinstance(edit['evidence'], list), 'EVIDENCE_REQUIRED', 'edit.evidence')
    for item in edit['evidence']:
        fields(item, 'id availableAt', 'edit.evidence')
        identity(item['id'], 'edit.evidence.id')
        _refuse(utc(item['availableAt'], 'edit.evidence.availableAt') > cutoff, 'EVIDENCE_AFTER_CUTOFF', 'edit.evidence')
    _refuse(edit['kind'] != 'scenario' and not edit['evidence'], 'EVIDENCE_REQUIRED', 'edit.evidence')
    _refuse(not isinstance(edit['changes'], list) or not edit['changes'], 'NO_CHANGE', 'edit.changes')
    result, difference = deepcopy(base), 0
    for change in edit['changes']:
        fields(change, 'week originalMinor revisedMinor', 'edit.changes')
        week = change['week']
        _refuse(week not in base['weeks'], 'UNKNOWN_WEEK', 'edit.changes.week')
        _refuse(change['originalMinor'] != base['weeks'][week], 'ORIGINAL_VALUE', 'edit.changes.originalMinor')
        _refuse(result['weeks'][week] != base['weeks'][week] or change['revisedMinor'] == change['originalMinor'], 'NO_CHANGE', 'edit.changes')
        difference += amount(change['revisedMinor'], 'edit.changes.revisedMinor') - int(change['originalMinor'])
        result['weeks'][week] = change['revisedMinor']
    if edit['kind'] == 'executed_action':
        _action(edit['action'])
        _refuse(utc(edit['action']['decisionAt'], 'action.decisionAt') > cutoff, 'ACTION_NOT_DECIDED', 'action.decisionAt')
        _refuse(difference != int(edit['action']['amountMinor']), 'ACTION_AMOUNT', 'action.amountMinor')
    else:
        _refuse(edit['action'] is not None, 'ACTION_KIND', 'edit.action')
    result['informationCutoff'] = edit['informationCutoff']
    status = ('conflict' if edit['baseDigest'] != current(log)['digest'] else 'scenario' if edit['kind'] == 'scenario'
              else 'pending' if edit['kind'] in log['approvalRequired'] else 'applied')
    out = deepcopy(log)
    out['revisions'].append({**deepcopy(edit), 'status': status, 'resultDigest': _next_digest(edit['baseDigest'], result), 'result': result, 'decision': None,
                             'currentDigestAtProposal': current(log)['digest']})
    if status == 'applied':
        out['versions'].append(_version(current(log), edit['actor'], result))
    return out


def decide(log, revision_id, result_digest, actor, at, approve):
    """Approve or reject one pending edit, for exactly the result shown. Nobody who wrote any part of the forecast may decide."""
    out = deepcopy(log)
    revision = next((r for r in out['revisions'] if r['revisionId'] == revision_id), None)
    _refuse(revision is None or revision['status'] != 'pending', 'NOT_PENDING', 'revisionId')
    _refuse(result_digest != revision['resultDigest'], 'DIFFERENT_RESULT', 'resultDigest')
    _refuse(identity(actor, 'actor') in {revision['actor'], *current(out)['authors']}, 'INDEPENDENT_APPROVER_REQUIRED', 'actor')
    _refuse(utc(at, 'at') < utc(revision['proposedAt'], 'proposedAt'), 'DECIDED_BEFORE_PROPOSAL', 'at')
    _refuse(type(approve) is not bool, 'DECISION', 'approve')
    if approve and revision['baseDigest'] != current(out)['digest']:
        revision['status'] = 'conflict'  # another edit was applied first; the proposal stays in the log
        return out
    revision.update(status='approved' if approve else 'rejected', decision={'actor': actor, 'at': at})
    if approve:
        out['versions'].append(_version(current(out), revision['actor'], revision['result']))
        out['signOffs'].append({'digest': result_digest, 'actor': actor, 'at': at})
    return out


# ------------------------------------------------------------------------------------------------- comparison
def _case(c):
    fields(c, CASE, 'case')
    identity(c['caseId'], 'caseId'); identity(c['companyId'], 'companyId')
    _refuse(c['kind'] not in KINDS, 'EDIT_KIND', 'case.kind')
    target, minimum = day(c['targetDate'], 'targetDate'), amount(c['minimumCashMinor'], 'minimumCashMinor')
    integer(c['reviewMinutes'], 0, 100_000, 'reviewMinutes')
    versions = {}
    for key in ('original', 'adjusted', 'baselineRerun'):
        if c[key] is None and key == 'baselineRerun':
            continue
        fields(c[key], VERSION, key)
        versions[key] = (amount(c[key]['valueMinor'], f'{key}.valueMinor'), utc(c[key]['informationCutoff'], f'{key}.informationCutoff'),
                         integer(c[key]['horizonWeeks'], 1, 104, f'{key}.horizonWeeks'), identity(c[key]['targetVintage'], f'{key}.targetVintage'))
    original, adjusted = versions['original'], versions['adjusted']
    _refuse(adjusted[1] < original[1], 'CUTOFF_ORDER', 'adjusted.informationCutoff')
    reasons = []
    baseline = original if adjusted[1] == original[1] else versions.get('baselineRerun')
    if baseline is None or baseline[1] != adjusted[1]:
        reasons.append('original_not_rerun_at_the_later_cutoff')
        baseline = original
    if baseline[2] != adjusted[2]:
        reasons.append('horizon_differs')
    outcome = None
    if c['outcome'] is None:
        reasons.append('outcome_missing')
    else:
        fields(c['outcome'], 'valueMinor publishedAt vintage', 'outcome')
        outcome = amount(c['outcome']['valueMinor'], 'outcome.valueMinor')
        if utc(c['outcome']['publishedAt'], 'outcome.publishedAt') <= adjusted[1]:
            reasons.append('outcome_known_at_cutoff')
    if len({baseline[3], adjusted[3], *([identity(c['outcome']['vintage'], 'outcome.vintage')] if c['outcome'] else [])}) > 1:
        reasons.append('target_vintage_differs')
    settled = None if c['action'] is None else _action(c['action'])
    _refuse((c['kind'] == 'executed_action') != (c['action'] is not None), 'ACTION_KIND', 'case.action')
    disposition = ('scenario' if c['kind'] == 'scenario' else 'intervention' if settled is not None and settled.date() <= target
                   else 'excluded' if reasons else 'included')
    return {'caseId': c['caseId'], 'companyId': c['companyId'], 'disposition': disposition, 'reasons': reasons, 'minimum': minimum,
            'baseline': baseline[0], 'adjusted': adjusted[0], 'outcome': outcome, 'action': c['action'], 'minutes': c['reviewMinutes']}


def _mean(values):
    return sum(values, F(0)) / len(values)


def _scores(rows, arm):
    alerts = [r for r in rows if r[arm] < r['minimum']]
    gaps = [r for r in rows if r['outcome'] < r['minimum']]
    caught = sum(r[arm] < r['minimum'] for r in gaps)
    return {'cases': len(rows), 'biasMinor': text(_mean([r[arm] - r['outcome'] for r in rows])),
            'meanAbsoluteErrorMinor': text(_mean([abs(r[arm] - r['outcome']) for r in rows])), 'gaps': len(gaps), 'caughtGaps': caught,
            'missedGaps': len(gaps) - caught, 'alerts': len(alerts), 'falseAlerts': len(alerts) - caught, 'alertsPerCase': text(F(len(alerts), len(rows)))}


def company_interval(values, level):
    """Exact percentile bootstrap of a mean, resampling whole companies. Every resample is listed; no random numbers."""
    n, weights = len(values), {}
    for pick in combinations_with_replacement(range(n), n):
        ways = factorial(n)
        for i in set(pick):
            ways //= factorial(pick.count(i))
        mean = sum((values[i] for i in pick), F(0)) / n
        weights[mean] = weights.get(mean, 0) + ways
    ordered, tail, bounds = sorted(weights.items()), (1 - level) / 2, []
    for share in (tail, 1 - tail):
        running = 0
        for mean, ways in ordered:
            running += ways
            if F(running, n ** n) >= share:
                bounds.append(mean)
                break
    return bounds


def compare(cases, minimum_companies, level='0.9'):
    """Score adjusted against original forecasts on the same cases, cutoff, horizon and target vintage."""
    _refuse(not isinstance(cases, list) or not 1 <= len(cases) <= 10_000, 'CASE_LIMIT', 'cases')
    integer(minimum_companies, 2, MAX_COMPANIES, 'minimumCompanies')
    _refuse(level not in ('0.8', '0.9', '0.95'), 'INTERVAL_LEVEL', 'level')
    parsed = [_case(c) for c in cases]
    _refuse(len({r['caseId'] for r in parsed}) != len(parsed), 'DUPLICATE_CASE', 'cases')
    included = [r for r in parsed if r['disposition'] == 'included']
    companies = {}
    for r in included:
        companies.setdefault(r['companyId'], []).append(r)
    changes = [_mean([abs(r['adjusted'] - r['outcome']) - abs(r['baseline'] - r['outcome']) for r in companies[c]]) for c in sorted(companies)]
    estimated = minimum_companies <= len(companies) <= MAX_COMPANIES
    bounds = company_interval(changes, F(level)) if estimated else None
    return {
        'experimentStatus': 'not_run', 'inputSha256': digest(cases),
        'included': len(included), 'original': _scores(included, 'baseline') if included else None,
        'adjusted': _scores(included, 'adjusted') if included else None,
        'byCompany': {c: {'original': _scores(rows, 'baseline'), 'adjusted': _scores(rows, 'adjusted')} for c, rows in sorted(companies.items())},
        'absoluteErrorChange': {
            'meanOverCompaniesMinor': text(_mean(changes)) if changes else None, 'companies': len(companies), 'level': level,
            'lowerMinor': text(bounds[0]) if estimated else None, 'upperMinor': text(bounds[1]) if estimated else None,
            'status': 'estimated' if estimated else 'too_few_companies' if len(companies) < minimum_companies else 'too_many_companies',
            'method': 'adjusted less original; each company counts once; exact percentile bootstrap over companies'},
        'reviewMinutes': {'total': sum(r['minutes'] for r in parsed), 'edits': len(parsed), 'mean': text(_mean([r['minutes'] for r in parsed]))},
        'excluded': [{'caseId': r['caseId'], 'reasons': r['reasons']} for r in parsed if r['disposition'] == 'excluded'],
        'scenarios': [{'caseId': r['caseId'], 'equalsOutcome': r['outcome'] is not None and r['adjusted'] == r['outcome']}
                      for r in parsed if r['disposition'] == 'scenario'],
        'interventions': [{'caseId': r['caseId'], 'companyId': r['companyId'], **deepcopy(r['action']), 'originalWarned': r['baseline'] < r['minimum'],
                           'outcomeBelowMinimum': None if r['outcome'] is None else r['outcome'] < r['minimum'], 'savings': 'not_claimed'}
                          for r in parsed if r['disposition'] == 'intervention'],
        'limitations': ['Synthetic reference. It does not show that edits improve real forecasts.',
                        'A percentile interval over few companies is usually too narrow.',
                        'An intervention shows what was decided and when, not what would have happened without it.']}
