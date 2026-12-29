"""GF-M09: the registered outcome, one vendor by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.vendor_risk_120 import assess_vendors
from gefi_quant.vendor_risk_coverage import assess_vendors_with_coverage
from gfm_measures import gf_m09 as m
from wrong_engine import WrongEngineCase, changed

ROOT = Path(__file__).parents[2]
STUDY = json.loads((ROOT / 'services/quant-engine/tests/reference_studies/vendor-risk-120-2026-12-28-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}
GRID = json.loads((ROOT / 'evaluation/gfm_protocols/plans/GF-M09.json').read_text())['population']['perturbationGrid']


def answer_to(change):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if 'vendors' not in out:
            return out
        other = deepcopy(data)
        change(other)
        return assess_vendors(other)
    return corrupt


def each(edit):
    """change every vendor of an answer"""
    return changed(lambda _, out: [edit(row) for row in out.get('vendors', [])])


class GfM09Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M09'

    def test_registered_outcome(self):
        self.passes(105, reference_check_agreement=120, computed_executions=35, scored_vendor_count=279, withheld_score_count=125, opened_case_count=131, incident_prediction_quality=None)

    def test_the_first_attempt_failed_and_is_kept(self):
        first = json.loads((ROOT / 'evaluation/results/gfm09-vendor-risk-120/first-result.json').read_text())
        self.assertEqual((first['status'], [k for k, v in first['criterionOutcomes'].items() if v != 'passed']), ('failed', ['duplicate-mismatch-count']))

    def test_one_vendor_by_hand(self):
        row = m.expected(CASES['three_vendors'])['rows']['beta']
        self.assertEqual((row['score']['compositeScore'], row['bound']['compositeBounds']), (m.share(3, 20), {'lower': m.share(3, 25), 'upper': m.share(8, 25)}))
        self.assertEqual([m.plain_name(name) for name in ('NORDWIND Co. Ltd.', 'O\u2019Brien Limited', 'Company', '***')], ['nordwind', 'obrien', 'company', ''])
        self.assertEqual((m.units('0.125'), m.units('2'), m.plain_number('de-12 3'), m.plain_number('. .')), (125000, 2000000, 'DE123', ''))

    def test_the_grid_reaches_every_state(self):
        base, seen = CASES['three_vendors'], set()
        for world in GRID['lists']:
            for after in GRID['daysAfter']:
                for rules in GRID['rules']:
                    found = m.expected(m.grid_input(base, GRID, world, after, rules))
                    for row in found['rows'].values():
                        seen |= {row['evidence']['incidentCoverage']['status'], row['score']['components']['financial']['status'], row['change']['scoreState'], *row['task']['actions']}
                    seen |= {reason for case in found['cases'] for reason in case['reasons']} | {(g['matchedOn'], g['conflict']) for g in found['groups']}
        self.assertLessEqual({'current', 'expired', 'missing', 'incomplete', 'initial', 'updated', 'held_pending_case', 'risk_review', 'identity_review', 'composite_not_computable', 'score_delta_at_or_above_threshold', 'rule_version_changed',
                              ('nameCountry', None), ('nameCountry', 'conflicting_tax_ids'), ('taxId', None), ('taxId', 'conflicting_countries')}, seen)

    def test_a_vendor_without_a_task(self):
        """No registered case has one, because the plan was fixed before this was noticed. Engine and recomputation agree here."""
        data = deepcopy(CASES['three_vendors'])
        data['ruleSet']['reviewThreshold'] = '0.6'
        out = assess_vendors(data)
        self.assertEqual((out['vendors'][0]['actions'], out['reviewQueue']), (['monitor'], ['beta', 'gamma']))
        self.assertTrue(all(all(found) for found in m.compare(data, out).values()))

    def test_a_grid_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if data['vendors'][:1] and data['vendors'][0]['id'] == 'v00' else out, 'status-mismatch-count')

    def test_version_1_1_0_misses_equal_names(self):
        def corrupt(data, out):
            return {**assess_vendors_with_coverage(data), 'modelVersion': out['modelVersion']} if 'vendors' in out else out
        self.fails(corrupt, 'reference-check-agreement', 'duplicate-mismatch-count')

    def test_an_absent_feed_that_counts_as_no_incidents(self):
        def change(data):
            data['incidentCoverage'] = [{'vendorId': v['id'], 'source': 'x', 'coveredFrom': '0001-01-01', 'coveredThrough': data['asOf']} for v in data['vendors']]
        self.fails(answer_to(change), 'score-mismatch-count', 'evidence-mismatch-count', 'bound-mismatch-count')

    def test_a_report_that_is_used_before_it_came(self):
        self.fails(answer_to(lambda data: [e.update(receivedOn=e['observedOn']) for e in data['evidence']]), 'evidence-mismatch-count', 'later-record-mismatch-count')

    def test_a_window_that_is_one_day_longer(self):
        self.fails(answer_to(lambda data: data['ruleSet'].update(incidentLookbackDays=data['ruleSet']['incidentLookbackDays'] + 1)), 'evidence-mismatch-count')

    def test_a_mean_below_the_least_score_that_is_told(self):
        self.fails(each(lambda row: row['compositeScore'] is None and row.update(compositeScore={'numerator': '0', 'denominator': '1'})), 'score-mismatch-count')

    def test_an_upper_bound_that_is_the_mean(self):
        self.fails(each(lambda row: row['compositeScore'] and row['compositeBounds'].update(upper=row['compositeScore'])), 'bound-mismatch-count')

    def test_a_gap_without_a_task(self):
        self.fails(each(lambda row: row.update(actions=[a for a in row['actions'] if not a.startswith('evidence_refresh')] or ['monitor'])), 'task-mismatch-count')

    def test_a_large_change_that_is_published(self):
        self.fails(each(lambda row: row.update(publishedScore=row['compositeScore'])), 'change-mismatch-count')

    def test_a_case_that_is_not_opened(self):
        self.fails(changed(lambda _, out: 'vendors' in out and out.update(materialChangeCases=[])), 'change-mismatch-count')

    def test_a_vendor_without_approval_in_the_total(self):
        self.fails(answer_to(lambda data: [v.update(approvalStatus='approved') for v in data['vendors']]), 'total-mismatch-count', 'status-mismatch-count')

    def test_an_answer_that_depends_on_the_order_of_the_file(self):
        self.fails(changed(lambda data, out: 'vendors' in out and out.update(assurance=data['vendors'][0]['id'])), 'list-order-mismatch-count')

    def test_every_refusal_is_checked(self):
        other = self.fails(lambda _, out: {'errorCode': 'OTHER', 'field': 'x'} if 'errorCode' in out else out, 'controlled-refusal-mismatch-count')
        self.assertEqual(other['controlled-refusal-mismatch-count'], len(GRID['refusals']))


if __name__ == '__main__':
    unittest.main()
