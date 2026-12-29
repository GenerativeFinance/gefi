"""GF-M05: the registered outcome, records followed by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
from datetime import date, timedelta
import json
from pathlib import Path
import unittest

from gefi_quant.commodity_flow_110 import estimate_observed_flows
from gefi_quant.commodity_flow_interface import estimate_observed_flows as flows_100
from gefi_quant.reference_common import NumericalError
from gfm_measures import gf_m05 as m
from wrong_engine import WrongEngineCase, changed

ROOT = Path(__file__).parents[2]
STUDY = json.loads((ROOT / 'services/quant-engine/tests/reference_studies/commodity-flow-110-2026-12-28-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}
GRID = json.loads((ROOT / 'evaluation/gfm_protocols/plans/GF-M05.json').read_text())['population']['perturbationGrid']
ALL = [m.grid_input(CASES['two_records_of_one_ship'], GRID, fleet, setting) for fleet in GRID['fleets'] for setting in GRID['settings']]


def answer_to(change):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if 'cells' not in out:
            return out
        other = deepcopy(data)
        change(other)
        try:
            return {**estimate_observed_flows(other), 'asOf': out['asOf']}
        except NumericalError:
            return out
    return corrupt


def before(data, out):
    """the answer of version 1.0.0, which stops at the end of the calendar"""
    return flows_100(data) if 'cells' in out and not data['asOf'].startswith('9999') else out


def edit(change):
    """change every answer that holds cells"""
    return changed(lambda data, out: 'cells' in out and change(data, out))


class GfM05Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M05'

    def test_registered_outcome(self):
        self.passes(135, reference_check_agreement=80, computed_executions=52, record_count=1766, voyage_count=437, replaced_record_count=310, volume_mean_absolute_error=None, price_impact_error=None)

    def test_weeks_are_those_of_the_calendar(self):
        for day in (date(2020, 12, 20) + timedelta(days=n) for n in range(4000)):
            year, week, _ = day.isocalendar()
            self.assertEqual(m.week(f'{day}T00:00:00Z'), f'{year}-W{week:02d}')

    def test_a_chain_and_a_group_by_hand(self):
        counts, voyages = m.expected(CASES['one_ship_whose_record_changes_twice'])
        self.assertEqual((counts['supersededRevisions'], list(voyages), voyages['x3']['corridor'], voyages['x3']['week']), (2, ['x3'], 'south', '2026-W03'))
        self.assertEqual(m.expected(CASES['two_voyages_a_day_apart'])[1]['x2']['mergedRecordIds'], ['x1', 'x2'])

    def test_the_grid_reaches_every_state(self):
        counts, states, sources, joined, twice = {}, set(), set(), 0, 0
        for data in ALL:
            found, voyages = m.expected(data)
            counts = {key: counts.get(key, 0) + value for key, value in found.items()}
            states |= {state['coverageFlag'] for _, _, state in m.cells(data, voyages)}
            sources |= {(voyage['source'], voyage['conversion'].split(':')[0]) for voyage in voyages.values()}
            joined = max([joined, *(len(voyage['mergedRecordIds']) for voyage in voyages.values())])
            twice += len(voyages) and estimate_observed_flows(data)['cells'] != flows_100(data)['cells']
        self.assertTrue(all(counts.values()), counts)
        self.assertEqual(states, {'sufficient', 'insufficient_coverage', 'coverage_unavailable'})
        self.assertEqual({source for source, _ in sources}, set(m.RANK))
        self.assertEqual({method for _, method in sources}, {'identity', 'definitional', 'declared'})
        self.assertGreaterEqual(joined, 3)
        self.assertGreaterEqual(twice, 3)

    def test_a_grid_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if data.get('overlapToleranceHours') == 240 else out, 'status-mismatch-count')

    def test_a_price_that_nobody_calculated(self):
        self.fails(edit(lambda _, out: out.update(priceImpact={'status': 'available', 'reason': 'NONE'})), 'status-mismatch-count')

    def test_version_1_0_0_counts_a_ship_twice(self):
        self.fails(before, 'record-count-mismatch-count', 'voyage-mismatch-count', 'cell-quantity-mismatch-count')

    def test_records_of_one_voyage_that_are_added_up(self):
        def change(data):
            for n, row in enumerate(data['observations']):
                row['vesselId'] = f'other-{n}'
                row['revisionOf'] = None
        self.fails(answer_to(change), 'voyage-mismatch-count', 'cell-quantity-mismatch-count')

    def test_kilograms_read_as_tonnes(self):
        def change(data):
            for row in data['observations']:
                row['unit'] = {'kg': 'tonnes'}.get(row['unit'], row['unit'])
        self.fails(answer_to(change), 'voyage-quantity-mismatch-count')

    def test_an_error_that_is_rounded(self):
        self.fails(edit(lambda _, out: [row.update(relativeError={'numerator': '0', 'denominator': '1'}) for row in out['voyages']]), 'voyage-quantity-mismatch-count')

    def test_a_quantity_raised_for_ships_that_were_not_seen(self):
        self.fails(edit(lambda _, out: [cell.update(observedQuantity=cell['estimate'] or '1.000000000000') for cell in out['cells']]), 'cell-quantity-mismatch-count')

    def test_an_unknown_share_that_reads_as_zero(self):
        self.fails(edit(lambda _, out: [cell.update(coverage='0.000000000000', coverageFlag='insufficient_coverage') for cell in out['cells'] if cell['coverage'] is None]), 'coverage-mismatch-count')

    def test_an_estimate_for_a_week_that_was_hardly_observed(self):
        self.fails(edit(lambda _, out: [cell.update(estimate=cell['observedQuantity']) for cell in out['cells']]), 'coverage-mismatch-count')

    def test_an_answer_that_depends_on_the_order_of_the_records(self):
        self.fails(edit(lambda data, out: data['observations'] and out.update(assurance=data['observations'][0]['recordId'])), 'record-order-mismatch-count')

    def test_records_that_came_later_and_are_used(self):
        self.fails(answer_to(lambda data: data.update(asOf='2027-01-01T00:00:00Z')), 'record-count-mismatch-count', 'later-record-mismatch-count')

    def test_every_refusal_is_checked(self):
        other = self.fails(lambda _, out: {'errorCode': 'OTHER', 'field': 'x'} if 'errorCode' in out else out, 'controlled-refusal-mismatch-count')
        self.assertEqual(other['controlled-refusal-mismatch-count'], len(GRID['refusals']))


if __name__ == '__main__':
    unittest.main()
