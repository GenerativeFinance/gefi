"""GF-M13 slice 2: presentation-level checks across multi-document, multi-shipment trade bundles.

A presentation holds one letter of credit plus, for each declared shipment, its own commercial invoice,
bill of lading and (optionally) inspection certificate. Fields are caller-extracted and normalised with
the slice-1 (`trade-doc-recon-1.0.0`) normalisers and review routing, which are reused unchanged. This
module aggregates partial-shipment amounts and quantities against the credit totals with declared
tolerances, checks latest-shipment, presentation-period and expiry dates on a declared business-day
calendar with declared non-business-day extensions, and reports per-field-type extraction metrics with
abstention. Rule ids are declared configuration only: no UCP 600 / ISBP compliance determination,
sanctions screening or goods classification is made.
"""
from datetime import timedelta
from fractions import Fraction as F
import re
from .reference_common import fields, decimal, identity, ratio, metadata, blocked, integer, NumericalError
from .cash import day, format_money
from .trade_doc_recon import DOCUMENT_TYPES, FIELD_KINDS, _field_results, _source, decimal_text

VERSION = 'trade-doc-presentation-1.0.0'
MODEL = 'GF-M13'
CREDIT = 'letter_of_credit'
SHIPMENT_TYPES = tuple(t for t in DOCUMENT_TYPES if t != CREDIT)
FIELD_TYPES = {'date': 'dates', 'money': 'amounts', 'party': 'parties', 'quantity': 'quantities', 'code': 'codes'}
RULE_KEYS = 'aggregateAmount aggregateQuantity partialShipments latestShipment presentationPeriod expiry requiredDocuments'
EXTENSION_KEYS = 'latestShipmentDate presentationPeriodEnd expiryDate'
CONFIG_FIELDS = ('presentationId informationCutoff minConfidence currencyMinorDigits quantityUnits partySuffixes '
                 'calendar credit ruleSet shipments requiredPerShipment documents requestedAssurance')
CREDIT_FIELDS = ('amountTolerance quantityTolerance quantitySource partialShipments presentationType '
                 'presentationPeriod nonBusinessDayExtension')
UNITS = {'amount': 'integer minor units of the stated ISO currency (no FX applied)',
         'quantity': 'exact decimal in the declared base unit', 'date': 'ISO calendar date YYYY-MM-DD',
         'days': 'integer calendar days (daysAfter = date - limit)', 'tolerance': 'fraction of the credit total, exact',
         'deviation': '(aggregate - credit) / credit, exact ratio; null when credit = 0',
         'confidence': 'caller-supplied extraction confidence in [0,1]', 'rates': 'exact {numerator, denominator} ratios'}
RULES = {
    'pointInTime': 'documents with receivedDate > informationCutoff are withheld, counted and treated as absent',
    'reviewRouting': 'slice-1 normalisation and routing: accepted only if it normalises and confidence >= minConfidence',
    'presentationDate': 'a shipment is presented on the latest receivedDate of its documents present at cutoff; the '
                        'presentation is complete on the latest receivedDate of any present shipment document',
    'calendar': 'business day iff ISO weekday not a declared weekend day and not a declared holiday; dates outside '
                'coverage are unknown -> review_required (calendar_coverage_exceeded), never assumed',
    'extension': 'a limit date flagged in nonBusinessDayExtension that is not a business day moves to the next '
                 'business day; unflagged limits are never moved',
    'aggregateAmount': 'sum of every shipment invoice amount (same currency as the credit, else currency_mismatch); '
                       'partial presentation: total <= credit*(1+upper); final: credit*(1-lower) <= total <= '
                       'credit*(1+upper); undrawn = credit - total',
    'aggregateQuantity': 'same bounds on the sum of each shipment quantitySource document quantity',
    'partialShipments': 'prohibited and more than one declared shipment -> multiple_shipments_prohibited',
    'latestShipment': 'per shipment: bill of lading shipmentDate <= (extended) credit latestShipmentDate',
    'presentationPeriod': 'per shipment: calendar basis limit = shipmentDate + days (then extension); business basis '
                          'limit = days-th business day after shipmentDate (days 0: first business day on or after); '
                          'shipment presentation date <= limit',
    'expiry': 'presentation completion date <= (extended) credit expiryDate',
    'requiredDocuments': 'per shipment: each requiredPerShipment type absent at cutoff is a discrepancy',
    'checkPreconditions': 'missing credit, missing document, missing field or field under review -> review_required',
    'presentationStatus': 'discrepancies_found if any discrepancy; else review_required if any review item; else '
                          'no_discrepancy_detected',
    'ordering': 'credit first then documents by (shipmentId, type order); checks by declared rule order then '
                'shipmentId; discrepancies by (ruleId, shipmentId)'}
