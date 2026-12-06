"""GF-M13 slice 3: trade-document bundle integrity checks and environment-dependent latency.

Deterministic integrity checks over caller-supplied bundles, with no OCR, screening or classification:
- a declared page manifest per document (caller page fingerprints) against the pages actually received, detecting
  missing, duplicated, swapped / out-of-order, foreign (another document's) and unknown pages, and requiring every
  field's source page to belong to its own document;
- party names compared with slice-1 normalisation; a non-Latin name is matched only through a declared, versioned
  transliteration table, and such a match is routed to review, never accepted;
- screening-source references checked against a declared, versioned registry: unknown, not-yet-effective,
  superseded or over-age versions are rejected. No sanctions or other screening is performed;
- normalisation / reconciliation / integrity latency measured with the shared latency probe and reported as an
  environment-dependent measurement only.
Slice 1 (`trade-doc-recon-1.0.0`) is reused unchanged.
"""
import re
import unicodedata
from fractions import Fraction as F
from .reference_common import fields, identity, ratio, metadata, blocked, integer, decimal, NumericalError
from .cash import day
from .trade_doc_recon import (DOCUMENT_TYPES, FIELD_KINDS, _party, _source, _config as _recon_config,
                              _field_results, reconcile_documents)
from .latency_probe import measure

VERSION = 'trade-doc-bundle-1.0.0'
MODEL = 'GF-M13'
MAX_DOCUMENTS = 20
MAX_MANIFEST_PAGES = 500
MAX_RECEIVED_PAGES = 1000
PAGE_FINDINGS = ('missing_page', 'duplicated_page', 'swapped_pages', 'pages_out_of_order', 'foreign_page',
                 'unknown_page')
SCREENING_REJECTIONS = ('unknown_source', 'unknown_version', 'version_not_effective_at_cutoff', 'superseded_version',
                        'stale_age_exceeded')
CONFIG_FIELDS = ('bundleId informationCutoff partySuffixes transliterationTable screeningRegistry '
                 'screeningReferences partyChecks documents requestedAssurance')
UNITS = {'page': 'manifestPage: 1-based position in the declared manifest; receivedPosition: 1-based position in '
                 'the received page sequence (field source.page refers to this)',
         'fingerprint': 'caller-declared page identifier (e.g. sha256:<hex> of page bytes); not computed here',
         'bbox': 'normalised page coordinates [x0,y0,x1,y1] in [0,1], x0<x1, y0<y1 (slice-1 validation)',
         'date': 'ISO calendar date YYYY-MM-DD', 'days': 'integer calendar days',
         'latency': 'integer nanoseconds of wall-clock time from latency-probe-1.0.0; environment-dependent',
         'rates': 'exact {numerator, denominator}; null when the denominator is zero'}
RULES = {
    'pointInTime': 'documents with receivedDate > informationCutoff are withheld with their manifests, counted and '
                   'treated as absent; registry versions with effectiveDate > cutoff are not effective',
    'manifest': 'each document declares its pages as an ordered list of unique fingerprints; a fingerprint may be '
                'declared by only one document',
    'missingPage': 'manifest page whose fingerprint is not among the document\'s received pages',
    'duplicatedPage': 'manifest page whose fingerprint is received more than once in the document',
    'foreignPage': 'received page whose fingerprint is declared by another present document',
    'unknownPage': 'received page whose fingerprint is declared by no present document',
    'order': 'manifest page numbers of own pages in received order (first occurrence only); pages whose rank '
             'differs from manifest order are displaced: exactly two -> swapped_pages, more -> pages_out_of_order',
    'crossDocumentSwap': 'documents A and B each holding a page of the other are listed as a cross-document swap',
    'sourcePage': 'field source.page is a received position (1..received pages, else SOURCE_PAGE_RANGE); a source on '
                  'a page outside the document\'s own manifest routes the field to review '
                  '(source_page_not_in_document) and it is never used',
    'partyLatin': 'both sides normalise with slice-1 party rules -> match if identical, else mismatch (an issue)',
    'partyTransliterated': 'a side with non-Latin characters is looked up exactly (NFC, whitespace collapsed) in the '
                           'declared transliteration table; no entry -> review (no_transliteration_entry); with '
                           'entries the Latin forms are compared and the result (transliteration_match or '
                           'transliteration_mismatch) is routed to review, never accepted',
    'screening': 'per source the current version is the registered version with the latest effectiveDate <= cutoff; '
                 'unknown source / unknown version / version_not_effective_at_cutoff / superseded_version / '
                 'stale_age_exceeded (cutoff - effectiveDate > maxAgeDays) -> rejected; otherwise '
                 'accepted_reference. Acceptance validates provenance only: no screening is performed',
    'bundleStatus': 'integrity_issues_found if any page finding, party mismatch or rejected screening reference; '
                    'else review_required if any review item; else no_integrity_issue_detected',
    'ordering': 'documents by id; findings by (documentId, kind, page); checks in declared order; references by id'}
