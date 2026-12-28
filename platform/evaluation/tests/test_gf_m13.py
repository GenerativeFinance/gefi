"""GF-M13: the registered outcome, texts read by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.reference_common import NumericalError
from gefi_quant.trade_doc_110 import reconcile_documents as reconcile_documents_110
from gefi_quant.trade_doc_120 import reconcile_documents
from gfm_measures import gf_m13 as m
from wrong_engine import WrongEngineCase, changed

ROOT = Path(__file__).parents[2]
STUDY = json.loads((ROOT / 'services/quant-engine/tests/reference_studies/trade-doc-recon-120-2026-12-28-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}
GRID = json.loads((ROOT / 'evaluation/gfm_protocols/plans/GF-M13.json').read_text())['population']['perturbationGrid']
ALL = [m.grid_input(CASES['three_documents_that_agree'], GRID, bundle, setting) for bundle in GRID['bundles'] for setting in GRID['settings']]


def answer_to(change):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if 'checks' not in out:
            return out
        other = deepcopy(data)
        change(other)
        try:
            return reconcile_documents(other)
        except NumericalError:
            return out
    return corrupt


def edit(change):
    """change every answer that holds checks"""
    return changed(lambda data, out: 'checks' in out and change(data, out))


class GfM13Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M13'

    def test_registered_outcome(self):
        self.passes(118, reference_check_agreement=97, computed_executions=46, read_text_count=622, texts_left_to_a_person_count=205, comparison_count=458, found_difference_count=26, page_reading_accuracy=None)

    def test_texts_by_hand(self):
        tables = GRID['settings'][0]
        self.assertEqual([m.number(text) for text in ('1,050.01', '1000', '10,00', '0,999', '1.', '.5', '')], [(105001, 2), (1000, 0), None, None, None, None, None])
        self.assertEqual((m.read_money('usd1,050', tables)[0]['text'], m.read_quantity('1.05MT', tables)[0]['text'], m.read_date('5 Jun 2026', tables)[0]['text'], m.read_party('Straße Handel GmbH', tables)[0]['text'], m.read_code('lc / 2026.001', tables)[0]['text']),
                         ('USD:105000', '1050', '2026-06-05', 'STRASSE HANDEL', 'LC/2026.001'))
        self.assertEqual(m.read_quantity('2,205 LB', tables)[0]['value'], Fraction(2205 * 45359237, 10 ** 8))

    def test_the_grid_reaches_every_reason_and_result(self):
        seen = set()
        for data in ALL:
            found = m.expected(data)
            seen |= {found['result']} | {reason.partition(':')[0] for row, _ in found['rows'] for reason in row['reviewReasons']} | {reason.partition(':')[0] for row in found['checks'] for reason in row['reasons']} | {row['status'] for row in found['checks']}
        study = {reason.partition(':')[0] for case in STUDY['cases'] if 'errorCode' not in {c['path'] for c in case['checks']} and case['input']['requestedAssurance'] == 'none' for row in m.expected(case['input'])['checks'] for reason in row['reasons']}
        self.assertLessEqual({'unparseable', 'undeclared_currency', 'undeclared_unit', 'excess_precision', 'ambiguous_date_format', 'unsupported_characters', 'low_confidence', 'missing_document', 'missing_field', 'field_under_review', 'values_differ',
                              'currency_mismatch', 'below_tolerance', 'above_tolerance', 'date_after_limit', 'consistent', 'discrepancy', 'review_required', 'discrepancies_found'}, seen | study)

    def test_a_grid_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if data.get('bundleId') == 'set-0' else out, 'status-mismatch-count')

    def test_an_export_without_a_person(self):
        self.fails(edit(lambda _, out: out.update(exportStatus='approved')), 'status-mismatch-count')

    def test_version_1_1_0_reads_a_decimal_comma_as_thousands(self):
        self.fails(lambda data, out: {**reconcile_documents_110(data), 'modelVersion': out['modelVersion']} if 'checks' in out else out, 'reference-check-agreement', 'reading-mismatch-count', 'queue-mismatch-count')

    def test_a_doubtful_reading_that_is_used(self):
        self.fails(answer_to(lambda data: data.update(minConfidence='0.01')), 'reading-mismatch-count', 'queue-mismatch-count', 'check-mismatch-count')

    def test_an_amount_that_is_rounded(self):
        def change(data):
            for document in data['documents']:
                for field in document['fields']:
                    if field['field'] == 'amount':
                        field['rawValue'] = field['rawValue'].replace('1,000.001', '1,000.00')
        self.fails(answer_to(change), 'reading-mismatch-count')

    def test_a_tolerance_on_the_other_side(self):
        def change(data):
            for rule in data['ruleSet']['checks']:
                if rule['type'] == 'within_tolerance':
                    rule['tolerance'] = dict(zip(('lower', 'upper'), (rule['tolerance']['upper'], rule['tolerance']['lower'])))
        self.fails(answer_to(change), 'check-mismatch-count')

    def test_a_difference_that_is_not_listed(self):
        self.fails(edit(lambda _, out: out.update(discrepancies=out['discrepancies'][1:])), 'difference-mismatch-count')

    def test_a_doubt_that_counts_as_agreement(self):
        self.fails(edit(lambda _, out: out['bundleStatus'] == 'review_required' and out.update(bundleStatus='no_discrepancy_detected')), 'difference-mismatch-count')

    def test_a_doubt_that_reaches_nobody(self):
        self.fails(edit(lambda _, out: out.update(reviewQueue=[item for item in out['reviewQueue'] if item['item'] == 'field'])), 'queue-mismatch-count')

    def test_a_document_that_came_later_and_is_used(self):
        self.fails(answer_to(lambda data: data.update(informationCutoff='2026-12-31')), 'document-mismatch-count', 'later-document-mismatch-count')

    def test_a_missing_document_that_is_not_told(self):
        self.fails(edit(lambda _, out: out.update(missingDocuments=[])), 'document-mismatch-count')

    def test_a_count_that_leaves_out_the_doubts(self):
        self.fails(edit(lambda _, out: out['counts'].update(accepted=out['counts']['fields'])), 'count-mismatch-count')

    def test_an_answer_that_depends_on_the_order_of_the_file(self):
        self.fails(edit(lambda data, out: out.update(assurance=data['documents'][0]['documentId'])), 'list-order-mismatch-count')

    def test_every_refusal_is_checked(self):
        other = self.fails(lambda _, out: {'errorCode': 'OTHER', 'field': 'x'} if 'errorCode' in out else out, 'controlled-refusal-mismatch-count')
        self.assertEqual(other['controlled-refusal-mismatch-count'], len(GRID['refusals']))


if __name__ == '__main__':
    unittest.main()
