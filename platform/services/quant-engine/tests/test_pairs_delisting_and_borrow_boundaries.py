"""GF-M58 (#170) delisting, borrow-refusal and recall boundaries.

Characterisation tests on synthetic inputs only. The producer has no delisting
model: a missing, zero or negative close anywhere in either series refuses the
whole run with a named code rather than producing a partial run. Borrow
availability is checked only on short legs, at entry and on each held bar.
References are exact Fractions worked by hand; no empirical performance.
"""
from fractions import Fraction as F
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.pairs_trading import pairs_trading
from gefi_quant.pairs_financing import pairs_financing, _finance_schedule
from test_pairs_trading import config as trading_config
from test_pairs_financing import config as financing_config, hand_inputs


def refusal(fn, c):
    with_err = None
    try:
        fn(c)
    except NumericalError as e:
        with_err = (e.code, e.field)
    return with_err


class DelistingIsRefusedNotModelled(unittest.TestCase):
    """A delisting-shaped hole in the closes refuses; it never becomes a partial run."""

    BAD = {'0': 'NONPOSITIVE_PRICE', '-1': 'NONPOSITIVE_PRICE', '0.000000': 'NONPOSITIVE_PRICE',
           None: 'INVALID_DECIMAL', '': 'INVALID_DECIMAL', 'NaN': 'INVALID_DECIMAL'}

    def test_signal_refuses_bad_close_in_formation_evaluation_and_last_bar(self):
        n = len(trading_config()['y'])
        for leg in ('y', 'x'):
            for bar in (0, 30, 60, 90, n - 1):  # formation, boundary, evaluation, last bar
                for value, code in self.BAD.items():
                    c = trading_config(); c[leg][bar] = value
                    self.assertEqual(refusal(pairs_trading, c), (code, leg), (leg, bar, value))

    def test_financing_refuses_bad_close_with_signal_prefixed_field(self):
        n = len(trading_config()['y'])
        for leg in ('y', 'x'):
            for bar in (0, 60, n - 1):
                for value, code in self.BAD.items():
                    c = financing_config(); c['signal'][leg][bar] = value
                    self.assertEqual(refusal(pairs_financing, c), (code, 'signal.' + leg), (leg, bar, value))

    def test_truncated_series_is_a_dimension_refusal_not_an_early_exit(self):
        c = trading_config(); c['y'] = c['y'][:-1]
        self.assertEqual(refusal(pairs_trading, c), ('SERIES_DIMENSION', 'x'))
        c = financing_config(); c['signal']['x'] = c['signal']['x'][:-1]
        self.assertEqual(refusal(pairs_financing, c), ('SERIES_DIMENSION', 'signal.x'))

    def test_smallest_positive_close_is_accepted(self):
        c = trading_config(); c['y'][0] = '0.000001'
        self.assertIsNone(refusal(pairs_trading, c))


def run(**overrides):
    kw = hand_inputs(); kw.update(overrides)
    return _finance_schedule(**kw)


def terms_with(leg, bar, available=False):
    t = hand_inputs()['terms']
    t[leg]['borrowAvailable'] = list(t[leg]['borrowAvailable']); t[leg]['borrowAvailable'][bar] = available
    return t


class BorrowRefusalAndRecall(unittest.TestCase):
    """Hand schedule: long spread, q_y=+1, q_x=-2, entry bar 1, scheduled exit bar 4."""

    def assertRowsZero(self, rows):
        for r in rows:
            for k in ('grossPnl', 'transactionCost', 'slippageCost', 'borrowCost', 'fundingCost', 'turnover', 'netPnl'):
                self.assertEqual(r[k], 0., (r['bar'], k))

    def test_short_leg_unavailable_at_entry_refuses_and_books_nothing(self):
        trades, rows = run(terms=terms_with('x', 1))
        self.assertEqual(trades[0]['status'], 'refused_borrow')
        self.assertEqual(trades[0]['unavailableBorrowLegs'], ['x'])
        self.assertRowsZero(rows)

    def test_long_leg_unavailability_never_refuses_or_recalls(self):
        base, _ = run()
        t = hand_inputs()['terms']; t['y']['borrowAvailable'] = [False] * 5
        trades, _ = run(terms=t)
        self.assertEqual(trades, base)

    def test_exposure_limit_boundary_is_strictly_greater_than(self):
        # Entry gross = 10 + 2*4 = 18.
        self.assertEqual(run(max_gross=18.)[0][0]['status'], 'simulated_closed')
        trades, rows = run(max_gross=17.99)
        self.assertEqual(trades[0]['status'], 'refused_exposure')
        self.assertRowsZero(rows)

    def test_recall_mid_trade_exits_at_recall_close_with_exact_costs(self):
        trades, rows = run(terms=terms_with('x', 2))
        t = trades[0]
        self.assertEqual((t['exitBar'], t['exitReason'], t['recalledLegs'], t['barsHeld']), (2, 'borrow_recalled', ['x'], 1))
        # Bar 1->2: gross (12-10) - 2(5-4) = 0; borrow 2*4*0.01; funding 10*0.02.
        # Entry gross 18, exit gross 12+10=22; fee 1%, slippage 0.2% of each.
        expected = {'grossPnl': F(0), 'borrowCost': F(8, 100), 'fundingCost': F(2, 10),
                    'entryCost': F(18, 100), 'exitCost': F(22, 100), 'entrySlippage': F(36, 1000),
                    'exitSlippage': F(44, 1000), 'exitGrossNotional': F(22)}
        expected['netPnl'] = -sum(v for k, v in expected.items() if k not in ('grossPnl', 'exitGrossNotional'))
        self.assertEqual(expected['netPnl'], F(-76, 100))
        for k, v in expected.items():
            self.assertAlmostEqual(t[k], float(v), delta=1e-13, msg=k)
        # Nothing accrues after the recall bar.
        for r in rows[3:]:
            self.assertEqual((r['grossPnl'], r['borrowCost'], r['fundingCost'], r['turnover']), (0., 0., 0., 0.))
        self.assertAlmostEqual(sum(r['netPnl'] for r in rows), float(expected['netPnl']), delta=1e-13)

    def test_recall_on_scheduled_exit_bar_is_not_a_second_liquidation(self):
        base, base_rows = run()
        trades, rows = run(terms=terms_with('x', 4))
        self.assertEqual(trades, base)
        self.assertEqual(rows, base_rows)
        self.assertEqual(trades[0]['exitReason'], 'forced_end_of_evaluation')

    def test_first_recall_wins_when_several_bars_are_unavailable(self):
        t = hand_inputs()['terms']; t['x']['borrowAvailable'] = [True, True, True, False, False]
        trades, _ = run(terms=t)
        self.assertEqual((trades[0]['exitBar'], trades[0]['exitReason']), (3, 'borrow_recalled'))


if __name__ == '__main__':
    unittest.main()