LIMITATIONS = ['No OCR, page rendering or fingerprinting is run; manifests and received page fingerprints are '
               'caller-supplied and only compared.',
               'Transliteration is never inferred; only the declared table is used, and every transliterated match '
               'needs reviewer confirmation.',
               'No sanctions screening, goods classification or legal determination is made; the registry check only '
               'validates which declared source version a reference cites.',
               'Latency is a single-environment wall-clock measurement of model-local Python code, not of OCR or a '
               'service; it is not a service-level objective.',
               'A reviewer must resolve every review item before any export enters an operational workflow.']
NOT_CLAIMED = ('no OCR or extraction quality, no screening result, no transliteration accuracy, no compliance '
               'determination, no latency objective, no predictive utility; experiment GF-M13 is not_run')


def _err(code, field):
    raise NumericalError(code, field)


def _key(text):
    return ' '.join(unicodedata.normalize('NFC', text).split())


def _suffixes(s):
    if (not isinstance(s, list) or len(s) > 50 or len(set(map(str, s))) != len(s)
            or any(not isinstance(x, str) or not re.fullmatch(r'[A-Z0-9]{1,20}', x) for x in s)):
        _err('INVALID_PARTY_SUFFIX', 'partySuffixes')
    return set(s)


def _table(t, suffixes):
    fields(t, 'tableId version entries', 'transliterationTable')
    out = {'tableId': identity(t['tableId'], 'transliterationTable.tableId'),
           'version': identity(t['version'], 'transliterationTable.version'), 'entries': {}}
    if not isinstance(t['entries'], list) or len(t['entries']) > 2000:
        _err('TRANSLITERATION_COUNT', 'transliterationTable.entries')
    ids = set()
    for e in t['entries']:
        f = 'transliterationTable.entries'
        fields(e, 'entryId source latin', f)
        eid = identity(e['entryId'], f + '.entryId')
        if eid in ids:
            _err('DUPLICATE_TRANSLITERATION_ID', f + '.entryId')
        ids.add(eid)
        if not isinstance(e['source'], str) or not 1 <= len(e['source']) <= 200:
            _err('INVALID_TRANSLITERATION_SOURCE', f + '.source')
        if _party(e['source'], suffixes)[1] != 'unsupported_characters':
            _err('INVALID_TRANSLITERATION_SOURCE', f + '.source')
        if not isinstance(e['latin'], str) or not 1 <= len(e['latin']) <= 200:
            _err('INVALID_TRANSLITERATION_LATIN', f + '.latin')
        latin, problem = _party(e['latin'], suffixes)
        if problem:
            _err('INVALID_TRANSLITERATION_LATIN', f + '.latin')
        k = _key(e['source'])
        if k in out['entries']:
            _err('DUPLICATE_TRANSLITERATION_SOURCE', f + '.source')
        out['entries'][k] = {'entryId': eid, 'latin': latin['name']}
    return out


