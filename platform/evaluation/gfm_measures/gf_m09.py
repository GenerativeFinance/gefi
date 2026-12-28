"""GF-M09 (#122): vendor scores in whole parts of one common number, days counted, duplicates found pair by pair.

Every score is a number of parts out of `UNIT` times the total spend, so nothing is rounded. No engine module is imported.
"""
import copy
from datetime import date, timedelta
from fractions import Fraction as F
from itertools import product
import unicodedata

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('status', 'score', 'bound', 'evidence', 'task', 'change', 'duplicate', 'total')
PARTS = ('financial', 'operational', 'cyber', 'concentration')
UNIT = 10 ** 6
LEGAL_FORMS = 'inc incorporated ltd limited llc plc gmbh ag sa sas bv nv corp corporation co company'.split()


def units(text):
    """a decimal text in millionths"""
    whole, _, part = text.partition('.')
    assert len(part) <= 6
    return int(whole) * UNIT + int(part.ljust(6, '0'))


def share(top, bottom):
    value = F(top, bottom)
    return {'numerator': str(value.numerator), 'denominator': str(value.denominator)}


def number(text):
    return date.fromisoformat(text).toordinal()


def plain_name(name):
    words = ''.join(sign if sign.isalnum() else ' ' for sign in unicodedata.normalize('NFKC', name).casefold()).split()
    while len(words) > 1 and words[-1] in LEGAL_FORMS:
        words = words[:-1]
    return ''.join(words)


def plain_number(text):
    return ''.join(sign for sign in text or '' if sign.isalnum()).upper()


def same_company(data):
    """every group of vendors with one tax number, or with one name in one country, by rule and then by what they share"""
    vendors, found = sorted(data['vendors'], key=lambda v: v['id']), []
    total = sum(int(v['annualSpendMinor']) for v in vendors if v['approvalStatus'] == 'approved')
    for basis, key in (('nameCountry', lambda v: plain_name(v['legalName']) and plain_name(v['legalName']) + '|' + v['country']), ('taxId', lambda v: plain_number(v['taxId']))):
        done = set()
        for first in vendors:
            group = [v for v in vendors if key(v) and key(v) == key(first)]
            if len(group) < 2 or key(first) in done:
                continue
            done.add(key(first))
            numbers, countries = {plain_number(v['taxId']) for v in group} - {''}, {v['country'] for v in group}
            conflict = ('conflicting_tax_ids' if len(numbers) > 1 else None) if basis == 'nameCountry' else 'conflicting_countries' if len(countries) > 1 else None
            spend = sum(int(v['annualSpendMinor']) for v in group if v['approvalStatus'] == 'approved')
            found.append({'vendorIds': [v['id'] for v in group], 'matchedOn': basis, 'normalizedKey': key(first), 'conflict': conflict, 'action': 'manual_review_no_auto_merge',
                          'approvalStatuses': {v['id']: 'approved' if v['approvalStatus'] == 'approved' else 'not_approved' for v in group}, 'approvedSpendShareIfMerged': share(spend, total) if total else None})
    return sorted(found, key=lambda g: (g['matchedOn'], g['normalizedKey']))


def feed_of(data, vendor, today):
    ages, start = data['ruleSet']['evidenceMaxAgeDays'], today - data['ruleSet']['incidentLookbackDays'] + 1
    row = next((r for r in data['incidentCoverage'] if r['vendorId'] == vendor), None)
    known = {'requiredFrom': date.fromordinal(start).isoformat(), 'maxAgeDays': ages['operational']}
    if row is None:
        return {'status': 'missing', 'source': None, 'coveredFrom': None, 'coveredThrough': None, 'ageDays': None, **known}
    age = today - number(row['coveredThrough'])
    status = 'incomplete' if number(row['coveredFrom']) > start else 'expired' if age > ages['operational'] else 'current'
    return {'status': status, 'source': row['source'], 'coveredFrom': row['coveredFrom'], 'coveredThrough': row['coveredThrough'], 'ageDays': age, **known}


