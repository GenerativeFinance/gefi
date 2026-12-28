"""GF-M03 (#116): texts read sign by sign, terms looked up word by word, and every count and share made again.

No search pattern is used and no engine module is imported. A word is a run of letters A to Z, hyphens and apostrophes that
begins with a letter. A sentence ends after . ! or ? and closing signs before a space, or at an empty line.
"""
import copy
from fractions import Fraction as F
from itertools import product

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('status', 'section', 'passage', 'term', 'count', 'share', 'comparison')
KINDS = ('positive', 'negative', 'uncertainty', 'litigious', 'forward_looking')
ALPHABET = 'abcdefghijklmnopqrstuvwxyz'
CLOSING = '"\')]\u201d\u2019'


def rounded(value):
    """12 decimals, half to even"""
    if value is None:
        return None
    whole = round(F(value) * 10 ** 12)
    digits = str(abs(whole)).rjust(13, '0')
    return '-' * (whole < 0) + digits[:-12] + '.' + digits[-12:]


def cuts(text):
    """The places after which a sentence is over."""
    at = 0
    while at < len(text):
        after = at + 1
        if text[at] in '.!?':
            closing = False
            # Closing signs end the run of end signs, and another end sign begins a new run right after them.
            while after < len(text) and (text[after] in CLOSING or text[after] in '.!?' and not closing):
                closing = closing or text[after] in CLOSING
                after += 1
            if after == len(text) or text[after].isspace():
                yield after
        elif text[at] == '\n':
            while after < len(text) and text[after] in ' \t\r':
                after += 1
            if after < len(text) and text[after] == '\n':
                after += 1
                yield after
            else:
                after = at + 1
        at = after
    yield len(text)


def passages(text):
    begin = 0
    for cut in cuts(text):
        first, last = begin, cut
        while first < last and text[first].isspace():
            first += 1
        while last > first and text[last - 1].isspace():
            last -= 1
        if first < last:
            yield first, last
        begin = cut


def words(text, first, last):
    out, at = [], first
    while at < last:
        after = at
        if text[at].lower() in ALPHABET and text[at].isascii():
            while after < last and (text[after].isascii() and text[after].lower() in ALPHABET or text[after] in "-'\u2019"):
                after += 1
            out.append((at, after, text[at:after].lower().replace('\u2019', "'")))
        at = max(after, at + 1)
    return out


def terms(text, first, last, lists, negations, window):
    found, said, free = [], words(text, first, last), 0
    for at in range(len(said)):
        if at < free:
            continue
        fits = [(len(term.split(' ')), kind, term) for kind in KINDS for term in lists[kind] if [w for _, _, w in said[at:at + len(term.split(' '))]] == term.split(' ')]
        if fits:
            size, kind, term = max(fits)
            turned = kind == 'positive' and bool({w for _, _, w in said[max(0, at - window):at]} & negations)
            a, b = said[at][0], said[at + size - 1][1]
            found.append({'start': a, 'end': b, 'term': term, 'category': 'negative' if turned else kind, 'negated': turned, 'quote': text[a:b]})
            free = at + size
    return len(said), found


def unread(text, filing, language):
    if filing['language'] != language:
        return 'UNSUPPORTED_LANGUAGE'
    if not text.strip():
        return 'EMPTY_TEXT'
    if 100 * sum(sign == '\ufffd' or sign < ' ' and sign not in '\n\r\t' for sign in text) > len(text):
        return 'MALFORMED_TEXT'
    letters, signs = sum(map(str.isalpha, text)), len(text.strip().replace(' ', ''))
    return 'LOW_QUALITY_SCAN' if filing['sourceFormat'] == 'ocr_text' and 2 * letters < signs else None


def reading(filing, data):
    lists, negations = data['lexicon']['categories'], {word for word in data['lexicon']['negations'] if ' ' not in word}
    sections, shown, hits, count, said, used = [], [], [], dict.fromkeys(KINDS, 0), 0, 0
    for section in filing['sections']:
        text = section['text']
        why = unread(text, filing, data['lexicon']['language'])
        if why:
            sections.append({'sectionId': section['id'], 'status': 'abstained', 'reason': why})
            continue
        here, before = 0, len(shown)
        for first, last in passages(text):
            many, found = terms(text, first, last, lists, negations, data['negationWindow'])
            of = {kind: len([1 for hit in found if hit['category'] == kind]) for kind in KINDS}
            here += many
            count = {kind: count[kind] + of[kind] for kind in KINDS}
            hits += found
            marks = ['tone_positive'] * (of['positive'] > of['negative']) + ['tone_negative'] * (of['negative'] > of['positive']) + ['risk'] * (of['uncertainty'] + of['litigious'] > 0) + ['forward_looking'] * (of['forward_looking'] > 0)
            shown += [({'sectionId': section['id'], 'start': first, 'end': last, 'label': mark, 'quote': text[first:last]}, found) for mark in marks]
        said += here
        used += len(text)
        sections.append({'sectionId': section['id'], 'status': 'measured', 'words': here, 'spans': len(shown) - before})
    both, length = count['positive'] + count['negative'], sum(len(s['text']) for s in filing['sections'])
    return {'sections': sections, 'shown': shown, 'hits': hits, 'count': count, 'words': said, 'read': any('words' in s for s in sections), 'tone': F(count['positive'] - count['negative'], both) if both else None, 'used': F(used, length) if length else None}


