"""GF-M72 (#184): texts compared pair by pair, and scores added report by report.

No engine module is imported. Two texts are compared as lists of signs, with a small state for what follows a sign. A
report joins the first group whose text it equals, going through the reports from the oldest to the newest.
"""
import copy
import unicodedata
from datetime import datetime, timedelta, timezone
from fractions import Fraction as F
from itertools import product

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('group', 'signal', 'attribution', 'exclusion')
FORM = '%Y-%m-%dT%H:%M:%SZ'


def fraction(value):
    return None if value is None else {'numerator': str(F(value).numerator), 'denominator': str(F(value).denominator)}


def seconds(text):
    return round((datetime.strptime(text, FORM) - datetime(1, 1, 1)).total_seconds())


def signs(text):
    """The signs of a text that count, read from its end: a mark counts when the sign after it is a digit."""
    out, digit_next, digit_after_space = [], False, False
    letters = [' ' if sign.isspace() else sign for sign in unicodedata.normalize('NFC', text.lower()) if sign.isspace() or unicodedata.category(sign) not in ('Cf', 'Cc')]
    for sign in reversed(letters):
        kind = unicodedata.category(sign)
        dash = kind == 'Pd' or sign == '\u2212'
        if sign == ' ':
            digit_after_space, digit_next = digit_next or digit_after_space, False
            out += [' '] if out and out[-1] != ' ' else []
            continue
        if kind[0] != 'P' or sign in '%\u2030' or (dash and (digit_next or digit_after_space)) or (sign in '.,(/:' and digit_next):
            out.append('-' if dash else sign)
        digit_next, digit_after_space = kind == 'Nd', False
    while out and out[-1] == ' ':
        out.pop()
    # A mark that fell away between two spaces leaves one space.
    clean = [sign for at, sign in enumerate(out) if sign != ' ' or at + 1 < len(out) and out[at + 1] != ' ']
    return clean or ['only'] + ''.join(letters).split()


def expected(data):
    now = seconds(data['decisionTime'])
    label = {(row['documentId'], row['versionId']): (row['label'], F(row['score'])) for row in data['labels']}
    left_out, seen = [], []
    for item in data['documents']:
        out = [row for row in item['versions'] if seconds(row['publishedAt']) <= now]
        if not item['license']['licensed']:
            left_out.append({'documentId': item['documentId'], 'reason': 'unlicensed'})
        elif not out:
            left_out.append({'documentId': item['documentId'], 'reason': 'not_yet_published'})
        else:
            seen.append((seconds(item['firstPublishedAt']), item['documentId'], item, out[-1], len(item['versions']) - len(out)))
    groups = []
    for _, _, item, version, later in sorted(seen, key=lambda row: row[:2]):
        text = signs(version['text'])
        home = next((group for group in groups if group['signs'] == text), None)
        if home is None:
            home = {'signs': text, 'reports': [], 'companies': set(), 'sources': set(), 'first': item['firstPublishedAt'], 'label': label.get((item['documentId'], version['versionId']))}
            groups.append(home)
        home['reports'].append({'documentId': item['documentId'], 'versionId': version['versionId'], 'laterVersionsWithheld': later})
        home['companies'] |= set(item['issuerIds'])
        home['sources'].add(item['sourceId'])
    for group in groups:
        old = now - seconds(group['first']) > data['lookbackHours'] * 3600
        group['status'] = 'outside_lookback' if old else 'missing_representative_label' if group['label'] is None else 'included'
    return label, groups, left_out


def signal_of(company, groups, data):
    mine = [group for group in groups if group['status'] == 'included' and company in group['companies']]
    words = [group['label'][0] for group in mine]
    counts = {name: words.count(name) for name in ('negative', 'neutral', 'positive')}
    row = {'issuerId': company, 'horizonDays': data['horizonDays'], 'clusterCount': len(mine), 'labelCounts': counts}
    if not mine:
        return mine, {**row, 'status': 'no_sources', 'signal': None, 'agreement': None, 'majorityLabels': [], 'flags': ['no_sources'], 'newestClusterFirstPublishedAt': None}
    top, total = max(words.count(word) for word in words), F(0)
    for group in mine:
        total += group['label'][1]
    newest = max(group['first'] for group in mine)
    flags = ['stale'] * (seconds(data['decisionTime']) - seconds(newest) > 3600 * data['maxStaleHours'])
    flags += ['contradictory'] * ({'positive', 'negative'} <= set(words) and top < F(data['agreementThreshold']) * len(words))
    return mine, {**row, 'status': 'computed_provisional', 'signal': fraction(total / len(mine)), 'agreement': fraction(F(top, len(words))),
                  'majorityLabels': sorted({word for word in words if words.count(word) == top}), 'flags': flags, 'newestClusterFirstPublishedAt': newest}