LIMITATIONS = ['No OCR or document understanding is run; extraction quality is entirely caller-supplied.',
               'Rule ids are declared configuration; no UCP 600 / ISBP / legal compliance determination is made.',
               'Shipments are as declared by the caller; whether several transport documents form one shipment '
               '(same vessel and voyage) is not inferred.',
               'Drawings under earlier presentations are not tracked; aggregation covers this presentation only.',
               'No sanctions screening, goods classification, transliteration or FX conversion.',
               'A reviewer must resolve every review item before any export enters an operational workflow.']


class _Coverage(Exception):
    def __init__(self, value):
        super().__init__(value.isoformat())
        self.value = value


def _err(code, field):
    raise NumericalError(code, field)


def _tolerance(t, f):
    fields(t, 'lower upper', f)
    out = {k: decimal(t[k], f + '.' + k) for k in ('lower', 'upper')}
    if any(not 0 <= v <= 1 for v in out.values()):
        _err('TOLERANCE_RANGE', f)
    return out


def _calendar(c):
    fields(c, 'calendarId version weekendDays holidays coverageStart coverageEnd', 'calendar')
    start, end = day(c['coverageStart'], 'calendar.coverageStart'), day(c['coverageEnd'], 'calendar.coverageEnd')
    if end < start or (end - start).days > 3660:
        _err('COVERAGE_WINDOW', 'calendar')
    w = c['weekendDays']
    if (not isinstance(w, list) or len(w) > 6 or len(set(map(str, w))) != len(w)
            or any(type(x) is not int or not 1 <= x <= 7 for x in w)):
        _err('WEEKEND_POLICY', 'calendar.weekendDays')
    if not isinstance(c['holidays'], list) or len(c['holidays']) > 2000:
        _err('HOLIDAY_COUNT', 'calendar.holidays')
    holidays = [day(h, 'calendar.holidays') for h in c['holidays']]
    if len(set(holidays)) != len(holidays):
        _err('DUPLICATE_HOLIDAY', 'calendar.holidays')
    if any(not start <= h <= end for h in holidays):
        _err('HOLIDAY_OUTSIDE_COVERAGE', 'calendar.holidays')
    return {'calendarId': identity(c['calendarId'], 'calendar.calendarId'),
            'version': identity(c['version'], 'calendar.version'), 'weekend': set(w), 'holidays': set(holidays),
            'start': start, 'end': end}


def _tables(c):
    digits = c['currencyMinorDigits']
    if not isinstance(digits, dict) or not 1 <= len(digits) <= 50:
        _err('CURRENCY_TABLE', 'currencyMinorDigits')
    for k, v in digits.items():
        format_money('0', k, v)
    units = c['quantityUnits']
    if not isinstance(units, dict) or not 1 <= len(units) <= 50:
        _err('UNIT_TABLE', 'quantityUnits')
    parsed = {}
    for k, v in units.items():
        if not isinstance(k, str) or not re.fullmatch(r'[A-Z]{1,10}', k):
            _err('INVALID_UNIT', 'quantityUnits')
        parsed[k] = decimal(v, 'quantityUnits.' + k)
        if parsed[k] <= 0:
            _err('UNIT_FACTOR_RANGE', 'quantityUnits.' + k)
    s = c['partySuffixes']
    if (not isinstance(s, list) or len(s) > 50 or len(set(map(str, s))) != len(s)
            or any(not isinstance(x, str) or not re.fullmatch(r'[A-Z0-9]{1,20}', x) for x in s)):
        _err('INVALID_PARTY_SUFFIX', 'partySuffixes')
    return dict(digits), parsed, set(s)


