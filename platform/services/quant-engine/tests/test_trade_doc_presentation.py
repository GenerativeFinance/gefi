import copy
import unittest
from fractions import Fraction as F
from gefi_quant.trade_doc_presentation import check_presentation, evaluate_field_types
from gefi_quant.cash import NumericalError

# Calendar facts used below: 2026-03-02 Monday; 2026-03-05 Thursday (declared holiday); 2026-03-14 Saturday;
# 2026-03-28 Saturday; 2026-04-05 Sunday.
BOX = ['0.1', '0.2', '0.4', '0.25']
INV, BL, LC = 'commercial_invoice', 'bill_of_lading', 'letter_of_credit'


def fld(name, raw, conf='0.99', page=1):
    return {'field': name, 'rawValue': raw, 'confidence': conf, 'source': {'page': page, 'bbox': list(BOX)}}


def doc(doc_id, doc_type, shipment, flds, received):
    return {'documentId': doc_id, 'documentType': doc_type, 'shipmentId': shipment, 'receivedDate': received,
            'pageCount': 2, 'fields': flds}


def base_fields():
    return {('lc-1', 'amount'): fld('amount', 'USD 100,000.00'), ('lc-1', 'quantity'): fld('quantity', '100 MT'),
            ('lc-1', 'latestShipmentDate'): fld('latestShipmentDate', '2026-03-14'),
            ('lc-1', 'expiryDate'): fld('expiryDate', '05 APR 2026'),
            ('lc-1', 'beneficiary'): fld('beneficiary', 'Acme Exports Ltd'),
            ('inv-1', 'amount'): fld('amount', 'USD 60,000.00', page=2), ('inv-1', 'quantity'): fld('quantity', '60,000 KG'),
            ('inv-1', 'beneficiary'): fld('beneficiary', 'ACME EXPORTS LIMITED'),
            ('bl-1', 'shipmentDate'): fld('shipmentDate', '2026-03-02'), ('bl-1', 'quantity'): fld('quantity', '60 MT'),
            ('bl-1', 'shipper'): fld('shipper', 'Acme Exports'),
            ('inv-2', 'amount'): fld('amount', 'USD 44,000.00'), ('inv-2', 'quantity'): fld('quantity', '44 MT'),
            ('inv-2', 'beneficiary'): fld('beneficiary', 'Acme Exports Ltd.'),
            ('bl-2', 'shipmentDate'): fld('shipmentDate', '20260313'), ('bl-2', 'quantity'): fld('quantity', '44 MT'),
            ('bl-2', 'shipper'): fld('shipper', 'Acme Exports Ltd')}


def presentation(over=None, received=None, drop=(), **credit):
    f = base_fields()
    f.update(over or {})
    rec = {'lc-1': '2026-02-01', 'inv-1': '2026-03-10', 'bl-1': '2026-03-10', 'inv-2': '2026-03-20', 'bl-2': '2026-03-20'}
    rec.update(received or {})
    meta = {'lc-1': (LC, None), 'inv-1': (INV, 'S1'), 'bl-1': (BL, 'S1'), 'inv-2': (INV, 'S2'), 'bl-2': (BL, 'S2')}
    docs = [doc(d, meta[d][0], meta[d][1], [v for (k, _), v in f.items() if k == d], rec[d]) for d in meta if d not in drop]
    terms = {'amountTolerance': {'lower': '0.05', 'upper': '0.05'}, 'quantityTolerance': {'lower': '0.05', 'upper': '0.05'},
             'quantitySource': INV, 'partialShipments': 'allowed', 'presentationType': 'final',
             'presentationPeriod': {'days': 21, 'basis': 'calendar'},
             'nonBusinessDayExtension': {'latestShipmentDate': False, 'presentationPeriodEnd': True, 'expiryDate': True}}
    terms.update(credit)
    return {'presentationId': 'pres-1', 'informationCutoff': '2026-03-25', 'minConfidence': '0.9',
            'currencyMinorDigits': {'USD': 2, 'EUR': 2}, 'quantityUnits': {'KG': '1', 'MT': '1000'},
            'partySuffixes': ['LTD', 'LIMITED'],
            'calendar': {'calendarId': 'ISSUER-CAL', 'version': '2026.1', 'weekendDays': [6, 7], 'holidays': ['2026-03-05'],
                         'coverageStart': '2026-01-01', 'coverageEnd': '2026-12-31'},
            'credit': terms,
            'ruleSet': {'ruleSetId': 'PRES-RULES', 'version': 'v2', 'ruleIds': {
                'aggregateAmount': 'AGG-AMT', 'aggregateQuantity': 'AGG-QTY', 'partialShipments': 'PARTIAL',
                'latestShipment': 'LATEST-SHIP', 'presentationPeriod': 'PRES-PERIOD', 'expiry': 'EXPIRY',
                'requiredDocuments': 'REQ-DOCS'}},
            'shipments': ['S1', 'S2'], 'requiredPerShipment': [INV, BL], 'documents': docs, 'requestedAssurance': 'none'}


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def checks(r):
    return {(c['check'], c['shipmentId']): c for c in r['checks']}