def _registry(r):
    fields(r, 'registryId version sources', 'screeningRegistry')
    out = {'registryId': identity(r['registryId'], 'screeningRegistry.registryId'),
           'version': identity(r['version'], 'screeningRegistry.version'), 'sources': {}}
    if not isinstance(r['sources'], list) or len(r['sources']) > 200:
        _err('REGISTRY_SOURCE_COUNT', 'screeningRegistry.sources')
    for s in r['sources']:
        f = 'screeningRegistry.sources'
        fields(s, 'sourceId maxAgeDays versions', f)
        sid = identity(s['sourceId'], f + '.sourceId')
        if sid in out['sources']:
            _err('DUPLICATE_SCREENING_SOURCE', f + '.sourceId')
        if not isinstance(s['versions'], list) or not 1 <= len(s['versions']) <= 500:
            _err('REGISTRY_VERSION_COUNT', f + '.versions')
        versions = {}
        for v in s['versions']:
            fields(v, 'version effectiveDate', f + '.versions')
            vid = identity(v['version'], f + '.versions.version')
            if vid in versions:
                _err('DUPLICATE_SOURCE_VERSION', f + '.versions.version')
            versions[vid] = day(v['effectiveDate'], f + '.versions.effectiveDate')
        if len(set(versions.values())) != len(versions):
            _err('DUPLICATE_EFFECTIVE_DATE', f + '.versions.effectiveDate')
        out['sources'][sid] = {'maxAgeDays': integer(s['maxAgeDays'], 0, 3660, f + '.maxAgeDays'), 'versions': versions}
    return out


def _fingerprints(value, upper, code, field):
    if not isinstance(value, list) or not 1 <= len(value) <= upper:
        _err(code, field)
    return [identity(x, field) for x in value]


def _confidence(value, field):
    score = decimal(value, field)
    if not 0 <= score <= 1:
        _err('CONFIDENCE_RANGE', field)
    return score


def _documents(docs, with_confidence=False):
    if not isinstance(docs, list) or not 1 <= len(docs) <= MAX_DOCUMENTS:
        _err('DOCUMENT_COUNT', 'documents')
    out = {}
    for i, d in enumerate(docs):
        f = f'documents[{i}]'
        fields(d, 'documentId documentType receivedDate pageManifest receivedPages fields', f)
        did = identity(d['documentId'], f + '.documentId')
        if did in out:
            _err('DUPLICATE_DOCUMENT_ID', f + '.documentId')
        if d['documentType'] not in DOCUMENT_TYPES:
            _err('INVALID_DOCUMENT_TYPE', f + '.documentType')
        manifest = _fingerprints(d['pageManifest'], MAX_MANIFEST_PAGES, 'MANIFEST_PAGE_COUNT', f + '.pageManifest')
        if len(set(manifest)) != len(manifest):
            _err('DUPLICATE_MANIFEST_PAGE', f + '.pageManifest')
        received = _fingerprints(d['receivedPages'], MAX_RECEIVED_PAGES, 'RECEIVED_PAGE_COUNT', f + '.receivedPages')
        if not isinstance(d['fields'], list) or len(d['fields']) > 100:
            _err('FIELD_COUNT', f + '.fields')
        flds = {}
        for j, x in enumerate(d['fields']):
            g = f'{f}.fields[{j}]'
            fields(x, 'field rawValue source confidence' if with_confidence else 'field rawValue source', g)
            if x['field'] not in FIELD_KINDS:
                _err('UNKNOWN_FIELD', g + '.field')
            if x['field'] in flds:
                _err('DUPLICATE_FIELD', g + '.field')
            if not isinstance(x['rawValue'], str) or not 1 <= len(x['rawValue']) <= 500:
                _err('INVALID_RAW_VALUE', g + '.rawValue')
            flds[x['field']] = {'raw': x['rawValue'], 'source': _source(x['source'], len(received), g + '.source')}
            if with_confidence:
                flds[x['field']]['confidence'] = None if x['confidence'] is None else _confidence(x['confidence'], g + '.confidence')
        out[did] = {'documentId': did, 'documentType': d['documentType'],
                    'received': day(d['receivedDate'], f + '.receivedDate'), 'manifest': manifest,
                    'pages': received, 'fields': flds}
    owners = {}
    for d in out.values():
        for fp in d['manifest']:
            if fp in owners:
                _err('MANIFEST_FINGERPRINT_SHARED', 'documents.pageManifest')
            owners[fp] = d['documentId']
    return out


