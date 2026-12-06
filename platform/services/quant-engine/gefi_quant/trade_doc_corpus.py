"""GF-M13 annotated synthetic trade-document bundles (corpus generator, `trade-doc-corpus-1.0.0`).

    python -m gefi_quant.trade_doc_corpus > tests/trade-doc-annotated-bundles-v1.json

Deterministic: no randomness, every bundle comes from an explicit scenario row, so the labels are the injection
record of the generator and never an output of the checkers they are used to measure. Each scenario yields:
- `recon`: a slice-1 `reconcile_documents` bundle (caller-supplied extracted fields with confidence and source page);
- `integrity`: a slice-3 `check_bundle` bundle (page manifests, received pages, party fields, transliteration table);
- `labels`: true canonical field values, true discrepancy rule ids, true page defects per document, and the
  true identity relation (same / different entity) for each party check.
The extracted values are synthetic stand-ins for an extraction stage that is NOT run here: an injected extraction
error is a deliberate wrong rawValue with a stated confidence, not an OCR output.
"""
import json
import sys

VERSION = 'trade-doc-corpus-1.0.0'
SET_ID = 'gfm13-annotated-bundles-v1'
INV, BL, LC, INSP = 'commercial_invoice', 'bill_of_lading', 'letter_of_credit', 'inspection_certificate'
BOX = ['0.1', '0.2', '0.4', '0.25']
PAGES = {INV: 3, BL: 2, LC: 4, INSP: 1}
PREFIX = {INV: 'inv', BL: 'bl', LC: 'lc', INSP: 'insp'}
# Manifest page (1-based) on which each field is printed.
FIELD_PAGE = {(LC, 'amount'): 1, (LC, 'beneficiary'): 1, (LC, 'applicant'): 1, (LC, 'latestShipmentDate'): 2,
              (LC, 'expiryDate'): 2, (LC, 'quantity'): 3, (LC, 'portOfLoading'): 3, (LC, 'lcNumber'): 1,
              (INV, 'amount'): 2, (INV, 'beneficiary'): 1, (INV, 'applicant'): 1, (INV, 'quantity'): 2,
              (INV, 'invoiceDate'): 1, (INV, 'lcNumber'): 3,
              (BL, 'shipper'): 1, (BL, 'shipmentDate'): 2, (BL, 'quantity'): 1, (BL, 'portOfLoading'): 1,
              (BL, 'lcNumber'): 2, (INSP, 'quantity'): 1, (INSP, 'inspectionDate'): 1}
TRANSLIT = {'tableId': 'translit-ru', 'version': '2026.1', 'entries': [
    {'entryId': 'E1', 'source': 'Иванов Трейдинг', 'latin': 'Ivanov Trading'},
    {'entryId': 'E2', 'source': 'Петров Экспорт', 'latin': 'Petrov Export'},
    {'entryId': 'E3', 'source': 'Сидоров Металл', 'latin': 'Sidorov Metall'},   # LC spells it "Sidorov Metal"
    {'entryId': 'E4', 'source': 'Кузнецов Агро', 'latin': 'Kuznetsov Agro'}]}
CHECKS = [('INV-LC-AMT', 'within_tolerance', (INV, 'amount'), (LC, 'amount'), {'lower': '0.05', 'upper': '0.05'}),
          ('INV-LC-BEN', 'equal', (INV, 'beneficiary'), (LC, 'beneficiary'), None),
          ('INV-LC-APP', 'equal', (INV, 'applicant'), (LC, 'applicant'), None),
          ('BL-LC-SHIPDATE', 'not_after', (BL, 'shipmentDate'), (LC, 'latestShipmentDate'), {'days': 0}),
          ('INV-BL-QTY', 'within_tolerance', (INV, 'quantity'), (BL, 'quantity'), {'lower': '0', 'upper': '0'}),
          ('INSP-BL-QTY', 'within_tolerance', (INSP, 'quantity'), (BL, 'quantity'), {'lower': '0', 'upper': '0'}),
          ('BL-LC-POL', 'equal', (BL, 'portOfLoading'), (LC, 'portOfLoading'), None),
          ('BL-LC-REF', 'equal', (BL, 'lcNumber'), (LC, 'lcNumber'), None)]

