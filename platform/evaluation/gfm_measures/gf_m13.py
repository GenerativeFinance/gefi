"""GF-M13 (#126): document texts read sign by sign, values in whole numbers, and every comparison made again.

A number is held as (digits, decimals): 1,050.01 is (105001, 2). Days are counted. No engine module is imported.
"""
import copy
from datetime import date, timedelta
from fractions import Fraction as F
from itertools import product
import unicodedata

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('status', 'reading', 'check', 'difference', 'queue', 'document', 'count')
ORDER = ('commercial_invoice', 'bill_of_lading', 'letter_of_credit', 'inspection_certificate')
MONTHS = ('JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC')
DIGITS, LETTERS = '0123456789', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
LARGEST = 10 ** 30


def only(text, signs):
    return bool(text) and all(sign in signs for sign in text)


def share(value):
    value = F(value)
    return {'numerator': str(value.numerator), 'denominator': str(value.denominator)}


def kind_of(field):
    if field == 'amount' or field == 'quantity':
        return 'money' if field == 'amount' else 'quantity'
    return 'date' if field.endswith('Date') else 'code' if field.startswith('port') or field.endswith('Number') else 'party'


def number(text):
    """(digits, decimals), or None when the text is no number or its groups are wrong"""
    whole, point, part = text.partition('.')
    if point and not only(part, DIGITS):
        return None
    first, *others = whole.split(',')
    if not only(first, DIGITS) or any(len(group) != 3 or not only(group, DIGITS) for group in others):
        return None
    if others and (len(first) > 3 or first[0] == '0'):
        return None
    return int(first + ''.join(others) + part), len(part)


def decimal(digits, places):
    """the shortest text of a number"""
    text = str(digits).rjust(places + 1, '0')
    if not places:
        return text
    return (text[:-places] + '.' + text[-places:]).rstrip('0').rstrip('.')


def read_money(text, tables):
    text = text.strip().upper()
    if only(text[:3], LETTERS) and len(text[:3]) == 3:
        currency, amount = text[:3], text[3:].removeprefix(' ')
    else:
        currency, amount = text[-3:], text[:-3].removesuffix(' ')
    found = number(amount)
    if not only(currency, LETTERS) or found is None:
        return None, 'unparseable'
    if currency not in tables['currencyMinorDigits']:
        return None, 'undeclared_currency'
    digits, places = found
    allowed = tables['currencyMinorDigits'][currency]
    if places > allowed:
        return None, 'excess_precision'
    minor = digits * 10 ** (allowed - places)
    return {'text': f'{currency}:{minor}', 'value': F(minor), 'currency': currency, 'shown': {'currency': currency, 'amountMinor': str(minor)}}, None


def read_quantity(text, tables):
    text, unit = text.strip(), ''
    while text and text[-1].upper() in LETTERS:
        text, unit = text[:-1], text[-1].upper() + unit
    found = number(text.removesuffix(' '))
    if not unit or len(unit) > 10 or found is None:
        return None, 'unparseable'
    if unit not in tables['quantityUnits']:
        return None, 'undeclared_unit'
    many, places = number(tables['quantityUnits'][unit])
    digits, own = found[0] * many, found[1] + places
    return {'text': decimal(digits, own), 'value': F(digits, 10 ** own), 'shown': {'unit': unit, 'baseQuantity': decimal(digits, own)}}, None


def read_date(text, _):
    text = text.strip().upper()
    for sign in '/.':
        parts = text.replace('.', '/').split('/') if sign in text else []
        if len(parts) == 3 and all(only(p, DIGITS) and len(p) <= most for p, most in zip(parts, (4, 2, 4))):
            return None, 'ambiguous_date_format'
    if only(text, DIGITS) and len(text) == 8:
        parts = text[:4], text[4:6], text[6:]
    elif len(text) == 10 and text[4] == text[7] == '-':
        parts = text[:4], text[5:7], text[8:]
    else:
        left, right = text[:-9], text[-9:]
        if len(text) not in (10, 11) or right[0] not in ' -' or right[4] not in ' -' or right[1:4] not in MONTHS:
            return None, 'unparseable'
        parts = right[5:], str(MONTHS.index(right[1:4]) + 1), left
    if not all(only(part, DIGITS) for part in parts):
        return None, 'unparseable'
    try:
        found = date(*map(int, parts))
    except ValueError:
        return None, 'unparseable'
    return {'text': str(found), 'value': found.toordinal(), 'shown': {'date': str(found)}}, None


def read_party(text, tables):
    plain = ''.join(sign for sign in unicodedata.normalize('NFKD', text) if unicodedata.category(sign) != 'Mn').upper()
    if not plain.isascii():
        return None, 'unsupported_characters'
    words = ''.join(sign if sign in DIGITS + LETTERS else ' ' for sign in plain).split()
    while words and words[-1] in tables['partySuffixes']:
        words = words[:-1]
    return ({'text': ' '.join(words), 'value': None, 'shown': {'name': ' '.join(words)}}, None) if words else (None, 'unparseable')