def _party_checks(checks, docs):
    if not isinstance(checks, list) or len(checks) > 200:
        _err('CHECK_COUNT', 'partyChecks')
    out, ids = [], set()
    for i, ch in enumerate(checks):
        f = f'partyChecks[{i}]'
        fields(ch, 'ruleId left right', f)
        rid = identity(ch['ruleId'], f + '.ruleId')
        if rid in ids:
            _err('DUPLICATE_RULE_ID', f + '.ruleId')
        ids.add(rid)
        sides = []
        for s in ('left', 'right'):
            fields(ch[s], 'documentId field', f + '.' + s)
            if ch[s]['documentId'] not in docs:
                _err('UNKNOWN_DOCUMENT', f + '.' + s + '.documentId')
            if FIELD_KINDS.get(ch[s]['field']) != 'party':
                _err('NOT_PARTY_FIELD', f + '.' + s + '.field')
            sides.append((ch[s]['documentId'], ch[s]['field']))
        out.append({'ruleId': rid, 'sides': sides})
    return out


def _references(refs):
    if not isinstance(refs, list) or len(refs) > 100:
        _err('REFERENCE_COUNT', 'screeningReferences')
    out = {}
    for r in refs:
        fields(r, 'referenceId sourceId version', 'screeningReferences')
        rid = identity(r['referenceId'], 'screeningReferences.referenceId')
        if rid in out:
            _err('DUPLICATE_REFERENCE_ID', 'screeningReferences.referenceId')
        out[rid] = {'sourceId': identity(r['sourceId'], 'screeningReferences.sourceId'),
                    'version': identity(r['version'], 'screeningReferences.version')}
    return out


def _parse(c, with_confidence=False):
    fields(c, CONFIG_FIELDS + (' minConfidence' if with_confidence else ''), 'tradeDocBundle')
    suffixes = _suffixes(c['partySuffixes'])
    docs = _documents(c['documents'], with_confidence)
    return {'bundleId': identity(c['bundleId'], 'bundleId'), 'cutoff': day(c['informationCutoff'], 'informationCutoff'),
            'suffixes': suffixes, 'table': _table(c['transliterationTable'], suffixes),
            'registry': _registry(c['screeningRegistry']), 'references': _references(c['screeningReferences']),
            'checks': _party_checks(c['partyChecks'], docs), 'documents': docs,
            'minConfidence': _confidence(c['minConfidence'], 'minConfidence') if with_confidence else None}


def _page_findings(present):
    owners = {fp: d['documentId'] for d in present.values() for fp in d['manifest']}
    findings = []
    for did in sorted(present):
        d = present[did]
        index = {fp: k + 1 for k, fp in enumerate(d['manifest'])}
        positions = {}
        for pos, fp in enumerate(d['pages'], 1):
            if fp in index:
                positions.setdefault(index[fp], []).append(pos)
            elif fp in owners:
                findings.append({'documentId': did, 'kind': 'foreign_page', 'receivedPosition': pos,
                                 'belongsTo': owners[fp], 'manifestPage': present[owners[fp]]['manifest'].index(fp) + 1})
            else:
                findings.append({'documentId': did, 'kind': 'unknown_page', 'receivedPosition': pos})
        for k in range(1, len(d['manifest']) + 1):
            if k not in positions:
                findings.append({'documentId': did, 'kind': 'missing_page', 'manifestPage': k})
            elif len(positions[k]) > 1:
                findings.append({'documentId': did, 'kind': 'duplicated_page', 'manifestPage': k,
                                 'receivedPositions': positions[k]})
        observed = [k for k, _ in sorted(positions.items(), key=lambda kv: kv[1][0])]
        displaced = [k for k, e in zip(observed, sorted(observed)) if k != e]
        if len(displaced) == 2:
            findings.append({'documentId': did, 'kind': 'swapped_pages', 'manifestPages': sorted(displaced),
                             'observedOrder': observed})
        elif displaced:
            findings.append({'documentId': did, 'kind': 'pages_out_of_order', 'manifestPages': sorted(displaced),
                             'observedOrder': observed})
    holds = {(f['documentId'], f['belongsTo']) for f in findings if f['kind'] == 'foreign_page'}
    swaps = [{'documentIds': [a, b]} for a, b in sorted(holds) if a < b and (b, a) in holds]
    findings.sort(key=lambda f: (f['documentId'], PAGE_FINDINGS.index(f['kind']),
                                 f.get('manifestPage', f.get('receivedPosition', 0)), f.get('receivedPosition', 0)))
    return findings, swaps