# One row per bundle: (scenario id, injected defects). Defect vocabulary:
#   page:<doc>:missing|swap|duplicate|missing_and_duplicate|foreign_from:<doc>|cross_swap:<doc>|rescan|replaced
#   qty_conflict (true INV/BL quantity difference), late_shipment, amount_over (true >5% excess)
#   extract_wrong:<doc>.<field>@<confidence>  (wrong extracted value, true value unchanged)
#   low_conf:<doc>.<field>@<confidence>       (correct extracted value below threshold)
#   extract_masks:<doc>.<field>@<confidence>  (wrong extracted value equal to the other side of a true discrepancy)
#   ben:<kind> with kind in latin_other | cyr_table_same | cyr_table_variant | cyr_no_entry | cyr_other
#   translit_swap (beneficiary written in Cyrillic on the invoice for an entity in the table, same entity)
SCENARIOS = [
    ('B01', []), ('B02', []), ('B03', []), ('B04', []),
    ('B05', ['page:inv:missing']), ('B06', ['page:bl:swap']), ('B07', ['page:lc:swap']),
    ('B08', ['page:inv:duplicate']), ('B09', ['page:lc:missing_and_duplicate']),
    ('B10', ['page:bl:cross_swap:inv']), ('B11', ['page:lc:foreign_from:bl']),
    ('B12', ['page:inv:swap', 'qty_conflict']), ('B13', ['qty_conflict']), ('B14', ['qty_conflict']),
    ('B15', ['extract_wrong:bl.quantity@0.97']), ('B16', ['extract_wrong:bl.quantity@0.55']),
    ('B17', ['extract_wrong:insp.quantity@0.93', 'qty_conflict']),
    ('B18', ['low_conf:inv.amount@0.62']), ('B19', ['low_conf:lc.latestShipmentDate@0.70', 'late_shipment']),
    ('B20', ['low_conf:bl.quantity@0.80', 'qty_conflict']), ('B21', ['extract_wrong:lc.amount@0.96']),
    ('B22', ['late_shipment']), ('B23', ['amount_over']), ('B24', ['amount_over', 'page:bl:missing']),
    ('B25', ['ben:cyr_table_same']), ('B26', ['ben:cyr_table_variant']), ('B27', ['ben:cyr_no_entry']),
    ('B28', ['ben:cyr_other']), ('B29', ['ben:latin_other']), ('B30', ['ben:cyr_table_same', 'page:inv:swap']),
    ('B31', ['extract_wrong:inv.beneficiary@0.91']), ('B32', ['low_conf:bl.shipper@0.40']),
    ('B33', ['page:lc:missing', 'extract_wrong:bl.shipmentDate@0.95']),
    ('B34', ['page:bl:duplicate', 'low_conf:bl.lcNumber@0.85']),
    ('B35', ['page:lc:cross_swap:inv', 'qty_conflict']), ('B36', ['ben:cyr_table_variant', 'qty_conflict']),
    # Fingerprint stress: a re-scanned page has new bytes, so a new fingerprint, but no page is wrong (no label);
    # a page replaced by an undeclared one keeps the count (missing + unknown).
    ('B37', ['page:bl:rescan']), ('B38', ['page:inv:replaced']), ('B39', ['page:lc:rescan', 'late_shipment']),
    ('B40', ['page:insp:replaced']),
    # A confident extraction error that hides a true discrepancy: the BL really shows 2 MT less, the extracted
    # value equals the invoice quantity.
    ('B41', ['qty_conflict', 'extract_masks:bl.quantity@0.96']), ('B42', ['late_shipment', 'extract_masks:bl.shipmentDate@0.97']),
]
ENTITIES = [('Acme Exports Ltd.', 'ACME EXPORTS', 'Иванов Трейдинг', 'Ivanov Trading'),
            ('Petrov Export LLC', 'PETROV EXPORT', 'Петров Экспорт', 'Petrov Export'),
            ('Sidorov Metal', 'SIDOROV METAL', 'Сидоров Металл', 'Sidorov Metall'),
            ('Kuznetsov Agro Co', 'KUZNETSOV AGRO', 'Кузнецов Агро', 'Kuznetsov Agro')]


def _truth(i):
    """True document content for bundle i (1-based); the clean shipment before any injection."""
    qty_mt = 50 + 10 * (i % 7)
    minor = (20_000 + 1_500 * (i % 11)) * 100
    ent = ENTITIES[i % len(ENTITIES)]
    return {'lcNumber': f'LC-2026-{i:03d}', 'amountMinor': minor, 'invoiceMinor': minor + (i % 3) * 100_00,
            'qtyKg': qty_mt * 1000, 'qtyMt': qty_mt, 'beneficiary': ent, 'applicant': 'Bravo Imports GmbH',
            'latest': '2026-03-15', 'ship': f'2026-03-{8 + i % 6:02d}', 'expiry': '2026-04-10',
            'invoiceDate': f'2026-03-{1 + i % 5:02d}', 'inspection': f'2026-03-{7 + i % 5:02d}', 'pol': 'CNSHA'}