def _credit_terms(c):
    fields(c, CREDIT_FIELDS, 'credit')
    if c['quantitySource'] not in ('commercial_invoice', 'bill_of_lading'):
        _err('INVALID_QUANTITY_SOURCE', 'credit.quantitySource')
    if c['partialShipments'] not in ('allowed', 'prohibited'):
        _err('INVALID_PARTIAL_POLICY', 'credit.partialShipments')
    if c['presentationType'] not in ('partial', 'final'):
        _err('INVALID_PRESENTATION_TYPE', 'credit.presentationType')
    p = c['presentationPeriod']
    fields(p, 'days basis', 'credit.presentationPeriod')
    if p['basis'] not in ('calendar', 'business'):
        _err('INVALID_DAY_BASIS', 'credit.presentationPeriod.basis')
    ext = c['nonBusinessDayExtension']
    fields(ext, EXTENSION_KEYS, 'credit.nonBusinessDayExtension')
    if any(type(v) is not bool for v in ext.values()):
        _err('INVALID_FLAG', 'credit.nonBusinessDayExtension')
    return {'amountTol': _tolerance(c['amountTolerance'], 'credit.amountTolerance'),
            'quantityTol': _tolerance(c['quantityTolerance'], 'credit.quantityTolerance'),
            'quantitySource': c['quantitySource'], 'partial': c['partialShipments'], 'type': c['presentationType'],
            'periodDays': integer(p['days'], 0, 366, 'credit.presentationPeriod.days'), 'basis': p['basis'],
            'extension': dict(ext)}


def _documents(docs, shipments):
    if not isinstance(docs, list) or not 1 <= len(docs) <= 80:
        _err('DOCUMENT_COUNT', 'documents')
    out = []
    for i, d in enumerate(docs):
        f = f'documents[{i}]'
        fields(d, 'documentId documentType shipmentId receivedDate pageCount fields', f)
        if d['documentType'] not in DOCUMENT_TYPES:
            _err('INVALID_DOCUMENT_TYPE', f + '.documentType')
        if (d['documentType'] == CREDIT) != (d['shipmentId'] is None):
            _err('SHIPMENT_ASSIGNMENT', f + '.shipmentId')
        if d['shipmentId'] is not None and d['shipmentId'] not in shipments:
            _err('UNKNOWN_SHIPMENT', f + '.shipmentId')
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
                    'shipmentId': d['shipmentId'], 'received': day(d['receivedDate'], f + '.receivedDate'),
                    'pageCount': pages, 'fields': extracted})
    if len({d['documentId'] for d in out}) != len(out):
        _err('DUPLICATE_DOCUMENT_ID', 'documents.documentId')
    if sum(d['documentType'] == CREDIT for d in out) != 1:
        _err('CREDIT_DOCUMENT_COUNT', 'documents')
    if len({(d['shipmentId'], d['documentType']) for d in out}) != len(out):
        _err('DUPLICATE_DOCUMENT_TYPE', 'documents.documentType')
    return sorted(out, key=lambda d: (d['shipmentId'] is not None, d['shipmentId'] or '', DOCUMENT_TYPES.index(d['documentType'])))


