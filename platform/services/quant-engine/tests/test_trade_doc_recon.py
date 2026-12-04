import copy
import unittest
from fractions import Fraction as F
from gefi_quant.trade_doc_recon import reconcile_documents, evaluate_extraction, _date, _money, _quantity, _party, _code
from gefi_quant.cash import NumericalError

BOX = ['0.1', '0.2', '0.4', '0.25']


def fld(name, raw, conf='0.99', page=1, bbox=None):
    return {'field': name, 'rawValue': raw, 'confidence': conf, 'source': {'page': page, 'bbox': bbox or list(BOX)}}


def doc(doc_id, doc_type, flds, received='2026-03-12', pages=2):
    return {'documentId': doc_id, 'documentType': doc_type, 'receivedDate': received, 'pageCount': pages, 'fields': flds}


def check(rule, kind, left, right, tol=None):
    return {'ruleId': rule, 'type': kind, 'left': {'documentType': left[0], 'field': left[1]},
            'right': {'documentType': right[0], 'field': right[1]}, 'tolerance': tol}


INV, BL, LC = 'commercial_invoice', 'bill_of_lading', 'letter_of_credit'


def bundle(inv=None, bl=None, lc=None, bl_received='2026-03-12'):
    lc_fields = {'amount': fld('amount', 'USD 100,000.00'), 'beneficiary': fld('beneficiary', 'Acme Exports Ltd.'),
                 'applicant': fld('applicant', 'Bravo Imports GmbH'),
                 'latestShipmentDate': fld('latestShipmentDate', '2026-03-15'),
                 'expiryDate': fld('expiryDate', '2026-04-10'), 'quantity': fld('quantity', '100 MT'),
                 'portOfLoading': fld('portOfLoading', 'CNSHA'), 'lcNumber': fld('lcNumber', 'LC-2026-001')}
    inv_fields = {'amount': fld('amount', 'USD 102,000.00', page=2), 'beneficiary': fld('beneficiary', 'ACME EXPORTS LIMITED'),
                  'applicant': fld('applicant', 'Bravo Imports'), 'quantity': fld('quantity', '100,000 KG'),
                  'invoiceDate': fld('invoiceDate', '05 MAR 2026'), 'lcNumber': fld('lcNumber', 'lc-2026-001')}
    bl_fields = {'shipper': fld('shipper', 'Acme Exports Ltd'), 'shipmentDate': fld('shipmentDate', '20260310'),
                 'quantity': fld('quantity', '100 MT'), 'portOfLoading': fld('portOfLoading', 'CN SHA'),
                 'lcNumber': fld('lcNumber', 'LC-2026-001')}
    for base, over in ((lc_fields, lc), (inv_fields, inv), (bl_fields, bl)):
        base.update(over or {})
    return {'bundleId': 'bundle-1', 'informationCutoff': '2026-03-20', 'minConfidence': '0.9',
            'currencyMinorDigits': {'USD': 2, 'EUR': 2, 'JPY': 0},
            'quantityUnits': {'KG': '1', 'MT': '1000', 'LB': '0.45359237'},
            'partySuffixes': ['LTD', 'LIMITED', 'GMBH', 'INC', 'CO'],
            'requiredDocuments': {'ruleId': 'REQ-DOCS', 'documentTypes': [INV, BL, LC]},
            'ruleSet': {'ruleSetId': 'LC-RULES', 'version': 'v1', 'checks': [
                check('INV-LC-AMT', 'within_tolerance', (INV, 'amount'), (LC, 'amount'), {'lower': '0.05', 'upper': '0.05'}),
                check('INV-LC-BEN', 'equal', (INV, 'beneficiary'), (LC, 'beneficiary')),
                check('INV-LC-APP', 'equal', (INV, 'applicant'), (LC, 'applicant')),
                check('BL-LC-SHIPDATE', 'not_after', (BL, 'shipmentDate'), (LC, 'latestShipmentDate'), {'days': 0}),
                check('INV-BL-QTY', 'within_tolerance', (INV, 'quantity'), (BL, 'quantity'), {'lower': '0', 'upper': '0'}),
                check('BL-LC-POL', 'equal', (BL, 'portOfLoading'), (LC, 'portOfLoading')),
                check('BL-LC-REF', 'equal', (BL, 'lcNumber'), (LC, 'lcNumber'))]},
            'documents': [doc('inv-1', INV, list(inv_fields.values())),
                          doc('bl-1', BL, list(bl_fields.values()), received=bl_received),
                          doc('lc-1', LC, list(lc_fields.values()), received='2026-02-01')],
            'requestedAssurance': 'none'}


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def by_rule(r):
    return {c['ruleId']: c for c in r['checks']}