def _money(minor):
    whole, cents = divmod(minor, 100)
    return f'USD {whole:,}.{cents:02d}'


def build(sid, defects, i):
    t = _truth(i)
    ben_raw = {INV: t['beneficiary'][0].upper(), LC: t['beneficiary'][0]}
    ben_canon = t['beneficiary'][1]
    labels_disc, party_truth = set(), {'BEN': 'same_entity', 'APP': 'same_entity', 'SHIP': 'same_entity'}
    inv_qty, bl_qty, insp_qty = t['qtyKg'], t['qtyKg'], t['qtyKg']
    ship = t['ship']
    inv_minor = t['invoiceMinor']
    inv_ben_canon = ben_canon
    for d in defects:
        if d == 'qty_conflict':
            bl_qty = t['qtyKg'] - 2000
            insp_qty = bl_qty
            labels_disc.add('INV-BL-QTY')
        elif d == 'late_shipment':
            ship = '2026-03-18'
            labels_disc.add('BL-LC-SHIPDATE')
        elif d == 'amount_over':
            inv_minor = t['amountMinor'] * 108 // 100
            labels_disc.add('INV-LC-AMT')
        elif d.startswith('ben:'):
            kind = d[4:]
            if kind == 'latin_other':
                ben_raw[INV], inv_ben_canon = 'Orion Shipping Ltd', 'ORION SHIPPING'
                party_truth['BEN'] = 'different_entity'
                labels_disc.add('INV-LC-BEN')
            elif kind == 'cyr_table_same':     # the table's Latin form normalises to the LC name
                ben_raw[INV], ben_raw[LC], ben_canon, inv_ben_canon = 'Петров Экспорт', 'Petrov Export LLC', \
                    'PETROV EXPORT', 'PETROV EXPORT'
            elif kind == 'cyr_table_variant':
                ben_raw[INV], ben_raw[LC], inv_ben_canon = 'Сидоров Металл', 'Sidorov Metal', 'SIDOROV METAL'
                ben_canon = 'SIDOROV METAL'
            elif kind == 'cyr_no_entry':
                ben_raw[INV] = 'Смирнов Логистик'
                ben_raw[LC], ben_canon, inv_ben_canon = 'Smirnov Logistik', 'SMIRNOV LOGISTIK', 'SMIRNOV LOGISTIK'
            elif kind == 'cyr_other':
                ben_raw[INV], inv_ben_canon = 'Петров Экспорт', 'PETROV EXPORT'
                if ben_canon == 'PETROV EXPORT':
                    ben_raw[INV], inv_ben_canon = 'Кузнецов Агро', 'KUZNETSOV AGRO'
                party_truth['BEN'] = 'different_entity'
                labels_disc.add('INV-LC-BEN')
    truth = {
        (LC, 'amount'): (_money(t['amountMinor']), f"USD:{t['amountMinor']}"),
        (LC, 'beneficiary'): (ben_raw[LC], ben_canon), (LC, 'applicant'): (t['applicant'], 'BRAVO IMPORTS'),
        (LC, 'latestShipmentDate'): (t['latest'], t['latest']), (LC, 'expiryDate'): ('10 APR 2026', t['expiry']),
        (LC, 'quantity'): (f"{t['qtyMt']} MT", str(t['qtyKg'])), (LC, 'portOfLoading'): ('CNSHA', 'CNSHA'),
        (LC, 'lcNumber'): (t['lcNumber'], t['lcNumber']),
        (INV, 'amount'): (_money(inv_minor), f'USD:{inv_minor}'), (INV, 'beneficiary'): (ben_raw[INV], inv_ben_canon),
        (INV, 'applicant'): ('BRAVO IMPORTS', 'BRAVO IMPORTS'), (INV, 'quantity'): (f'{inv_qty:,} KG', str(inv_qty)),
        (INV, 'invoiceDate'): (t['invoiceDate'].replace('-', ''), t['invoiceDate']),
        (INV, 'lcNumber'): (t['lcNumber'].lower(), t['lcNumber']),
        (BL, 'shipper'): (ben_raw[LC].rstrip('.'), ben_canon),
        (BL, 'shipmentDate'): (ship, ship), (BL, 'quantity'): (f'{bl_qty // 1000} MT' if bl_qty % 1000 == 0
                                                             else f'{bl_qty:,} KG', str(bl_qty)),
        (BL, 'portOfLoading'): ('CN SHA', 'CNSHA'), (BL, 'lcNumber'): (t['lcNumber'], t['lcNumber']),
        (INSP, 'quantity'): (f'{insp_qty:,} KG', str(insp_qty)), (INSP, 'inspectionDate'): (t['inspection'], t['inspection'])}
    extracted = {k: [raw, '0.98'] for k, (raw, _) in truth.items()}
    for d in defects:
        if d.startswith('extract_masks:'):
            what, conf = d.split(':', 1)[1].split('@')
            p, field = what.split('.')
            dt = next(x for x, y in PREFIX.items() if y == p)
            masked = {'quantity': f"{t['qtyMt']} MT", 'shipmentDate': t['latest']}[field]
            extracted[(dt, field)] = [masked, conf]
        if d.startswith(('extract_wrong:', 'low_conf:')):
            what, conf = d.split(':', 1)[1].split('@')
            p, field = what.split('.')
            dt = next(x for x, y in PREFIX.items() if y == p)
            extracted[(dt, field)][1] = conf
            if d.startswith('extract_wrong:'):
                extracted[(dt, field)][0] = _corrupt(field, extracted[(dt, field)][0])
    # Pages: manifest fingerprints per document, then received order after page defects.
    ids = {dt: f'{PREFIX[dt]}-{sid}' for dt in PAGES}
    manifest = {dt: [f'{PREFIX[dt]}:{sid}:p{n}' for n in range(1, PAGES[dt] + 1)] for dt in PAGES}
    received = {dt: list(m) for dt, m in manifest.items()}
    page_labels = []
    for d in defects:
        if not d.startswith('page:'):
            continue
        _, p, kind = d.split(':', 2)
        dt = next(x for x, y in PREFIX.items() if y == p)
        r = received[dt]
        if kind == 'missing':
            r.pop()
            page_labels.append({'documentId': ids[dt], 'kind': 'missing_page'})
        elif kind == 'swap':
            r[0], r[1] = r[1], r[0]
            page_labels.append({'documentId': ids[dt], 'kind': 'swapped_pages'})
        elif kind == 'rescan':                     # same page, different bytes: not a defect, so no label
            r[0] = r[0] + ':rescan'
        elif kind == 'replaced':
            r[-1] = f'unknown:{sid}:p{len(r)}'
            page_labels += [{'documentId': ids[dt], 'kind': 'missing_page'},
                            {'documentId': ids[dt], 'kind': 'unknown_page'}]
        elif kind == 'duplicate':
            r.append(r[0])
            page_labels.append({'documentId': ids[dt], 'kind': 'duplicated_page'})
        elif kind == 'missing_and_duplicate':      # page count unchanged
            r[-1] = r[0]
            page_labels += [{'documentId': ids[dt], 'kind': 'missing_page'},
                            {'documentId': ids[dt], 'kind': 'duplicated_page'}]
        elif kind.startswith('foreign_from:'):
            other = next(x for x, y in PREFIX.items() if y == kind.split(':')[1])
            r.append(manifest[other][0])
            received[other].remove(manifest[other][0])
            page_labels += [{'documentId': ids[dt], 'kind': 'foreign_page'},
                            {'documentId': ids[other], 'kind': 'missing_page'}]
        elif kind.startswith('cross_swap:'):
            other = next(x for x, y in PREFIX.items() if y == kind.split(':')[1])
            a, b = r[-1], received[other][-1]
            r[-1], received[other][-1] = b, a
            page_labels += [{'documentId': ids[dt], 'kind': 'foreign_page'},
                            {'documentId': ids[dt], 'kind': 'missing_page'},
                            {'documentId': ids[other], 'kind': 'foreign_page'},
                            {'documentId': ids[other], 'kind': 'missing_page'}]

    def src(dt, field):
        fp = manifest[dt][FIELD_PAGE[(dt, field)] - 1]
        r = received[dt]
        if fp in r:
            return r.index(fp) + 1
        return 1   # the page holding the field was not received: the caller still reports a page (stand-in)
    recon_docs, integ_docs = [], []
    for dt in (LC, INV, BL, INSP):
        flds = [{'field': f, 'rawValue': extracted[(x, f)][0], 'confidence': extracted[(x, f)][1],
                 'source': {'page': src(dt, f), 'bbox': list(BOX)}} for (x, f) in truth if x == dt]
        recv = '2026-02-01' if dt == LC else '2026-03-12'
        recon_docs.append({'documentId': ids[dt], 'documentType': dt, 'receivedDate': recv,
                           'pageCount': len(received[dt]), 'fields': flds})
        party_fields = [{'field': f['field'], 'rawValue': f['rawValue'], 'source': f['source']} for f in flds
                        if f['field'] in ('beneficiary', 'applicant', 'shipper')]
        integ_docs.append({'documentId': ids[dt], 'documentType': dt, 'receivedDate': recv,
                           'pageManifest': manifest[dt], 'receivedPages': received[dt], 'fields': party_fields})
    recon = {'bundleId': sid, 'informationCutoff': '2026-03-20', 'minConfidence': '0.9',
             'currencyMinorDigits': {'USD': 2}, 'quantityUnits': {'KG': '1', 'MT': '1000'},
             'partySuffixes': ['LTD', 'LIMITED', 'GMBH', 'INC', 'CO', 'LLC'],
             'requiredDocuments': {'ruleId': 'REQ-DOCS', 'documentTypes': [INV, BL, LC]},
             'ruleSet': {'ruleSetId': 'LC-RULES', 'version': 'v1', 'checks': [
                 {'ruleId': r, 'type': ty, 'left': {'documentType': a[0], 'field': a[1]},
                  'right': {'documentType': b[0], 'field': b[1]}, 'tolerance': tol} for r, ty, a, b, tol in CHECKS]},
             'documents': recon_docs, 'requestedAssurance': 'none'}

    def pc(rule, left, right):
        return {'ruleId': rule, 'left': {'documentId': ids[left[0]], 'field': left[1]},
                'right': {'documentId': ids[right[0]], 'field': right[1]}}
    integrity = {'bundleId': sid, 'informationCutoff': '2026-03-20', 'partySuffixes': recon['partySuffixes'],
                 'transliterationTable': TRANSLIT,
                 'screeningRegistry': {'registryId': 'screen-reg', 'version': 'r1', 'sources': [
                     {'sourceId': 'UN-SC', 'maxAgeDays': 30, 'versions': [{'version': '2026-03', 'effectiveDate': '2026-03-01'}]}]},
                 'screeningReferences': [],
                 'partyChecks': [pc('BEN', (INV, 'beneficiary'), (LC, 'beneficiary')),
                                 pc('APP', (INV, 'applicant'), (LC, 'applicant')),
                                 pc('SHIP', (BL, 'shipper'), (LC, 'beneficiary'))],
                 'documents': integ_docs, 'requestedAssurance': 'none'}
    field_labels = [{'documentId': ids[dt], 'field': f, 'canonical': canon} for (dt, f), (_, canon) in sorted(truth.items())]
    extraction_errors = [{'documentId': ids[dt], 'field': f} for (dt, f), (raw, _) in sorted(truth.items())
                         if extracted[(dt, f)][0] != raw]
    return {'id': sid, 'defects': defects, 'recon': recon, 'integrity': integrity,
            'labels': {'fieldLabels': field_labels, 'discrepancyLabels': sorted(labels_disc),
                       'pageDefects': page_labels, 'partyIdentity': party_truth,
                       'injectedExtractionErrors': extraction_errors}}


def _corrupt(field, raw):
    """A deliberate extraction error: a plausible misread, not an OCR output."""
    if field == 'quantity':
        return raw.replace('0', '', 1) if '0' in raw else raw + '0'
    if field == 'amount':
        return raw.replace('USD ', 'USD 1', 1)
    if field in ('beneficiary', 'shipper', 'applicant'):
        return raw.replace('o', '0', 1) if 'o' in raw else raw.replace('O', '0', 1)
    if field == 'shipmentDate':
        return raw[:-2] + f'{(int(raw[-2:]) + 9) % 28 + 1:02d}'
    return raw + 'X'


def corpus():
    return {'setId': SET_ID, 'generator': VERSION,
            'labelProvenance': 'labels are the generator\'s injection record (true values before injected extraction '
                               'errors and page defects); no checker output was used to label',
            'extractionStage': 'not_run: extracted values are caller-supplied synthetic stand-ins',
            'bundles': [build(sid, defects, i + 1) for i, (sid, defects) in enumerate(SCENARIOS)]}


if __name__ == '__main__':
    json.dump(corpus(), sys.stdout, indent=1, sort_keys=True, ensure_ascii=False)
    sys.stdout.write('\n')