def _config(c):
    fields(c, CONFIG_FIELDS, 'tradeDocPresentation')
    cutoff = day(c['informationCutoff'], 'informationCutoff')
    threshold = decimal(c['minConfidence'], 'minConfidence')
    if not 0 < threshold <= 1:
        _err('CONFIDENCE_THRESHOLD_RANGE', 'minConfidence')
    digits, units, suffixes = _tables(c)
    rs = c['ruleSet']
    fields(rs, 'ruleSetId version ruleIds', 'ruleSet')
    fields(rs['ruleIds'], RULE_KEYS, 'ruleSet.ruleIds')
    rule_ids = {k: identity(v, 'ruleSet.ruleIds.' + k) for k, v in rs['ruleIds'].items()}
    if len(set(rule_ids.values())) != len(rule_ids):
        _err('DUPLICATE_RULE_ID', 'ruleSet.ruleIds')
    ships = c['shipments']
    if not isinstance(ships, list) or not 1 <= len(ships) <= 20:
        _err('SHIPMENT_COUNT', 'shipments')
    ships = [identity(s, 'shipments') for s in ships]
    if len(set(ships)) != len(ships):
        _err('DUPLICATE_SHIPMENT_ID', 'shipments')
    req = c['requiredPerShipment']
    if not isinstance(req, list) or any(t not in SHIPMENT_TYPES for t in req):
        _err('INVALID_DOCUMENT_TYPE', 'requiredPerShipment')
    if len(set(req)) != len(req):
        _err('DUPLICATE_DOCUMENT_TYPE', 'requiredPerShipment')
    return {'presentationId': identity(c['presentationId'], 'presentationId'), 'cutoff': cutoff, 'threshold': threshold,
            'digits': digits, 'units': units, 'suffixes': suffixes, 'calendar': _calendar(c['calendar']),
            'credit': _credit_terms(c['credit']), 'ruleSetId': identity(rs['ruleSetId'], 'ruleSet.ruleSetId'),
            'ruleSetVersion': identity(rs['version'], 'ruleSet.version'), 'ruleIds': rule_ids,
            'shipments': sorted(ships), 'required': [t for t in SHIPMENT_TYPES if t in req],
            'documents': _documents(c['documents'], set(ships))}


def _business(cal, d):
    if not cal['start'] <= d <= cal['end']:
        raise _Coverage(d)
    return d.isoweekday() not in cal['weekend'] and d not in cal['holidays']


def _roll(cal, d):
    while not _business(cal, d):
        d += timedelta(days=1)
    return d


def _add_business(cal, d, n):
    if n == 0:
        return _roll(cal, d)
    while n:
        d += timedelta(days=1)
        n -= _business(cal, d)
    return d


def _limit(cal, d, extend):
    """Declared limit date, moved to the next business day only when the extension flag is set."""
    return _roll(cal, d) if extend else d


class _Ctx:
    def __init__(self, cfg, threshold):
        present, withheld, rows = _field_results(cfg, threshold)
        ship = {d['documentId']: d['shipmentId'] for d in cfg['documents']}
        for r in rows:
            r['shipmentId'] = ship[r['documentId']]
        self.cfg, self.present, self.withheld, self.rows = cfg, present, withheld, rows
        self.have = {(d['shipmentId'], d['documentType']) for d in present}

    def get(self, shipment, doc_type, name, reasons):
        label = f'{doc_type}.{name}' if shipment is None else f'{shipment}.{doc_type}.{name}'
        if (shipment, doc_type) not in self.have:
            reasons.append(f'missing_document:{label.rsplit(".", 1)[0]}')
            return None
        row = next((r for r in self.rows if r['shipmentId'] == shipment and r['documentType'] == doc_type
                    and r['field'] == name), None)
        if row is None:
            reasons.append(f'missing_field:{label}')
        elif row['status'] != 'accepted':
            reasons.append(f'field_under_review:{label}')
            return None
        return row

    def presented(self, shipment):
        dates = [d['received'] for d in self.present if d['shipmentId'] == shipment]
        return max(dates) if dates else None


def _row(cfg, key, shipment, status, reasons, **detail):
    rid = cfg['ruleIds'][key]
    return {'check': key, 'ruleId': rid, 'citation': f"{cfg['ruleSetId']}@{cfg['ruleSetVersion']}#{rid}",
            'shipmentId': shipment, 'status': status, 'reasons': reasons, **detail}


