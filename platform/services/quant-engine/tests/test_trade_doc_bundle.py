import copy
import unittest
from fractions import Fraction as F
from gefi_quant.trade_doc_bundle import check_bundle, evaluate_page_integrity, measure_latency
from gefi_quant.cash import NumericalError

BOX = ['0.1', '0.2', '0.4', '0.25']
INV, BL, LC = 'commercial_invoice', 'bill_of_lading', 'letter_of_credit'


def fr(r):
    return None if r is None else F(int(r['numerator']), int(r['denominator']))


def fld(name, raw, page=1):
    return {'field': name, 'rawValue': raw, 'source': {'page': page, 'bbox': list(BOX)}}


def doc(doc_id, doc_type, manifest, received, flds, date='2026-03-12'):
    return {'documentId': doc_id, 'documentType': doc_type, 'receivedDate': date, 'pageManifest': manifest,
            'receivedPages': received, 'fields': flds}


def party(rule, left, right):
    return {'ruleId': rule, 'left': {'documentId': left[0], 'field': left[1]},
            'right': {'documentId': right[0], 'field': right[1]}}


def bundle(inv_pages=None, bl_pages=None, lc_pages=None, inv_ben='IVANOV TRADING', bl_ship_page=1, refs=None,
           lc_date='2026-02-01'):
    inv_m, bl_m, lc_m = ['inv:p1', 'inv:p2', 'inv:p3'], ['bl:p1', 'bl:p2'], ['lc:p1', 'lc:p2']
    return {'bundleId': 'bundle-7', 'informationCutoff': '2026-03-20', 'partySuffixes': ['LLC', 'GMBH', 'LTD'],
            'transliterationTable': {'tableId': 'translit-ru', 'version': '2026.1', 'entries': [
                {'entryId': 'E1', 'source': 'Иванов Трейдинг', 'latin': 'Ivanov Trading'},
                {'entryId': 'E2', 'source': 'Петров Экспорт', 'latin': 'Petrov Export'}]},
            'screeningRegistry': {'registryId': 'screen-reg', 'version': 'r3', 'sources': [
                {'sourceId': 'UN-SC', 'maxAgeDays': 30, 'versions': [
                    {'version': '2026-02', 'effectiveDate': '2026-02-01'},
                    {'version': '2026-03', 'effectiveDate': '2026-03-01'},
                    {'version': '2026-04', 'effectiveDate': '2026-04-01'}]},
                {'sourceId': 'OFAC-SDN', 'maxAgeDays': 10, 'versions': [{'version': 'v77', 'effectiveDate': '2026-02-20'}]}]},
            'screeningReferences': refs if refs is not None else [{'referenceId': 'R1', 'sourceId': 'UN-SC', 'version': '2026-03'}],
            'partyChecks': [party('BEN', ('inv-1', 'beneficiary'), ('lc-1', 'beneficiary')),
                            party('APP', ('inv-1', 'applicant'), ('lc-1', 'applicant')),
                            party('SHIP', ('bl-1', 'shipper'), ('lc-1', 'beneficiary'))],
            'documents': [doc('inv-1', INV, inv_m, inv_pages or list(inv_m),
                              [fld('beneficiary', inv_ben), fld('applicant', 'Bravo Imports', page=2)]),
                          doc('bl-1', BL, bl_m, bl_pages or list(bl_m), [fld('shipper', 'Ivanov Trading', page=bl_ship_page)]),
                          doc('lc-1', LC, lc_m, lc_pages or list(lc_m),
                              [fld('beneficiary', 'Ivanov Trading LLC'), fld('applicant', 'Bravo Imports GmbH', page=2)],
                              date=lc_date)],
            'requestedAssurance': 'none'}


def kinds(r):
    return [(f['documentId'], f['kind']) for f in r['pageFindings']]


def checks(r):
    return {x['ruleId']: x for x in r['partyChecks']}