def _fields(present, threshold):
    rows = []
    for did in sorted(present):
        d = present[did]
        own = set(d['manifest'])
        for name in sorted(d['fields']):
            x = d['fields'][name]
            fp = d['pages'][x['source']['page'] - 1]
            ok = fp in own
            reasons = [] if ok else ['source_page_not_in_document']
            confidence = {}
            if threshold is not None:
                score = x['confidence']
                confidence['extractionConfidence'] = None if score is None else ratio(score)
                if score is None:
                    reasons.append('extraction_confidence_unavailable')
                elif score < threshold:
                    reasons.append('extraction_confidence_below_threshold')
            rows.append({'documentId': did, 'field': name, 'source': x['source'],
                         'manifestPage': d['manifest'].index(fp) + 1 if ok else None,
                         'status': 'review' if reasons else 'source_verified',
                         'reviewReasons': reasons, '_raw': x['raw'], **confidence})
    return rows


def _party_side(row, doc_id, name, present, p):
    label = f'{doc_id}.{name}'
    if doc_id not in present:
        return None, f'missing_document:{doc_id}'
    if row is None:
        return None, f'missing_field:{label}'
    if row['status'] != 'source_verified':
        return None, f"{row['reviewReasons'][0]}:{label}"
    value, problem = _party(row['_raw'], p['suffixes'])
    if problem == 'unsupported_characters':
        entry = p['table']['entries'].get(_key(row['_raw']))
        if entry is None:
            return None, f'no_transliteration_entry:{label}'
        return {'name': entry['latin'], 'via': entry['entryId']}, None
    if problem:
        return None, f'unparseable_party:{label}'
    return {'name': value['name'], 'via': None}, None


def _party_results(p, present, rows):
    lookup = {(r['documentId'], r['field']): r for r in rows}
    t = p['table']
    out = []
    for ch in p['checks']:
        sides, reasons = [], []
        for doc_id, name in ch['sides']:
            v, why = _party_side(lookup.get((doc_id, name)), doc_id, name, present, p)
            sides.append(v)
            if why:
                reasons.append(why)
        res = {'ruleId': ch['ruleId'], 'left': {'documentId': ch['sides'][0][0], 'field': ch['sides'][0][1]},
               'right': {'documentId': ch['sides'][1][0], 'field': ch['sides'][1][1]}}
        if reasons:
            out.append({**res, 'status': 'review_required', 'outcome': 'not_compared', 'reasons': reasons,
                        'transliterationCitations': []})
            continue
        same = sides[0]['name'] == sides[1]['name']
        via = sorted({s['via'] for s in sides if s['via']})
        cites = [f"{t['tableId']}@{t['version']}#{e}" for e in via]
        names = {'leftName': sides[0]['name'], 'rightName': sides[1]['name']}
        if via:
            out.append({**res, **names, 'status': 'review_required',
                        'outcome': 'transliteration_match' if same else 'transliteration_mismatch',
                        'reasons': ['transliteration_requires_review'], 'transliterationCitations': cites})
        else:
            out.append({**res, **names, 'status': 'accepted' if same else 'issue',
                        'outcome': 'match' if same else 'mismatch', 'reasons': [] if same else ['names_differ'],
                        'transliterationCitations': []})
    return out