def _aggregate(ctx, key, doc_type, name, tol, kind):
    cfg, reasons = ctx.cfg, []
    credit = ctx.get(None, CREDIT, name, reasons)
    parts = [(s, ctx.get(s, doc_type, name, reasons)) for s in cfg['shipments']]
    if reasons:
        return _row(cfg, key, None, 'review_required', reasons, source=doc_type)
    if kind == 'money':
        currencies = sorted({p['_m']['currency'] for _, p in parts} | {credit['_m']['currency']})
        if len(currencies) > 1:
            return _row(cfg, key, None, 'discrepancy', ['currency_mismatch'], source=doc_type, currencies=currencies)
    total, ref = sum((p['_v'] for _, p in parts), F(0)), credit['_v']
    upper = ref * (1 + tol['upper'])
    lower = ref * (1 - tol['lower']) if cfg['credit']['type'] == 'final' else None
    fmt = (lambda v: str(int(v))) if kind == 'money' else decimal_text
    detail = {'source': doc_type, 'perShipment': [{'shipmentId': s, 'documentId': p['documentId'], 'value': fmt(p['_v']),
                                                   'source': p['source']} for s, p in parts],
              'aggregate': fmt(total), 'credit': fmt(ref), 'undrawn': fmt(ref - total),
              'bounds': {'lower': ratio(lower) if lower is not None else None, 'upper': ratio(upper)},
              'deviation': ratio((total - ref) / ref) if ref else None}
    if kind == 'money':
        detail['currency'] = credit['_m']['currency']
    if total > upper:
        return _row(cfg, key, None, 'discrepancy', ['above_tolerance'], **detail)
    if lower is not None and total < lower:
        return _row(cfg, key, None, 'discrepancy', ['below_tolerance'], **detail)
    return _row(cfg, key, None, 'consistent', [], **detail)


def _date_check(cfg, key, shipment, value, limit, declared, reason):
    days = (value - limit).days
    detail = {'date': value.isoformat(), 'declaredLimit': declared.isoformat(), 'effectiveLimit': limit.isoformat(),
              'daysAfter': days}
    return _row(cfg, key, shipment, 'discrepancy' if days > 0 else 'consistent', [reason] if days > 0 else [], **detail)


def _checks(ctx):
    cfg, terms, cal = ctx.cfg, ctx.cfg['credit'], ctx.cfg['calendar']
    out = [_aggregate(ctx, 'aggregateAmount', 'commercial_invoice', 'amount', terms['amountTol'], 'money'),
           _aggregate(ctx, 'aggregateQuantity', terms['quantitySource'], 'quantity', terms['quantityTol'], 'quantity')]
    n = len(cfg['shipments'])
    bad = terms['partial'] == 'prohibited' and n > 1
    out.append(_row(cfg, 'partialShipments', None, 'discrepancy' if bad else 'consistent',
                    ['multiple_shipments_prohibited'] if bad else [], shipments=n, policy=terms['partial']))
    for s in cfg['shipments']:
        reasons = []
        credit = ctx.get(None, CREDIT, 'latestShipmentDate', reasons)
        bl = ctx.get(s, 'bill_of_lading', 'shipmentDate', reasons)
        if reasons:
            out.append(_row(cfg, 'latestShipment', s, 'review_required', reasons))
        else:
            try:
                lim = _limit(cal, credit['_v'], terms['extension']['latestShipmentDate'])
                out.append(_date_check(cfg, 'latestShipment', s, bl['_v'], lim, credit['_v'], 'shipment_after_latest_date'))
            except _Coverage as gap:
                out.append(_row(cfg, 'latestShipment', s, 'review_required', [f'calendar_coverage_exceeded:{gap.value}']))
        reasons = []
        bl = ctx.get(s, 'bill_of_lading', 'shipmentDate', reasons)
        if reasons:
            out.append(_row(cfg, 'presentationPeriod', s, 'review_required', reasons))
            continue
        try:
            if terms['basis'] == 'calendar':
                declared = bl['_v'] + timedelta(days=terms['periodDays'])
                lim = _limit(cal, declared, terms['extension']['presentationPeriodEnd'])
            else:
                declared = lim = _add_business(cal, bl['_v'], terms['periodDays'])
            row = _date_check(cfg, 'presentationPeriod', s, ctx.presented(s), lim, declared, 'presented_after_period')
            out.append({**row, 'shipmentDate': bl['_v'].isoformat(), 'basis': terms['basis'], 'days': terms['periodDays']})
        except _Coverage as gap:
            out.append(_row(cfg, 'presentationPeriod', s, 'review_required', [f'calendar_coverage_exceeded:{gap.value}']))
    reasons = []
    credit = ctx.get(None, CREDIT, 'expiryDate', reasons)
    done = [ctx.presented(s) for s in cfg['shipments'] if ctx.presented(s)]
    if not done:
        reasons.append('no_shipment_documents_presented')
    if reasons:
        out.append(_row(cfg, 'expiry', None, 'review_required', reasons))
    else:
        try:
            lim = _limit(cal, credit['_v'], terms['extension']['expiryDate'])
            out.append(_date_check(cfg, 'expiry', None, max(done), lim, credit['_v'], 'presented_after_expiry'))
        except _Coverage as gap:
            out.append(_row(cfg, 'expiry', None, 'review_required', [f'calendar_coverage_exceeded:{gap.value}']))
    for s in cfg['shipments']:
        missing = [t for t in cfg['required'] if (s, t) not in ctx.have]
        out.append(_row(cfg, 'requiredDocuments', s, 'discrepancy' if missing else 'consistent',
                        ['missing_document'] if missing else [], missingDocumentTypes=missing))
    order = RULE_KEYS.split()
    return sorted(out, key=lambda r: (order.index(r['check']), r['shipmentId'] or ''))


