"""GF-M03 filing language measurement: offset-preserving lexicon spans with explicit abstention.

Supported subset: plain-text filing sections, a caller-versioned lexicon in one
language, sentence spans, single- or multi-word terms and a fixed negation
window that flips positive terms. This measures language in the document; it
is not a learned classifier, produces no calibrated probabilities and makes no
claim about future returns.
"""
import re
from fractions import Fraction as F
from .cash import NumericalError
from .reference_common import fields, identity, metadata, blocked, integer
from .forecast_common import utc, rows, choice, text, registration, evaluation_meta

VERSION = 'filing-sentiment-1.0.0'
CATEGORIES = ('positive', 'negative', 'uncertainty', 'litigious', 'forward_looking')
LABELS = ('tone_positive', 'tone_negative', 'risk', 'forward_looking')
TOKEN = re.compile(r"[A-Za-z][A-Za-z'-]*")
SENTENCE = re.compile(r'[^.!?]*[.!?]+|[^.!?]+$')


def _terms(words, field):
    out = []
    for i, w in enumerate(rows(words, field, 2000)):
        if not isinstance(w, str) or not re.fullmatch(r"[a-z][a-z' -]{0,63}", w) or w != w.strip() or '  ' in w:
            raise NumericalError('INVALID_TERM', f'{field}.{i}')
        out.append(tuple(w.split(' ')))
    return out


def lexicon(lex):
    fields(lex, 'id version language categories negations', 'lexicon')
    identity(lex['id'], 'lexicon.id'); identity(lex['version'], 'lexicon.version'); identity(lex['language'], 'lexicon.language')
    if not isinstance(lex['categories'], dict) or set(lex['categories']) != set(CATEGORIES):
        raise NumericalError('INPUT_FIELDS', 'lexicon.categories')
    terms, owner = {}, {}
    for cat in CATEGORIES:
        terms[cat] = _terms(lex['categories'][cat], f'lexicon.categories.{cat}')
        for t in terms[cat]:
            if t in owner:
                raise NumericalError('AMBIGUOUS_TERM', ' '.join(t))
            owner[t] = cat
    negations = {t[0] for t in _terms(lex['negations'], 'lexicon.negations') if len(t) == 1}
    return owner, negations


def quality(section_text, source_format):
    stripped = section_text.strip()
    if not stripped:
        return 'EMPTY_TEXT'
    bad = sum(1 for ch in section_text if ch == '�' or (ord(ch) < 32 and ch not in '\n\r\t'))
    if bad * 100 > len(section_text):
        return 'MALFORMED_TEXT'
    if source_format == 'ocr_text' and sum(ch.isalpha() for ch in stripped) * 2 < len(stripped.replace(' ', '')):
        return 'LOW_QUALITY_SCAN'
    return None


def section_spans(section_id, body, owner, negations, window):
    tokens = [(m.start(), m.end(), m.group().lower()) for m in TOKEN.finditer(body)]
    hits = []
    longest = max((len(t) for t in owner), default=1)
    i = 0
    while i < len(tokens):
        for n in range(min(longest, len(tokens) - i), 0, -1):
            key = tuple(tok[2] for tok in tokens[i:i + n])
            if key in owner:
                cat = owner[key]
                negated = cat == 'positive' and any(tok[2] in negations for tok in tokens[max(0, i - window):i])
                hits.append({'start': tokens[i][0], 'end': tokens[i + n - 1][1], 'term': ' '.join(key),
                             'category': 'negative' if negated else cat, 'negated': negated})
                i += n
                break
        else:
            i += 1
    spans = []
    for m in SENTENCE.finditer(body):
        lead = len(m.group()) - len(m.group().lstrip())
        start, end = m.start() + lead, m.end()
        while end > start and body[end - 1].isspace():
            end -= 1
        if end <= start:
            continue
        inside = [h for h in hits if start <= h['start'] and h['end'] <= end]
        count = {c: sum(1 for h in inside if h['category'] == c) for c in CATEGORIES}
        labels = []
        if count['positive'] > count['negative']:
            labels.append('tone_positive')
        elif count['negative'] > count['positive']:
            labels.append('tone_negative')
        if count['uncertainty'] or count['litigious']:
            labels.append('risk')
        if count['forward_looking']:
            labels.append('forward_looking')
        for label in labels:
            spans.append({'sectionId': section_id, 'start': start, 'end': end, 'label': label, 'quote': body[start:end],
                          'evidence': [dict(h, quote=body[h['start']:h['end']]) for h in inside]})
    return spans, hits, len(tokens)