def recon_bundle():
    """Minimal slice-1 (trade-doc-recon) bundle used only as latency-probe input."""
    def f(name, raw):
        return {'field': name, 'rawValue': raw, 'confidence': '0.99', 'source': {'page': 1, 'bbox': list(BOX)}}
    return {'bundleId': 'b1', 'informationCutoff': '2026-03-20', 'minConfidence': '0.9',
            'currencyMinorDigits': {'USD': 2}, 'quantityUnits': {'KG': '1'}, 'partySuffixes': ['LTD'],
            'requiredDocuments': {'ruleId': 'REQ', 'documentTypes': [INV, LC]},
            'ruleSet': {'ruleSetId': 'RS', 'version': 'v1', 'checks': [
                {'ruleId': 'AMT', 'type': 'equal', 'left': {'documentType': INV, 'field': 'amount'},
                 'right': {'documentType': LC, 'field': 'amount'}, 'tolerance': None}]},
            'documents': [{'documentId': 'i', 'documentType': INV, 'receivedDate': '2026-03-01', 'pageCount': 1,
                           'fields': [f('amount', 'USD 10.00'), f('beneficiary', 'Acme Ltd')]},
                          {'documentId': 'l', 'documentType': LC, 'receivedDate': '2026-03-01', 'pageCount': 1,
                           'fields': [f('amount', 'USD 10.00')]}],
            'requestedAssurance': 'none'}


