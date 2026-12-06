"""GF-M13 evaluation of the existing reconciliation and bundle-integrity layers on annotated synthetic bundles.

    python -m gefi_quant.trade_doc_corpus_eval tests/trade-doc-annotated-bundles-v1.json > result.json

Reported by document type, with counts as well as rates:
- fields (slice 1, `reconcile_documents`, against the `accept_all_parseable` baseline): precision and recall
  against the injected-truth labels, abstentions (review-routed fields), unnecessary reviews (review-routed but
  the extracted value was right) and wrong values accepted;
- discrepancies (slice 1; a rule counts under both of its document types, `discrepanciesPooled` once): each labelled rule is caught (discrepancy), abstained (review_required) or missed;
  each unlabelled detected discrepancy is false, and is attributed to an injected extraction error when one
  feeds the rule;
- pages (slice 3, `check_bundle`, against `page_count_only`): document-level TP/FP/FN, so swaps and
  count-preserving defects are visible;
- parties (slice 3): each party check's outcome against the true identity relation.
Each metric names what it depends on: values the caller extracted (`caller_supplied_extraction`), page
fingerprints the caller declared (`caller_supplied_fingerprints`) or the caller's transliteration table. OCR is
not run, so no OCR metric is reported.
"""
from collections import defaultdict
from hashlib import sha256
import json
import sys
from .trade_doc_recon import reconcile_documents, DOCUMENT_TYPES
from .trade_doc_bundle import check_bundle

VERSION = 'trade-doc-corpus-eval-1.0.0'
DEPENDS = {'fields': 'caller_supplied_extraction (rawValue, confidence, source page)',
           'discrepancies': 'caller_supplied_extraction (rule inputs are extracted values)',
           'pages': 'caller_supplied_fingerprints (manifest and received-page identifiers)',
           'parties': 'caller_supplied_extraction (party names, no confidence in check_bundle) and the caller '
                      'transliteration table',
           'ocr': 'not_run: no extraction stage exists, so OCR accuracy and latency are not measured'}


def _r(n, d):
    return None if d == 0 else {'numerator': str(n), 'denominator': str(d)}


def _pr(c):
    for k in ('tp', 'fp', 'fn', 'tn'):
        c.setdefault(k, 0)
    c['precision'] = _r(c['tp'], c['tp'] + c['fp'])
    c['recall'] = _r(c['tp'], c['tp'] + c['fn'])
    return c