def _filing(f, field):
    fields(f, 'id issuerId version language publishedAt sourceFormat sections', field)
    identity(f['id'], field + '.id'); identity(f['issuerId'], field + '.issuerId'); identity(f['language'], field + '.language')
    integer(f['version'], 1, 1000, field + '.version')
    choice(f['sourceFormat'], ('text', 'html_text', 'ocr_text'), field + '.sourceFormat')
    published = utc(f['publishedAt'], field + '.publishedAt')
    seen = set()
    for i, s in enumerate(rows(f['sections'], field + '.sections', 200, 1)):
        fields(s, 'id title text', f'{field}.sections.{i}')
        if identity(s['id'], f'{field}.sections.{i}.id') in seen:
            raise NumericalError('DUPLICATE_SECTION', f'{field}.sections.{i}.id')
        seen.add(s['id'])
        if not isinstance(s['title'], str) or not isinstance(s['text'], str) or len(s['text']) > 2_000_000:
            raise NumericalError('INVALID_TEXT', f'{field}.sections.{i}')
    return published


def measure(f, owner, negations, window, language):
    sections, spans, counts, words, total, covered = [], [], {c: 0 for c in CATEGORIES}, 0, 0, 0
    for s in f['sections']:
        total += len(s['text'])
        reason = 'UNSUPPORTED_LANGUAGE' if f['language'] != language else quality(s['text'], f['sourceFormat'])
        if reason:
            sections.append({'sectionId': s['id'], 'status': 'abstained', 'reason': reason})
            continue
        found, hits, n = section_spans(s['id'], s['text'], owner, negations, window)
        for sp in found:  # offset validity is an invariant, not a best effort
            if s['text'][sp['start']:sp['end']] != sp['quote']:
                raise NumericalError('OFFSET_INVARIANT', s['id'])
        spans += found
        words += n
        covered += len(s['text'])
        for h in hits:
            counts[h['category']] += 1
        sections.append({'sectionId': s['id'], 'status': 'measured', 'words': n, 'spans': len(found)})
    tone = counts['positive'] + counts['negative']
    measured = any(s['status'] == 'measured' for s in sections)
    return {'status': 'measured' if measured else 'abstained', 'sections': sections, 'spans': spans,
            'tone': F(counts['positive'] - counts['negative'], tone) if tone else None,
            'aggregates': {'termCounts': counts, 'words': words,
                           'netTone': text(F(counts['positive'] - counts['negative'], tone)) if tone else None,
                           'per1000Words': {c: text(F(1000 * v, words)) for c, v in counts.items()} if words else None,
                           'sourceCoverage': text(F(covered, total)) if total else None}}