def labels(bundle_cfg, overrides=None):
    truth = {('lc-1', 'amount'): 'USD:10000000', ('lc-1', 'beneficiary'): 'ACME EXPORTS',
             ('lc-1', 'applicant'): 'BRAVO IMPORTS', ('lc-1', 'latestShipmentDate'): '2026-03-15',
             ('lc-1', 'expiryDate'): '2026-04-10', ('lc-1', 'quantity'): '100000', ('lc-1', 'portOfLoading'): 'CNSHA',
             ('lc-1', 'lcNumber'): 'LC-2026-001', ('inv-1', 'amount'): 'USD:10200000',
             ('inv-1', 'beneficiary'): 'ACME EXPORTS', ('inv-1', 'applicant'): 'BRAVO IMPORTS',
             ('inv-1', 'quantity'): '100000', ('inv-1', 'invoiceDate'): '2026-03-05', ('inv-1', 'lcNumber'): 'LC-2026-001',
             ('bl-1', 'shipper'): 'ACME EXPORTS', ('bl-1', 'shipmentDate'): '2026-03-10', ('bl-1', 'quantity'): '100000',
             ('bl-1', 'portOfLoading'): 'CNSHA', ('bl-1', 'lcNumber'): 'LC-2026-001'}
    truth.update(overrides or {})
    return [{'documentId': k[0], 'field': k[1], 'canonical': v} for k, v in sorted(truth.items())]


