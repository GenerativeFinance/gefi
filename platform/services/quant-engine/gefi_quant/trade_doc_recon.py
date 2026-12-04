"""GF-M13 deterministic trade-document field normalisation and cross-document reconciliation.

Extraction (OCR / document understanding) is not performed here: callers supply already extracted
fields with a per-field confidence and a source location (page + normalised bounding box). This
module normalises them deterministically, routes low-confidence or unparseable fields to review,
and reconciles invoice / bill of lading / letter of credit / inspection terms using a caller-declared,
versioned rule set with declared tolerances. Rule ids are cited as declared configuration only; no
UCP 600 / ISBP compliance determination, sanctions screening or goods classification is made.
"""
from fractions import Fraction as F
import re
import unicodedata
from .reference_common import fields, decimal, identity, ratio, metadata, blocked, integer, NumericalError
from .cash import day, format_money

VERSION = 'trade-doc-recon-1.0.0'
MODEL = 'GF-M13'
DOCUMENT_TYPES = ('commercial_invoice', 'bill_of_lading', 'letter_of_credit', 'inspection_certificate')
FIELD_KINDS = {'amount': 'money', 'applicant': 'party', 'beneficiary': 'party', 'shipper': 'party',
               'consignee': 'party', 'notifyParty': 'party', 'quantity': 'quantity', 'invoiceDate': 'date',
               'shipmentDate': 'date', 'latestShipmentDate': 'date', 'expiryDate': 'date',
               'inspectionDate': 'date', 'portOfLoading': 'code', 'portOfDischarge': 'code',
               'lcNumber': 'code', 'invoiceNumber': 'code', 'blNumber': 'code'}
CHECK_KINDS = {'equal': ('money', 'party', 'quantity', 'date', 'code'),
               'within_tolerance': ('money', 'quantity'), 'not_after': ('date',)}
