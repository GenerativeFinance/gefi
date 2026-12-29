"""GF-M69: the registered outcome, the first attempt that failed, small cases by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
from decimal import Decimal
from fractions import Fraction as F
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from gefi_quant.cash import NumericalError
from gefi_quant.value_low_vol_110 import value_low_vol_screen as screen_110
from gefi_quant.value_low_vol_120 import value_low_vol_screen
from gfm_measures import gf_m69 as m
from wrong_engine import WrongEngineCase, changed, refused_as_other

ROOT = Path(__file__).resolve().parents[2]
PLAN = json.loads((ROOT / 'evaluation/gfm_protocols/plans/GF-M69.json').read_text())['population']
GRID = PLAN['perturbationGrid']
CASES = {case['id']: case['input'] for case in json.loads((ROOT / f"services/quant-engine/tests/reference_studies/{PLAN['study']}-inputs.json").read_text())['cases']}
OWN, recomputed, whole_grid = {}, m.recomputed, m.grid_inputs


def kept(data):
    """The right answer is the same for every fault, so it is calculated once."""
    key = json.dumps(data, sort_keys=True)
    if key not in OWN:
        OWN[key] = recomputed(data)
    return deepcopy(OWN[key])


def to_other_question(change, engine=value_low_vol_screen):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if out.get('computationStatus') != 'computed_provisional':
            return out
        other = deepcopy(data)
        change(other)
        try:
            return engine(other)
        except NumericalError as error:
            return {'errorCode': error.code, 'field': error.field}
    return corrupt


def each(edit):
    """a fault in every company of an answer that gives a result"""
    return changed(lambda data, out: [edit(row) for row in out['securities']] if out['computationStatus'] == 'computed_provisional' else None)


def screened(edit):
    return changed(lambda data, out: edit(data, out) if out['computationStatus'] == 'computed_provisional' else None)


class GfM69Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M69'

    def setUp(self):
        keep = patch.object(m, 'recomputed', kept)
        keep.start()
        self.addCleanup(keep.stop)

    def fails(self, corrupt, *criteria):
        # Every seventh grid case is enough to catch a fault. The registered outcome below uses them all.
        with patch.object(m, 'grid_inputs', lambda *grid: whole_grid(*grid)[::7]):
            return super().fails(corrupt, *criteria)

    def test_registered_outcome(self):
        self.passes(3640, reference_check_agreement=83, computed_executions=733, refused_executions=0, equal_company_count=1407, extra_selected_count=195,
                    company_without_value_count=1087, company_without_movement_count=1988, later_return_of_selected=None, turnover_between_dates=None)

    def test_the_first_attempt_failed_and_is_kept(self):
        first = json.loads((ROOT / 'evaluation/results/gfm69-value-low-vol-120/first-result.json').read_text())
        self.assertEqual((first['status'], [k for k, v in first['criterionOutcomes'].items() if v != 'passed']), ('failed', ['unit-dependence-count']))

    def test_no_two_companies_share_a_record(self):
        for data in whole_grid(CASES[GRID['base']], GRID)[::40]:
            records = [id(row) for company in data['securities'] for row in (*company['closes'], *company['filings'], *company['corporateActions'])]
            self.assertEqual(len(records), len(set(records)))

    def test_the_grid_reaches_every_state(self):
        seen = set()
        for data in whole_grid(CASES[GRID['base']], GRID)[::7]:
            own = kept(data)
            seen |= {row['valueStatus'] for row in own['accounts'].values()} | {row['lowVolStatus'] for row in own['movement'].values()} | set(own['selection']['agreement'].values())
            seen |= {own['price'][name]['priceFreshness']['status'] for name in GRID['names']}
        self.assertEqual(seen, {'eligible', 'no_published_filing', 'stale_filing', 'fx_required', 'missing_price', 'nonpositive_book_equity', 'insufficient_price_history', 'price_spacing_inconsistent_with_frequency',
                                'missing_implied_volatility', 'implied_quote_after_as_of', 'stale_implied_volatility', 'implied_tenor_mismatch', 'both', 'value_only', 'low_vol_only', 'neither', 'not_comparable', 'fresh', 'stale', 'no_price'})

    def test_numbers_by_hand(self):
        self.assertEqual([m.twelve(F(1, 3)), m.twelve(Decimal('0.0000000000005')), m.twelve(F(2))], ['0.333333333333', '0.000000000000', '2.000000000000'])
        splits = [{'effectiveDate': day, 'splitRatio': ratio} for day, ratio in (('2027-01-02', '2'), ('2027-01-05', '0.5'), ('2027-01-05', '3'))]
        self.assertEqual([m.grown(splits, *days) for days in (('2027-01-01', '2027-01-04'), ('2027-01-02', '2027-01-05'), ('2027-01-05', '2027-02-01'))], [2, F(3, 2), 1])
        # Two of five are wanted at 0.3. A and B are best, and both B and C have place 2.
        places, groups, chosen, summary = m.screened({'A': 0, 'B': 1, 'C': 1, 'D': 3, 'E': 4, 'F': None}, {'F': 'why'}, '0.3')
        self.assertEqual((places['C'], places['F'], groups, [name for name in chosen if chosen[name]], summary['wanted'], summary['selected'], summary['exclusionReasons']), (2, None, [['B', 'C']], ['A', 'B', 'C'], 2, 3, {'why': 1}))

    def test_a_difference_in_the_last_place_is_rounding(self):
        self.assertEqual([m.equal('0.333333333333', other) for other in ('0.333333333334', '0.333333333335', None)], [True, False, False])
        self.assertEqual([m.equal('2026-12-31', '2026-12-30'), m.equal(1, True)], [False] * 2)

    def test_the_rules_of_the_earlier_version_fail(self):
        def earlier(data):
            out, right = screen_110(data), value_low_vol_screen(data)
            for row, new in zip(out['securities'], right['securities']):
                row.update({key: new[key] for key in ('bookToPriceDecimal', 'realisedVolatility', 'impliedVolatility', 'screenVolatility', 'adjustedPriceMinor')})
            for key, screen in out['screens'].items():
                screen.update(wanted=right['screens'][key]['wanted'], tieGroups=right['screens'][key]['tieGroups'])
            return out
        self.fails(to_other_question(lambda data: None, earlier), 'status-mismatch-count', 'accounts-mismatch-count', 'place-mismatch-count', 'selection-mismatch-count', 'unequal-treatment-count', 'name-dependence-count')

    def test_a_late_correction_replaces_the_last_period(self):
        def edit(data):
            for company in data['securities']:
                for filing in company['filings']:
                    if filing['bookEquityMinor'] == '90000':
                        filing['periodEnd'] = '2027-01-01'
        self.fails(to_other_question(edit), 'accounts-mismatch-count', 'value-mismatch-count')

    def test_no_splits(self):
        self.fails(to_other_question(lambda data: [company.update(corporateActions=[]) for company in data['securities']]), 'accounts-mismatch-count', 'price-mismatch-count', 'value-mismatch-count', 'movement-mismatch-count')

    def test_old_prices_that_are_not_marked(self):
        self.fails(to_other_question(lambda data: data.update(maxPriceAgeDays=3660)), 'price-mismatch-count')

    def test_a_movement_that_is_a_little_larger(self):
        def edit(row):
            own = row['realisedVolatility']
            if own['decimal']:
                own['decimal'] = f"{Decimal(own['decimal']) + Decimal('1e-11'):.12f}"
        self.fails(each(edit), 'movement-mismatch-count')

    def test_a_value_that_is_rounded(self):
        def edit(row):
            if row['bookToPrice']:
                row['bookToPrice'] = m.exact(F(row['bookToPriceDecimal']))
        self.fails(each(edit), 'value-mismatch-count')

    def test_equal_companies_with_different_places(self):
        def edit(_, out):
            rows = [row for row in out['securities'] if row['valueRank']]
            for place, row in enumerate(sorted(rows, key=lambda row: (row['valueRank'], row['id'])), 1):
                row['valueRank'] = place
        self.fails(screened(edit), 'place-mismatch-count', 'unequal-treatment-count')

    def test_only_the_wanted_number(self):
        def edit(_, out):
            for row in out['securities']:
                own = [other for other in out['securities'] if other['lowVolSelected']]
                if len(own) > out['screens']['lowVolatility']['wanted'] and row is own[-1]:
                    row['lowVolSelected'] = False
        self.fails(screened(edit), 'selection-mismatch-count', 'unequal-treatment-count')

    def test_a_smaller_part_is_kept(self):
        self.fails(to_other_question(lambda data: data.update(selectionFraction='0.1')), 'selection-mismatch-count')

    def test_realised_movement_stands_in_for_a_quote(self):
        self.fails(to_other_question(lambda data: data.update(volatilitySource='realised')), 'movement-mismatch-count')

    def test_a_later_figure_that_is_used(self):
        def edit(data, out):
            if any(filing['bookEquityMinor'] == '999999' for company in data['securities'] for filing in company['filings']):
                out['securities'][0]['valueSelected'] = None
        self.fails(screened(edit), 'look-ahead-count')

    def test_a_result_that_depends_on_the_first_company(self):
        self.fails(screened(lambda data, out: out.update(comparable=ord(min(data['securities'][0]['id'], 'E')))), 'list-order-dependence-count')

    def test_a_result_that_depends_on_a_name(self):
        self.fails(screened(lambda data, out: out.update(comparable=max(ord(row['id']) for row in out['securities']))), 'name-dependence-count')

    def test_a_result_that_depends_on_the_unit(self):
        self.fails(screened(lambda data, out: out.update(comparable=[close['priceMinor'] for company in data['securities'] for close in company['closes']][:1])), 'unit-dependence-count')

    def test_another_status(self):
        self.fails(lambda _, out: {'errorCode': 'OTHER'} if out.get('comparable') == 3 else out, 'status-mismatch-count')

    def test_a_refusal_with_another_reason(self):
        self.fails(refused_as_other('AMBIGUOUS_FILING'), 'controlled-refusal-mismatch-count')


if __name__ == '__main__':
    unittest.main()