def report_of(data, vendor, part, today):
    """the newest report that somebody had on the day"""
    rows = [e for e in data['evidence'] if (e['vendorId'], e['component']) == (vendor, part) and number(e['receivedOn']) <= today]
    limit = data['ruleSet']['evidenceMaxAgeDays'][part]
    if not rows:
        return {'status': 'missing', 'evidenceId': None, 'observedOn': None, 'ageDays': None, 'maxAgeDays': limit, 'source': None, 'lastObservedRiskScore': None}, None
    row = max(rows, key=lambda e: number(e['observedOn']))
    age = today - number(row['observedOn'])
    return {'status': 'expired' if age > limit else 'current', 'evidenceId': row['id'], 'observedOn': row['observedOn'], 'ageDays': age, 'maxAgeDays': limit, 'source': row['source'],
            'lastObservedRiskScore': share(units(row['riskScore']), UNIT)}, units(row['riskScore'])


def expected(data):
    today, rules = number(data['asOf']), data['ruleSet']
    approved = sorted((v for v in data['vendors'] if v['approvalStatus'] == 'approved'), key=lambda v: v['id'])
    names = {v['id'] for v in approved}
    total = sum(int(v['annualSpendMinor']) for v in approved)
    size = total or 1
    whole = UNIT * size
    weight = {k: units(rules['weights'][k]) for k in PARTS}
    all_weight = sum(weight.values())
    groups = same_company(data)
    doubled = {i for g in groups for i in g['vendorIds']}
    rows, cases = {}, []
    for vendor in approved:
        name, spend, parts, state = vendor['id'], int(vendor['annualSpendMinor']), {}, {}
        reports = {}
        for part in ('financial', 'cyber'):
            reports[part], value = report_of(data, name, part, today)
            state[part] = reports[part]['status']
            if state[part] == 'current':
                parts[part] = value * size
        seen = [x['severity'] for x in data['incidents'] if x['vendorId'] == name and number(x['reportedOn']) <= today and 0 <= today - number(x['occurredOn']) < rules['incidentLookbackDays']]
        counts = {kind: seen.count(kind) for kind in ('material', 'minor')}
        known = min(UNIT, sum(counts[kind] * units(rules['incidentPoints'][kind]) for kind in counts)) * size
        feed = feed_of(data, name, today)
        state['operational'] = feed['status']
        if feed['status'] == 'current':
            parts['operational'] = known
        state['concentration'] = 'current' if total else 'missing'
        if total:
            parts['concentration'] = spend * UNIT
        in_use = sum(weight[k] for k in parts)
        points = sum(weight[k] * parts[k] for k in parts)
        least = points + (0 if 'operational' in parts else weight['operational'] * known)
        most = points + (all_weight - in_use) * whole
        # The mean counts only if it is not below the least possible score.
        score = F(points, in_use * whole) if in_use and points * all_weight >= least * in_use else None
        low, limit = F(least, all_weight * whole), F(units(rules['reviewThreshold']), UNIT)
        gaps = [k for k in PARTS if k not in parts]
        tasks = ['risk_review'] * (low >= limit or score is not None and score >= limit) + [f'evidence_refresh:{k}' for k in gaps] + ['identity_review'] * (name in doubled)
        shown = {k: {'status': state[k], 'score': share(parts[k], whole) if k in parts else None, 'weight': share(weight[k], UNIT),
                     'contribution': share(weight[k] * parts[k], in_use * whole) if k in parts and score is not None else None} for k in PARTS}
        before = next((p for p in data['priorAssessments'] if p['vendorId'] == name), None)
        old, reasons = None, []
        if before:
            given = before['compositeScore']
            old = F(int(given['numerator']), int(given['denominator'])) if isinstance(given, dict) else F(units(given), UNIT)
            if score is None:
                reasons.append('composite_not_computable')
            elif not -units(rules['materialChangeDelta']) < (score - old) * UNIT < units(rules['materialChangeDelta']):
                reasons.append('score_delta_at_or_above_threshold')
            if before['ruleVersion'] != rules['version']:
                reasons.append('rule_version_changed')
        told = lambda value: None if value is None else share(value.numerator, value.denominator)
        if reasons:
            cases.append({'vendorId': name, 'openedOn': data['asOf'], 'status': 'open', 'reasons': reasons, 'priorAsOf': before['asOf'], 'priorRuleVersion': before['ruleVersion'], 'ruleVersion': rules['version'],
                          'priorScore': told(old), 'proposedScore': told(score), 'delta': None if score is None else told(score - old), 'componentSnapshot': {k: {'status': v['status'], 'score': v['score']} for k, v in shown.items()}})
        rows[name] = {
            'score': {'components': shown, 'compositeScore': told(score), 'spendShare': share(spend, total) if total else None},
            'bound': {'compositeBounds': {'lower': told(low), 'upper': share(most, all_weight * whole)}, 'knownIncidentScore': share(known, whole), 'weightCoverage': share(in_use, all_weight)},
            'evidence': {'evidenceFreshness': reports, 'incidentCounts': counts, 'incidentCoverage': feed},
            'task': {'actions': tasks or ['monitor'], 'nonCurrentComponents': gaps},
            'change': {'publishedScore': told(old if reasons else score), 'priorScore': told(old), 'caseOpened': bool(reasons), 'scoreState': 'held_pending_case' if reasons else 'updated' if before else 'initial'},
            'total': {'category': vendor['category'], 'annualSpendMinor': str(spend)}}
    return {'rows': rows, 'cases': cases, 'groups': groups, 'queue': [name for name, row in rows.items() if row['task']['actions'] != ['monitor']],
            'withheld': {'evidenceReceivedAfterAsOf': sum(e['vendorId'] in names and number(e['receivedOn']) > today for e in data['evidence']), 'incidentsReportedAfterAsOf': sum(x['vendorId'] in names and number(x['reportedOn']) > today for x in data['incidents'])},
            'total': {'approvedSpendMinor': str(total), 'spendConcentrationHhi': share(sum(int(v['annualSpendMinor']) ** 2 for v in approved), total ** 2) if total else None,
                      'excludedNotApprovedVendors': sorted(v['id'] for v in data['vendors'] if v['approvalStatus'] != 'approved')}}


