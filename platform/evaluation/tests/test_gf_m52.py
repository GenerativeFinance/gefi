"""GF-M52: the registered outcome, small cases by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
from fractions import Fraction as F
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from gefi_quant.cash import NumericalError
from gefi_quant.cross_sectional_reversion_110 import cross_sectional_reversion as reversion_110
from gefi_quant.cross_sectional_reversion_120 import cross_sectional_reversion
from gfm_measures import gf_m52 as m
from wrong_engine import WrongEngineCase, changed, refused_as_other

STUDY = json.loads((Path(__file__).parents[2] / 'services/quant-engine/tests/reference_studies/cross-sectional-reversion-120-2026-12-29-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}
OWN, ANSWERED, recomputed, whole_grid = {}, {}, m.recomputed, m.grid_inputs


def once(kept, function, data):
    key = json.dumps(data, sort_keys=True)
    if key not in kept:
        kept[key] = function(data)
    return deepcopy(kept[key])


def answered_by(engine):
    def answer(data):
        try:
            return engine(data)
        except NumericalError as error:
            return {'errorCode': error.code, 'field': error.field}
    return answer


def to_other_question(change, engine=cross_sectional_reversion):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if out.get('errorCode') not in (None, 'HELD_RETURN_MISSING') or out.get('computationStatus') == 'blocked':
            return out
        other = deepcopy(data)
        change(other)
        return once(ANSWERED.setdefault(engine.__module__, {}), answered_by(engine), other)
    return corrupt


def scored(edit):
    """a fault in answers that give a result"""
    return changed(lambda data, out: edit(data, out) if out['computationStatus'] == 'computed' else None)


def always_borrowable(data):
    for snap in data['panel']:
        for asset in snap['assets']:
            asset['borrowable'] = True


def moved(row, key, by):
    row[key] = f'{F(row[key]) + by:.12f}'


class GfM52Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M52'

    def setUp(self):
        # The right answer is the same for every fault, so it is calculated once.
        keep = patch.object(m, 'recomputed', lambda data: once(OWN, recomputed, data))
        keep.start()
        self.addCleanup(keep.stop)

    def fails(self, corrupt, *criteria):
        # Every seventh grid case is enough to catch a fault. The registered outcome below uses them all.
        with patch.object(m, 'grid_inputs', lambda *grid: whole_grid(*grid)[::7]):
            return super().fails(corrupt, *criteria)

    def test_registered_outcome(self):
        self.passes(574, reference_check_agreement=53, computed_executions=152, refused_executions=36, withheld_short_count=683, selected_rule_count=3, market_net_return=None, rank_correlation_of_a_market=None)

    def test_places_and_correlation_by_hand(self):
        self.assertEqual(m.places({'a': 3, 'b': 1, 'c': 3}), {'a': F(5, 2), 'b': 1, 'c': F(5, 2)})
        self.assertEqual([m.correlation({'a': 1, 'b': 2, 'c': 3}, other) for other in ({'a': 5, 'b': 6, 'c': 9}, {'a': 9, 'b': 6, 'c': 5}, {'a': 1, 'b': 1, 'c': 1}, {'a': 1, 'b': 2})], [1.0, -1.0, None, None])
        self.assertAlmostEqual(m.correlation({'a': 1, 'b': 2, 'c': 3}, {'a': 1, 'b': 3, 'c': 2}), 0.5)

    def test_the_size_after_cost_by_hand(self):
        # From nothing to one long and one short half, at 1 percent: 1 / 1.01. From a long that is too large: only the sale costs.
        self.assertEqual(m.after_cost(F(1), {'a': F(1, 2), 'b': F(-1, 2)}, {}, F(1, 100)), F(100, 101))
        self.assertEqual(m.after_cost(F(1), {'a': F(1, 2)}, {'a': F(1)}, F(1, 100)), F(99, 100) / F(199, 200))

    def test_the_earlier_version_fails(self):
        def older(data, out):
            return out if out.get('errorCode') not in (None, 'HELD_RETURN_MISSING') else once(ANSWERED.setdefault('older', {}), answered_by(reversion_110), data)
        self.fails(older, 'status-mismatch-count', 'day-mismatch-count', 'summary-mismatch-count', 'selection-mismatch-count')

    def test_borrowing_is_ignored(self):
        self.fails(to_other_question(always_borrowable), 'formation-mismatch-count', 'day-mismatch-count')

    def test_a_missing_return_that_is_no_refusal(self):
        self.fails(lambda _, out: {'errorCode': 'OTHER'} if out.get('errorCode') == 'HELD_RETURN_MISSING' else out, 'status-mismatch-count', 'controlled-refusal-mismatch-count')

    def test_a_weight_that_is_a_little_larger(self):
        def edit(_, out):
            for row in out['rebalances'][:1]:
                for name in list(row['weights'])[:1]:
                    moved(row['weights'], name, F(1, 10 ** 11))
        self.fails(scored(edit), 'formation-mismatch-count')

    def test_equal_names_with_different_ranks(self):
        def edit(_, out):
            for row in out['rebalances']:
                row['ranks'] = {name: str(place) for place, name in enumerate(sorted(row['ranks'], key=lambda a: (F(row['ranks'][a]), a)), 1)}
        self.fails(scored(edit), 'formation-mismatch-count')

    def test_a_correlation_with_the_wrong_sign(self):
        self.fails(scored(lambda _, out: [row.update(rankIc=-row['rankIc']) for row in out['rebalances'] if row['rankIc']]), 'correlation-mismatch-count')

    def test_no_cost(self):
        self.fails(to_other_question(lambda data: data.update(costBpsPerUnitTurnover=0)), 'day-mismatch-count', 'summary-mismatch-count')

    def test_no_fee(self):
        self.fails(to_other_question(lambda data: data.update(borrowFeeBpsPerDate=0)), 'day-mismatch-count', 'summary-mismatch-count')

    def test_a_withheld_short_that_is_not_named(self):
        self.fails(scored(lambda _, out: [row.update(notBorrowable=[]) for row in out['dated']]), 'day-mismatch-count')

    def test_a_smaller_largest_fall(self):
        self.fails(scored(lambda _, out: out['strategy'].update(maxDrawdown='0.000000000000')), 'summary-mismatch-count')

    def test_a_half_life_coefficient_that_is_a_little_larger(self):
        self.fails(scored(lambda _, out: out['halfLife'].update(beta=out['halfLife']['beta'] + 1e-6) if 'beta' in out['halfLife'] else None), 'half-life-mismatch-count')

    def test_an_estimated_half_life_outside_the_grid(self):
        # In the registered grid no test value passes the threshold, so no half-life is reported there. Here each day undoes a part of the distance.
        away, days = F(0), []
        for t in range(80):
            step = -away / 2 + F((t * 7919) % 41 - 20, 1000)
            away += step
            days.append([None, None] if t == 0 else [f'{float(step):.6f}', f'{float(-step):.6f}'])
        data = {**deepcopy(CASES['always_borrowable']), 'halfLife': {'minimumObservations': 20, 'tStatisticThreshold': '-3'}, 'panel': [
            {'date': f'2026-{t // 28 + 1:02d}-{t % 28 + 1:02d}', 'assets': [{'id': a, 'group': 'G', 'status': 'active', 'returnSincePrior': r, 'borrowable': True, 'factorLoadings': {}} for a, r in zip('AB', day)]} for t, day in enumerate(days)]}
        out, own = cross_sectional_reversion(data), recomputed(data)
        self.assertEqual(out['halfLife']['status'], 'estimated_conditional_on_declared_threshold')
        self.assertEqual([m.differences(found, own[group])[0] for group, found in m.reported(out).items()], [0] * 6)
        out['halfLife']['halfLifeDates'] *= 1.0001
        self.assertEqual(m.differences(out['halfLife'], own['half-life'])[0], 1)

    def test_a_rule_that_is_selected_with_the_test(self):
        def edit(data):
            for fold in (data['walkForward'] or {'folds': []})['folds']:
                fold['trainEndIndex'] = fold['testEndIndex'] - 1
        self.fails(to_other_question(edit), 'selection-mismatch-count')

    def test_the_last_of_equal_rules(self):
        real = recomputed

        def last(data):
            own = real(data)
            for fold in own.get('selection', {}).get('folds', []):
                fold['selected'] = data['walkForward']['candidates'][-1]
            return own
        with patch.object(m, 'recomputed', last):
            self.fails(lambda _, out: out, 'selection-mismatch-count')

    def test_a_portfolio_that_uses_a_later_return(self):
        def edit(data, out):
            if data['panel'][-1]['assets'][0]['returnSincePrior'] == '0.017':
                moved(out['dated'][0], 'grossReturn', F(1, 100))
        self.fails(scored(edit), 'look-ahead-count')

    def test_a_result_that_depends_on_the_first_name(self):
        self.fails(scored(lambda data, out: moved(out['strategy'], 'turnover', F(ord(data['panel'][0]['assets'][0]['id'])))), 'name-order-dependence-count')

    def test_a_refusal_with_another_reason(self):
        self.fails(refused_as_other('RETURN_BELOW_TOTAL_LOSS'), 'controlled-refusal-mismatch-count')


if __name__ == '__main__':
    unittest.main()