def _screening(p):
    out = []
    for rid in sorted(p['references']):
        ref = p['references'][rid]
        src = p['registry']['sources'].get(ref['sourceId'])
        res = {'referenceId': rid, **ref}
        if src is None:
            out.append({**res, 'status': 'rejected', 'reason': 'unknown_source'})
            continue
        effective = {v: d for v, d in src['versions'].items() if d <= p['cutoff']}
        current = max(effective, key=effective.get) if effective else None
        res['currentVersionAtCutoff'] = current
        if ref['version'] not in src['versions']:
            out.append({**res, 'status': 'rejected', 'reason': 'unknown_version'})
        elif ref['version'] not in effective:
            out.append({**res, 'status': 'rejected', 'reason': 'version_not_effective_at_cutoff'})
        elif ref['version'] != current:
            out.append({**res, 'status': 'rejected', 'reason': 'superseded_version'})
        else:
            age = (p['cutoff'] - effective[current]).days
            res['ageDays'] = age
            if age > src['maxAgeDays']:
                out.append({**res, 'status': 'rejected', 'reason': 'stale_age_exceeded', 'maxAgeDays': src['maxAgeDays']})
            else:
                out.append({**res, 'status': 'accepted_reference', 'reason': None})
    return out


def _run(p):
    docs = p['documents']
    present = {k: v for k, v in docs.items() if v['received'] <= p['cutoff']}
    withheld = sorted(k for k in docs if k not in present)
    findings, swaps = _page_findings(present)
    rows = _fields(present, p['minConfidence'])
    parties = _party_results(p, present, rows)
    refs = _screening(p)
    issues = (len(findings) + sum(1 for x in parties if x['status'] == 'issue')
              + sum(1 for x in refs if x['status'] == 'rejected'))
    review = ([{'item': 'field', 'documentId': r['documentId'], 'field': r['field'], 'reasons': r['reviewReasons'],
                'source': r['source']} for r in rows if r['status'] == 'review']
              + [{'item': 'partyCheck', 'ruleId': x['ruleId'], 'outcome': x['outcome'], 'reasons': x['reasons']}
                 for x in parties if x['status'] == 'review_required'])
    status = 'integrity_issues_found' if issues else 'review_required' if review else 'no_integrity_issue_detected'
    return {'present': present, 'withheld': withheld, 'findings': findings, 'swaps': swaps, 'rows': rows,
            'parties': parties, 'references': refs, 'review': review, 'status': status, 'issues': issues}


def check_bundle(c):
    """Page-manifest integrity, source-page ownership, table-only transliterated party matching, registry checks."""
    return _check_bundle(c, VERSION, False)


def check_bundle_with_extraction_confidence(c):
    """Bundle validation with an explicit threshold and nullable extraction confidence on each field."""
    return _check_bundle(c, 'trade-doc-bundle-confidence-1.0.0', True)


