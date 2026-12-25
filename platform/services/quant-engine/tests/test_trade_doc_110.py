"""GF-M13 1.1.0: malformed names and out-of-range dates get a typed answer, and nothing else changes from 1.0.0 (#126)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import unittest

from gefi_quant import trade_doc_110 as new
from gefi_quant import trade_doc_bundle, trade_doc_presentation, trade_doc_recon, trade_document_review
from gefi_quant.cash import NumericalError
from gefi_quant.trade_document_review_110 import review_documents

DECLARATIONS = Path(__file__).resolve().parents[1] / 'declarations'


def example(version):
    return json.loads((DECLARATIONS / f'{version}-example.json').read_text())['input']


def places(value, at=()):
    yield at
    children = value.items() if isinstance(value, dict) else enumerate(value) if isinstance(value, list) else ()
    for key, child in children:
        yield from places(child, (*at, key))


def put(value, at, new_value):
    if not at:
        return new_value
    value = deepcopy(value)
    target = value
    for key in at[:-1]:
        target = target[key]
    target[at[-1]] = new_value
    return value


def answer(function, value):
    try:
        return function(value)
    except NumericalError as error:
        return str(error)


PAIRS = (('trade-doc-recon-1.0.0', trade_doc_recon.reconcile_documents, new.reconcile_documents),
         ('trade-doc-presentation-1.0.0', trade_doc_presentation.check_presentation, new.check_presentation),
         ('trade-doc-bundle-1.0.0', trade_doc_bundle.check_bundle, new.check_bundle),
         ('trade-doc-bundle-confidence-1.0.0', trade_doc_bundle.check_bundle_with_extraction_confidence,
          new.check_bundle_with_extraction_confidence))
EVALUATORS = ((new.EXTRACTION_EVALUATION_VERSION, trade_doc_recon.evaluate_extraction, new.evaluate_extraction),
              (new.FIELD_TYPE_EVALUATION_VERSION, trade_doc_presentation.evaluate_field_types, new.evaluate_field_types),
              (new.PAGE_INTEGRITY_EVALUATION_VERSION, trade_doc_bundle.evaluate_page_integrity, new.evaluate_page_integrity))


class TradeDocument110(unittest.TestCase):
    def refused(self, function, value, message):
        with self.assertRaises(NumericalError) as caught:
            function(value)
        self.assertEqual(str(caught.exception), message)

    def test_a_list_or_object_at_any_place_never_crashes(self):
        # 1.0.0 raises TypeError at each place listed as `crashed`; the count shows the search reaches them.
        for version, old, function in PAIRS:
            base, crashed = example(version), 0
            for at in places(base):
                for bad in ([], {}):
                    value = put(base, at, bad)
                    try:
                        old(value)
                    except NumericalError:
                        pass
                    except TypeError:
                        crashed += 1
                    answer(function, value)
            self.assertGreater(crashed, 0, version)
        for version, _, function in EVALUATORS:
            base = example(version)
            base['cases'] = base['cases'][-1:]
            for at in places(base):
                answer(function, put(base, at, {}))
        base = {**example('trade-document-review-1.0.0'), 'requestedAssurance': 'none'}
        for at in places(base):
            answer(review_documents, put(base, at, []))

    def test_malformed_names_are_refused_with_the_code_for_an_unknown_name(self):
        recon = example('trade-doc-recon-1.0.0')
        cases = [(new.reconcile_documents, recon, at, code) for at, code in (
            (('ruleSet', 'checks', 0, 'type'), 'INVALID_CHECK_TYPE: ruleSet.checks[0].type'),
            (('ruleSet', 'checks', 0, 'left', 'field'), 'UNKNOWN_FIELD: ruleSet.checks[0].left.field'),
            (('ruleSet', 'checks', 0, 'right', 'field'), 'UNKNOWN_FIELD: ruleSet.checks[0].right.field'),
            (('documents', 0, 'fields', 0, 'field'), 'UNKNOWN_FIELD: documents[0].fields[0].field'))]
        shown = example('trade-doc-presentation-1.0.0')
        cases += [(new.check_presentation, shown, at, code) for at, code in (
            (('documents', 1, 'shipmentId'), 'UNKNOWN_SHIPMENT: documents[1].shipmentId'),
            (('documents', 1, 'fields', 0, 'field'), 'UNKNOWN_FIELD: documents[1].fields[0].field'))]
        for version, function in (('trade-doc-bundle-1.0.0', new.check_bundle),
                                  ('trade-doc-bundle-confidence-1.0.0', new.check_bundle_with_extraction_confidence)):
            cases += [(function, example(version), at, code) for at, code in (
                (('partyChecks', 0, 'left', 'documentId'), 'UNKNOWN_DOCUMENT: partyChecks[0].left.documentId'),
                (('partyChecks', 0, 'right', 'field'), 'NOT_PARTY_FIELD: partyChecks[0].right.field'),
                (('documents', 0, 'fields', 0, 'field'), 'UNKNOWN_FIELD: documents[0].fields[0].field'))]
        review = {**example('trade-document-review-1.0.0'), 'requestedAssurance': 'none'}
        cases += [(review_documents, review, at, code) for at, code in (
            (('documents', 0, 'documentType'), 'DOCUMENT_TYPE: documents[0].documentType'),
            (('normalization', 'ruleSet', 'checks', 0, 'type'), 'INVALID_CHECK_TYPE: normalization.ruleSet.checks[0].type'),
            (('integrity', 'partyChecks', 0, 'left', 'field'), 'NOT_PARTY_FIELD: integrity.partyChecks[0].left.field'))]
        for function, base, at, message in cases:
            for bad in ([], {}, [['amount']]):
                with self.subTest(message, bad=bad):
                    self.refused(function, put(base, at, bad), message)

    def test_evaluator_labels_are_refused_by_type(self):
        for version, function, at, message in (
                (new.EXTRACTION_EVALUATION_VERSION, new.evaluate_extraction, ('fieldLabels', 0, 'field'), 'UNKNOWN_FIELD: cases[1].fieldLabels[0].field'),
                (new.EXTRACTION_EVALUATION_VERSION, new.evaluate_extraction, ('discrepancyLabels', 0), 'LABEL_UNKNOWN_RULE: cases[1].discrepancyLabels[0]'),
                (new.FIELD_TYPE_EVALUATION_VERSION, new.evaluate_field_types, ('discrepancyLabels', 0, 'shipmentId'), 'UNKNOWN_SHIPMENT: cases[1].discrepancyLabels[0].shipmentId'),
                (new.PAGE_INTEGRITY_EVALUATION_VERSION, new.evaluate_page_integrity, ('defectLabels', 0, 'documentId'), 'LABEL_UNKNOWN_DOCUMENT: cases[1].defectLabels[0].documentId')):
            with self.subTest(message):
                self.refused(function, put(example(version), ('cases', 1, *at), {}), message)

    def test_every_other_answer_is_the_100_answer(self):
        values = (None, 0, '', 'x', '9999-12-31', '0001-01-01', '1')
        for version, old, function in PAIRS:
            base = example(version)
            for at in places(base):
                for bad in values:
                    value = put(base, at, bad)
                    try:
                        expected = answer(old, value)
                    except OverflowError:
                        continue  # covered below
                    actual = answer(function, value)
                    if isinstance(actual, dict):
                        actual['modelVersion'] = version
                        actual.get('rules', {}).pop('presentationPeriodRange', None)
                    self.assertEqual(actual, expected, (version, at, bad))
        for version, old, function in EVALUATORS:
            value = example(version)
            self.assertEqual({**function(value), 'modelVersion': None}, {**old(value), 'modelVersion': None})

    def presentation(self, text, days=21, basis='calendar', confidence='1', **calendar):
        value = example('trade-doc-presentation-1.0.0')
        document = next(d for d in value['documents'] if d['documentId'] == 'bl-1')
        next(f for f in document['fields'] if f['field'] == 'shipmentDate').update(rawValue=text, confidence=confidence)
        value['credit']['presentationPeriod'] = {'days': days, 'basis': basis}
        value['calendar'].update(calendar)
        return value

    def row(self, result):
        return next(r for r in result['fields'] if (r['documentId'], r['field']) == ('bl-1', 'shipmentDate'))

    def test_a_shipment_date_past_the_range_goes_to_review(self):
        for text in ('9999-12-20', '99991220', '20 DEC 9999'):
            value = self.presentation(text)
            before = deepcopy(value)
            result = new.check_presentation(value)
            self.assertEqual(value, before)
            row = self.row(result)
            self.assertEqual((row['rawValue'], row['status'], row['reviewReasons'], row['normalised'], row['canonical']),
                             (text, 'review', [new.OUT_OF_RANGE], None, None))
            queued = [q for q in result['reviewQueue'] if q['item'] == 'field' and q['documentId'] == 'bl-1']
            self.assertEqual([(q['field'], q['reasons']) for q in queued], [('shipmentDate', [new.OUT_OF_RANGE])])
            shipment = next(d['shipmentId'] for d in value['documents'] if d['documentId'] == 'bl-1')
            status = {c['check']: c['status'] for c in result['checks'] if c['shipmentId'] == shipment}
            self.assertEqual((status['latestShipment'], status['presentationPeriod']), ('review_required',) * 2)
            self.assertNotIn('withheld"', json.dumps(result))
        self.assertNotEqual(new.check_presentation(self.presentation('9999-12-20'))['configurationSha256'],
                            new.check_presentation(self.presentation('9999-12-21'))['configurationSha256'])

    def test_the_boundary_is_the_last_representable_day(self):
        # 9999-12-31 less 21 days is 9999-12-10. One day later cannot hold the period's end.
        self.assertEqual(self.row(new.check_presentation(self.presentation('9999-12-10')))['status'], 'accepted')
        self.assertEqual(self.row(new.check_presentation(self.presentation('9999-12-11')))['reviewReasons'], [new.OUT_OF_RANGE])
        self.assertEqual(self.row(new.check_presentation(self.presentation('9999-12-31', days=0)))['status'], 'accepted')
        # A date already under review is not used, so it keeps its own reason and its reading.
        low = self.row(new.check_presentation(self.presentation('9999-12-20', confidence='0.1')))
        self.assertEqual((low['reviewReasons'], low['canonical']), (['low_confidence'], '9999-12-20'))

    def test_only_the_unreachable_date_is_withheld(self):
        value = self.presentation('9999-12-20')
        value['minConfidence'] = '0.9'
        for document in value['documents']:
            for field in document['fields']:
                field['confidence'] = '0.9'  # equal to the threshold, so every field is usable
        transport = next(d for d in value['documents'] if d['documentId'] == 'bl-1')
        next(f for f in transport['fields'] if f['field'] == 'quantity').update(rawValue='sixty')
        invoice = next(d for d in value['documents'] if d['documentId'] == 'inv-1')
        invoice['fields'].append({**transport['fields'][0], 'field': 'shipmentDate', 'rawValue': '9999-12-20'})
        result = new.check_presentation(value)
        under_review = {(r['documentId'], r['field']): (r['rawValue'], r['reviewReasons']) for r in result['fields']
                        if r['status'] == 'review'}
        self.assertEqual(under_review, {('bl-1', 'shipmentDate'): ('9999-12-20', [new.OUT_OF_RANGE]),
                                        ('bl-1', 'quantity'): ('sixty', ['unparseable'])})
        queued = {(q['documentId'], q['field']): q['reasons'] for q in result['reviewQueue'] if q['item'] == 'field'}
        self.assertEqual(queued, {key: reasons for key, (_, reasons) in under_review.items()})
        self.assertEqual(result['rules']['presentationPeriodRange'], new.PERIOD_RULE)

    def test_business_days_and_a_calendar_that_ends_with_the_date_range(self):
        wide = {'coverageStart': '9990-01-01', 'coverageEnd': '9999-12-31', 'holidays': [], 'weekendDays': [6, 7]}
        # 9999-12-31 is a Friday. From the day before, one business day ends on it; from it, there is no next day.
        reached = new.check_presentation(self.presentation('9999-12-30', 1, 'business', **wide))
        check = next(c for c in reached['checks'] if c['check'] == 'presentationPeriod' and c.get('effectiveLimit'))
        self.assertEqual(check['effectiveLimit'], '9999-12-31')
        self.assertEqual(self.row(new.check_presentation(self.presentation('9999-12-31', 1, 'business', **wide)))['reviewReasons'],
                         [new.OUT_OF_RANGE])
        self.refused(new.check_presentation, self.presentation('9999-12-30', 2, 'business', **wide),
                     'CALENDAR_COVERAGE_RANGE: calendar.coverageEnd')
        gap = new.check_presentation(self.presentation('9999-12-30', 2, 'business', **{**wide, 'coverageEnd': '9999-12-30'}))
        reasons = [r for c in gap['checks'] if c['check'] == 'presentationPeriod' for r in c['reasons']]
        self.assertIn('calendar_coverage_exceeded:9999-12-31', reasons)

    def test_a_labelled_case_with_an_unreachable_date_is_refused(self):
        value = example(new.FIELD_TYPE_EVALUATION_VERSION)
        document = next(d for d in value['cases'][1]['presentation']['documents'] if d['documentId'] == 'bl-2')
        next(f for f in document['fields'] if f['field'] == 'shipmentDate').update(rawValue='9999-12-20', confidence='0.1')
        self.refused(new.evaluate_field_types, value, 'SHIPMENT_DATE_RANGE: cases[1].presentation.documents')

    def test_the_review_keeps_the_reading_and_asks_for_a_person(self):
        result = review_documents(example('trade-document-review-1.1.0'))
        row = next(e for e in result['fieldEvidence'] if e['field'] == 'shipmentDate')
        self.assertEqual((row['status'], row['reviewReasons'], row['normalised']),
                         ('review_required', [new.OUT_OF_RANGE], {'date': '9999-12-20'}))
        self.assertEqual(result['documentStatus'], 'review_required')

    def test_the_review_is_the_100_draft_otherwise(self):
        base = example('trade-document-review-1.0.0')
        for at in [()] + [a for a in places(base) if a and a[-1] in ('confidence', 'receivedDate', 'minConfidence', 'line')]:
            for bad in ('2030-01-01', '0.5', None):
                value = put(base, at, bad) if at else base
                expected = answer(trade_document_review.review_documents, value)
                actual = answer(review_documents, {**value, 'requestedAssurance': 'none'})
                if isinstance(actual, dict):
                    for key in ('modelVersion', 'configurationSha256', 'componentVersions'):
                        actual.pop(key), expected.pop(key)
                self.assertEqual(actual, expected, (at, bad))

    def test_the_assurance_is_answered_before_any_name_is_read(self):
        for version, function in (*((p[0], p[2]) for p in (*PAIRS, *EVALUATORS)), ('trade-document-review-1.1.0', review_documents)):
            value = example(version)
            for at in [a for a in places(value) if a[-1:] == ('field',)]:
                value = put(value, at, [])
            result = function({**value, 'requestedAssurance': 'proof_required'})
            self.assertEqual((result['computationStatus'], result['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
            self.refused(function, {**value, 'requestedAssurance': 'x'}, 'ASSURANCE_POLICY: requestedAssurance')

    def test_the_review_digest_covers_the_whole_input(self):
        value = example('trade-document-review-1.1.0')
        expected = sha256(json.dumps(value, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
        self.assertEqual(review_documents(value)['configurationSha256'], expected)


if __name__ == '__main__':
    unittest.main()