def belongs(data, out):
    names = {(row['classifierId'], row['classifierVersion']) for row in data['labels']}
    said = out['classifier'] and (out['classifier']['classifierId'], out['classifier']['classifierVersion'])
    return (out['computationStatus'] == 'computed_provisional' and out['inference'] == 'caller_supplied_labels_only' and said == (names.pop() if names else None)
            and all(out[key] == data[key] for key in ('decisionTime', 'horizonDays', 'lookbackHours', 'maxStaleHours')) and out['agreementThreshold'] == fraction(data['agreementThreshold'])
            and [row['issuerId'] for row in out['signals']] == data['issuerIds'])


def compare(data, out):
    checks, (label, groups, left_out) = {name: [] for name in GROUPS}, expected(data)
    said = {row['representativeDocumentId']: row for row in out['clusters']}
    checks['group'].append(len(out['clusters']) == len(said) == len(groups) == len({row['clusterId'] for row in out['clusters']}))
    names = {}
    for group in groups:
        row = said.get(group['reports'][0]['documentId'], {})
        names[row.get('clusterId')] = group
        checks['group'] += [row.get('selectedVersions') == group['reports'], row.get('firstPublishedAt') == group['first'], row.get('issuerIds') == sorted(group['companies']),
                            row.get('sourceIds') == sorted(group['sources']), row.get('status') == group['status']]
    for company, row in zip(data['issuerIds'], out['signals']):
        mine, own = signal_of(company, groups, data)
        checks['signal'] += [row.get(key) == value for key, value in own.items()]
        behind = [names.get(part['clusterId']) for part in row['attribution']]
        checks['attribution'].append(len(behind) == len(mine) and all(any(group is other for other in behind) for group in mine))
        for part, group in zip(row['attribution'], behind):
            checks['attribution'].append(group is not None and part['documentIds'] == [report['documentId'] for report in group['reports']] and part['sourceIds'] == sorted(group['sources'])
                                         and group['label'] is not None and (part['label'], part['score']) == (group['label'][0], fraction(group['label'][1])))
            checks['attribution'].append(part['weight'] == {'numerator': '1', 'denominator': str(len(mine))})
        if mine:
            total = sum(F(int(part['score']['numerator']), int(part['score']['denominator'])) * F(int(part['weight']['numerator']), int(part['weight']['denominator'])) for part in row['attribution'])
            checks['attribution'].append(fraction(total) == row['signal'])
    first = [(group['reports'][0]['documentId'], group['reports'][0]['versionId']) for group in groups]
    copies = [(row['documentId'], row['versionId']) for group in groups for row in group['reports'][1:]]
    away = {row['documentId'] for row in left_out}
    counts = {'supplied': len(label), 'used': sum(key in label for key in first), 'ignoredDuplicateMember': sum(key in label for key in copies), 'ignoredExcludedDocument': sum(key[0] in away for key in label)}
    counts['ignoredNonSelectedVersion'] = 2 * counts['supplied'] - sum(counts.values())
    checks['exclusion'] += [out['excludedDocuments'] == left_out, *(out['labelAudit'].get(key) == value for key, value in counts.items())]
    return checks