def compare(data, out):
    checks, mine = {name: [] for name in GROUPS}, expected(data)
    checks['status'].append((out['computationStatus'], out['asOf'], out['currency'], out['minorDigits'], out['ruleVersion'], [r['vendorId'] for r in out['vendors']]) ==
                            ('computed_provisional', data['asOf'], data['currency'], data['minorDigits'], data['ruleSet']['version'], list(mine['rows'])))
    for row in out['vendors']:
        for group, fields in mine['rows'].get(row['vendorId'], {}).items():
            checks[group] += [row[key] == value for key, value in fields.items()]
    checks['evidence'].append(out['withheld'] == mine['withheld'])
    checks['task'].append(out['reviewQueue'] == mine['queue'])
    checks['change'] += [[{k: v for k, v in case.items() if k != 'caseId'} for case in out['materialChangeCases']] == mine['cases'], len({case['caseId'] for case in out['materialChangeCases']}) == len(mine['cases'])]
    checks['duplicate'] += [out['mergeCandidates'] == mine['groups'], len(out['mergeCandidates']) == len(mine['groups'])]
    checks['total'] += [out[key] == value for key, value in mine['total'].items()]
    return checks


def grid_input(base, grid, world, after, rules):
    first = date.fromisoformat(grid['firstDay'])
    day = lambda before: (first - timedelta(days=before)).isoformat()
    name = lambda k: f'v{k:02d}'
    return {**copy.deepcopy(base), 'asOf': day(-after), 'ruleSet': {'version': 'rules-1', **copy.deepcopy(rules)},
            'vendors': [{'id': name(k), 'legalName': grid['names'][n], 'taxId': grid['taxNumbers'][t], 'country': country, 'category': 'services', 'approvalStatus': status, 'annualSpendMinor': spend} for k, (n, t, country, status, spend) in enumerate(world['vendors'])],
            'evidence': [{'id': f'e{k}', 'vendorId': name(v), 'component': ('financial', 'cyber')[part], 'observedOn': day(before), 'receivedOn': day(before - wait), 'riskScore': score, 'source': f'report-{k}'} for k, (v, part, before, wait, score) in enumerate(world['evidence'])],
            'incidents': [{'id': f'i{k}', 'vendorId': name(v), 'occurredOn': day(before), 'reportedOn': day(before - wait), 'severity': kind} for k, (v, before, wait, kind) in enumerate(world['incidents'])],
            'incidentCoverage': [{'vendorId': name(v), 'source': f'feed-{v}', 'coveredFrom': day(start), 'coveredThrough': day(end)} for v, start, end in world['feeds']],
            'priorAssessments': [{'vendorId': name(v), 'ruleVersion': 'rules-1' if same else 'rules-0', 'asOf': day(1), 'compositeScore': {'numerator': score[0], 'denominator': score[1]} if isinstance(score, list) else score} for v, same, score in world['earlier']]}