class TradeDocBundleTests(unittest.TestCase):
    def assertCode(self, fn, c, code):
        with self.assertRaises(NumericalError) as e:
            fn(c)
        self.assertEqual(e.exception.code, code)

    def test_clean_bundle_verified_sources_and_latin_matches(self):
        r = check_bundle(bundle())
        self.assertEqual((r['modelVersion'], r['experimentStatus']), ('trade-doc-bundle-1.0.0', 'not_run'))
        self.assertEqual(r['bundleStatus'], 'no_integrity_issue_detected')
        self.assertEqual(r['pageFindings'], [])
        self.assertTrue(all(x['status'] == 'source_verified' for x in r['fields']))
        app = next(x for x in r['fields'] if x['documentId'] == 'inv-1' and x['field'] == 'applicant')
        self.assertEqual(app['manifestPage'], 2)
        # Slice-1 party normalisation: 'Ivanov Trading LLC' -> IVANOV TRADING; 'Bravo Imports GmbH' -> BRAVO IMPORTS.
        self.assertEqual({k: v['outcome'] for k, v in checks(r).items()}, {'BEN': 'match', 'APP': 'match', 'SHIP': 'match'})
        self.assertEqual(r['screening'], 'not_performed')

    def test_swapped_and_out_of_order_pages(self):
        r = check_bundle(bundle(inv_pages=['inv:p1', 'inv:p3', 'inv:p2']))
        # Observed manifest order [1, 3, 2] vs sorted [1, 2, 3]: pages 3 and 2 displaced -> a swap of 2 and 3.
        self.assertEqual(r['pageFindings'], [{'documentId': 'inv-1', 'kind': 'swapped_pages', 'manifestPages': [2, 3],
                                              'observedOrder': [1, 3, 2]}])
        # Source page 2 is now manifest page 3, still the invoice's own page -> verified, resolved to page 3.
        app = next(x for x in r['fields'] if x['documentId'] == 'inv-1' and x['field'] == 'applicant')
        self.assertEqual((app['status'], app['manifestPage']), ('source_verified', 3))
        self.assertEqual(r['bundleStatus'], 'integrity_issues_found')
        r = check_bundle(bundle(inv_pages=['inv:p2', 'inv:p3', 'inv:p1']))
        f = r['pageFindings'][0]
        self.assertEqual((f['kind'], f['manifestPages'], f['observedOrder']), ('pages_out_of_order', [1, 2, 3], [2, 3, 1]))

    def test_missing_duplicated_foreign_unknown_and_cross_document_swap(self):
        r = check_bundle(bundle(bl_pages=['bl:p1', 'inv:p3'], inv_pages=['inv:p1', 'inv:p2', 'bl:p2'],
                                lc_pages=['lc:p1', 'lc:p1', 'lc:p2', 'scan:999']))
        self.assertEqual(kinds(r), [('bl-1', 'missing_page'), ('bl-1', 'foreign_page'), ('inv-1', 'missing_page'),
                                    ('inv-1', 'foreign_page'), ('lc-1', 'duplicated_page'), ('lc-1', 'unknown_page')])
        f = {(x['documentId'], x['kind']): x for x in r['pageFindings']}
        self.assertEqual((f[('bl-1', 'foreign_page')]['belongsTo'], f[('bl-1', 'foreign_page')]['manifestPage'],
                          f[('bl-1', 'foreign_page')]['receivedPosition']), ('inv-1', 3, 2))
        self.assertEqual(f[('lc-1', 'duplicated_page')]['receivedPositions'], [1, 2])
        self.assertEqual(f[('lc-1', 'unknown_page')]['receivedPosition'], 4)
        self.assertEqual(f[('inv-1', 'missing_page')]['manifestPage'], 3)
        self.assertEqual(r['crossDocumentSwaps'], [{'documentIds': ['bl-1', 'inv-1']}])
        self.assertEqual(r['counts']['pageFindings']['foreign_page'], 2)

    def test_field_source_page_must_belong_to_its_document(self):
        r = check_bundle(bundle(bl_pages=['bl:p1', 'inv:p3'], bl_ship_page=2))
        ship = next(x for x in r['fields'] if x['field'] == 'shipper')
        self.assertEqual((ship['status'], ship['reviewReasons'], ship['manifestPage']),
                         ('review', ['source_page_not_in_document'], None))
        self.assertEqual(checks(r)['SHIP']['status'], 'review_required')
        self.assertEqual(checks(r)['SHIP']['reasons'], ['source_page_not_in_document:bl-1.shipper'])
        self.assertIn({'item': 'field', 'documentId': 'bl-1', 'field': 'shipper',
                       'reasons': ['source_page_not_in_document'], 'source': ship['source']}, r['reviewQueue'])
        self.assertCode(check_bundle, bundle(bl_ship_page=3), 'SOURCE_PAGE_RANGE')   # only 2 received pages

    def test_transliterated_names_only_via_declared_table_and_always_reviewed(self):
        r = check_bundle(bundle(inv_ben='  Иванов   Трейдинг '))   # whitespace collapsed before exact lookup
        ben = checks(r)['BEN']
        self.assertEqual((ben['status'], ben['outcome']), ('review_required', 'transliteration_match'))
        self.assertEqual(ben['transliterationCitations'], ['translit-ru@2026.1#E1'])
        self.assertEqual((ben['leftName'], ben['rightName']), ('IVANOV TRADING', 'IVANOV TRADING'))
        self.assertEqual(r['bundleStatus'], 'review_required')
        ben = checks(check_bundle(bundle(inv_ben='Петров Экспорт')))['BEN']
        self.assertEqual((ben['status'], ben['outcome']), ('review_required', 'transliteration_mismatch'))
        ben = checks(check_bundle(bundle(inv_ben='Сидоров Групп')))['BEN']
        self.assertEqual((ben['outcome'], ben['reasons']), ('not_compared', ['no_transliteration_entry:inv-1.beneficiary']))
        r = check_bundle(bundle(inv_ben='Acme Ltd'))
        self.assertEqual((checks(r)['BEN']['status'], checks(r)['BEN']['outcome']), ('issue', 'mismatch'))
        self.assertEqual(r['bundleStatus'], 'integrity_issues_found')

    def test_transliteration_table_validation(self):
        for entry, code in (({'entryId': 'E9', 'source': 'Ivanov', 'latin': 'Ivanov'}, 'INVALID_TRANSLITERATION_SOURCE'),
                            ({'entryId': 'E9', 'source': 'Иван', 'latin': 'Иван'}, 'INVALID_TRANSLITERATION_LATIN'),
                            ({'entryId': 'E9', 'source': 'Иванов  Трейдинг', 'latin': 'X'}, 'DUPLICATE_TRANSLITERATION_SOURCE'),
                            ({'entryId': 'E1', 'source': 'Борис', 'latin': 'Boris'}, 'DUPLICATE_TRANSLITERATION_ID')):
            c = bundle()
            c['transliterationTable']['entries'].append(entry)
            self.assertCode(check_bundle, c, code)

    def test_versioned_screening_registry_rejects_unknown_and_stale(self):
        refs = [{'referenceId': 'R1', 'sourceId': 'UN-SC', 'version': '2026-03'},
                {'referenceId': 'R2', 'sourceId': 'UN-SC', 'version': '2026-02'},
                {'referenceId': 'R3', 'sourceId': 'UN-SC', 'version': '2026-04'},
                {'referenceId': 'R4', 'sourceId': 'UN-SC', 'version': '2025-12'},
                {'referenceId': 'R5', 'sourceId': 'EU-LIST', 'version': 'v1'},
                {'referenceId': 'R6', 'sourceId': 'OFAC-SDN', 'version': 'v77'}]
        r = check_bundle(bundle(refs=refs))
        got = {x['referenceId']: (x['status'], x['reason']) for x in r['screeningReferences']}
        # Cutoff 2026-03-20: current UN-SC = 2026-03 (age 19 <= 30); 2026-04 not yet effective;
        # OFAC v77 is current but 28 days old > 10.
        self.assertEqual(got, {'R1': ('accepted_reference', None), 'R2': ('rejected', 'superseded_version'),
                               'R3': ('rejected', 'version_not_effective_at_cutoff'),
                               'R4': ('rejected', 'unknown_version'), 'R5': ('rejected', 'unknown_source'),
                               'R6': ('rejected', 'stale_age_exceeded')})
        ages = {x['referenceId']: x.get('ageDays') for x in r['screeningReferences']}
        self.assertEqual((ages['R1'], ages['R6']), (19, 28))
        self.assertEqual(r['counts']['screeningAccepted'], 1)
        self.assertEqual((r['screening'], r['bundleStatus']), ('not_performed', 'integrity_issues_found'))

    def test_point_in_time_withholding(self):
        r = check_bundle(bundle(lc_date='2026-03-25', inv_pages=['inv:p1', 'inv:p2', 'inv:p3', 'lc:p1']))
        self.assertEqual(r['withheldAfterCutoff'], {'count': 1, 'documentIds': ['lc-1']})
        # The withheld credit's manifest is not known at cutoff, so its page inside the invoice is unknown.
        self.assertEqual(kinds(r), [('inv-1', 'unknown_page')])
        self.assertEqual(checks(r)['BEN']['reasons'], ['missing_document:lc-1'])
        self.assertNotIn('lc-1', [d['documentId'] for d in r['documents']])

    def test_error_codes(self):
        cases = []
        c = bundle(); c['documents'][0]['pageManifest'] = ['inv:p1', 'inv:p1']; cases.append((c, 'DUPLICATE_MANIFEST_PAGE'))
        c = bundle(); c['documents'][1]['pageManifest'] = ['bl:p1', 'inv:p2']; cases.append((c, 'MANIFEST_FINGERPRINT_SHARED'))
        c = bundle(); c['documents'][0]['receivedPages'] = ['inv p1']; cases.append((c, 'INVALID_ID'))
        c = bundle(); c['documents'][0]['receivedPages'] = []; cases.append((c, 'RECEIVED_PAGE_COUNT'))
        c = bundle(); c['partyChecks'][0]['left']['documentId'] = 'inv-9'; cases.append((c, 'UNKNOWN_DOCUMENT'))
        c = bundle(); c['partyChecks'][0]['left']['field'] = 'amount'; cases.append((c, 'NOT_PARTY_FIELD'))
        c = bundle(); c['partyChecks'][1]['ruleId'] = 'BEN'; cases.append((c, 'DUPLICATE_RULE_ID'))
        c = bundle(); c['screeningRegistry']['sources'][0]['versions'][1]['version'] = '2026-02'
        cases.append((c, 'DUPLICATE_SOURCE_VERSION'))
        c = bundle(); c['screeningRegistry']['sources'][0]['versions'][1]['effectiveDate'] = '2026-02-01'
        cases.append((c, 'DUPLICATE_EFFECTIVE_DATE'))
        c = bundle(refs=[{'referenceId': 'R1', 'sourceId': 'UN-SC', 'version': '2026-03'}] * 2)
        cases.append((c, 'DUPLICATE_REFERENCE_ID'))
        c = bundle(); c['documents'][1]['documentId'] = 'inv-1'; cases.append((c, 'DUPLICATE_DOCUMENT_ID'))
        c = bundle(); c['informationCutoff'] = '2026-02-30'; cases.append((c, 'INVALID_DATE'))
        c = bundle(); c['documents'][0]['fields'][0]['source']['bbox'] = ['0.5', '0', '0.5', '1']
        cases.append((c, 'INVALID_SOURCE_BBOX'))
        for c, code in cases:
            self.assertCode(check_bundle, c, code)

    def test_page_integrity_evaluation_against_page_count_baseline(self):
        cases = [{'caseId': 'A', 'bundle': bundle(inv_pages=['inv:p1', 'inv:p3', 'inv:p2']),
                  'defectLabels': [{'documentId': 'inv-1', 'kind': 'swapped_pages'}]},
                 {'caseId': 'B', 'bundle': bundle(lc_pages=['lc:p1', 'lc:p1', 'lc:p2', 'scan:999']),
                  'defectLabels': [{'documentId': 'lc-1', 'kind': 'duplicated_page'},
                                   {'documentId': 'lc-1', 'kind': 'unknown_page'}]},
                 {'caseId': 'C', 'bundle': bundle(), 'defectLabels': [{'documentId': 'bl-1', 'kind': 'missing_page'}]}]
        r = evaluate_page_integrity({'cases': cases, 'baseline': 'page_count_only', 'requestedAssurance': 'none'})
        m, b = r['documentLevel']['model'], r['documentLevel']['baseline']
        # 9 documents; positives inv-1@A, lc-1@B, bl-1@C. Model finds A and B (swap keeps the page count) -> TP 2,
        # FN 1, R 2/3; baseline only sees B's 4 pages vs 2 declared -> TP 1, FN 2, R 1/3. Neither has a false positive.
        self.assertEqual((m['truePositive'], m['falseNegative'], m['falsePositive'], m['trueNegative']), (2, 1, 0, 6))
        self.assertEqual((fr(m['recall']), fr(m['precision'])), (F(2, 3), F(1)))
        self.assertEqual((b['truePositive'], fr(b['recall'])), (1, F(1, 3)))
        k = r['kindRecall']
        self.assertEqual((fr(k['swapped_pages']['recall']), fr(k['missing_page']['recall']), k['foreign_page']['recall']),
                         (F(1), F(0), None))
        self.assertEqual((r['documentsEvaluated'], r['unlabelledFindings']), (9, 0))
        bad = copy.deepcopy(cases)
        bad[0]['defectLabels'][0]['kind'] = 'torn_page'
        self.assertCode(evaluate_page_integrity, {'cases': bad, 'baseline': 'page_count_only', 'requestedAssurance': 'none'},
                        'INVALID_LABEL')
        self.assertCode(evaluate_page_integrity, {'cases': cases, 'baseline': 'none', 'requestedAssurance': 'none'},
                        'BASELINE_POLICY')

    def test_latency_via_shared_probe_structure_only(self):
        c = {'reconciliationBundles': [recon_bundle()], 'integrityBundles': [bundle(), bundle(inv_ben='Иванов Трейдинг')],
             'repetitions': 2, 'warmup': 0, 'requestedAssurance': 'none'}
        before = copy.deepcopy(c)
        r = measure_latency(c)
        self.assertEqual(c, before)
        self.assertEqual((r['measurementKind'], r['probe']), ('environment_dependent_wall_clock', 'latency-probe-1.0.0'))
        self.assertEqual(r['extractionLatency'], 'not_measured: OCR extraction is caller-supplied')
        self.assertEqual(sorted(r['stages']['fieldNormalisationByDocumentType']), [INV, LC])
        for stage, samples in ((r['stages']['reconciliation'], 2), (r['stages']['bundleIntegrity'], 4),
                               (r['stages']['fieldNormalisationByDocumentType'][INV], 2)):
            # Timing values are environment-dependent: only structure and ordering are checked.
            self.assertEqual(stage['samples'], samples)
            self.assertLessEqual(stage['minNs'], stage['p50Ns'])
            self.assertLessEqual(stage['p50Ns'], stage['p95Ns'])
            self.assertLessEqual(stage['p99Ns'], stage['maxNs'])
            self.assertIn('python', stage['environment'])
        c['repetitions'] = 0
        self.assertCode(measure_latency, c, 'REPETITION_RANGE')
        c['repetitions'], c['integrityBundles'] = 1, []
        self.assertCode(measure_latency, c, 'LATENCY_BUNDLE_COUNT')

    def test_proof_required_blocked(self):
        for fn, c in ((check_bundle, bundle()),
                      (evaluate_page_integrity, {'cases': [], 'baseline': 'page_count_only'}),
                      (measure_latency, {'reconciliationBundles': [], 'integrityBundles': [], 'repetitions': 1,
                                         'warmup': 0})):
            c['requestedAssurance'] = 'proof_required'
            r = fn(c)
            self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
            self.assertNotIn('stages', r)

    def test_immutability_order_independence_and_declarations(self):
        c = bundle(bl_pages=['bl:p1', 'inv:p3'], inv_ben='Иванов Трейдинг',
                   refs=[{'referenceId': 'R2', 'sourceId': 'UN-SC', 'version': '2026-02'},
                         {'referenceId': 'R1', 'sourceId': 'UN-SC', 'version': '2026-03'}])
        before = copy.deepcopy(c)
        r1 = check_bundle(c)
        self.assertEqual(c, before)
        c2 = copy.deepcopy(c)
        for k in ('documents', 'screeningReferences'):
            c2[k].reverse()
        c2['transliterationTable']['entries'].reverse()
        for d in c2['documents']:
            d['fields'].reverse()
        r2 = check_bundle(c2)
        for r in (r1, r2):
            r.pop('configurationSha256')
        self.assertEqual(r1, r2)
        self.assertEqual((r1['extraction'], r1['exportStatus']), ('caller_supplied_not_performed', 'requires_reviewer_approval'))
        for key in ('manifest', 'sourcePage', 'partyTransliterated', 'screening'):
            self.assertIn(key, r1['rules'])
        self.assertIn('fingerprint', r1['units'])
        self.assertIn('not_run', r1['notClaimed'])