def _assess(cfg, threshold):
    ctx = _Ctx(cfg, threshold)
    checks = _checks(ctx)
    disc = sorted((c for c in checks if c['status'] == 'discrepancy'), key=lambda c: (c['ruleId'], c['shipmentId'] or ''))
    queue = ([{'item': 'field', 'documentId': r['documentId'], 'shipmentId': r['shipmentId'], 'field': r['field'],
               'reasons': r['reviewReasons'], 'source': r['source']} for r in ctx.rows if r['status'] == 'review']
             + [{'item': 'check', 'ruleId': c['ruleId'], 'shipmentId': c['shipmentId'], 'reasons': c['reasons']}
                for c in checks if c['status'] == 'review_required'])
    status = 'discrepancies_found' if disc else 'review_required' if queue else 'no_discrepancy_detected'
    return {'ctx': ctx, 'checks': checks, 'discrepancies': disc, 'queue': queue, 'status': status}


def check_presentation(c):
    """Aggregate partial shipments against credit totals and check shipment / presentation / expiry dates."""
    fields(c, CONFIG_FIELDS, 'tradeDocPresentation')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    cfg = _config(c)
    a = _assess(cfg, cfg['threshold'])
    ctx, cal = a['ctx'], cfg['calendar']
    fields_out = [{k: v for k, v in r.items() if not k.startswith('_')} for r in ctx.rows]
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'complianceDetermination': 'not_made_rule_ids_are_declared_configuration',
            'exportStatus': 'requires_reviewer_approval', 'extraction': 'caller_supplied_not_performed',
            'reusedSlice': 'trade-doc-recon-1.0.0 normalisation and review routing (unchanged)',
            'presentationId': cfg['presentationId'], 'ruleSet': {'ruleSetId': cfg['ruleSetId'], 'version': cfg['ruleSetVersion'],
                                                                 'ruleIds': dict(cfg['ruleIds'])},
            'calendar': {'calendarId': cal['calendarId'], 'version': cal['version'], 'weekendDays': sorted(cal['weekend']),
                         'holidayCount': len(cal['holidays']), 'coverageStart': cal['start'].isoformat(),
                         'coverageEnd': cal['end'].isoformat()},
            'informationCutoff': cfg['cutoff'].isoformat(), 'minConfidence': ratio(cfg['threshold']),
            'presentationType': cfg['credit']['type'], 'shipments': list(cfg['shipments']),
            'withheldAfterCutoff': {'count': len(ctx.withheld), 'documentIds': ctx.withheld},
            'documents': [{'documentId': d['documentId'], 'documentType': d['documentType'], 'shipmentId': d['shipmentId'],
                           'pageCount': d['pageCount'], 'receivedDate': d['received'].isoformat()} for d in ctx.present],
            'shipmentPresentationDates': {s: (ctx.presented(s).isoformat() if ctx.presented(s) else None)
                                          for s in cfg['shipments']},
            'fields': fields_out, 'checks': a['checks'], 'discrepancies': a['discrepancies'], 'reviewQueue': a['queue'],
            'counts': {'fields': len(ctx.rows), 'accepted': sum(r['status'] == 'accepted' for r in ctx.rows),
                       'review': sum(r['status'] == 'review' for r in ctx.rows), 'checks': len(a['checks']),
                       'consistent': sum(x['status'] == 'consistent' for x in a['checks']),
                       'discrepancies': len(a['discrepancies']), 'reviewItems': len(a['queue'])},
            'presentationStatus': a['status'], 'limitations': list(LIMITATIONS)}


