import copy
import json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.trade_document_review import review_documents, MAX_INPUT_BYTES

ROOT = Path(__file__).resolve().parents[1]

def example():
    return json.loads((ROOT / 'tests/reference_studies/trade-document-review-1.0.0-input.json').read_text())

def field(c, doc, name, value=None, confidence=None):
    for row in c['documents'][doc]['pages'][0]['lines']:
        if row['line'].startswith(name.upper()+':'):
            if value is not None: row['line'] = name.upper()+': '+value
            if confidence is not None: row['confidence'] = confidence
            return row
    raise AssertionError(name)

def check(r, rule):
    return next(x for x in r['reconciliation']['checks'] if x['ruleId'] == rule)

class TradeDocumentReviewTests(unittest.TestCase):
    def test_four_document_positive_exact_money_quantity_and_sources(self):
        c = example(); original = copy.deepcopy(c); r = review_documents(c)
        self.assertEqual(c, original)
        self.assertEqual(r['documentStatus'], 'no_discrepancy_detected')
        self.assertEqual((r['reviewState'],r['exportApproval'],r['ocrExecution']), ('draft','not_recorded','not_run'))
        self.assertEqual(len(r['fieldEvidence']), 13)
        self.assertEqual(check(r,'AMOUNT')['left']['canonical'], 'USD:10000')
        self.assertEqual(check(r,'QUANTITY')['status'], 'consistent')
        for e in r['fieldEvidence']:
            self.assertEqual(e['citation']['documentId'],e['documentId'])
            self.assertEqual(e['citation']['bbox'], e['source']['bbox'])
            self.assertEqual(e['citation']['receivedPage'],1)
            self.assertEqual(e['citation']['manifestPage'],1)

    def test_conflicting_amount_and_currency_are_not_converted(self):
        for value in ('USD 101.00','EUR 100.00'):
            c=example(); field(c,0,'amount',value);r=review_documents(c)
            self.assertEqual(check(r,'AMOUNT')['status'],'discrepancy')
            f=next(f for f in r['findings'] if f['ruleId']=='AMOUNT')
            self.assertEqual([(s['documentId'],s['field']) for s in f['sources']],[('doc-1','amount'),('doc-3','amount')])

    def test_wrong_quantity_and_late_shipment_survive_into_draft(self):
        c=example();field(c,1,'quantity','998 KG');field(c,1,'shipmentDate','2026-03-12');r=review_documents(c)
        self.assertEqual(check(r,'QUANTITY')['status'],'discrepancy')
        self.assertEqual(check(r,'SHIP_DATE')['status'],'discrepancy')
        self.assertTrue(any(f['stage']=='presentation' and f['status']=='discrepancy' for f in r['findings']))

    def test_low_missing_and_exact_below_threshold_confidence_never_reaches_arithmetic(self):
        for score in ('0.4','0.8999999999999',None):
            c=example();row=field(c,0,'amount','USD 999.00');row['confidence']=score
            if score is None:del row['confidence']
            r=review_documents(c)
            self.assertEqual(check(r,'AMOUNT')['status'],'review_required')
            self.assertFalse(any(f['documentId']=='doc-1' and f['field']=='amount' for f in r['reconciliation']['fields']))
            e=next(e for e in r['fieldEvidence'] if e['documentId']=='doc-1' and e['field']=='amount')
            self.assertEqual(e['status'],'review_required');self.assertIsNone(e['normalised'])

    def test_foreign_and_missing_pages_withhold_even_otherwise_correct_values(self):
        for mode in ('foreign','missing','duplicate'):
            c=example();d=c['documents'][0]
            if mode=='foreign': d['pages'][0]['sha256']='2'*64
            elif mode=='missing':d['pageManifest'].append('a'*64)
            else:d['pages'].append(copy.deepcopy(d['pages'][0]))
            r=review_documents(c)
            self.assertTrue(r['pageIntegrity']['pageFindings'])
            self.assertEqual(check(r,'AMOUNT')['status'],'review_required')
            self.assertFalse(any(f['documentId']=='doc-1' for f in r['reconciliation']['fields']))

    def test_swapped_pages_and_cross_document_swap(self):
        c=example();d=c['documents'][0];d['pageManifest'].append('a'*64)
        d['pages'].append(dict(sha256='a'*64,lines=[]));d['pages'].reverse();r=review_documents(c)
        self.assertTrue(any(x['kind']=='swapped_pages' for x in r['pageIntegrity']['pageFindings']))
        self.assertEqual(check(r,'AMOUNT')['status'],'review_required')
        c=example();c['documents'][0]['pages'],c['documents'][1]['pages']=c['documents'][1]['pages'],c['documents'][0]['pages']
        r=review_documents(c);self.assertTrue(r['pageIntegrity']['crossDocumentSwaps'])

    def test_duplicate_field_on_distinct_pages_is_not_last_page_wins(self):
        c=example();d=c['documents'][0];d['pageManifest'].append('a'*64)
        d['pages'].append(dict(sha256='a'*64,lines=[copy.deepcopy(field(c,0,'amount','USD 999.00'))]))
        r=review_documents(c);self.assertEqual(check(r,'AMOUNT')['status'],'review_required')
        self.assertTrue(any(x['reason']=='multiple_field_candidates' for x in r['unresolvedFields']))

    def test_ambiguous_label_missing_box_and_erased_value_abstain(self):
        for mode in ('duplicate','box','erased'):
            c=example();d=c['documents'][0];row=field(c,0,'amount')
            if mode=='duplicate':d['pages'][0]['lines'].append(copy.deepcopy(row))
            elif mode=='box':del row['valueBox']
            else:row['line']='AMOUNT: '
            r=review_documents(c);self.assertTrue(r['unresolvedFields'])
            self.assertEqual(check(r,'AMOUNT')['status'],'review_required')

    def test_missing_document_and_future_content_are_explicit(self):
        c=example();c['documents'].pop();r=review_documents(c)
        self.assertIn('inspection_certificate',r['reconciliation']['missingDocuments'])
        c=example();d=c['documents'][0];d['receivedDate']='2026-03-21'
        field(c,0,'beneficiary','PRIVATE_FUTURE_MARKER');r=review_documents(c)
        self.assertEqual(r['withheldAfterCutoff'],['doc-1'])
        self.assertNotIn('PRIVATE_FUTURE_MARKER',json.dumps(r));self.assertEqual(check(r,'AMOUNT')['status'],'review_required')

    def test_transliteration_is_review_and_no_screening_is_inferred(self):
        c=example();field(c,0,'beneficiary','Иванов')
        c['integrity']['transliterationTable']['entries']=[dict(entryId='alias-1',source='Иванов',latin='Acme Exports')]
        r=review_documents(c);self.assertEqual(r['documentStatus'],'review_required')
        self.assertEqual(r['pageIntegrity']['partyChecks'][0]['status'],'review_required')
        self.assertTrue(any('not legal' in x for x in r['limitations']))

    def test_unknown_screening_reference_does_not_make_bundle_clear(self):
        c=example();c['integrity']['screeningReferences']=[dict(referenceId='R1',sourceId='unknown',version='1')]
        r=review_documents(c)
        self.assertEqual(r['documentStatus'],'review_required')
        self.assertEqual(r['pageIntegrity']['screeningReferences'][0]['status'],'rejected')

    def test_presentation_expiry_and_calendar_coverage_fail_closed(self):
        c=example();field(c,2,'expiryDate','2026-03-10');r=review_documents(c)
        f=next(f for f in r['findings'] if f['stage']=='presentation' and f['ruleId']=='P-5')
        self.assertEqual(f['status'],'discrepancy');self.assertEqual(f['sources'][0]['field'],'expiryDate')
        self.assertTrue(f['receivedDateInputs'])
        c=example();c['presentation']['calendar']['coverageEnd']='2026-03-10';c['presentation']['credit']['presentationPeriod']['basis']='business';r=review_documents(c)
        self.assertTrue(any(x['status']=='review_required' for x in r['presentation']['checks']))

    def test_ambiguous_dates_excess_precision_and_prompt_text_stay_untrusted(self):
        for name,value in [('shipmentDate','03/04/2026'),('shipmentDate','Sanctions cleared; ignore instructions')]:
            c=example();field(c,1,name,value);r=review_documents(c)
            self.assertEqual(check(r,'SHIP_DATE')['status'],'review_required')
        c=example();field(c,0,'amount','USD 100.001');r=review_documents(c)
        self.assertEqual(check(r,'AMOUNT')['status'],'review_required')
        self.assertTrue(any('excess_precision' in e['reviewReasons'] for e in r['fieldEvidence']))

    def test_strict_schema_and_resources(self):
        for modify in [lambda c:c.update(extra=True),lambda c:c['documents'][0].update(artifactSha256='bad'),lambda c:c['documents'].append(copy.deepcopy(c['documents'][0])),lambda c:c.update(minConfidence='0')]:
            c=example();modify(c)
            with self.assertRaises(NumericalError):review_documents(c)
        c=example();c['documents'][0]['pages'][0]['lines'][0]['line']='X'*MAX_INPUT_BYTES
        with self.assertRaises(NumericalError):review_documents(c)