def _check_bundle(c, version, with_confidence):
    fields(c, CONFIG_FIELDS + (' minConfidence' if with_confidence else ''), 'tradeDocBundle')
    meta = metadata(c, MODEL, version)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    p = _parse(c, with_confidence)
    r = _run(p)
    confidence = {'policy': {'minExtractionConfidence': ratio(p['minConfidence']),
                             'missingConfidence': 'review_required'}} if with_confidence else {}
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            **confidence,
            'extraction': 'caller_supplied_not_performed', 'screening': 'not_performed',
            'complianceDetermination': 'not_made', 'exportStatus': 'requires_reviewer_approval',
            'bundleId': p['bundleId'], 'informationCutoff': p['cutoff'].isoformat(),
            'transliterationTable': {'tableId': p['table']['tableId'], 'version': p['table']['version']},
            'screeningRegistry': {'registryId': p['registry']['registryId'], 'version': p['registry']['version']},
            'withheldAfterCutoff': {'count': len(r['withheld']), 'documentIds': r['withheld']},
            'documents': [{'documentId': k, 'documentType': d['documentType'], 'manifestPages': len(d['manifest']),
                           'receivedPages': len(d['pages']), 'receivedDate': d['received'].isoformat()}
                          for k, d in sorted(r['present'].items())],
            'pageFindings': r['findings'], 'crossDocumentSwaps': r['swaps'],
            'fields': [{k: v for k, v in x.items() if not k.startswith('_')} for x in r['rows']],
            'partyChecks': r['parties'], 'screeningReferences': r['references'], 'reviewQueue': r['review'],
            'counts': {'pageFindings': {k: sum(1 for f in r['findings'] if f['kind'] == k) for k in PAGE_FINDINGS},
                       'fieldsVerified': sum(1 for x in r['rows'] if x['status'] == 'source_verified'),
                       'fieldsReview': sum(1 for x in r['rows'] if x['status'] == 'review'),
                       'partyOutcomes': {k: sum(1 for x in r['parties'] if x['outcome'] == k)
                                         for k in ('match', 'mismatch', 'transliteration_match',
                                                   'transliteration_mismatch', 'not_compared')},
                       'screeningRejected': {k: sum(1 for x in r['references'] if x['reason'] == k)
                                             for k in SCREENING_REJECTIONS},
                       'screeningAccepted': sum(1 for x in r['references'] if x['status'] == 'accepted_reference'),
                       'issues': r['issues'], 'reviewItems': len(r['review'])},
            'bundleStatus': r['status'], 'limitations': list(LIMITATIONS), 'notClaimed': NOT_CLAIMED}


def _rate(n, d):
    return ratio(F(n, d)) if d else None


def _confusion(pred, truth):
    tp = sum(1 for k in truth if truth[k] and pred[k])
    fp = sum(1 for k in truth if not truth[k] and pred[k])
    fn = sum(1 for k in truth if truth[k] and not pred[k])
    return {'truePositive': tp, 'falsePositive': fp, 'falseNegative': fn, 'trueNegative': len(truth) - tp - fp - fn,
            'precision': _rate(tp, tp + fp), 'recall': _rate(tp, tp + fn)}


def evaluate_page_integrity(c):
    """Document-level and finding-kind recall on labelled bundles, against a page-count-only baseline."""
    fields(c, 'cases baseline requestedAssurance', 'evaluatePageIntegrity')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if c['baseline'] != 'page_count_only':
        _err('BASELINE_POLICY', 'baseline')
    if not isinstance(c['cases'], list) or not 1 <= len(c['cases']) <= 100:
        _err('CASE_COUNT', 'cases')
    truth, pred, base, ids = {}, {}, {}, set()
    kinds = {k: [0, 0] for k in PAGE_FINDINGS}
    withheld = unlabelled = 0
    for i, case in enumerate(c['cases']):
        f = f'cases[{i}]'
        fields(case, 'caseId bundle defectLabels', f)
        cid = identity(case['caseId'], f + '.caseId')
        if cid in ids:
            _err('DUPLICATE_CASE_ID', f + '.caseId')
        ids.add(cid)
        if not isinstance(case['bundle'], dict) or case['bundle'].get('requestedAssurance') != 'none':
            _err('ASSURANCE_POLICY', f + '.bundle.requestedAssurance')
        p = _parse(case['bundle'])
        r = _run(p)
        labels = set()
        if not isinstance(case['defectLabels'], list):
            _err('INVALID_LABEL', f + '.defectLabels')
        for lab in case['defectLabels']:
            fields(lab, 'documentId kind', f + '.defectLabels')
            if lab['documentId'] not in p['documents']:
                _err('LABEL_UNKNOWN_DOCUMENT', f + '.defectLabels.documentId')
            if lab['kind'] not in PAGE_FINDINGS:
                _err('INVALID_LABEL', f + '.defectLabels.kind')
            if (lab['documentId'], lab['kind']) in labels:
                _err('DUPLICATE_LABEL', f + '.defectLabels')
            labels.add((lab['documentId'], lab['kind']))
        found = {(x['documentId'], x['kind']) for x in r['findings']}
        for doc_id, kind in sorted(labels):
            if doc_id not in r['present']:
                withheld += 1
                continue
            kinds[kind][0] += 1
            kinds[kind][1] += (doc_id, kind) in found
        unlabelled += len(found - labels)
        for doc_id, d in r['present'].items():
            key = (cid, doc_id)
            truth[key] = any(l[0] == doc_id for l in labels)
            pred[key] = any(x[0] == doc_id for x in found)
            base[key] = len(d['pages']) != len(d['manifest'])
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'metricRules': {'documentLevel': 'positive = present document with >= 1 labelled page defect; model '
                                             'flags a document with >= 1 page finding',
                            'kindRecall': 'labelled (document, kind) pairs found / labelled pairs, per kind',
                            'unlabelledFindings': '(document, kind) findings with no matching label'},
            'baselineRule': 'page_count_only: flag a document iff received page count != manifest page count',
            'documentLevel': {'model': _confusion(pred, truth), 'baseline': _confusion(base, truth)},
            'kindRecall': {k: {'labelled': v[0], 'found': v[1], 'recall': _rate(v[1], v[0])} for k, v in kinds.items()},
            'unlabelledFindings': unlabelled, 'labelsWithheldAfterCutoff': withheld,
            'documentsEvaluated': len(truth), 'caseIds': sorted(ids),
            'thresholds': 'none declared; acceptance thresholds must be preregistered before a statistical run',
            'limitations': list(LIMITATIONS), 'notClaimed': NOT_CLAIMED}