def with_later_records(data):
    """one report that arrives a day later, and one incident that is told a day later"""
    vendor = next(v['id'] for v in data['vendors'] if v['approvalStatus'] == 'approved')
    later = (date.fromisoformat(data['asOf']) + timedelta(days=1)).isoformat()
    return {**data, 'evidence': [*data['evidence'], {'id': 'later', 'vendorId': vendor, 'component': 'financial', 'observedOn': data['asOf'], 'receivedOn': later, 'riskScore': '1', 'source': 'later'}],
            'incidents': [*data['incidents'], {'id': 'later', 'vendorId': vendor, 'occurredOn': data['asOf'], 'reportedOn': later, 'severity': 'material'}]}


def refusal_input(base, row):
    data = copy.deepcopy(base)

    def parent(path):
        at = data
        for step in path[:-1]:
            at = at[step]
        return at
    for path, value in row['set']:
        parent(path)[path[-1]] = value
    for path in row['remove']:
        del parent(path)[path[-1]]
    return data


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    refused = {case['id'] for case in spec['cases'] if any(check['path'] in ('errorCode', 'code') for check in case['checks'])}
    executions = [(case['input'], observed[case['id']]) for case in spec['cases'] if case['id'] not in refused]
    answer = lambda out: {k: v for k, v in out.items() if k != 'configurationSha256'}
    order = later = points = 0
    for parts in product(grid['lists'], grid['daysAfter'], grid['rules']):
        data = grid_input(base, grid, *parts)
        out = run(data)
        executions.append((data, out))
        points += 1
        # An answer without vendors is never right here.
        fine = 'vendors' in out
        turned = {key: data[key][::-1] for key in ('vendors', 'evidence', 'incidents', 'incidentCoverage', 'priorAssessments')}
        order += not fine or answer(run({**data, **turned})) != answer(out)
        more = answer(run(with_later_records(data)))
        later += not fine or more != {**answer(out), 'withheld': {key: value + 1 for key, value in out['withheld'].items()}}
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0)
    computed = vendors = unscored = cases = 0
    for data, out in executions:
        if 'vendors' not in out:
            wrong['status'] += 1
            compared['status'] += 1
            continue
        computed += 1
        vendors += len(out['vendors'])
        unscored += sum(row['compositeScore'] is None for row in out['vendors'])
        cases += len(out['materialChangeCases'])
        for name, agreements in compare(data, out).items():
            wrong[name] += agreements.count(False)
            compared[name] += len(agreements)
    return [
        metric('status-mismatch-count', wrong['status'], 'executions', compared['status']),
        *[metric(f'{group}-mismatch-count', wrong[group], 'fields', compared[group]) for group in GROUPS[1:]],
        metric('list-order-mismatch-count', order, 'executions', points),
        metric('later-record-mismatch-count', later, 'executions', points),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('scored-vendor-count', vendors, 'vendors'),
        metric('withheld-score-count', unscored, 'vendors'),
        metric('opened-case-count', cases, 'cases'),
        unavailable('incident-prediction-quality', 'ratio'),
    ]