def evaluate(corpus):
    bundles = corpus['bundles']
    checks = {c['ruleId']: c for c in bundles[0]['recon']['ruleSet']['checks']}
    types = list(DOCUMENT_TYPES)
    fields = {pol: {t: defaultdict(int) for t in types} for pol in ('model', 'baseline')}
    disc = {t: defaultdict(int) for t in types}
    disc_rows, pages = [], {pol: {t: defaultdict(int) for t in types} for pol in ('model', 'page_count_only')}
    page_rows, parties, party_rows = [], defaultdict(int), []
    for b in bundles:
        lab = b['labels']
        truth = {(x['documentId'], x['field']): x['canonical'] for x in lab['fieldLabels']}
        wrong = {(x['documentId'], x['field']) for x in lab['injectedExtractionErrors']}
        r = reconcile_documents(b['recon'])
        dtype = {d['documentId']: d['documentType'] for d in b['recon']['documents']}
        for f in r['fields']:
            key, t = (f['documentId'], f['field']), f['documentType']
            correct = f.get('canonical') is not None and f['canonical'] == truth.get(key)
            for pol in ('model', 'baseline'):
                parsed = f.get('canonical') is not None
                accepted = f['status'] == 'accepted' if pol == 'model' else parsed
                c = fields[pol][t]
                c['fields'] += 1
                if accepted:
                    c['accepted'] += 1
                    c['correctAccepted'] += correct
                    c['wrongAccepted'] += not correct
                else:
                    c['abstentions'] += 1
                    c['unnecessaryReviews'] += correct
        status = {x['ruleId']: x['status'] for x in r['checks']}
        detected = {x['ruleId'] for x in r['discrepancies'] if x['ruleId'] in checks}
        for rid, ch in checks.items():
            sides = {ch['left']['documentType'], ch['right']['documentType']}
            labelled = rid in lab['discrepancyLabels']
            st = 'discrepancy' if rid in detected else status.get(rid)
            fed_by_error = sorted(f'{d}.{f}' for (d, f) in wrong
                                  if dtype[d] in sides and f in (ch['left']['field'], ch['right']['field']))
            outcome = (('caught' if st == 'discrepancy' else 'abstained' if st == 'review_required' else 'missed')
                       if labelled else
                       ('false_discrepancy' if st == 'discrepancy' else
                        'unnecessary_review' if st == 'review_required' and not fed_by_error else
                        'justified_review' if st == 'review_required' else 'consistent'))
            for t in sides:
                disc[t][outcome] += 1
            if outcome != 'consistent':
                disc_rows.append({'bundleId': b['id'], 'ruleId': rid, 'documentTypes': sorted(sides),
                                  'labelled': labelled, 'status': st, 'outcome': outcome,
                                  'injectedExtractionErrorsFeedingRule': fed_by_error})
        g = check_bundle(b['integrity'])
        found = defaultdict(list)
        for f in g['pageFindings']:
            found[f['documentId']].append(f['kind'])
        labelled_docs = defaultdict(list)
        for x in lab['pageDefects']:
            labelled_docs[x['documentId']].append(x['kind'])
        for d in b['integrity']['documents']:
            did, t = d['documentId'], d['documentType']
            pos = bool(labelled_docs[did])
            for pol, flag in (('model', bool(found[did])),
                              ('page_count_only', len(d['receivedPages']) != len(d['pageManifest']))):
                c = pages[pol][t]
                c['documents'] += 1
                c['tp' if pos and flag else 'fp' if flag else 'fn' if pos else 'tn'] += 1
            if pos or found[did]:
                page_rows.append({'bundleId': b['id'], 'documentId': did, 'documentType': t,
                                  'labelled': sorted(labelled_docs[did]), 'modelFindings': sorted(found[did]),
                                  'pageCountBaselineFlags': len(d['receivedPages']) != len(d['pageManifest'])})
        for p in g['partyChecks']:
            rel = lab['partyIdentity'][p['ruleId']]
            key = f"{rel}:{p['status']}"
            parties[key] += 1
            if p['status'] != 'accepted' or rel != 'same_entity':
                party_rows.append({'bundleId': b['id'], 'ruleId': p['ruleId'], 'truth': rel, 'status': p['status'],
                                   'outcome': p['outcome'], 'reasons': p.get('reasons', [])})
    out_fields = {}
    for pol, by in fields.items():
        out_fields[pol] = {}
        for t, c in by.items():
            if not c['fields']:
                continue
            c = {k: c[k] for k in ('fields', 'accepted', 'correctAccepted', 'wrongAccepted', 'abstentions',
                                   'unnecessaryReviews')}
            c['precision'] = _r(c['correctAccepted'], c['accepted'])
            c['recall'] = _r(c['correctAccepted'], c['fields'])
            out_fields[pol][t] = c
    return {'evaluator': VERSION, 'setId': corpus['setId'], 'generator': corpus['generator'],
            'bundles': len(bundles), 'dependsOn': dict(DEPENDS),
            'fields': out_fields,
            'discrepancies': {t: {k: c[k] for k in ('caught', 'abstained', 'missed', 'false_discrepancy',
                                                    'unnecessary_review', 'justified_review', 'consistent')}
                              for t, c in disc.items() if c},
            'discrepanciesPooled': {k: sum(1 for x in disc_rows if x['outcome'] == k) for k in
                                    ('caught', 'abstained', 'missed', 'false_discrepancy', 'unnecessary_review',
                                     'justified_review')},
            'discrepancyLabels': sum(len(b['labels']['discrepancyLabels']) for b in bundles),
            'discrepancyRows': disc_rows,
            'pages': {pol: {t: _pr(dict(c)) for t, c in by.items() if c} for pol, by in pages.items()},
            'pageRows': page_rows,
            'parties': dict(sorted(parties.items())), 'partyRows': party_rows,
            'notClaimed': 'synthetic bundles with injected defects; labels are the generator\'s injection record; '
                          'no OCR, no extraction quality, no screening; GF-M13 remains not_run'}


def evaluate_file(path):
    with open(path, 'rb') as f:
        raw = f.read()
    return {**evaluate(json.loads(raw)), 'setSha256': sha256(raw).hexdigest()}


if __name__ == '__main__':
    json.dump(evaluate_file(sys.argv[1]), sys.stdout, indent=1, sort_keys=True, ensure_ascii=False)
    sys.stdout.write('\n')