def grid_input(base, grid, collection, setting):
    start = datetime.strptime(grid['start'], FORM).replace(tzinfo=timezone.utc)
    at = lambda hour: (start + timedelta(hours=hour)).strftime(FORM)
    documents, labels = [], []
    for k, (source, companies, licensed, versions) in enumerate(collection['reports']):
        documents.append({'documentId': f'report-{k}', 'issuerIds': [f'COMPANY-{n}' for n in companies], 'sourceId': f'source-{source}', 'kind': 'news', 'firstPublishedAt': at(versions[0][0]), 'license': {'licensed': licensed},
                          'versions': [{'versionId': f'v{j}', 'publishedAt': at(hour), 'text': grid['texts'][text]} for j, (hour, text, _, _) in enumerate(versions)]})
        labels += [{'documentId': f'report-{k}', 'versionId': f'v{j}', 'label': ('negative', 'neutral', 'positive')[name], 'score': score, 'classifierId': 'made-up', 'classifierVersion': '1'}
                   for j, (_, _, name, score) in enumerate(versions) if name is not None]
    return {**copy.deepcopy(base), **{key: setting[key] for key in ('lookbackHours', 'maxStaleHours', 'agreementThreshold', 'horizonDays')}, 'decisionTime': at(setting['decisionHour']),
            'issuerIds': [f'COMPANY-{n}' for n in range(grid['companies'])], 'documents': documents, 'labels': labels}


def refusal_input(base, row):
    data = copy.deepcopy(base)

    def parent(path):
        at = data
        for step in path[:-1]:
            at = at[step]
        return at
    for path, value in row['set']:
        parent(path)[path[-1]] = copy.deepcopy(value)
    for path in row['remove']:
        del parent(path)[path[-1]]
    return data


def unordered(out):
    """An answer without the order in which reports and companies were given."""
    return {**{k: v for k, v in out.items() if k != 'configurationSha256'}, 'signals': sorted(out['signals'], key=lambda row: row['issuerId']), 'excludedDocuments': sorted(out['excludedDocuments'], key=lambda row: row['documentId'])}


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    refused = {case['id'] for case in spec['cases'] if any(check['path'] in ('errorCode', 'code') for check in case['checks'])}
    executions = [(case['input'], observed[case['id']]) for case in spec['cases'] if case['id'] not in refused]
    order = later = with_later = points = 0
    for parts in product(grid['collections'], grid['settings']):
        data = grid_input(base, grid, *parts)
        out = run(data)
        executions.append((data, out))
        points += 1
        # An answer without signals is never right here.
        turned = run({**data, **{key: data[key][::-1] for key in ('documents', 'labels', 'issuerIds')}})
        order += 'signals' not in out or 'signals' not in turned or unordered(turned) != unordered(out)
        late = {(item['documentId'], row['versionId']) for item in data['documents'] for row in item['versions'] if row['publishedAt'] > data['decisionTime']}
        if late:
            with_later += 1
            other = {**data, 'documents': [{**item, 'versions': [{**row, 'text': 'Alfa wins an order'} if (item['documentId'], row['versionId']) in late else row for row in item['versions']]} for item in data['documents']],
                     'labels': [{**row, 'label': 'positive', 'score': '1'} if (row['documentId'], row['versionId']) in late else row for row in data['labels']]}
            changed = run(other)
            later += 'signals' not in out or any(changed.get(key) != out[key] for key in ('signals', 'clusters', 'labelAudit', 'excludedDocuments'))
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    status, wrong, compared = 0, dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0)
    computed = reports = found = copies = signals = 0
    for data, out in executions:
        if 'signals' not in out:
            status += 1
            continue
        status += not belongs(data, out)
        computed += 1
        reports += len(data['documents'])
        found += len(out['clusters'])
        copies += sum(len(row['selectedVersions']) - 1 for row in out['clusters'])
        signals += sum(row['signal'] is not None for row in out['signals'])
        for name, agreements in compare(data, out).items():
            wrong[name] += agreements.count(False)
            compared[name] += len(agreements)
    return [
        metric('status-mismatch-count', status, 'executions', len(executions)),
        *[metric(f'{group}-mismatch-count', wrong[group], 'fields', compared[group]) for group in GROUPS],
        metric('list-order-mismatch-count', order, 'executions', points),
        metric('later-text-mismatch-count', later, 'executions', with_later),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('report-count', reports, 'reports'),
        metric('group-count', found, 'groups'),
        metric('copy-count', copies, 'reports'),
        metric('signal-count', signals, 'signals'),
        unavailable('macro-f1', 'fraction'),
        unavailable('information-coefficient', 'correlation'),
    ]