class TradeDocPresentationTests(unittest.TestCase):
    def test_two_shipment_presentation_hand_computed(self):
        r = check_presentation(presentation())
        self.assertEqual(r['modelVersion'], 'trade-doc-presentation-1.0.0')
        self.assertEqual(r['experimentStatus'], 'not_run')
        self.assertTrue(r['complianceDetermination'].startswith('not_made'))
        self.assertEqual(r['presentationStatus'], 'no_discrepancy_detected')
        self.assertEqual(r['counts']['fields'], 17)
        c = checks(r)
        amt = c['aggregateAmount', None]
        # 6,000,000 + 4,400,000 = 10,400,000 minor vs credit 10,000,000; final band [9.5M, 10.5M];
        # deviation 400,000 / 10,000,000 = 1/25; undrawn -400,000.
        self.assertEqual((amt['aggregate'], amt['credit'], amt['undrawn']), ('10400000', '10000000', '-400000'))
        self.assertEqual((fr(amt['bounds']['lower']), fr(amt['bounds']['upper'])), (9500000, 10500000))
        self.assertEqual(fr(amt['deviation']), F(1, 25))
        self.assertEqual(amt['perShipment'][0]['source'], {'page': 2, 'bbox': BOX})
        self.assertEqual(amt['citation'], 'PRES-RULES@v2#AGG-AMT')
        # 60,000 KG + 44 MT = 104,000 base units vs 100,000: deviation 1/25.
        self.assertEqual((c['aggregateQuantity', None]['aggregate'], fr(c['aggregateQuantity', None]['deviation'])),
                         ('104000', F(1, 25)))
        # Shipments 03-02 and 03-13 vs latest 03-14 (Saturday, not extended): -12 and -1 days.
        self.assertEqual((c['latestShipment', 'S1']['daysAfter'], c['latestShipment', 'S2']['daysAfter']), (-12, -1))
        # 21 calendar days: 03-02 -> 03-23 (Mon); presented 03-10 -> -13. 03-13 -> 04-03 (Fri); presented 03-20 -> -14.
        self.assertEqual((c['presentationPeriod', 'S1']['effectiveLimit'], c['presentationPeriod', 'S1']['daysAfter']),
                         ('2026-03-23', -13))
        self.assertEqual(c['presentationPeriod', 'S2']['daysAfter'], -14)
        # Expiry 04-05 is a Sunday and extension is declared -> 04-06; completion 03-20 -> -17.
        self.assertEqual((c['expiry', None]['effectiveLimit'], c['expiry', None]['daysAfter']), ('2026-04-06', -17))
        self.assertEqual(r['shipmentPresentationDates'], {'S1': '2026-03-10', 'S2': '2026-03-20'})

    def test_aggregate_overdraw_and_partial_vs_final(self):
        r = check_presentation(presentation({('inv-2', 'amount'): fld('amount', 'USD 46,000.01')}))
        # 6,000,000 + 4,600,001 = 10,600,001 > 10,500,000.
        d = {x['ruleId']: x for x in r['discrepancies']}
        self.assertEqual(r['presentationStatus'], 'discrepancies_found')
        self.assertEqual((d['AGG-AMT']['reasons'], d['AGG-AMT']['aggregate']), (['above_tolerance'], '10600001'))
        # Only S1 presented: 6,000,000 < 9,500,000 is below the final band but acceptable for a partial drawing.
        one = presentation(drop=('inv-2', 'bl-2'))
        one['shipments'] = ['S1']
        self.assertEqual(checks(check_presentation(one))['aggregateAmount', None]['reasons'], ['below_tolerance'])
        one['credit']['presentationType'] = 'partial'
        a = checks(check_presentation(one))['aggregateAmount', None]
        self.assertEqual((a['status'], a['bounds']['lower'], a['undrawn']), ('consistent', None, '4000000'))

    def test_partial_shipment_prohibited(self):
        c = checks(check_presentation(presentation(partialShipments='prohibited')))
        self.assertEqual((c['partialShipments', None]['status'], c['partialShipments', None]['reasons']),
                         ('discrepancy', ['multiple_shipments_prohibited']))
        self.assertEqual(c['partialShipments', None]['shipments'], 2)

    def test_latest_shipment_extension_is_declared_not_assumed(self):
        over = {('bl-2', 'shipmentDate'): fld('shipmentDate', '2026-03-16')}
        c = checks(check_presentation(presentation(over)))
        # 03-16 vs Saturday 03-14 unextended: 2 days late.
        self.assertEqual((c['latestShipment', 'S2']['status'], c['latestShipment', 'S2']['daysAfter']), ('discrepancy', 2))
        ext = {'latestShipmentDate': True, 'presentationPeriodEnd': True, 'expiryDate': True}
        c = checks(check_presentation(presentation(over, nonBusinessDayExtension=ext)))
        # Declared extension moves the limit to Monday 03-16.
        self.assertEqual((c['latestShipment', 'S2']['effectiveLimit'], c['latestShipment', 'S2']['status']),
                         ('2026-03-16', 'consistent'))

    def test_business_day_presentation_period(self):
        r = check_presentation(presentation(received={'inv-2': '2026-03-23', 'bl-2': '2026-03-23'},
                                            presentationPeriod={'days': 5, 'basis': 'business'}))
        c = checks(r)
        # S1 shipped Mon 03-02: business days 03-03, 03-04, (03-05 holiday), 03-06, 03-09, 03-10 -> limit 03-10; presented 03-10.
        self.assertEqual((c['presentationPeriod', 'S1']['effectiveLimit'], c['presentationPeriod', 'S1']['daysAfter']),
                         ('2026-03-10', 0))
        # S2 shipped Fri 03-13: 03-16..03-20 -> limit 03-20; presented 03-23 -> 3 days late.
        self.assertEqual((c['presentationPeriod', 'S2']['status'], c['presentationPeriod', 'S2']['daysAfter']), ('discrepancy', 3))
        self.assertEqual(c['presentationPeriod', 'S2']['reasons'], ['presented_after_period'])

    def test_calendar_period_and_expiry_extension(self):
        over = {('bl-2', 'shipmentDate'): fld('shipmentDate', '2026-03-07')}
        p = presentation(over, received={'inv-2': '2026-03-30', 'bl-2': '2026-03-30'})
        p['informationCutoff'] = '2026-04-10'
        # 03-07 + 21 = Sat 03-28 -> extended to Mon 03-30; presented 03-30.
        c = checks(check_presentation(p))
        self.assertEqual((c['presentationPeriod', 'S2']['declaredLimit'], c['presentationPeriod', 'S2']['effectiveLimit'],
                          c['presentationPeriod', 'S2']['status']), ('2026-03-28', '2026-03-30', 'consistent'))
        p['credit']['nonBusinessDayExtension'] = {'latestShipmentDate': False, 'presentationPeriodEnd': False,
                                                  'expiryDate': False}
        self.assertEqual(checks(check_presentation(p))['presentationPeriod', 'S2']['daysAfter'], 2)
        # Completion on Mon 04-06 after Sunday expiry: consistent only with the declared extension.
        q = presentation(received={'inv-2': '2026-04-06', 'bl-2': '2026-04-06'})
        q['informationCutoff'] = '2026-04-10'
        q['credit']['presentationPeriod'] = {'days': 30, 'basis': 'calendar'}
        self.assertEqual(checks(check_presentation(q))['expiry', None]['status'], 'consistent')
        q['credit']['nonBusinessDayExtension']['expiryDate'] = False
        e = checks(check_presentation(q))['expiry', None]
        self.assertEqual((e['status'], e['reasons'], e['daysAfter']), ('discrepancy', ['presented_after_expiry'], 1))
        # Calendar coverage ending before the Sunday expiry cannot extend it: review, not assumed.
        q['credit']['nonBusinessDayExtension']['expiryDate'] = True
        q['calendar']['coverageEnd'] = '2026-04-04'
        e = checks(check_presentation(q))['expiry', None]
        self.assertEqual((e['status'], e['reasons']), ('review_required', ['calendar_coverage_exceeded:2026-04-05']))

    def test_review_routing_currency_and_withheld_documents(self):
        c = checks(check_presentation(presentation({('inv-2', 'amount'): fld('amount', 'USD 44,000.00', conf='0.5')})))
        self.assertEqual((c['aggregateAmount', None]['status'], c['aggregateAmount', None]['reasons']),
                         ('review_required', ['field_under_review:S2.commercial_invoice.amount']))
        c = checks(check_presentation(presentation({('inv-2', 'amount'): fld('amount', 'EUR 44,000.00')})))
        self.assertEqual((c['aggregateAmount', None]['reasons'], c['aggregateAmount', None]['currencies']),
                         (['currency_mismatch'], ['EUR', 'USD']))
        r = check_presentation(presentation(received={'bl-2': '2026-03-26'}))
        self.assertEqual(r['withheldAfterCutoff'], {'count': 1, 'documentIds': ['bl-2']})
        c = checks(r)
        self.assertEqual((c['requiredDocuments', 'S2']['status'], c['requiredDocuments', 'S2']['missingDocumentTypes']),
                         ('discrepancy', [BL]))
        self.assertEqual(c['latestShipment', 'S2']['reasons'], ['missing_document:S2.bill_of_lading'])
        self.assertEqual(c['requiredDocuments', 'S2']['citation'], 'PRES-RULES@v2#REQ-DOCS')
        r = check_presentation(presentation(received={'lc-1': '2026-03-30'}))
        self.assertEqual(checks(r)['expiry', None]['reasons'], ['missing_document:letter_of_credit'])

    def test_invalid_inputs_raise_specific_codes(self):
        def code(mutate):
            p = presentation()
            mutate(p)
            with self.assertRaises(NumericalError) as e:
                check_presentation(p)
            return e.exception.code
        self.assertEqual(code(lambda p: p.pop('shipments')), 'INPUT_FIELDS')
        self.assertEqual(code(lambda p: p['documents'][1].update(shipmentId='S9')), 'UNKNOWN_SHIPMENT')
        self.assertEqual(code(lambda p: p['documents'][0].update(shipmentId='S1')), 'SHIPMENT_ASSIGNMENT')
        self.assertEqual(code(lambda p: p['documents'][1].update(shipmentId=None)), 'SHIPMENT_ASSIGNMENT')
        self.assertEqual(code(lambda p: p['documents'][3].update(shipmentId='S1')), 'DUPLICATE_DOCUMENT_TYPE')
        self.assertEqual(code(lambda p: p['documents'].pop(0)), 'CREDIT_DOCUMENT_COUNT')
        self.assertEqual(code(lambda p: p.update(shipments=['S1', 'S1'])), 'DUPLICATE_SHIPMENT_ID')
        self.assertEqual(code(lambda p: p['ruleSet']['ruleIds'].update(expiry='AGG-AMT')), 'DUPLICATE_RULE_ID')
        self.assertEqual(code(lambda p: p['credit'].update(quantitySource=LC)), 'INVALID_QUANTITY_SOURCE')
        self.assertEqual(code(lambda p: p['credit'].update(presentationType='interim')), 'INVALID_PRESENTATION_TYPE')
        self.assertEqual(code(lambda p: p['credit']['presentationPeriod'].update(basis='banking')), 'INVALID_DAY_BASIS')
        self.assertEqual(code(lambda p: p['credit']['amountTolerance'].update(upper='1.5')), 'TOLERANCE_RANGE')
        self.assertEqual(code(lambda p: p['calendar'].update(holidays=['2027-01-01'])), 'HOLIDAY_OUTSIDE_COVERAGE')
        self.assertEqual(code(lambda p: p['calendar'].update(weekendDays=[6, 6])), 'WEEKEND_POLICY')
        self.assertEqual(code(lambda p: p['credit']['nonBusinessDayExtension'].update(expiryDate='yes')), 'INVALID_FLAG')
        self.assertEqual(code(lambda p: p.update(requiredPerShipment=[LC])), 'INVALID_DOCUMENT_TYPE')
        self.assertEqual(code(lambda p: p['documents'][1]['fields'][0]['source'].update(page=3)), 'SOURCE_PAGE_RANGE')
        self.assertEqual(code(lambda p: p.update(requestedAssurance='maybe')), 'ASSURANCE_POLICY')

    def test_proof_required_blocked(self):
        p = presentation()
        p['requestedAssurance'] = 'proof_required'
        r = check_presentation(p)
        self.assertEqual((r['computationStatus'], r['code'], r['assurance']),
                         ('blocked', 'UNSUPPORTED_CAPABILITY', 'unsupported_complete_workload'))
        e = evaluate_field_types({'cases': [], 'baseline': 'accept_all_parseable', 'requestedAssurance': 'proof_required'})
        self.assertEqual(e['code'], 'UNSUPPORTED_CAPABILITY')

    def test_inputs_not_mutated_and_order_independent(self):
        p = presentation()
        before = copy.deepcopy(p)
        r1 = check_presentation(p)
        self.assertEqual(p, before)
        q = copy.deepcopy(p)
        q['documents'].reverse()
        q['shipments'].reverse()
        for d in q['documents']:
            d['fields'].reverse()
        r2 = check_presentation(q)
        for k in ('checks', 'fields', 'discrepancies', 'documents', 'counts'):
            self.assertEqual(r1[k], r2[k])

    def test_field_type_evaluation_hand_computed(self):
        truth = {('lc-1', 'amount'): 'USD:10000000', ('lc-1', 'quantity'): '100000', ('lc-1', 'latestShipmentDate'): '2026-03-14',
                 ('lc-1', 'expiryDate'): '2026-04-05', ('lc-1', 'beneficiary'): 'ACME EXPORTS',
                 ('inv-1', 'amount'): 'USD:6000000', ('inv-1', 'quantity'): '60000', ('inv-1', 'beneficiary'): 'ACME EXPORTS',
                 ('bl-1', 'shipmentDate'): '2026-03-02', ('bl-1', 'quantity'): '60000', ('bl-1', 'shipper'): 'ACME EXPORTS',
                 ('inv-2', 'amount'): 'USD:4400000', ('inv-2', 'quantity'): '44000', ('inv-2', 'beneficiary'): 'ACME EXPORTS',
                 ('bl-2', 'shipmentDate'): '2026-03-13', ('bl-2', 'quantity'): '44000', ('bl-2', 'shipper'): 'ACME EXPORTS'}
        labs = lambda t: [{'documentId': k[0], 'field': k[1], 'canonical': v} for k, v in sorted(t.items())]
        hard = {('inv-2', 'amount'): fld('amount', 'USD 94,000.00', conf='0.5'),       # wrong and low confidence
                ('bl-1', 'shipmentDate'): fld('shipmentDate', '03/02/2026'),           # ambiguous format
                ('inv-2', 'beneficiary'): fld('beneficiary', 'Acme Exports Trading'),  # wrong, confident
                ('lc-1', 'beneficiary'): fld('beneficiary', 'Acme Exports Ltd', conf='0.8'),  # right, low confidence
                ('bl-2', 'shipmentDate'): fld('shipmentDate', '2026-03-16')}           # true late shipment
        c = {'cases': [{'caseId': 'clean', 'presentation': presentation(), 'fieldLabels': labs(truth), 'discrepancyLabels': []},
                       {'caseId': 'hard', 'presentation': presentation(hard),
                        'fieldLabels': labs({**truth, ('bl-2', 'shipmentDate'): '2026-03-16'}),
                        'discrepancyLabels': [{'ruleId': 'LATEST-SHIP', 'shipmentId': 'S2'}]}],
             'baseline': 'accept_all_parseable', 'requestedAssurance': 'none'}
        before = copy.deepcopy(c)
        r = evaluate_field_types(c)
        self.assertEqual(c, before)
        m, b = r['model'], r['baseline']
        # Model: 34 fields, 3 reviewed (low-conf amount, ambiguous date, low-conf party), 31 accepted, 30 correct.
        self.assertEqual((fr(m['pooled']['fieldPrecision']), fr(m['pooled']['fieldRecall']), fr(m['pooled']['abstentionRate'])),
                         (F(30, 31), F(15, 17), F(3, 34)))
        # Baseline: only the ambiguous date reviewed; 33 accepted, 31 correct.
        self.assertEqual((fr(b['pooled']['fieldPrecision']), fr(b['pooled']['fieldRecall'])), (F(31, 33), F(31, 34)))
        self.assertEqual(fr(r['modelMinusBaseline']['pooledFieldPrecision']), F(29, 1023))  # 30/31 - 31/33
        self.assertEqual(fr(r['modelMinusBaseline']['pooledFieldRecall']), F(-1, 34))
        mt = m['byFieldType']
        self.assertEqual((fr(mt['amounts']['fieldRecall']), fr(mt['amounts']['abstentionRate'])), (F(5, 6), F(1, 6)))
        self.assertEqual((fr(mt['parties']['fieldPrecision']), fr(mt['parties']['fieldRecall'])), (F(8, 9), F(4, 5)))
        self.assertEqual(fr(mt['dates']['fieldRecall']), F(7, 8))
        self.assertEqual(fr(mt['quantities']['fieldPrecision']), 1)
        self.assertEqual(fr(b['byFieldType']['amounts']['fieldPrecision']), F(5, 6))
        # Discrepancies: both detect LATEST-SHIP/S2; the baseline also flags AGG-AMT on 6,000,000 + 9,400,000 (FP).
        self.assertEqual((fr(m['discrepancyRecall']), m['falsePositiveDiscrepancies'], m['unnecessaryFieldReviews']), (1, 0, 1))
        self.assertEqual((fr(b['discrepancyRecall']), b['falsePositiveDiscrepancies'], b['unnecessaryFieldReviews']), (1, 1, 0))
        self.assertEqual(r['cases']['hard']['baseline']['detected'],
                         [{'ruleId': 'AGG-AMT', 'shipmentId': None}, {'ruleId': 'LATEST-SHIP', 'shipmentId': 'S2'}])
        self.assertEqual(r['extractionLatency'], 'not_measured')

    def test_evaluation_label_errors_and_withholding(self):
        p = presentation(received={'bl-2': '2026-03-26'})
        lab = [{'documentId': 'bl-2', 'field': 'shipper', 'canonical': 'ACME EXPORTS'}]
        r = evaluate_field_types({'cases': [{'caseId': 'w', 'presentation': p, 'fieldLabels': lab,
                                             'discrepancyLabels': [{'ruleId': 'REQ-DOCS', 'shipmentId': 'S2'}]}],
                                  'baseline': 'accept_all_parseable', 'requestedAssurance': 'none'})
        self.assertEqual(r['model']['labelsWithheldAfterCutoff'], 1)
        self.assertEqual(fr(r['model']['discrepancyRecall']), 1)

        def code(case, baseline='accept_all_parseable'):
            with self.assertRaises(NumericalError) as e:
                evaluate_field_types({'cases': [case], 'baseline': baseline, 'requestedAssurance': 'none'})
            return e.exception.code
        ok = {'caseId': 'x', 'presentation': presentation(), 'fieldLabels': [], 'discrepancyLabels': []}
        self.assertEqual(code(ok, 'oracle'), 'BASELINE_POLICY')
        self.assertEqual(code({**ok, 'discrepancyLabels': [{'ruleId': 'NOPE', 'shipmentId': None}]}), 'LABEL_UNKNOWN_RULE')
        self.assertEqual(code({**ok, 'discrepancyLabels': [{'ruleId': 'EXPIRY', 'shipmentId': 'S7'}]}), 'UNKNOWN_SHIPMENT')
        self.assertEqual(code({**ok, 'discrepancyLabels': [{'ruleId': 'EXPIRY', 'shipmentId': None}] * 2}), 'DUPLICATE_LABEL')
        self.assertEqual(code({**ok, 'fieldLabels': [{'documentId': 'zz', 'field': 'amount', 'canonical': 'x'}]}),
                         'LABEL_UNKNOWN_DOCUMENT')


if __name__ == '__main__':
    unittest.main()
