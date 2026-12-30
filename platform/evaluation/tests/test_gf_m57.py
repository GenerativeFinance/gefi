"""GF-M57: the registered outcome, a small basket by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
from decimal import Decimal as D
import json
from pathlib import Path
import unittest

from gefi_quant.reference_common import NumericalError
from gefi_quant.stat_arb_causal import stat_arb_causal
from gfm_measures import gf_m57 as m
from wrong_engine import WrongEngineCase, changed, kept_answer

ROOT = Path(__file__).parents[2]
STUDY = json.loads((ROOT / 'services/quant-engine/tests/reference_studies/stat-arb-hand-2026-12-27-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}
GRID = json.loads((ROOT / 'evaluation/gfm_protocols/plans/GF-M57.json').read_text())['population']['perturbationGrid']


def answer_to(change):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if 'folds' not in out:
            return out
        other = deepcopy(data)
        change(other)
        try:
            return kept_answer(stat_arb_causal, other)
        except NumericalError:
            return out
    return corrupt


def each_row(edit, only=lambda row: True):
    return changed(lambda data, out: [edit(row) for fold in out.get('folds', []) for row in fold['rows'] if only(row)])


def each_fold(edit):
    return changed(lambda data, out: [edit(data, fold) for fold in out.get('folds', [])])


def add(row, key, amount):
    row[key] += amount


class GfM57Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M57'

    def test_registered_outcome(self):
        self.passes(525, reference_check_agreement=73, computed_executions=105, filled_basket_count=672, refused_basket_count=811, settled_name_count=2, never_trading_limit_count=132,
                    out_of_sample_return=None, false_discovery_rate=None)

    def test_a_basket_by_hand(self):
        data = CASES['two_names_that_swing_back']
        world = m.world_of(data)
        fits = {name: one for name in m.names_of(world, 1, 21) if (one := m.fit(world, name, 1, 21))}
        self.assertEqual((sorted(fits), fits['a']['beta'], fits['a']['alpha'], fits['b']['lag1Autocorrelation']), (['a', 'b'], 0, D('0.025'), D('-0.95')))
        self.assertEqual({k: round(v, 20) for k, v in m.basket(world, fits, 21, 1, D('0.5')).items()}, {'a': D('-0.5'), 'b': D('0.5')})
        rows = m.replay(data, world, fits, 21, 27, D('0.5'))
        self.assertEqual([round(row['turnover'], 15) for row in rows], [0, 0, 1, D('2.025'), D('3.05')])
        self.assertEqual(round(sum(row['netPnl'] for row in rows), 15), D('0.668475'))

    def test_three_controls_by_hand(self):
        fits = {name: {'pValueMeanReversion': D(p)} for name, p in {'a': '0.01', 'b': '0.03', 'c': '0.04', 'd': '0.5'}.items()}
        # Alone each p needs 0.05 / 4. Ranked, the third needs 0.0375 and fails, and the second needs 0.025 and fails too.
        self.assertEqual(m.allowed(fits, D('0.05')), {'none': {'a', 'b', 'c', 'd'}, 'bonferroni': {'a'}, 'benjamini_hochberg': {'a'}})
        self.assertEqual(m.allowed(fits, D('0.06'))['benjamini_hochberg'], {'a', 'b', 'c'})

    def test_a_grid_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if data['signalBars'] == 4 else out, 'status-mismatch-count')

    def test_another_currency(self):
        self.fails(changed(lambda _, out: out.update(currency='CHF')), 'status-mismatch-count')

    def test_a_name_that_is_left_out_because_it_ends_later(self):
        def survivors(data):
            data['assets'] = [one for one in data['assets'] if None not in one['prices']]
        self.fails(answer_to(survivors), 'formation-mismatch-count', 'fit-mismatch-count')

    def test_a_fit_that_sees_the_test_bars(self):
        def edit(data, out):
            for fold in out.get('folds', []):
                for one in fold['fits'].values():
                    one['alpha'] += 1e-6 * float(data['market'][-1])
        self.fails(changed(edit), 'fit-mismatch-count', 'later-price-mismatch-count')

    def test_a_deviation_with_another_divisor(self):
        self.fails(each_fold(lambda _, fold: [one.update(residualStd=one['residualStd'] * ((one['observations'] - 2) / one['observations']) ** 0.5) for one in fold['fits'].values()]), 'fit-mismatch-count')

    def test_a_two_sided_p_value(self):
        self.fails(each_fold(lambda _, fold: [one.update(pValueMeanReversion=min(1.0, 2 * one['pValueMeanReversion'])) for one in fold['fits'].values()]), 'fit-mismatch-count')

    def test_the_highest_limit_of_equal_results(self):
        def edit(_, fold):
            best = max(row['validationNetPnl'] for row in fold['candidateScores'])
            fold['selectedThreshold'] = max(row['threshold'] for row in fold['candidateScores'] if row['validationNetPnl'] == best)
        self.fails(each_fold(edit), 'selection-mismatch-count')

    def test_a_limit_that_nobody_chose(self):
        self.fails(answer_to(lambda data: data.update(thresholdCandidates=data['thresholdCandidates'][:1])), 'selection-mismatch-count')

    def test_no_control_for_many_names(self):
        self.fails(answer_to(lambda data: data['multipleTesting'].update(control='none')), 'weight-mismatch-count')

    def test_a_fill_that_comes_too_early(self):
        self.fails(answer_to(lambda data: data.update(fillDelayBars=1)), 'weight-mismatch-count', 'amount-mismatch-count')

    def test_loans_that_are_not_checked(self):
        self.fails(answer_to(lambda data: [one.update(borrowAvailable=[True] * len(one['borrowAvailable'])) for one in data['assets']]), 'weight-mismatch-count', 'amount-mismatch-count')

    def test_exposure_limits_that_are_not_applied(self):
        for name in ('maxAbsWeight', 'maxAbsBetaExposure'):
            with self.subTest(limit=name):
                self.fails(answer_to(lambda data: data.update({name: '1' if name == 'maxAbsWeight' else '10'})), 'weight-mismatch-count')

    def test_a_basket_that_is_left_out_without_a_reason(self):
        self.fails(each_row(lambda row: row.update(reason='no_two_sided_signal'), lambda row: row['reason'] in m.LEFT_OUT), 'weight-mismatch-count')

    def test_a_turnover_that_forgets_the_price_move(self):
        def edit(_, fold):
            before = {}
            for row in fold['rows']:
                new = sum(abs(row['weights'].get(k, 0) - before.get(k, 0)) for k in {*row['weights'], *before})
                row.update(rebalanceTurnover=new, turnover=new + row['terminalTurnover'])
                before = row['weights']
        self.fails(each_fold(edit), 'amount-mismatch-count')

    def test_an_end_that_costs_no_turnover(self):
        self.fails(each_row(lambda row: row.update(terminalTurnover=0, turnover=row['rebalanceTurnover'])), 'amount-mismatch-count')

    def test_a_loan_that_costs_nothing(self):
        self.fails(each_row(lambda row: (add(row, 'netPnl', row['borrowCost']), row.update(borrowCost=0.0))), 'amount-mismatch-count')

    def test_a_name_that_settles_without_a_loss(self):
        self.fails(answer_to(lambda data: [one.update(delistingReturn='0') for one in data['assets'] if one['delistingReturn'] is not None]), 'amount-mismatch-count')

    def test_a_drawdown_of_whole_ranges(self):
        def edit(_, out):
            total = top = fall = 0.0
            for fold in out.get('folds', []):
                total += sum(row['netPnl'] for row in fold['rows'])
                top = max(top, total)
                fall = max(fall, top - total)
            if 'summary' in out:
                out['summary']['maxDrawdownFractionOfInitialCapital'] = fall
        self.fails(changed(edit), 'summary-mismatch-count')

    def test_a_yearly_figure_with_a_fixed_number_of_bars(self):
        self.fails(changed(lambda _, out: 'summary' in out and out['summary'].update(annualizedVolatilityIIDDiagnostic=(out['summary']['sampleStdPerBar'] or 0) * 365 ** 0.5)), 'summary-mismatch-count')

    def test_a_position_that_is_carried_into_the_next_range(self):
        def edit(data, out):
            if len(out.get('folds', [])) == 2:
                out['folds'][1]['rows'][0]['rebalanceTurnover'] += 0.5
        self.fails(changed(edit), 'single-fold-mismatch-count', 'amount-mismatch-count')

    def test_a_result_that_depends_on_the_order_of_the_assets(self):
        def edit(data, out):
            if 'summary' in out:
                out['summary']['turnover'] += 1e-6 * (data['assets'][0]['id'] < data['assets'][-1]['id'])
        self.fails(changed(edit), 'asset-order-mismatch-count')

    def test_weights_that_depend_on_the_unit_of_a_price(self):
        self.fails(changed(lambda data, out: 'summary' in out and add(out['summary'], 'grossPnl', 1e-8 * float(data['assets'][0]['prices'][0]))), 'price-unit-mismatch-count')

    def test_every_refusal_is_checked(self):
        other = self.fails(lambda _, out: {'errorCode': 'OTHER', 'field': 'x'} if 'errorCode' in out else out, 'controlled-refusal-mismatch-count')
        self.assertEqual(other['controlled-refusal-mismatch-count'], len(GRID['refusals']))


if __name__ == '__main__':
    unittest.main()