def _rate(n, d):
    return F(n, d) if d else None


def _score(cfg, threshold, labels, disc_labels):
    a = _assess(cfg, threshold)
    ctx = a['ctx']
    present = {d['documentId'] for d in ctx.present}
    usable = {k: v for k, v in labels.items() if k[0] in present}
    by_type, unnecessary = {}, 0
    blank = lambda: dict.fromkeys(('fields', 'accepted', 'correct', 'labels', 'review'), 0)
    for r in ctx.rows:
        t = by_type.setdefault(FIELD_TYPES[r['kind']], blank())
        t['fields'] += 1
        label = usable.get((r['documentId'], r['field']))
        if r['status'] == 'accepted':
            t['accepted'] += 1
            t['correct'] += label is not None and r['canonical'] == label
        else:
            t['review'] += 1
            unnecessary += label is not None and r['canonical'] == label
    for doc_id, name in usable:
        by_type.setdefault(FIELD_TYPES[FIELD_KINDS[name]], blank())['labels'] += 1
    detected = {(d['ruleId'], d['shipmentId']) for d in a['discrepancies']}
    return {'byType': by_type, 'detected': detected, 'hits': len(detected & disc_labels),
            'fp': len(detected - disc_labels), 'unnecessary': unnecessary, 'withheld': len(labels) - len(usable),
            'status': a['status']}


def _view(t):
    return {'fields': t['fields'], 'accepted': t['accepted'], 'correctAccepted': t['correct'], 'labels': t['labels'],
            'reviewRouted': t['review'], 'fieldPrecision': _rate(t['correct'], t['accepted']),
            'fieldRecall': _rate(t['correct'], t['labels']), 'abstentionRate': _rate(t['review'], t['fields'])}


def _public(v):
    return {k: (ratio(x) if isinstance(x, F) else x) for k, x in v.items()}


def _diff(m, b):
    return ratio(m - b) if m is not None and b is not None else None