class TradeDocReconTests(unittest.TestCase):
    def test_clean_bundle_hand_computed(self):
        r = reconcile_documents(bundle())
        self.assertEqual(r['bundleStatus'], 'no_discrepancy_detected')
        self.assertEqual(r['modelVersion'], 'trade-doc-recon-1.0.0')
        self.assertEqual(r['experimentStatus'], 'not_run')
        self.assertTrue(r['complianceDetermination'].startswith('not_made'))
        self.assertEqual(r['counts'], {'fields': 19, 'accepted': 19, 'review': 0, 'checks': 7, 'consistent': 7,
                                       'discrepancies': 0, 'reviewItems': 0})
        c = by_rule(r)
        # Invoice USD 102,000.00 = 10,200,000 minor vs LC 10,000,000; +/-5% band [9,500,000, 10,500,000];
        # deviation (10.2M - 10M)/10M = 1/50.
        self.assertEqual(fr(c['INV-LC-AMT']['deviation']), F(1, 50))
        self.assertEqual((fr(c['INV-LC-AMT']['bounds']['lower']), fr(c['INV-LC-AMT']['bounds']['upper'])), (9500000, 10500000))
        # 100,000 KG * 1 = 100 MT * 1000 = 100000 base units; deviation 0.
        self.assertEqual(fr(c['INV-BL-QTY']['deviation']), 0)
        # Shipment 2026-03-10 vs latest 2026-03-15: -5 days, allowance 0.
        self.assertEqual(c['BL-LC-SHIPDATE']['daysAfter'], -5)
        # Suffix removal makes 'ACME EXPORTS LIMITED' == 'Acme Exports Ltd.'; 'CN SHA' == 'CNSHA'.
        self.assertEqual(c['INV-LC-BEN']['left']['canonical'], 'ACME EXPORTS')
        self.assertEqual(c['BL-LC-POL']['left']['canonical'], 'CNSHA')
        inv_amount = next(x for x in r['fields'] if x['documentId'] == 'inv-1' and x['field'] == 'amount')
        self.assertEqual(inv_amount['normalised'], {'currency': 'USD', 'amountMinor': '10200000', 'display': 'USD 102000.00'})
        self.assertEqual(inv_amount['source'], {'page': 2, 'bbox': BOX})
        self.assertEqual(c['INV-LC-AMT']['citation'], 'LC-RULES@v1#INV-LC-AMT')

    def test_discrepancies_with_rule_citations(self):
        # Invoice 106,000.00 > 105,000.00 upper bound (deviation 3/50); shipped 2026-03-16, one day late;
        # BL references another credit (swapped page from another bundle).
        c = bundle(inv={'amount': fld('amount', 'USD 106,000.00')},
                   bl={'shipmentDate': fld('shipmentDate', '16-Mar-2026'), 'lcNumber': fld('lcNumber', 'LC-2026-077')})
        r = reconcile_documents(c)
        self.assertEqual(r['bundleStatus'], 'discrepancies_found')
        self.assertEqual([d['ruleId'] for d in r['discrepancies']], ['BL-LC-REF', 'BL-LC-SHIPDATE', 'INV-LC-AMT'])
        d = {x['ruleId']: x for x in r['discrepancies']}
        self.assertEqual(d['INV-LC-AMT']['reasons'], ['above_tolerance'])
        self.assertEqual(fr(d['INV-LC-AMT']['deviation']), F(3, 50))
        self.assertEqual(d['BL-LC-SHIPDATE']['reasons'], ['date_after_limit'])
        self.assertEqual(d['BL-LC-REF']['citation'], 'LC-RULES@v1#BL-LC-REF')
        self.assertEqual(d['BL-LC-REF']['left']['source']['page'], 1)
        # A declared one-day allowance makes the shipment date consistent.
        c['ruleSet']['checks'][3]['tolerance'] = {'days': 1}
        self.assertEqual(by_rule(reconcile_documents(c))['BL-LC-SHIPDATE']['status'], 'consistent')

    def test_currency_mismatch_and_quantity_shortfall(self):
        # EUR invoice against a USD credit is never converted; 95 MT vs 100,000 KG with zero tolerance is below.
        r = reconcile_documents(bundle(inv={'amount': fld('amount', '102,000.00 EUR')}, bl={'quantity': fld('quantity', '95 mt')}))
        c = by_rule(r)
        self.assertEqual((c['INV-LC-AMT']['status'], c['INV-LC-AMT']['reasons']), ('discrepancy', ['currency_mismatch']))
        self.assertEqual(c['INV-BL-QTY']['reasons'], ['above_tolerance'])
        # (100000 - 95000) / 95000 = 1/19.
        self.assertEqual(fr(c['INV-BL-QTY']['deviation']), F(1, 19))

    def test_deterministic_normalisation(self):
        for raw in ('2026-03-05', '20260305', '5-mar-2026', '05 MAR 2026'):
            self.assertEqual(_date(raw)[0]['date'], '2026-03-05')
        self.assertEqual(_date('05/03/2026'), (None, 'ambiguous_date_format'))
        self.assertEqual(_date('2026-02-30'), (None, 'unparseable'))
        self.assertEqual(_date('5 MRZ 2026'), (None, 'unparseable'))
        digits = {'USD': 2, 'JPY': 0}
        self.assertEqual(_money('1,234.5 usd', digits)[0]['amountMinor'], '123450')
        self.assertEqual(_money('JPY 1,000', digits)[0]['amountMinor'], '1000')
        self.assertEqual(_money('JPY 1000.5', digits), (None, 'excess_precision'))
        self.assertEqual(_money('USD 1.234,50', digits), (None, 'unparseable'))
        self.assertEqual(_money('USD 1,23', digits), (None, 'unparseable'))
        self.assertEqual(_money('GBP 5', digits), (None, 'undeclared_currency'))
        # 2,000 LB * 0.45359237 = 907.18474 base units, exact.
        q = _quantity('2,000 lb', {'LB': F('0.45359237')})[0]
        self.assertEqual((q['baseQuantity'], q['_v']), ('907.18474', F('907.18474')))
        self.assertEqual(_quantity('2 bales', {'LB': F(1)}), (None, 'undeclared_unit'))
        self.assertEqual(_party('Müller  Handels-GmbH', {'GMBH'})[0]['name'], 'MULLER HANDELS')
        self.assertEqual(_party('Мюллер', set()), (None, 'unsupported_characters'))
        self.assertEqual(_party('Ltd.', {'LTD'}), (None, 'unparseable'))
        self.assertEqual(_code(' cn sha ')[0]['code'], 'CNSHA')

    def test_low_confidence_routed_to_review_not_accepted(self):
        r = reconcile_documents(bundle(inv={'amount': fld('amount', 'USD 102,000.00', conf='0.6'),
                                            'invoiceDate': fld('invoiceDate', '05/03/2026', conf='0.5')}))
        self.assertEqual(r['bundleStatus'], 'review_required')
        f = {(x['documentId'], x['field']): x for x in r['fields']}
        self.assertEqual((f['inv-1', 'amount']['status'], f['inv-1', 'amount']['reviewReasons']), ('review', ['low_confidence']))
        self.assertEqual(f['inv-1', 'invoiceDate']['reviewReasons'], ['ambiguous_date_format', 'low_confidence'])
        self.assertIsNone(f['inv-1', 'invoiceDate']['normalised'])
        amt = by_rule(r)['INV-LC-AMT']
        self.assertEqual((amt['status'], amt['reasons']), ('review_required', ['field_under_review:commercial_invoice.amount']))
        self.assertEqual(r['counts']['review'], 2)
        self.assertEqual(len(r['reviewQueue']), 3)  # two fields + one check
        # Exactly at threshold is accepted (confidence >= minConfidence).
        r = reconcile_documents(bundle(inv={'amount': fld('amount', 'USD 102,000.00', conf='0.9')}))
        self.assertEqual(r['bundleStatus'], 'no_discrepancy_detected')

    def test_documents_after_cutoff_withheld_and_missing_cited(self):
        r = reconcile_documents(bundle(bl_received='2026-03-21'))
        self.assertEqual(r['withheldAfterCutoff'], {'count': 1, 'documentIds': ['bl-1']})
        self.assertEqual(r['missingDocuments'], [BL])
        self.assertEqual(r['discrepancies'][0]['kind'], 'missing_required_document')
        self.assertEqual(r['discrepancies'][0]['citation'], 'LC-RULES@v1#REQ-DOCS')
        self.assertEqual(by_rule(r)['BL-LC-REF']['reasons'], ['missing_document:bill_of_lading'])
        self.assertEqual(r['counts']['fields'], 14)
        # A present document missing a referenced field also goes to review.
        c = bundle()
        c['documents'][1]['fields'] = [x for x in c['documents'][1]['fields'] if x['field'] != 'shipmentDate']
        self.assertEqual(by_rule(reconcile_documents(c))['BL-LC-SHIPDATE']['reasons'], ['missing_field:bill_of_lading.shipmentDate'])

    def test_provenance_coordinates_validated(self):
        for page, bbox, code in ((3, BOX, 'SOURCE_PAGE_RANGE'), (0, BOX, 'SOURCE_PAGE_RANGE'),
                                 (1, ['0.4', '0.2', '0.1', '0.25'], 'INVALID_SOURCE_BBOX'),
                                 (1, ['0.1', '0.2', '1.2', '0.25'], 'INVALID_SOURCE_BBOX'),
                                 (1, ['0.1', '0.2', '0.4'], 'INVALID_SOURCE_BBOX')):
            c = bundle(inv={'amount': fld('amount', 'USD 1.00', page=page, bbox=bbox)})
            with self.assertRaises(NumericalError) as e:
                reconcile_documents(c)
            self.assertEqual(e.exception.code, code)
        r = reconcile_documents(bundle())
        for x in r['fields']:
            self.assertIn(x['source']['page'], (1, 2))
            self.assertEqual(x['source']['bbox'], BOX)

    def test_invalid_inputs_raise_specific_codes(self):
        cases = [(lambda c: c.update(extra=1), 'INPUT_FIELDS'),
                 (lambda c: c['documents'][0]['fields'].append(fld('colour', 'red')), 'UNKNOWN_FIELD'),
                 (lambda c: c['documents'][0]['fields'].append(fld('amount', 'USD 1')), 'DUPLICATE_FIELD'),
                 (lambda c: c['documents'][1].update(documentType=INV), 'DUPLICATE_DOCUMENT_TYPE'),
                 (lambda c: c['documents'][1].update(documentId='inv-1'), 'DUPLICATE_DOCUMENT_ID'),
                 (lambda c: c['ruleSet']['checks'][1].update(ruleId='INV-LC-AMT'), 'DUPLICATE_RULE_ID'),
                 (lambda c: c['ruleSet']['checks'][1]['right'].update(field='amount'), 'CHECK_KIND_MISMATCH'),
                 (lambda c: c['ruleSet']['checks'][0].update(tolerance={'lower': '0', 'upper': '1.5'}), 'TOLERANCE_RANGE'),
                 (lambda c: c['ruleSet']['checks'][0].update(type='fuzzy'), 'INVALID_CHECK_TYPE'),
                 (lambda c: c['documents'][0]['fields'][0].update(confidence='1.01'), 'CONFIDENCE_RANGE'),
                 (lambda c: c.update(minConfidence='0'), 'CONFIDENCE_THRESHOLD_RANGE'),
                 (lambda c: c['documents'][0].update(receivedDate='2026-13-01'), 'INVALID_DATE'),
                 (lambda c: c['currencyMinorDigits'].update(usd=2), 'INVALID_CURRENCY'),
                 (lambda c: c['quantityUnits'].update(KG='0'), 'UNIT_FACTOR_RANGE'),
                 (lambda c: c.update(requestedAssurance='maybe'), 'ASSURANCE_POLICY')]
        for mutate, code in cases:
            c = bundle()
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                reconcile_documents(c)
            self.assertEqual(e.exception.code, code)

    def test_proof_required_blocked(self):
        c = bundle()
        c['requestedAssurance'] = 'proof_required'
        r = reconcile_documents(c)
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        self.assertEqual(r['assurance'], 'unsupported_complete_workload')
        e = {'cases': [], 'baseline': 'accept_all_parseable', 'requestedAssurance': 'proof_required'}
        self.assertEqual(evaluate_extraction(e)['code'], 'UNSUPPORTED_CAPABILITY')

    def test_inputs_not_mutated_and_order_independent(self):
        c = bundle(inv={'amount': fld('amount', 'USD 106,000.00', conf='0.5')})
        before = copy.deepcopy(c)
        r1 = reconcile_documents(c)
        self.assertEqual(c, before)
        shuffled = copy.deepcopy(c)
        shuffled['documents'].reverse()
        for d in shuffled['documents']:
            d['fields'].reverse()
        r2 = reconcile_documents(shuffled)
        r1.pop('configurationSha256'), r2.pop('configurationSha256')
        self.assertEqual(r1, r2)

    def test_evaluation_hand_computed_against_baseline(self):
        # Case A: correct bundle, but invoice amount extracted at confidence 0.6 (correct value) -> one unnecessary review.
        # Case B: BL quantity OCR error '10 MT' at 0.95 (accepted, wrong -> spurious INV-BL-QTY), LC beneficiary OCR error
        # 'Acme Exp0rts' at 0.5 (routed to review by the model; accepted by the baseline -> spurious INV-LC-BEN), and a true
        # late shipment 2026-03-20 (labelled BL-LC-SHIPDATE).
        a = bundle(inv={'amount': fld('amount', 'USD 102,000.00', conf='0.6')})
        b = bundle(bl={'quantity': fld('quantity', '10 MT', conf='0.95'), 'shipmentDate': fld('shipmentDate', '2026-03-20')},
                   lc={'beneficiary': fld('beneficiary', 'Acme Exp0rts', conf='0.5')})
        c = {'cases': [{'caseId': 'A', 'bundle': a, 'fieldLabels': labels(a), 'discrepancyLabels': []},
                       {'caseId': 'B', 'bundle': b, 'fieldLabels': labels(b, {('bl-1', 'shipmentDate'): '2026-03-20'}),
                        'discrepancyLabels': ['BL-LC-SHIPDATE']}],
             'baseline': 'accept_all_parseable', 'requestedAssurance': 'none'}
        before = copy.deepcopy(c)
        r = evaluate_extraction(c)
        self.assertEqual(c, before)
        m, base = r['model'], r['baseline']
        # Model: 38 fields, 2 reviewed, 36 accepted, 35 correct (BL quantity wrong) -> P 35/36, R 35/38, abstain 2/38.
        self.assertEqual((fr(m['pooled']['fieldPrecision']), fr(m['pooled']['fieldRecall'])), (F(35, 36), F(35, 38)))
        self.assertEqual(fr(m['pooled']['abstentionRate']), F(1, 19))
        # Baseline accepts all 38, 36 correct -> P = R = 18/19.
        self.assertEqual((fr(base['pooled']['fieldPrecision']), fr(base['pooled']['fieldRecall'])), (F(18, 19), F(18, 19)))
        self.assertEqual(fr(m['discrepancyRecall']), 1)
        # Model FP load: 1 spurious discrepancy + 1 unnecessary review = 2; baseline: 2 spurious + 0 = 2.
        self.assertEqual((m['falsePositiveDiscrepancies'], m['unnecessaryFieldReviews'], m['falsePositiveReviewLoad']), (1, 1, 2))
        self.assertEqual((base['falsePositiveDiscrepancies'], base['falsePositiveReviewLoad']), (2, 2))
        # 35/36 - 18/19 = (665 - 648)/684 = 17/684; recall 35/38 - 36/38 = -1/38.
        self.assertEqual(fr(r['modelMinusBaseline']['fieldPrecision']), F(17, 684))
        self.assertEqual(fr(r['modelMinusBaseline']['fieldRecall']), F(-1, 38))
        lc = m['byDocumentType'][LC]
        self.assertEqual((lc['fields'], fr(lc['fieldRecall']), fr(lc['abstentionRate'])), (16, F(15, 16), F(1, 16)))
        self.assertEqual(fr(m['byDocumentType'][BL]['fieldPrecision']), F(9, 10))
        self.assertEqual(r['cases']['B']['model']['detectedRuleIds'], ['BL-LC-SHIPDATE', 'INV-BL-QTY'])
        self.assertEqual(r['extractionLatency'], 'not_measured')

    def test_evaluation_withholds_labels_and_validates(self):
        w = bundle(bl_received='2026-03-25')
        c = {'cases': [{'caseId': 'W', 'bundle': w, 'fieldLabels': labels(w), 'discrepancyLabels': ['REQ-DOCS']}],
             'baseline': 'accept_all_parseable', 'requestedAssurance': 'none'}
        r = evaluate_extraction(c)
        # 5 BL labels withheld; 14 remaining all correct -> recall 1; missing BL detected under REQ-DOCS.
        self.assertEqual(r['model']['labelsWithheldAfterCutoff'], 5)
        self.assertEqual(fr(r['model']['pooled']['fieldRecall']), 1)
        self.assertEqual(fr(r['model']['discrepancyRecall']), 1)
        for mutate, code in ((lambda c: c['cases'][0].update(discrepancyLabels=['NOPE']), 'LABEL_UNKNOWN_RULE'),
                             (lambda c: c['cases'][0]['fieldLabels'].append(dict(c['cases'][0]['fieldLabels'][0])), 'DUPLICATE_LABEL'),
                             (lambda c: c['cases'][0]['fieldLabels'][0].update(documentId='zz'), 'LABEL_UNKNOWN_DOCUMENT'),
                             (lambda c: c.update(baseline='oracle'), 'BASELINE_POLICY'),
                             (lambda c: c['cases'].append(copy.deepcopy(c['cases'][0])), 'DUPLICATE_CASE_ID')):
            x = copy.deepcopy(c)
            mutate(x)
            with self.assertRaises(NumericalError) as e:
                evaluate_extraction(x)
            self.assertEqual(e.exception.code, code)


if __name__ == '__main__':
    unittest.main()