def read_code(text, _):
    text = ''.join(text.split()).upper()
    fine = only(text, DIGITS + LETTERS + '/.-') and text[0] in DIGITS + LETTERS and len(text) <= 64
    return ({'text': text, 'value': None, 'shown': {'code': text}}, None) if fine else (None, 'unparseable')


READ = {'money': read_money, 'quantity': read_quantity, 'date': read_date, 'party': read_party, 'code': read_code}


def expected(data):
    last, least = date.fromisoformat(data['informationCutoff']), F(data['minConfidence'])
    documents = sorted(data['documents'], key=lambda d: ORDER.index(d['documentType']))
    here = [d for d in documents if date.fromisoformat(d['receivedDate']) <= last]
    values, rows = {}, []
    for document in here:
        for field in sorted(document['fields'], key=lambda f: f['field']):
            kind = kind_of(field['field'])
            found, why = READ[kind](field['rawValue'], data)
            assert not found or kind != 'money' or found['value'] < LARGEST
            reasons = [why] * bool(why) + ['low_confidence'] * (F(field['confidence']) < least)
            row = {'documentId': document['documentId'], 'documentType': document['documentType'], 'field': field['field'], 'kind': kind, 'rawValue': field['rawValue'], 'confidence': share(field['confidence']), 'source': field['source'],
                   'status': 'review' if reasons else 'accepted', 'reviewReasons': reasons, 'canonical': found and found['text']}
            rows.append((row, found and found['shown']))
            values[document['documentType'], field['field']] = row, found
    kinds, name = {d['documentType'] for d in here}, f"{data['ruleSet']['ruleSetId']}@{data['ruleSet']['version']}#"
    checks = []
    for rule in data['ruleSet']['checks']:
        why, sides = [], []
        for part in ('left', 'right'):
            document, field = rule[part]['documentType'], rule[part]['field']
            row, found = values.get((document, field), (None, None))
            if document not in kinds:
                why.append(f'missing_document:{document}')
            elif row is None:
                why.append(f'missing_field:{document}.{field}')
            elif row['reviewReasons']:
                why.append(f'field_under_review:{document}.{field}')
            sides.append((row, found))
        out = {'ruleId': rule['ruleId'], 'citation': name + rule['ruleId'], 'type': rule['type'], 'deviation': None, 'reasons': why, 'status': 'review_required',
               **{part: row and {k: row[k] for k in ('documentId', 'field', 'canonical', 'source')} for part, (row, _) in zip(('left', 'right'), sides)}}
        if not why:
            (_, a), (_, b) = sides
            if rule['type'] == 'equal':
                why = [] if a['text'] == b['text'] else ['values_differ']
            elif rule['type'] == 'not_after':
                out['daysAfter'] = a['value'] - b['value']
                why = ['date_after_limit'] if out['daysAfter'] > rule['tolerance']['days'] else []
            elif a.get('currency') != b.get('currency'):
                why = ['currency_mismatch']
            else:
                down, up = b['value'] - b['value'] * F(rule['tolerance']['lower']), b['value'] + b['value'] * F(rule['tolerance']['upper'])
                out.update(bounds={'lower': share(down), 'upper': share(up)}, deviation=share(a['value'] / b['value'] - 1) if b['value'] else None)
                why = ['below_tolerance'] if a['value'] < down else ['above_tolerance'] if a['value'] > up else []
            out.update(reasons=why, status='discrepancy' if why else 'consistent')
        checks.append(out)
    needed = data['requiredDocuments']
    missing = [kind for kind in ORDER if kind in needed['documentTypes'] and kind not in kinds]
    found = [{'ruleId': needed['ruleId'], 'citation': name + needed['ruleId'], 'kind': 'missing_required_document', 'documentType': kind, 'reasons': ['missing_document']} for kind in missing]
    found += [{'ruleId': c['ruleId'], 'citation': c['citation'], 'kind': c['type'], 'documentType': None, **{k: c[k] for k in ('reasons', 'left', 'right', 'deviation')}} for c in checks if c['status'] == 'discrepancy']
    queue = [{'item': 'field', 'documentId': r['documentId'], 'field': r['field'], 'reasons': r['reviewReasons'], 'source': r['source']} for r, _ in rows if r['reviewReasons']]
    queue += [{'item': 'check', 'ruleId': c['ruleId'], 'reasons': c['reasons']} for c in checks if c['status'] == 'review_required']
    later = sorted(d['documentId'] for d in documents if d not in here)
    doubts = sum(bool(r['reviewReasons']) for r, _ in rows)
    return {'rows': rows, 'checks': checks, 'queue': queue, 'found': sorted(found, key=lambda d: (d['ruleId'], d['documentType'] or '')), 'result': 'discrepancies_found' if found else 'review_required' if queue else 'no_discrepancy_detected',
            'documents': [[{k: d[k] for k in ('documentId', 'documentType', 'pageCount', 'receivedDate')} for d in here], missing, {'count': len(later), 'documentIds': later}],
            'counts': {'fields': len(rows), 'accepted': len(rows) - doubts, 'review': doubts, 'checks': len(checks), 'consistent': sum(c['status'] == 'consistent' for c in checks), 'discrepancies': len(found), 'reviewItems': len(queue)}}


