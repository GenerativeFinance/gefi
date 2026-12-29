"""GF-M58: the registered outcome, small trades by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
from decimal import Decimal
from fractions import Fraction as F
import json
from pathlib import Path
import unittest

from gefi_quant.pairs_financing_110 import pairs_financing, text
from gefi_quant.reference_common import NumericalError
from gfm_measures import gf_m58 as m
from wrong_engine import WrongEngineCase, changed, kept_answer

ROOT = Path(__file__).parents[2]
STUDY = json.loads((ROOT / 'services/quant-engine/tests/reference_studies/pairs-financing-110-2026-12-27-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}
GRID = json.loads((ROOT / 'evaluation/gfm_protocols/plans/GF-M58.json').read_text())['population']['perturbationGrid']


def answer_to(change):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if 'trades' not in out:
            return out
        other = deepcopy(data)
        change(other)
        try:
            return kept_answer(pairs_financing, other)
        except NumericalError:
            return out
    return corrupt


def each(name, edit, only=lambda row: True):
    """a fault in every row of a list of the result"""
    return changed(lambda data, out: [edit(row) for row in out.get(name, []) if only(row)])


def closed(row):
    return row['status'] == 'simulated_closed'


def add(row, key, amount):
    row[key] = text(F(row[key]) + F(amount))


class GfM58Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M58'

    def test_registered_outcome(self):
        self.passes(469, reference_check_agreement=82, computed_executions=134, closed_trade_count=237, refused_trade_count=100, recalled_trade_count=22, bars_without_fit_count=710,
                    out_of_sample_return=None, false_discovery_rate=None)

    def test_a_trade_by_hand(self):
        data = CASES['sell_the_spread_when_it_is_too_wide']
        y, x = ([F(v) for v in data['signal'][k]] for k in m.LEGS)
        self.assertEqual(m.line(y[:6], x[:6]), (2, 20))
        self.assertEqual(m.look(data['signal'], y, x, 6), (None, 2, 3, 9))
        decisions, planned = m.strategy(data['signal'], y, x)
        self.assertEqual((decisions, planned), ([(6, 'enter_short_spread', 2, (3, 9))], [(6, 8, 9, 'forced_end_of_evaluation', -1, 2)]))
        own = m.account(data, {'y': y, 'x': x}, planned[0])
        self.assertEqual((own['totals']['grossPnl'], own['totals']['borrowCost'], own['totals']['fundingCost'], own['net']), (4, F('0.042'), F('0.04'), F('2.554')))
        self.assertEqual(m.unit_root(y[:6], x[:6])[2], (F(-5, 3), 20))

    def test_the_made_up_prices(self):
        markets = {market['id']: market for market in GRID['markets']}
        _, x = m.series(GRID, markets['x-stands-still'])
        self.assertEqual((len(set(x[25:48])), x[24] != x[25], x[47] != x[48]), (1, True, True))
        y, x = m.series(GRID, markets['on-a-line'])
        self.assertEqual({b - 2 * a for a, b in zip(x[22:46], y[22:46])}, {2000})
        self.assertEqual(m.cents([8007, 5]), ['80.07', '0.05'])

    def test_a_rounding_error_that_counts_as_movement(self):
        # The fault of version 1.0.0: equal prices look as if they differ in their last digit.
        def jitter(data):
            x = data['signal']['x']
            data['signal']['x'] = [str(Decimal(v) + (Decimal('0.000000000001') if k % 2 and v == x[k - 1] else 0)) for k, v in enumerate(x)]
        self.fails(answer_to(jitter), 'still-price-trade-count', 'fit-mismatch-count', 'decision-mismatch-count')

    def test_a_grid_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if data['signal']['lookbackBars'] == 14 else out, 'status-mismatch-count')

    def test_another_currency(self):
        self.fails(changed(lambda _, out: out.update(currency='CHF')), 'status-mismatch-count')

    def test_a_hedge_of_six_decimals(self):
        self.fails(each('decisions', lambda row: row.update(hedgeRatio=text(round(F(row['hedgeRatio']), 6))), lambda row: row['hedgeRatio']), 'fit-mismatch-count')

    def test_a_fit_that_sees_the_last_price(self):
        def edit(data, out):
            for row in out.get('decisions', []):
                if row['zScore'] is not None:
                    row['zScore'] += 1e-6 * float(data['signal']['y'][-1])
        self.fails(changed(edit), 'fit-mismatch-count', 'later-price-mismatch-count')

    def test_a_limit_that_does_not_count_itself(self):
        def above(data):
            limits = data['signal']['thresholds']
            limits['entryZ'] = str(Decimal(limits['entryZ']) + Decimal('0.000000000001'))
        self.fails(answer_to(above), 'decision-mismatch-count', 'trade-mismatch-count')

    def test_a_stop_that_is_not_applied(self):
        self.fails(answer_to(lambda data: data['signal']['thresholds'].update(stopZ='100')), 'decision-mismatch-count', 'trade-mismatch-count')

    def test_a_fill_that_comes_too_early(self):
        self.fails(answer_to(lambda data: data['signal'].update(fillDelayBars=1)), 'decision-mismatch-count', 'trade-mismatch-count')

    def test_loan_terms_that_are_not_applied(self):
        def always(data):
            for terms in data['terms'].values():
                terms['borrowAvailable'] = [True] * len(terms['borrowAvailable'])
        self.fails(answer_to(always), 'trade-mismatch-count', 'amount-mismatch-count')

    def test_a_size_limit_that_is_not_applied(self):
        self.fails(answer_to(lambda data: data.update(maxEntryGrossNotional='1000000')), 'trade-mismatch-count')

    def test_a_recall_that_gives_no_reason(self):
        self.fails(each('trades', lambda row: row.update(exitReason=row['scheduledExitReason']), closed), 'trade-mismatch-count')

    def test_a_loan_that_costs_nothing(self):
        def edit(row):
            add(row, 'netPnl', row['borrowCost'])
            row['borrowCost'] = '0'
        self.fails(each('trades', edit, closed), 'amount-mismatch-count', 'bar-mismatch-count')

    def test_amounts_that_are_rounded_to_cents(self):
        self.fails(each('trades', lambda row: row.update(entryCost=text(round(F(row['entryCost']), 2))), closed), 'amount-mismatch-count')

    def test_a_return_on_one_side_only(self):
        self.fails(each('trades', lambda row: row.update(netReturnOnEntryGross=row['netReturnOnEntryGross'] * 2), closed), 'amount-mismatch-count')

    def test_costs_that_are_booked_a_bar_late(self):
        def edit(_, out):
            rows = out.get('rows', [])
            for key in ('borrowCost', 'fundingCost'):
                for row, value in zip(rows, ['0', *(row[key] for row in rows)]):
                    row[key] = value
        self.fails(changed(edit), 'bar-mismatch-count')

    def test_a_drawdown_that_looks_only_at_closed_trades(self):
        def edit(_, out):
            total, peak, worst = F(0), F(0), F(0)
            for row in filter(closed, out.get('trades', [])):
                total += F(row['netPnl'])
                peak = max(peak, total)
                worst = max(worst, peak - total)
            if 'summary' in out:
                out['summary']['maxDrawdown'] = text(worst)
        self.fails(changed(edit), 'summary-mismatch-count')

    def test_a_unit_root_answer_without_its_limit(self):
        self.fails(changed(lambda _, out: 'formation' in out and out['formation'].update(rejectsUnitRoot=True)), 'summary-mismatch-count')

    def test_a_fixed_fee_in_one_currency(self):
        self.fails(each('trades', lambda row: add(row, 'entryCost', '0.25'), closed), 'currency-scale-mismatch-count', 'amount-mismatch-count')

    def test_a_sale_with_the_sign_of_a_purchase(self):
        self.fails(each('trades', lambda row: row.update(grossPnl=text(-F(row['grossPnl']))), lambda row: closed(row) and row['direction'] == 'short_spread'), 'mirror-mismatch-count', 'amount-mismatch-count')

    def test_every_refusal_is_checked(self):
        other = self.fails(lambda _, out: {'errorCode': 'OTHER', 'field': 'x'} if 'errorCode' in out else out, 'controlled-refusal-mismatch-count')
        self.assertEqual(other['controlled-refusal-mismatch-count'], len(GRID['refusals']))


if __name__ == '__main__':
    unittest.main()