def analyse_filing(c):
    fields(c, 'filing lexicon previousFilings negationWindow requestedAssurance', 'filingSentiment')
    meta = metadata(c, 'GF-M03', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    owner, negations = lexicon(c['lexicon'])
    window = integer(c['negationWindow'], 0, 10, 'negationWindow')
    published = _filing(c['filing'], 'filing')
    f = c['filing']
    result = measure(f, owner, negations, window, c['lexicon']['language'])
    candidates, excluded = [], {'futureOrSimultaneous': 0, 'otherIssuer': 0}
    for i, p in enumerate(rows(c['previousFilings'], 'previousFilings', 50)):
        when = _filing(p, f'previousFilings.{i}')
        if p['issuerId'] != f['issuerId']:
            excluded['otherIssuer'] += 1
        elif when >= published:
            excluded['futureOrSimultaneous'] += 1
        else:
            candidates.append((when, p['version'], i, p))
    comparison = None
    if candidates:
        _, _, _, prior = max(candidates)
        before = measure(prior, owner, negations, window, c['lexicon']['language'])
        a, b = result['aggregates'], before['aggregates']
        comparison = {'filingId': prior['id'], 'version': prior['version'], 'publishedAt': prior['publishedAt'],
                      'relation': 'amendment' if prior['id'] == f['id'] else 'prior_filing', 'status': before['status'],
                      'termCountChange': {k: a['termCounts'][k] - b['termCounts'][k] for k in CATEGORIES},
                      'netToneChange': None if result['tone'] is None or before['tone'] is None else text(result['tone'] - before['tone'])}
    return {**meta, 'computationStatus': 'completed', 'measurementStatus': result['status'],
            'filing': {k: f[k] for k in ('id', 'issuerId', 'version', 'language', 'publishedAt', 'sourceFormat')},
            'lexicon': {'id': c['lexicon']['id'], 'version': c['lexicon']['version']},
            'sections': result['sections'], 'spans': result['spans'], 'aggregates': result['aggregates'],
            'classProbabilities': None, 'calibrationStatus': 'unavailable_unscored_lexicon',
            'previousComparison': comparison, 'previousExcluded': excluded,
            'limitations': ['lexicon counts, not a validated classifier', 'no generated explanations', 'no return prediction']}


def _f1(tp, fp, fn):
    return F(2 * tp, 2 * tp + fp + fn) if tp + fp + fn else None


def evaluate_spans(c):
    """Issuer-separated, time-ordered span evaluation on annotated filings."""
    fields(c, 'registration documents', 'evaluation')
    docs = rows(c['documents'], 'documents', 10000, 2)
    parsed = []
    for i, d in enumerate(docs):
        fields(d, 'filingId issuerId publishedAt split abstained sectionLengths predicted gold', f'documents.{i}')
        identity(d['filingId']); identity(d['issuerId'])
        when = utc(d['publishedAt'], f'documents.{i}.publishedAt')
        choice(d['split'], ('train', 'test'), f'documents.{i}.split')
        if type(d['abstained']) is not bool or not isinstance(d['sectionLengths'], dict):
            raise NumericalError('INPUT_FIELDS', f'documents.{i}')
        for side in ('predicted', 'gold'):
            for j, s in enumerate(rows(d[side], f'documents.{i}.{side}', 10000)):
                fields(s, 'sectionId start end label', f'documents.{i}.{side}.{j}')
                length = d['sectionLengths'].get(s['sectionId'])
                if type(s['start']) is not int or type(s['end']) is not int or type(length) is not int or not 0 <= s['start'] < s['end'] <= length:
                    raise NumericalError('INVALID_OFFSET', f'documents.{i}.{side}.{j}')
                choice(s['label'], LABELS, f'documents.{i}.{side}.{j}.label')
        parsed.append((when, d))
    train = [(w, d) for w, d in parsed if d['split'] == 'train']
    test = [(w, d) for w, d in parsed if d['split'] == 'test']
    if not train or not test:
        raise NumericalError('SPLIT_REQUIRED', 'documents.split')
    if {d['issuerId'] for _, d in train} & {d['issuerId'] for _, d in test}:
        raise NumericalError('ISSUER_LEAKAGE', 'documents.issuerId')
    if max(w for w, _ in train) >= min(w for w, _ in test):
        raise NumericalError('FUTURE_FILING_IN_TRAINING', 'documents.publishedAt')
    registration(c['registration'], [w for w, _ in test])
    per_label = {label: [0, 0, 0] for label in LABELS}
    abstained = 0
    covered = total = 0
    for _, d in test:
        total += sum(d['sectionLengths'].values())
        if d['abstained']:
            abstained += 1
            pred = set()
        else:
            covered += sum(d['sectionLengths'].values())
            pred = {(s['sectionId'], s['start'], s['end'], s['label']) for s in d['predicted']}
        gold = {(s['sectionId'], s['start'], s['end'], s['label']) for s in d['gold']}
        for label in LABELS:
            p = {x for x in pred if x[3] == label}; g = {x for x in gold if x[3] == label}
            per_label[label][0] += len(p & g); per_label[label][1] += len(p - g); per_label[label][2] += len(g - p)
    micro = [sum(v[i] for v in per_label.values()) for i in range(3)]
    scores = {label: _f1(*v) for label, v in per_label.items()}
    present = [v for v in scores.values() if v is not None]
    return {**evaluation_meta('GF-M03', 'filing-sentiment-evaluation-1.0.0'), 'registrationId': c['registration']['id'],
            'testDocuments': len(test), 'spanF1': text(_f1(*micro)),
            'macroF1': text(sum(present, F(0)) / len(present)) if present else None,
            'perLabelF1': {k: text(v) for k, v in scores.items()},
            'abstentionRate': text(F(abstained, len(test))),
            'sourceCoverage': text(F(covered, total)) if total else None,
            'calibration': {'status': 'unavailable', 'reason': 'UNSCORED_LEXICON'},
            'scope': 'exact span-and-label match; downstream return prediction requires its own experiment'}
