"""GF-M67: the registered outcome, small cases by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
from fractions import Fraction as F
import json
import unittest
from unittest.mock import patch

from gefi_quant.cash import NumericalError
from gefi_quant.multifactor_ranking_110 import multifactor_ranking as ranking_110
from gefi_quant.multifactor_ranking_120 import multifactor_ranking
from gfm_measures import gf_m67 as m
from wrong_engine import WrongEngineCase, changed, refused_as_other

OWN, recomputed, whole_grid = {}, m.recomputed, m.grid_inputs


def kept(data):
    """The right answer is the same for every fault, so it is calculated once."""
    key = json.dumps(data, sort_keys=True)
    if key not in OWN:
        OWN[key] = recomputed(data)
    return deepcopy(OWN[key])


def to_other_question(change, engine=multifactor_ranking):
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


def scored(edit):
    """a fault in answers that give a result"""
    return changed(lambda data, out: edit(data, out) if out['computationStatus'] == 'computed_provisional' else None)


def moved(row, key, by):
    row[key] = f'{F(row[key]) + by:.12f}'


class GfM67Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M67'

    def setUp(self):
        keep = patch.object(m, 'recomputed', kept)
        keep.start()
        self.addCleanup(keep.stop)

    def fails(self, corrupt, *criteria):
        # Every seventh grid case is enough to catch a fault. The registered outcome below uses them all.
        with patch.object(m, 'grid_inputs', lambda *grid: whole_grid(*grid)[::7]):
            return super().fails(corrupt, *criteria)

    def test_registered_outcome(self):
        self.passes(4359, reference_check_agreement=68, computed_executions=1092, refused_executions=0, equal_rank_count=1308, withheld_comparison_count=218,
                    market_rank_correlation=None, turnover_between_dates=None, walk_forward_result=None)

    def test_numbers_by_hand(self):
        self.assertEqual([m.twelve(F(1, 3)), m.twelve(F(-1, 10 ** 13)), m.twelve(F(2))], ['0.333333333333', '0.000000000000', '2.000000000000'])
        self.assertEqual([m.cut([4, 0, 1], F(*share)) for share in ((0, 1), (1, 4), (1, 2), (3, 4), (1, 1))], [0, F(1, 2), 1, F(5, 2), 4])
        self.assertEqual((m.places([3, 1, 3]), m.correlation([1, 2, 3], [5, 6, 9]), m.correlation([1, 1, 1], [1, 2, 3])), ([F(5, 2), 1, F(5, 2)], 1.0, None))

    def test_a_difference_in_the_last_place_is_rounding(self):
        self.assertEqual([m.equal('0.333333333333', other) for other in ('0.333333333334', '0.333333333335', None)], [True, False, False])
        self.assertEqual([m.equal('2026-12-31', '2026-12-30'), m.equal(1, True), m.equal(0.5, 0.5 + 1e-11)], [False] * 3)

    def test_the_earlier_version_fails(self):
        self.fails(to_other_question(lambda data: None, lambda data: {**ranking_110(data), 'evaluation': {'quantiles': {}}}), 'score-mismatch-count', 'rank-mismatch-count', 'spread-mismatch-count', 'comparison-mismatch-count')

    def test_the_last_publication_replaces_the_last_period(self):
        def edit(data):
            for report in data['observations']:
                if report['sourceId'].startswith('old-'):
                    report['periodEnd'] = data['asOfDate'] if report['publishedDate'] == data['asOfDate'] else '2027-02-01'
        self.fails(to_other_question(edit), 'score-mismatch-count', 'rank-mismatch-count', 'spread-mismatch-count')

    def test_an_old_period_stands_in(self):
        self.fails(to_other_question(lambda data: data.update(observations=[r for r in data['observations'] if r['sourceId'] != 'aged-B'])), 'exclusion-mismatch-count', 'score-mismatch-count')

    def test_equal_companies_with_different_ranks(self):
        def edit(_, out):
            for place, row in enumerate(out['ranking'], 1):
                row['rank'] = place
        self.fails(scored(edit), 'rank-mismatch-count')

    def test_equal_groups_that_are_not_named(self):
        self.fails(scored(lambda _, out: out.update(tieGroups=[])), 'rank-mismatch-count')

    def test_a_score_that_is_a_little_larger(self):
        self.fails(scored(lambda _, out: moved(out['ranking'][0], 'score', F(1, 10 ** 11))), 'score-mismatch-count', 'sum-violation-count')

    def test_no_cut(self):
        self.fails(to_other_question(lambda data: data['policy'].update(winsorizeLowerQuantile='0', winsorizeUpperQuantile='1')), 'spread-mismatch-count', 'score-mismatch-count')

    def test_sectors_are_ignored(self):
        self.fails(to_other_question(lambda data: data['policy'].update(sectorNeutral=False)), 'spread-mismatch-count', 'average-mismatch-count')

    def test_a_missing_factor_is_accepted(self):
        self.fails(to_other_question(lambda data: data['policy'].update(missingPolicy='renormalize_available_weights', minimumFactorCoverage=1)), 'exclusion-mismatch-count')

    def test_a_company_that_is_left_out_without_a_word(self):
        self.fails(scored(lambda _, out: out.update(excluded=[])), 'exclusion-mismatch-count')

    def test_a_mean_over_the_wrong_number(self):
        def edit(_, out):
            for factor in out['meanFactorContribution']:
                moved(out['meanFactorContribution'], factor, F(1, 10 ** 6))
        self.fails(scored(edit), 'average-mismatch-count')

    def test_no_cost(self):
        self.fails(to_other_question(lambda data: data['evaluation'].update(roundTripCost='0') if data['evaluation'] else None), 'comparison-mismatch-count')

    def test_a_missing_return_that_is_not_named(self):
        self.fails(scored(lambda _, out: out['evaluation'].update(withoutOutcome=[]) if out['evaluation'] else None), 'comparison-mismatch-count')

    def test_a_later_report_that_is_used(self):
        def edit(data, out):
            if any(r['value'] == '999' for r in data['observations']):
                out['ranking'][0]['sources'] = {}
        self.fails(scored(edit), 'look-ahead-count')

    def test_a_result_that_depends_on_the_first_company(self):
        self.fails(scored(lambda data, out: moved(out['sectorMeanScore'], out['ranking'][0]['sector'], F(ord(data['universe'][0]['id'])))), 'list-order-dependence-count')

    def test_a_result_that_depends_on_the_unit(self):
        self.fails(scored(lambda data, out: moved(out['ranking'][0], 'score', F(data['observations'][0]['value']))), 'unit-dependence-count')

    def test_another_status(self):
        self.fails(lambda _, out: {'errorCode': 'OTHER'} if out.get('coverage', {}).get('ranked') == 7 else out, 'status-mismatch-count')

    def test_a_refusal_with_another_reason(self):
        self.fails(refused_as_other('AMBIGUOUS_OBSERVATION'), 'controlled-refusal-mismatch-count')


if __name__ == '__main__':
    unittest.main()