MONTHS = {m: i + 1 for i, m in enumerate('JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split())}
MAX_MINOR = 10 ** 18
CONFIG_FIELDS = ('bundleId informationCutoff minConfidence currencyMinorDigits quantityUnits partySuffixes '
                 'requiredDocuments ruleSet documents requestedAssurance')
NUMBER = r'((?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?)'
UNITS = {'amount': 'integer minor units of the stated ISO currency (no FX applied)',
         'quantity': 'exact decimal in the declared base unit (rawQuantity * declared unit factor)',
         'date': 'ISO calendar date YYYY-MM-DD', 'confidence': 'caller-supplied extraction confidence in [0,1]',
         'bbox': 'normalised page coordinates [x0,y0,x1,y1] in [0,1], x0<x1, y0<y1',
         'tolerance': 'fraction of the right-hand (reference) value, exact ratio',
         'deviation': '(left - right) / right, exact ratio; null when right = 0',
         'rates': 'exact {numerator, denominator} ratios'}
RULES = {
    'pointInTime': 'documents with receivedDate > informationCutoff are withheld, counted and treated as absent',
    'reviewRouting': 'a field is accepted only if it normalises and confidence >= minConfidence; otherwise it is '
                     'routed to review with every applicable reason and never used in a check',
    'dateNormalisation': 'accepted: YYYY-MM-DD, YYYYMMDD, D[D] MON YYYY (space or hyphen); numeric '
                         'slash/dot forms are ambiguous_date_format; invalid calendar dates are unparseable',
    'moneyNormalisation': 'CCC amount or amount CCC; comma thousands groups must be exact; decimals beyond '
                          'declared minor digits are excess_precision (never rounded); undeclared currency is '
                          'routed to review; result in integer minor units',
    'quantityNormalisation': 'number followed by a declared unit token; base quantity = number * unit factor (exact)',
    'partyNormalisation': 'NFKD, combining marks removed, uppercase, non-alphanumerics to single spaces, '
                          'trailing declared legal-form suffix tokens removed; remaining non-ASCII is '
                          'unsupported_characters (no transliteration)',
    'codeNormalisation': 'uppercase, whitespace removed, must match [A-Z0-9][A-Z0-9/.-]{0,63}',
    'equal': 'canonical normalised values identical (money: same currency and minor amount)',
    'within_tolerance': 'same currency (money) and right*(1-lower) <= left <= right*(1+upper)',
    'not_after': 'left date <= right date + declared days',
    'checkPreconditions': 'missing document, missing field or field under review -> review_required (not consistent)',
    'requiredDocuments': 'each declared required type absent at cutoff is a discrepancy cited to the declared rule id',
    'bundleStatus': 'discrepancies_found if any discrepancy; else review_required if any review item; '
                    'else no_discrepancy_detected',
    'ordering': 'documents by declared type order; fields by name; checks in declared order; discrepancies by '
                '(ruleId, documentType)'}
LIMITATIONS = ['No OCR or document understanding is run; extraction quality is entirely caller-supplied.',
               'Rule ids are declared configuration; no UCP 600 / ISBP / legal compliance determination is made.',
               'No sanctions screening, goods classification or transliteration; non-Latin names go to review.',
               'Money is never converted between currencies; a currency mismatch is a discrepancy.',
               'A reviewer must resolve every review item before any export enters an operational workflow.']


def _err(code, field):
    raise NumericalError(code, field)


def decimal_text(value):
    """Exact decimal text for a Fraction whose denominator divides a power of ten; else n/d."""
    value = F(value)
    sign, n, d = ('-' if value < 0 else ''), abs(value.numerator), value.denominator
    for k in range(40):
        if (10 ** k) % d == 0:
            digits = str(n * (10 ** k) // d).zfill(k + 1)
            text = digits if k == 0 else digits[:-k] + '.' + digits[-k:]
            return sign + text
    return f'{value.numerator}/{d}'


def _number(text):
    whole, _, frac = text.replace(',', '').partition('.')
    return F(int(whole + frac), 10 ** len(frac)), len(frac)


def _date(raw):
    s = raw.strip().upper()
    if re.fullmatch(r'[0-9]{1,4}[/.][0-9]{1,2}[/.][0-9]{1,4}', s):
        return None, 'ambiguous_date_format'
    m = (re.fullmatch(r'([0-9]{4})-([0-9]{2})-([0-9]{2})', s) or re.fullmatch(r'([0-9]{4})([0-9]{2})([0-9]{2})', s))
    if m:
        y, mo, d = (int(g) for g in m.groups())
    else:
        m = re.fullmatch(r'([0-9]{1,2})[ -]([A-Z]{3})[ -]([0-9]{4})', s)
        if not m or m.group(2) not in MONTHS:
            return None, 'unparseable'
        d, mo, y = int(m.group(1)), MONTHS[m.group(2)], int(m.group(3))
    try:
        value = day(f'{y:04d}-{mo:02d}-{d:02d}', 'date')
    except NumericalError:
        return None, 'unparseable'
    return {'date': value.isoformat(), '_v': value}, None


def _money(raw, digits):
    s = raw.strip().upper()
    m = re.fullmatch(r'([A-Z]{3}) ?' + NUMBER, s) or re.fullmatch(NUMBER + r' ?([A-Z]{3})', s)
    if not m:
        return None, 'unparseable'
    currency, text = (m.group(1), m.group(2)) if s[0].isalpha() else (m.group(2), m.group(1))
    if currency not in digits:
        return None, 'undeclared_currency'
    value, places = _number(text)
    if places > digits[currency]:
        return None, 'excess_precision'
    minor = int(value * 10 ** digits[currency])
    if minor > MAX_MINOR:
        return None, 'out_of_range'
    return {'currency': currency, 'amountMinor': str(minor),
            'display': format_money(str(minor), currency, digits[currency]), '_v': F(minor)}, None


def _quantity(raw, units):
    m = re.fullmatch(NUMBER + r' ?([A-Za-z]{1,10})', raw.strip())
    if not m:
        return None, 'unparseable'
    unit = m.group(2).upper()
    if unit not in units:
        return None, 'undeclared_unit'
    value = _number(m.group(1))[0] * units[unit]
    return {'unit': unit, 'baseQuantity': decimal_text(value), '_v': value}, None


def _party(raw, suffixes):
    s = ''.join(ch for ch in unicodedata.normalize('NFKD', raw) if not unicodedata.combining(ch)).upper()
    if any(ord(ch) > 127 for ch in s):
        return None, 'unsupported_characters'
    tokens = re.sub(r'[^A-Z0-9]+', ' ', s).split()
    while tokens and tokens[-1] in suffixes:
        tokens.pop()
    if not tokens:
        return None, 'unparseable'
    return {'name': ' '.join(tokens), '_v': ' '.join(tokens)}, None


def _code(raw):
    s = re.sub(r'\s+', '', raw).upper()
    if not re.fullmatch(r'[A-Z0-9][A-Z0-9/.-]{0,63}', s):
        return None, 'unparseable'
    return {'code': s, '_v': s}, None


def canonical(kind, value):
    """Canonical comparison string; also the format of evaluation labels."""
    if kind == 'money':
        return f"{value['currency']}:{value['amountMinor']}"
    return value[{'date': 'date', 'quantity': 'baseQuantity', 'party': 'name', 'code': 'code'}[kind]]


def _normalise(kind, raw, cfg):
    if kind == 'money':
        return _money(raw, cfg['digits'])
    if kind == 'quantity':
        return _quantity(raw, cfg['units'])
    if kind == 'party':
        return _party(raw, cfg['suffixes'])
    if kind == 'date':
        return _date(raw)
    return _code(raw)


def _ref(r, f):
    fields(r, 'documentType field', f)
    if r['documentType'] not in DOCUMENT_TYPES:
        _err('INVALID_DOCUMENT_TYPE', f + '.documentType')
    if r['field'] not in FIELD_KINDS:
        _err('UNKNOWN_FIELD', f + '.field')
    return r['documentType'], r['field']


def _check(c, i):
    f = f'ruleSet.checks[{i}]'
    fields(c, 'ruleId type left right tolerance', f)
    rid = identity(c['ruleId'], f + '.ruleId')
    if c['type'] not in CHECK_KINDS:
        _err('INVALID_CHECK_TYPE', f + '.type')
    left, right = _ref(c['left'], f + '.left'), _ref(c['right'], f + '.right')
    kind = FIELD_KINDS[left[1]]
    if FIELD_KINDS[right[1]] != kind or kind not in CHECK_KINDS[c['type']]:
        _err('CHECK_KIND_MISMATCH', f)
    t = c['tolerance']
    if c['type'] == 'equal':
        if t is not None:
            _err('TOLERANCE_NOT_ALLOWED', f + '.tolerance')
        tol = None
    elif c['type'] == 'within_tolerance':
        fields(t, 'lower upper', f + '.tolerance')
        tol = {k: decimal(t[k], f + '.tolerance.' + k) for k in ('lower', 'upper')}
        if any(not 0 <= v <= 1 for v in tol.values()):
            _err('TOLERANCE_RANGE', f + '.tolerance')
    else:
        fields(t, 'days', f + '.tolerance')
        tol = {'days': integer(t['days'], 0, 366, f + '.tolerance.days')}
    return {'ruleId': rid, 'type': c['type'], 'left': left, 'right': right, 'kind': kind, 'tol': tol}


def _config(c):
    fields(c, CONFIG_FIELDS, 'tradeDocRecon')
    bundle = identity(c['bundleId'], 'bundleId')
    cutoff = day(c['informationCutoff'], 'informationCutoff')
    threshold = decimal(c['minConfidence'], 'minConfidence')
    if not 0 < threshold <= 1:
        _err('CONFIDENCE_THRESHOLD_RANGE', 'minConfidence')
    digits = c['currencyMinorDigits']
    if not isinstance(digits, dict) or not 1 <= len(digits) <= 50:
        _err('CURRENCY_TABLE', 'currencyMinorDigits')
    for k, v in digits.items():
        format_money('0', k, v)
    units = c['quantityUnits']
    if not isinstance(units, dict) or not 1 <= len(units) <= 50:
        _err('UNIT_TABLE', 'quantityUnits')
    parsed_units = {}
    for k, v in units.items():
        if not isinstance(k, str) or not re.fullmatch(r'[A-Z]{1,10}', k):
            _err('INVALID_UNIT', 'quantityUnits')
        parsed_units[k] = decimal(v, 'quantityUnits.' + k)
        if parsed_units[k] <= 0:
            _err('UNIT_FACTOR_RANGE', 'quantityUnits.' + k)
    suffixes = c['partySuffixes']
    if (not isinstance(suffixes, list) or len(suffixes) > 50 or len(set(map(str, suffixes))) != len(suffixes)
            or any(not isinstance(s, str) or not re.fullmatch(r'[A-Z0-9]{1,20}', s) for s in suffixes)):
        _err('INVALID_PARTY_SUFFIX', 'partySuffixes')
    req = c['requiredDocuments']
    fields(req, 'ruleId documentTypes', 'requiredDocuments')
    req_id = identity(req['ruleId'], 'requiredDocuments.ruleId')
    types = req['documentTypes']
    if not isinstance(types, list) or any(t not in DOCUMENT_TYPES for t in types):
        _err('INVALID_DOCUMENT_TYPE', 'requiredDocuments.documentTypes')
    if len(set(types)) != len(types):
        _err('DUPLICATE_DOCUMENT_TYPE', 'requiredDocuments.documentTypes')
    rs = c['ruleSet']
    fields(rs, 'ruleSetId version checks', 'ruleSet')
    rs_id, rs_version = identity(rs['ruleSetId'], 'ruleSet.ruleSetId'), identity(rs['version'], 'ruleSet.version')
    if not isinstance(rs['checks'], list) or not 1 <= len(rs['checks']) <= 200:
        _err('CHECK_COUNT', 'ruleSet.checks')
    checks = [_check(x, i) for i, x in enumerate(rs['checks'])]
    ids = [x['ruleId'] for x in checks] + [req_id]
    if len(set(ids)) != len(ids):
        _err('DUPLICATE_RULE_ID', 'ruleSet.checks.ruleId')
    cfg = {'bundleId': bundle, 'cutoff': cutoff, 'threshold': threshold, 'digits': dict(digits),
           'units': parsed_units, 'suffixes': set(suffixes), 'requiredRuleId': req_id,
           'requiredTypes': [t for t in DOCUMENT_TYPES if t in types], 'ruleSetId': rs_id,
           'ruleSetVersion': rs_version, 'checks': checks}
    cfg['documents'] = _documents(c['documents'])
    return cfg


def _source(s, pages, f):
    fields(s, 'page bbox', f)
    if type(s['page']) is not int or not 1 <= s['page'] <= pages:
        _err('SOURCE_PAGE_RANGE', f + '.page')
    b = s['bbox']
    if not isinstance(b, list) or len(b) != 4:
        _err('INVALID_SOURCE_BBOX', f + '.bbox')
    x0, y0, x1, y1 = (decimal(v, f + '.bbox') for v in b)
    if not (0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1):
        _err('INVALID_SOURCE_BBOX', f + '.bbox')
    return {'page': s['page'], 'bbox': list(b)}


def _documents(docs):
    if not isinstance(docs, list) or not 1 <= len(docs) <= 20:
        _err('DOCUMENT_COUNT', 'documents')
    out = []
    for i, d in enumerate(docs):
        f = f'documents[{i}]'
        fields(d, 'documentId documentType receivedDate pageCount fields', f)
        if d['documentType'] not in DOCUMENT_TYPES:
            _err('INVALID_DOCUMENT_TYPE', f + '.documentType')
        pages = integer(d['pageCount'], 1, 500, f + '.pageCount')
        if not isinstance(d['fields'], list) or len(d['fields']) > 100:
            _err('FIELD_COUNT', f + '.fields')
        extracted = []
        for j, x in enumerate(d['fields']):
            g = f'{f}.fields[{j}]'
            fields(x, 'field rawValue confidence source', g)
            if x['field'] not in FIELD_KINDS:
                _err('UNKNOWN_FIELD', g + '.field')
            if not isinstance(x['rawValue'], str) or not 1 <= len(x['rawValue']) <= 500:
                _err('INVALID_RAW_VALUE', g + '.rawValue')
            conf = decimal(x['confidence'], g + '.confidence')
            if not 0 <= conf <= 1:
                _err('CONFIDENCE_RANGE', g + '.confidence')
            extracted.append({'field': x['field'], 'raw': x['rawValue'], 'confidence': conf,
                              'source': _source(x['source'], pages, g + '.source')})
        if len({x['field'] for x in extracted}) != len(extracted):
            _err('DUPLICATE_FIELD', f + '.fields')
        out.append({'documentId': identity(d['documentId'], f + '.documentId'), 'documentType': d['documentType'],
                    'received': day(d['receivedDate'], f + '.receivedDate'), 'pageCount': pages, 'fields': extracted})
    if len({d['documentId'] for d in out}) != len(out):
        _err('DUPLICATE_DOCUMENT_ID', 'documents.documentId')
    if len({d['documentType'] for d in out}) != len(out):
        _err('DUPLICATE_DOCUMENT_TYPE', 'documents.documentType')
    return sorted(out, key=lambda d: DOCUMENT_TYPES.index(d['documentType']))


def _public(value):
    return None if value is None else {k: v for k, v in value.items() if k != '_v'}


def _field_results(cfg, threshold):
    present = [d for d in cfg['documents'] if d['received'] <= cfg['cutoff']]
    withheld = sorted(d['documentId'] for d in cfg['documents'] if d['received'] > cfg['cutoff'])
    rows = []
    for d in present:
        for x in sorted(d['fields'], key=lambda x: x['field']):
            kind = FIELD_KINDS[x['field']]
            value, problem = _normalise(kind, x['raw'], cfg)
            reasons = ([problem] if problem else []) + (['low_confidence'] if x['confidence'] < threshold else [])
            rows.append({'documentId': d['documentId'], 'documentType': d['documentType'], 'field': x['field'],
                         'kind': kind, 'rawValue': x['raw'], 'confidence': ratio(x['confidence']),
                         'source': x['source'], 'status': 'review' if reasons else 'accepted', 'reviewReasons': reasons,
                         'normalised': _public(value), 'canonical': canonical(kind, value) if value else None,
                         '_v': value['_v'] if value else None, '_m': value})
    return present, withheld, rows


def _side(row):
    return {'documentId': row['documentId'], 'field': row['field'], 'canonical': row['canonical'], 'source': row['source']}


def _evaluate(check, rows, present_types, cfg):
    sides, reasons = [], []
    for doc_type, name in (check['left'], check['right']):
        row = next((r for r in rows if r['documentType'] == doc_type and r['field'] == name), None)
        if doc_type not in present_types:
            reasons.append(f'missing_document:{doc_type}')
        elif row is None:
            reasons.append(f'missing_field:{doc_type}.{name}')
        elif row['status'] != 'accepted':
            reasons.append(f'field_under_review:{doc_type}.{name}')
        sides.append(row)
    out = {'ruleId': check['ruleId'], 'citation': f"{cfg['ruleSetId']}@{cfg['ruleSetVersion']}#{check['ruleId']}",
           'type': check['type'], 'left': _side(sides[0]) if sides[0] else None,
           'right': _side(sides[1]) if sides[1] else None, 'reasons': reasons, 'deviation': None}
    if reasons:
        return {**out, 'status': 'review_required'}
    lv, rv, tol = sides[0]['_v'], sides[1]['_v'], check['tol']
    if check['type'] == 'equal':
        ok = sides[0]['canonical'] == sides[1]['canonical']
        if not ok:
            out['reasons'] = ['values_differ']
    elif check['type'] == 'within_tolerance':
        if check['kind'] == 'money' and sides[0]['_m']['currency'] != sides[1]['_m']['currency']:
            return {**out, 'status': 'discrepancy', 'reasons': ['currency_mismatch']}
        low, high = rv * (1 - tol['lower']), rv * (1 + tol['upper'])
        out['deviation'] = ratio((lv - rv) / rv) if rv else None
        out['bounds'] = {'lower': ratio(low), 'upper': ratio(high)}
        ok = low <= lv <= high
        if not ok:
            out['reasons'] = ['below_tolerance' if lv < low else 'above_tolerance']
    else:
        days = (lv - rv).days
        out['daysAfter'] = days
        ok = days <= tol['days']
        if not ok:
            out['reasons'] = ['date_after_limit']
    return {**out, 'status': 'consistent' if ok else 'discrepancy'}


def _reconcile(cfg, threshold):
    present, withheld, rows = _field_results(cfg, threshold)
    present_types = {d['documentType'] for d in present}
    checks = [_evaluate(ch, rows, present_types, cfg) for ch in cfg['checks']]
    missing = [t for t in cfg['requiredTypes'] if t not in present_types]
    disc = [{'ruleId': cfg['requiredRuleId'], 'citation': f"{cfg['ruleSetId']}@{cfg['ruleSetVersion']}#{cfg['requiredRuleId']}",
             'kind': 'missing_required_document', 'documentType': t, 'reasons': ['missing_document']} for t in missing]
    disc += [{'ruleId': ch['ruleId'], 'citation': ch['citation'], 'kind': ch['type'], 'documentType': None,
              'reasons': ch['reasons'], 'left': ch['left'], 'right': ch['right'], 'deviation': ch['deviation']}
             for ch in checks if ch['status'] == 'discrepancy']
    disc.sort(key=lambda x: (x['ruleId'], x['documentType'] or ''))
    queue = ([{'item': 'field', 'documentId': r['documentId'], 'field': r['field'], 'reasons': r['reviewReasons'],
               'source': r['source']} for r in rows if r['status'] == 'review']
             + [{'item': 'check', 'ruleId': ch['ruleId'], 'reasons': ch['reasons']}
                for ch in checks if ch['status'] == 'review_required'])
    status = 'discrepancies_found' if disc else 'review_required' if queue else 'no_discrepancy_detected'
    return {'present': present, 'withheld': withheld, 'rows': rows, 'checks': checks, 'missing': missing,
            'discrepancies': disc, 'reviewQueue': queue, 'bundleStatus': status}


def _strip(rows):
    return [{k: v for k, v in r.items() if not k.startswith('_')} for r in rows]


def reconcile_documents(c):
    """Normalise caller-extracted fields and reconcile them across documents under a declared rule set."""
    fields(c, CONFIG_FIELDS, 'tradeDocRecon')
    meta = metadata(c, MODEL, VERSION)
    if c.get('requestedAssurance') == 'proof_required':
        return blocked(meta)
    cfg = _config(c)
    r = _reconcile(cfg, cfg['threshold'])
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'complianceDetermination': 'not_made_rule_ids_are_declared_configuration',
            'exportStatus': 'requires_reviewer_approval', 'extraction': 'caller_supplied_not_performed',
            'bundleId': cfg['bundleId'], 'ruleSet': {'ruleSetId': cfg['ruleSetId'], 'version': cfg['ruleSetVersion']},
            'informationCutoff': cfg['cutoff'].isoformat(), 'minConfidence': ratio(cfg['threshold']),
            'withheldAfterCutoff': {'count': len(r['withheld']), 'documentIds': r['withheld']},
            'documents': [{'documentId': d['documentId'], 'documentType': d['documentType'], 'pageCount': d['pageCount'],
                           'receivedDate': d['received'].isoformat()} for d in r['present']],
            'missingDocuments': r['missing'], 'fields': _strip(r['rows']), 'checks': r['checks'],
            'discrepancies': r['discrepancies'], 'reviewQueue': r['reviewQueue'],
            'counts': {'fields': len(r['rows']), 'accepted': sum(x['status'] == 'accepted' for x in r['rows']),
                       'review': sum(x['status'] == 'review' for x in r['rows']), 'checks': len(r['checks']),
                       'consistent': sum(x['status'] == 'consistent' for x in r['checks']),
                       'discrepancies': len(r['discrepancies']), 'reviewItems': len(r['reviewQueue'])},
            'bundleStatus': r['bundleStatus'], 'limitations': list(LIMITATIONS)}


def _rate(n, d):
    return ratio(F(n, d)) if d else None


def _score(cfg, threshold, labels, disc_labels):
    r = _reconcile(cfg, threshold)
    present_ids = {d['documentId'] for d in r['present']}
    usable = {k: v for k, v in labels.items() if k[0] in present_ids}
    by_type = {}
    unnecessary = 0
    for row in r['rows']:
        t = by_type.setdefault(row['documentType'], dict.fromkeys(('fields', 'accepted', 'correct', 'labels', 'review'), 0))
        t['fields'] += 1
        label = usable.get((row['documentId'], row['field']))
        if row['status'] == 'accepted':
            t['accepted'] += 1
            t['correct'] += label is not None and row['canonical'] == label
        else:
            t['review'] += 1
            unnecessary += label is not None and row['canonical'] == label
    doc_type = {d['documentId']: d['documentType'] for d in r['present']}
    for (doc_id, _), _ in usable.items():
        by_type.setdefault(doc_type[doc_id], dict.fromkeys(('fields', 'accepted', 'correct', 'labels', 'review'), 0))['labels'] += 1
    detected = {x['ruleId'] for x in r['discrepancies']}
    return {'byType': by_type, 'detected': detected, 'hits': len(detected & disc_labels),
            'falsePositiveDiscrepancies': len(detected - disc_labels), 'unnecessaryReview': unnecessary,
            'labelsWithheld': len(labels) - len(usable), 'bundleStatus': r['bundleStatus']}


def _summary(totals, disc_labels, hits, fp, unnecessary):
    pooled = {k: sum(t[k] for t in totals.values()) for k in ('fields', 'accepted', 'correct', 'labels', 'review')}
    view = lambda t: {'fields': t['fields'], 'accepted': t['accepted'], 'correctAccepted': t['correct'],
                      'labels': t['labels'], 'reviewRouted': t['review'],
                      'fieldPrecision': _rate(t['correct'], t['accepted']), 'fieldRecall': _rate(t['correct'], t['labels']),
                      'abstentionRate': _rate(t['review'], t['fields'])}
    return {'pooled': view(pooled), 'byDocumentType': {k: view(totals[k]) for k in DOCUMENT_TYPES if k in totals},
            'discrepancyLabels': disc_labels, 'discrepanciesDetectedCorrectly': hits,
            'discrepancyRecall': _rate(hits, disc_labels), 'falsePositiveDiscrepancies': fp,
            'unnecessaryFieldReviews': unnecessary, 'falsePositiveReviewLoad': fp + unnecessary,
            '_p': F(pooled['correct'], pooled['accepted']) if pooled['accepted'] else None,
            '_r': F(pooled['correct'], pooled['labels']) if pooled['labels'] else None,
            '_d': F(hits, disc_labels) if disc_labels else None}


def evaluate_extraction(c):
    """Field precision/recall, discrepancy recall, review load and abstention on labelled synthetic bundles.

    Model = declared minConfidence routing; baseline = accept every parseable field (confidence ignored).
    """
    fields(c, 'cases baseline requestedAssurance', 'evaluateExtraction')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if c['baseline'] != 'accept_all_parseable':
        _err('BASELINE_POLICY', 'baseline')
    if not isinstance(c['cases'], list) or not 1 <= len(c['cases']) <= 100:
        _err('CASE_COUNT', 'cases')
    runs, case_ids = [], []
    for i, case in enumerate(c['cases']):
        f = f'cases[{i}]'
        fields(case, 'caseId bundle fieldLabels discrepancyLabels', f)
        case_ids.append(identity(case['caseId'], f + '.caseId'))
        if not isinstance(case['bundle'], dict) or case['bundle'].get('requestedAssurance') != 'none':
            _err('ASSURANCE_POLICY', f + '.bundle.requestedAssurance')
        cfg = _config(case['bundle'])
        doc_ids = {d['documentId'] for d in cfg['documents']}
        labels = {}
        if not isinstance(case['fieldLabels'], list):
            _err('LABEL_FIELDS', f + '.fieldLabels')
        for lab in case['fieldLabels']:
            fields(lab, 'documentId field canonical', f + '.fieldLabels')
            if lab['documentId'] not in doc_ids:
                _err('LABEL_UNKNOWN_DOCUMENT', f + '.fieldLabels.documentId')
            if lab['field'] not in FIELD_KINDS:
                _err('UNKNOWN_FIELD', f + '.fieldLabels.field')
            if not isinstance(lab['canonical'], str) or not 1 <= len(lab['canonical']) <= 200:
                _err('INVALID_LABEL', f + '.fieldLabels.canonical')
            key = (lab['documentId'], lab['field'])
            if key in labels:
                _err('DUPLICATE_LABEL', f + '.fieldLabels')
            labels[key] = lab['canonical']
        rule_ids = {x['ruleId'] for x in cfg['checks']} | {cfg['requiredRuleId']}
        dl = case['discrepancyLabels']
        if not isinstance(dl, list) or len(set(map(str, dl))) != len(dl):
            _err('DUPLICATE_LABEL', f + '.discrepancyLabels')
        if any(x not in rule_ids for x in dl):
            _err('LABEL_UNKNOWN_RULE', f + '.discrepancyLabels')
        runs.append((case_ids[-1], cfg, labels, set(dl)))
    if len(set(case_ids)) != len(case_ids):
        _err('DUPLICATE_CASE_ID', 'cases.caseId')
    out, per_case = {}, {cid: {} for cid in case_ids}
    for name in ('model', 'baseline'):
        totals, hits, fp, unnecessary, n_disc, withheld = {}, 0, 0, 0, 0, 0
        for cid, cfg, labels, dl in runs:
            s = _score(cfg, cfg['threshold'] if name == 'model' else F(0), labels, dl)
            for k, v in s['byType'].items():
                t = totals.setdefault(k, dict.fromkeys(v, 0))
                for kk in v:
                    t[kk] += v[kk]
            hits, fp, unnecessary = hits + s['hits'], fp + s['falsePositiveDiscrepancies'], unnecessary + s['unnecessaryReview']
            n_disc, withheld = n_disc + len(dl), withheld + s['labelsWithheld']
            per_case[cid][name] = {'bundleStatus': s['bundleStatus'], 'detectedRuleIds': sorted(s['detected']),
                                   'labelledRuleIds': sorted(dl), 'falsePositiveDiscrepancies': s['falsePositiveDiscrepancies']}
        out[name] = {**_summary(totals, n_disc, hits, fp, unnecessary), 'labelsWithheldAfterCutoff': withheld}
    m, b = out['model'], out['baseline']
    diff = lambda k: ratio(m[k] - b[k]) if m[k] is not None and b[k] is not None else None
    differences = {'fieldPrecision': diff('_p'), 'fieldRecall': diff('_r'), 'discrepancyRecall': diff('_d'),
                   'falsePositiveReviewLoad': m['falsePositiveReviewLoad'] - b['falsePositiveReviewLoad']}
    for v in out.values():
        for k in ('_p', '_r', '_d'):
            v.pop(k)
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'metricRules': {'fieldPrecision': 'accepted fields whose canonical value equals the label / accepted fields '
                                              '(an accepted field with no label counts as incorrect)',
                            'fieldRecall': 'correct accepted fields / labels for documents present at cutoff',
                            'abstentionRate': 'review-routed fields / extracted fields (by document type)',
                            'discrepancyRecall': 'labelled rule ids detected / labelled rule ids (pooled over cases)',
                            'falsePositiveReviewLoad': 'detected rule ids not labelled + review-routed fields whose '
                                                       'normalised value equals the label',
                            'extractionLatency': 'not_measured: extraction is caller-supplied'},
            'baselineRule': 'accept_all_parseable: identical normalisation and rules, confidence ignored (threshold 0)',
            'caseIds': case_ids, 'cases': per_case, 'model': m, 'baseline': b, 'modelMinusBaseline': differences,
            'extractionLatency': 'not_measured', 'thresholds': 'none_declared: metrics are descriptive only',
            'limitations': list(LIMITATIONS) + ['Fixtures are caller-supplied synthetic labels; no predictive utility is claimed.']}