def compare(data, out):
    checks, mine = {name: [] for name in GROUPS}, expected(data)
    checks['status'].append((out['computationStatus'], out['bundleId'], out['informationCutoff'], out['ruleSet'], out['minConfidence'], out['exportStatus'], out['extraction']) ==
                            ('computed_provisional', data['bundleId'], data['informationCutoff'], {k: data['ruleSet'][k] for k in ('ruleSetId', 'version')}, share(data['minConfidence']), 'requires_reviewer_approval', 'caller_supplied_not_performed'))
    checks['reading'].append(len(out['fields']) == len(mine['rows']))
    for said, (row, shown) in zip(out['fields'], mine['rows']):
        checks['reading'] += [said[key] == value for key, value in row.items()]
        checks['reading'].append((said['normalised'] is None) == (shown is None) and all(said['normalised'].get(key) == value for key, value in (shown or {}).items()))
    checks['check'].append(len(out['checks']) == len(mine['checks']))
    for said, row in zip(out['checks'], mine['checks']):
        checks['check'] += [set(said) == set(row), *(said.get(key) == value for key, value in row.items())]
    checks['difference'] += [out['discrepancies'] == mine['found'], out['bundleStatus'] == mine['result']]
    checks['queue'].append(out['reviewQueue'] == mine['queue'])
    checks['document'] += [[out['documents'], out['missingDocuments'], out['withheldAfterCutoff']][k] == mine['documents'][k] for k in range(3)]
    checks['count'] += [out['counts'][key] == value for key, value in mine['counts'].items()]
    return checks


def grid_input(base, grid, bundle, setting):
    last = date.fromisoformat(grid['lastDay'])
    return {**copy.deepcopy(base), 'bundleId': bundle['id'], 'informationCutoff': grid['lastDay'], **{k: copy.deepcopy(setting[k]) for k in ('minConfidence', 'currencyMinorDigits', 'quantityUnits', 'partySuffixes')},
            'requiredDocuments': {'ruleId': 'needed', 'documentTypes': list(setting['requiredTypes'])}, 'ruleSet': {'ruleSetId': 'grid', 'version': 'v1', 'checks': copy.deepcopy(setting['checks'])},
            'documents': [{'documentId': f'd-{place}', 'documentType': kind, 'receivedDate': str(last - timedelta(days=before)), 'pageCount': 2, 'fields': [
                {'field': field, 'rawValue': grid['texts'][kind_of(field)][text], 'confidence': sure, 'source': {'page': 1 + k % 2, 'bbox': ['0.1', f'0.{k + 1}0', '0.9', f'0.{k + 1}5']}} for k, (field, text, sure) in enumerate(fields)]}
                for place, (kind, before, fields) in enumerate(bundle['documents'])]}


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
    order = later = with_later = points = 0
    for parts in product(grid['bundles'], grid['settings']):
        data = grid_input(base, grid, *parts)
        out = run(data)
        executions.append((data, out))
        points += 1
        # An answer without checks is never right here.
        fine = 'checks' in out
        turned = [{**d, 'fields': d['fields'][::-1]} for d in data['documents'][::-1]]
        order += not fine or answer(run({**data, 'documents': turned})) != answer(out)
        other = [{**d, 'fields': [{**f, 'rawValue': 'other'} for f in d['fields']]} if d['receivedDate'] > data['informationCutoff'] else d for d in data['documents']]
        if other != data['documents']:
            with_later += 1
            later += not fine or answer(run({**data, 'documents': other})) != answer(out)
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0)
    computed = texts = doubts = comparisons = found = 0
    for data, out in executions:
        if 'checks' not in out:
            wrong['status'] += 1
            compared['status'] += 1
            continue
        computed += 1
        texts += len(out['fields'])
        doubts += sum(row['status'] == 'review' for row in out['fields'])
        comparisons += len(out['checks'])
        found += sum(row['status'] == 'discrepancy' for row in out['checks'])
        for name, agreements in compare(data, out).items():
            wrong[name] += agreements.count(False)
            compared[name] += len(agreements)
    return [
        metric('status-mismatch-count', wrong['status'], 'executions', compared['status']),
        *[metric(f'{group}-mismatch-count', wrong[group], 'fields', compared[group]) for group in GROUPS[1:]],
        metric('list-order-mismatch-count', order, 'executions', points),
        metric('later-document-mismatch-count', later, 'executions', with_later),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('read-text-count', texts, 'texts'),
        metric('texts-left-to-a-person-count', doubts, 'texts'),
        metric('comparison-count', comparisons, 'comparisons'),
        metric('found-difference-count', found, 'comparisons'),
        unavailable('page-reading-accuracy', 'ratio'),
    ]