if __name__ == '__main__':
    unittest.main()


class ExtractionConfidenceCandidateTests(unittest.TestCase):
    def test_confidence_cannot_bypass_party_review_or_page_provenance(self):
        from gefi_quant.trade_doc_bundle import check_bundle_with_extraction_confidence

        case = bundle(bl_ship_page=1)
        case['minConfidence'] = '0.9'
        for doc in case['documents']:
            for field in doc['fields']:
                field['confidence'] = '0.9'
        shipper = case['documents'][1]['fields'][0]
        for value, reason in (('0.4', 'extraction_confidence_below_threshold'), (None, 'extraction_confidence_unavailable')):
            with self.subTest(value=value):
                shipper['confidence'] = value
                result = check_bundle_with_extraction_confidence(case)
                self.assertEqual(checks(result)['SHIP']['outcome'], 'not_compared')
                self.assertEqual(checks(result)['SHIP']['reasons'], [reason + ':bl-1.shipper'])
                source = next(field for field in result['fields'] if field['field'] == 'shipper')
                self.assertEqual(source['source'], shipper['source'])
        shipper['confidence'] = '0.9'
        self.assertEqual(checks(check_bundle_with_extraction_confidence(case))['SHIP']['outcome'], 'match')
        self.assertEqual(check_bundle_with_extraction_confidence({**case, 'requestedAssurance': 'proof_required'})['code'],
                         'UNSUPPORTED_CAPABILITY')