def measure_latency(c):
    """Environment-dependent latency of slice-1 normalisation (by document type), reconciliation and this check."""
    fields(c, 'reconciliationBundles integrityBundles repetitions warmup requestedAssurance', 'bundleLatency')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    stages = {}
    for key in ('reconciliationBundles', 'integrityBundles'):
        if not isinstance(c[key], list) or not 1 <= len(c[key]) <= 20:
            _err('LATENCY_BUNDLE_COUNT', key)
        if any(not isinstance(b, dict) or b.get('requestedAssurance') != 'none' for b in c[key]):
            _err('ASSURANCE_POLICY', key + '.requestedAssurance')
    configs = [_recon_config(b) for b in c['reconciliationBundles']]
    for b in c['integrityBundles']:
        _parse(b)
    reps, warm = c['repetitions'], c['warmup']
    by_type = {}
    for t in DOCUMENT_TYPES:
        inputs = [{**cfg, 'documents': [d for d in cfg['documents'] if d['documentType'] == t]} for cfg in configs]
        inputs = [x for x in inputs if x['documents']]
        if inputs:
            by_type[t] = measure(lambda x: _field_results(x, x['threshold']), inputs, reps, warm)
    stages['fieldNormalisationByDocumentType'] = by_type
    stages['reconciliation'] = measure(reconcile_documents, list(c['reconciliationBundles']), reps, warm)
    stages['bundleIntegrity'] = measure(check_bundle, list(c['integrityBundles']), reps, warm)
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS),
            'measurementKind': 'environment_dependent_wall_clock', 'probe': 'latency-probe-1.0.0',
            'rules': {'stages': 'fieldNormalisationByDocumentType: slice-1 normalisation and review routing of '
                                'caller-extracted fields, one input per bundle holding only that type; '
                                'reconciliation: slice-1 reconcile_documents per bundle; bundleIntegrity: '
                                'check_bundle per bundle',
                      'extraction': 'OCR/document understanding is not performed here, so its latency is not measured',
                      'bounds': 'each probe call is bounded by latency-probe MAX_REPETITIONS and MAX_TOTAL_NS',
                      'reporting': 'single-environment measurement; never asserted in tests or compared across machines'},
            'extractionLatency': 'not_measured: OCR extraction is caller-supplied',
            'stages': stages, 'limitations': list(LIMITATIONS), 'notClaimed': NOT_CLAIMED}