def evaluate_field_types(c):
    """Per-field-type precision / recall / abstention and per-shipment discrepancy recall on labelled presentations.

    Model = declared minConfidence routing; baseline = accept every parseable field (confidence ignored).
    """
    fields(c, 'cases baseline requestedAssurance', 'evaluateFieldTypes')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if c['baseline'] != 'accept_all_parseable':
        _err('BASELINE_POLICY', 'baseline')
    if not isinstance(c['cases'], list) or not 1 <= len(c['cases']) <= 100:
        _err('CASE_COUNT', 'cases')
    runs, ids = [], []
    for i, case in enumerate(c['cases']):
        f = f'cases[{i}]'
        fields(case, 'caseId presentation fieldLabels discrepancyLabels', f)
        ids.append(identity(case['caseId'], f + '.caseId'))
        if not isinstance(case['presentation'], dict) or case['presentation'].get('requestedAssurance') != 'none':
            _err('ASSURANCE_POLICY', f + '.presentation.requestedAssurance')
        cfg = _config(case['presentation'])
        doc_ids = {d['documentId'] for d in cfg['documents']}
        if not isinstance(case['fieldLabels'], list):
            _err('LABEL_FIELDS', f + '.fieldLabels')
        labels = {}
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
        if not isinstance(case['discrepancyLabels'], list):
            _err('LABEL_FIELDS', f + '.discrepancyLabels')
        dl = set()
        for lab in case['discrepancyLabels']:
            fields(lab, 'ruleId shipmentId', f + '.discrepancyLabels')
            if lab['ruleId'] not in cfg['ruleIds'].values():
                _err('LABEL_UNKNOWN_RULE', f + '.discrepancyLabels.ruleId')
            if lab['shipmentId'] is not None and lab['shipmentId'] not in cfg['shipments']:
                _err('UNKNOWN_SHIPMENT', f + '.discrepancyLabels.shipmentId')
            if (lab['ruleId'], lab['shipmentId']) in dl:
                _err('DUPLICATE_LABEL', f + '.discrepancyLabels')
            dl.add((lab['ruleId'], lab['shipmentId']))
        runs.append((ids[-1], cfg, labels, dl))
    if len(set(ids)) != len(ids):
        _err('DUPLICATE_CASE_ID', 'cases.caseId')
    out, per_case = {}, {cid: {} for cid in ids}
    for name in ('model', 'baseline'):
        totals, hits, fp, unnecessary, n_disc, withheld = {}, 0, 0, 0, 0, 0
        for cid, cfg, labels, dl in runs:
            s = _score(cfg, cfg['threshold'] if name == 'model' else F(0), labels, dl)
            for k, v in s['byType'].items():
                t = totals.setdefault(k, dict.fromkeys(v, 0))
                for kk in v:
                    t[kk] += v[kk]
            hits, fp, unnecessary = hits + s['hits'], fp + s['fp'], unnecessary + s['unnecessary']
            n_disc, withheld = n_disc + len(dl), withheld + s['withheld']
            per_case[cid][name] = {'presentationStatus': s['status'],
                                   'detected': [{'ruleId': r, 'shipmentId': sh} for r, sh in sorted(s['detected'], key=lambda x: (x[0], x[1] or ''))],
                                   'falsePositiveDiscrepancies': s['fp']}
        pooled = {k: sum(t[k] for t in totals.values()) for k in ('fields', 'accepted', 'correct', 'labels', 'review')}
        out[name] = {'pooled': _view(pooled),
                     'byFieldType': {v: _view(totals[v]) for v in FIELD_TYPES.values() if v in totals},
                     'discrepancyLabels': n_disc, 'discrepanciesDetectedCorrectly': hits,
                     'discrepancyRecall': _rate(hits, n_disc), 'falsePositiveDiscrepancies': fp,
                     'unnecessaryFieldReviews': unnecessary, 'falsePositiveReviewLoad': fp + unnecessary,
                     'labelsWithheldAfterCutoff': withheld}
    m, b = out['model'], out['baseline']
    differences = {'pooledFieldPrecision': _diff(m['pooled']['fieldPrecision'], b['pooled']['fieldPrecision']),
                   'pooledFieldRecall': _diff(m['pooled']['fieldRecall'], b['pooled']['fieldRecall']),
                   'pooledAbstentionRate': _diff(m['pooled']['abstentionRate'], b['pooled']['abstentionRate']),
                   'discrepancyRecall': _diff(m['discrepancyRecall'], b['discrepancyRecall']),
                   'falsePositiveReviewLoad': m['falsePositiveReviewLoad'] - b['falsePositiveReviewLoad'],
                   'byFieldType': {k: {x: _diff(m['byFieldType'][k][x], b['byFieldType'][k][x])
                                       for x in ('fieldPrecision', 'fieldRecall', 'abstentionRate')}
                                   for k in m['byFieldType'] if k in b['byFieldType']}}
    for v in out.values():
        v['pooled'] = _public(v['pooled'])
        v['byFieldType'] = {k: _public(x) for k, x in v['byFieldType'].items()}
        v['discrepancyRecall'] = ratio(v['discrepancyRecall']) if v['discrepancyRecall'] is not None else None
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'metricRules': {'fieldPrecision': 'accepted fields whose canonical value equals the label / accepted fields '
                                              '(an accepted field with no label counts as incorrect)',
                            'fieldRecall': 'correct accepted fields / labels on documents present at cutoff',
                            'abstentionRate': 'review-routed fields / extracted fields',
                            'fieldTypes': 'dates, amounts (money), parties, quantities, codes by slice-1 field kind',
                            'discrepancyRecall': 'labelled (ruleId, shipmentId) pairs detected / labelled pairs',
                            'falsePositiveReviewLoad': 'detected pairs not labelled + review-routed fields whose '
                                                       'normalised value equals the label',
                            'extractionLatency': 'not_measured: extraction is caller-supplied'},
            'baselineRule': 'accept_all_parseable: identical normalisation and rules, confidence ignored (threshold 0)',
            'caseIds': ids, 'cases': per_case, 'model': m, 'baseline': b, 'modelMinusBaseline': differences,
            'extractionLatency': 'not_measured', 'thresholds': 'none_declared: metrics are descriptive only',
            'limitations': list(LIMITATIONS) + ['Fixtures are caller-supplied synthetic labels; no predictive utility is claimed.']}