def expected(data):
    now, filing = reading(data['filing'], data), data['filing']
    foreign = [p for p in data['previousFilings'] if p['issuerId'] != filing['issuerId']]
    late = [p for p in data['previousFilings'] if p not in foreign and p['publishedAt'] >= filing['publishedAt']]
    fit = sorted((p for p in data['previousFilings'] if p not in foreign and p not in late), key=lambda p: (p['publishedAt'], p['version'], p['id']))
    against = None
    if fit:
        old = reading(fit[-1], data)
        against = {**{key: fit[-1][name] for key, name in (('filingId', 'id'), ('version', 'version'), ('publishedAt', 'publishedAt'))}, 'relation': 'amendment' if fit[-1]['id'] == filing['id'] else 'prior_filing',
                   'status': 'measured' if old['read'] else 'abstained', 'termCountChange': {kind: now['count'][kind] - old['count'][kind] for kind in KINDS} if now['read'] and old['read'] else None,
                   'netToneChange': None if now['tone'] is None or old['tone'] is None else rounded(now['tone'] - old['tone'])}
    return now, against, {'futureOrSimultaneous': len(late), 'otherIssuer': len(foreign)}


def compare(data, out):
    checks, (mine, against, excluded) = {name: [] for name in GROUPS}, expected(data)
    filing, sums = data['filing'], out['aggregates']
    checks['status'].append((out['computationStatus'], out['measurementStatus'], out['filing'], out['lexicon'], out['classProbabilities']) ==
                            ('completed', 'measured' if mine['read'] else 'abstained', {k: v for k, v in filing.items() if k != 'sections'}, {k: data['lexicon'][k] for k in ('id', 'version')}, None))
    checks['section'] += [len(out['sections']) == len(mine['sections']), *(a == b for a, b in zip(out['sections'], mine['sections']))]
    checks['passage'].append(len(out['spans']) == len(mine['shown']))
    for said, (passage, found) in zip(out['spans'], mine['shown']):
        checks['passage'] += [said[key] == value for key, value in passage.items()]
        checks['term'] += [len(said['evidence']) == len(found), *(a == b for a, b in zip(said['evidence'], found))]
    checks['count'] += [sums['termCounts'] == mine['count'], sums['words'] == mine['words']]
    checks['share'] += [sums['netTone'] == rounded(mine['tone']), sums['sourceCoverage'] == rounded(mine['used']),
                        sums['per1000Words'] == ({kind: rounded(F(1000 * n, mine['words'])) for kind, n in mine['count'].items()} if mine['words'] else None)]
    checks['comparison'] += [out['previousComparison'] == against, out['previousExcluded'] == excluded]
    return checks


def grid_input(base, grid, filing, setting):
    def said(number):
        return ''.join(grid['pieces'][piece] + grid['stops'][stop] for piece, stop in grid['texts'][number]['words'])

    def section(place, number):
        text = said(number)
        return {'id': f's{place}', 'title': 'Made-up section', 'text': '\ufffd' * (len(text) // grid['damagedOneIn'] + 1) + text if place in filing['damaged'] else text}
    return {**copy.deepcopy(base), 'negationWindow': setting['window'], 'lexicon': {'id': 'grid', 'version': '1', 'language': 'en', 'categories': copy.deepcopy(setting['categories']), 'negations': list(setting['negations'])},
            'filing': {'id': filing['id'], 'issuerId': 'acme', 'version': 3, 'language': filing['language'], 'publishedAt': grid['publishedAt'], 'sourceFormat': filing['format'], 'sections': [section(*row) for row in enumerate(filing['sections'])]},
            'previousFilings': [{'id': i, 'issuerId': company, 'version': version, 'language': language, 'publishedAt': at, 'sourceFormat': 'text', 'sections': [{'id': 's0', 'title': 'Made-up section', 'text': said(number)}]}
                                for i, version, company, at, language, number in filing['previous']]}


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
    for parts in product(grid['filings'], grid['settings']):
        data = grid_input(base, grid, *parts)
        out = run(data)
        executions.append((data, out))
        points += 1
        # An answer without passages is never right here.
        fine = 'spans' in out
        turned = {**data, 'previousFilings': data['previousFilings'][::-1], 'lexicon': {**data['lexicon'], 'categories': {k: v[::-1] for k, v in data['lexicon']['categories'].items()}, 'negations': data['lexicon']['negations'][::-1]}}
        order += not fine or answer(run(turned)) != answer(out)
        other = [{**p, 'sections': [{**s, 'text': 'A loss.'} for s in p['sections']]} if p['issuerId'] != 'acme' or p['publishedAt'] >= data['filing']['publishedAt'] else p for p in data['previousFilings']]
        if other != data['previousFilings']:
            with_later += 1
            later += not fine or answer(run({**data, 'previousFilings': other})) != answer(out)
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0)
    computed = shown = found = turned_words = 0
    for data, out in executions:
        if 'spans' not in out:
            wrong['status'] += 1
            compared['status'] += 1
            continue
        computed += 1
        hits = expected(data)[0]['hits']
        shown += len(out['spans'])
        found += len(hits)
        turned_words += sum(hit['negated'] for hit in hits)
        for name, agreements in compare(data, out).items():
            wrong[name] += agreements.count(False)
            compared[name] += len(agreements)
    return [
        metric('status-mismatch-count', wrong['status'], 'executions', compared['status']),
        *[metric(f'{group}-mismatch-count', wrong[group], 'fields', compared[group]) for group in GROUPS[1:]],
        metric('list-order-mismatch-count', order, 'executions', points),
        metric('later-filing-mismatch-count', later, 'executions', with_later),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('passage-count', shown, 'passages'),
        metric('term-count', found, 'terms'),
        metric('negated-term-count', turned_words, 'terms'),
        unavailable('agreement-with-human-readers', 'ratio'),
    ]
