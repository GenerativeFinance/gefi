"""GF-M51: signals at their boundaries, walk-forward choices, limits and the accounting shared by both versions (#1236)."""
from fractions import Fraction as F
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.directional_common import break_even_cost, cost_grid, dec, regimes, roll_aware_bars, walk_forward_summary
from gefi_quant.position_accounting import run
from gefi_quant.trend_following import signal_at, trend_cost_sensitivity, trend_following as trend_100
from gefi_quant.trend_following_110 import trend_following as trend_110
from test_trend_following import config, series

VERSIONS = (trend_100, trend_110)
# Up 10% three times, down 5%, up 10%, then flat.
CLOSES = ('100', '110', '121', '133.1', '126.445', '139.0895', '139.0895')
ONE_BAR = dict(rule='time_series_momentum', fastBars=1, slowBars=1)
TWO_BARS = dict(rule='time_series_momentum', fastBars=1, slowBars=2)
DAYS = [b['date'] for b in series(CLOSES)]


def case(closes=CLOSES, **change):
    return config(series(closes), **{'parameters': ONE_BAR, 'costBpsPerUnitTurnover': 0, 'executionLagBars': 1, 'walkForward': None,
                                     'exposurePolicy': 'long_short_unit', 'sensitivityGrid': [], **change})


def fold(train, test, key='f'):
    return dict(id=key, trainStart=DAYS[train[0]], trainEnd=DAYS[train[1]], testStart=DAYS[test[0]], testEnd=DAYS[test[1]])


def forward(candidates, *folds, **change):
    return {**case(), 'walkForward': dict(selectionCriterion='train_net_return_then_grid_order', candidates=candidates, folds=list(folds), **change)}


class Refusals(unittest.TestCase):
    def refused(self, code, call, *args):
        with self.assertRaises(NumericalError) as caught:
            call(*args)
        if code:
            self.assertEqual(caught.exception.code, code)


class Signals(unittest.TestCase):
    def path(self, index, rule, fast, slow):
        return [signal_at(list(map(F, index)), t, rule, fast, slow) for t in range(len(index))]

    def test_moving_average(self):
        # Bar 1: 2 against a mean of 1.5. Bar 2: 2 against 2. Bar 3: 1 against 1.5.
        self.assertEqual(self.path((1, 2, 2, 1), 'moving_average_crossover', 1, 2), [None, 1, 0, -1])

    def test_channel_uses_prior_bars_and_ignores_a_touch(self):
        # Bar 2 touches the high of 2 and bar 4 the low of 2; bar 3 rises above and bar 5 falls below.
        self.assertEqual(self.path((2, 1, 2, 3, 2, 0), 'channel_breakout', 1, 2), [None, None, 0, 1, 0, -1])


class WalkForward(Refusals):
    def folds(self, model, *args):
        return model(forward(*args))['walkForward']

    def test_best_training_result_is_tested_even_when_it_loses(self):
        for model in VERSIONS:
            with self.subTest(model=model.__module__):
                # Training, bars 1 to 3: one-bar momentum earns 10% twice, two-bar momentum once.
                # Test, bars 4 and 5: both lose 5%; then the first is short into a 10% rise and the second long.
                result = self.folds(model, [TWO_BARS, ONE_BAR], fold((1, 3), (4, 5)), fold((1, 5), (6, 6), 'flat'))
                loss, flat = result['folds']
                self.assertEqual((loss['selected'], loss['trainNetReturn'], loss['testNetReturn'], loss['testIntervals'], loss['testOutcome']),
                                 (ONE_BAR, '0.210000000000', '-0.145000000000', 2, 'loss'))
                # Over bars 1 to 5 the two-bar rule is ahead: 1.1 * 0.95 * 1.1 against 1.21 * 0.95 * 0.9.
                self.assertEqual((flat['selected'], flat['trainNetReturn'], flat['testNetReturn'], flat['testOutcome']),
                                 (TWO_BARS, '0.149500000000', '0.000000000000', 'gain_or_flat'))
                self.assertEqual(result['foldsRetainedIncludingLosses'], 2)

    def test_the_first_candidate_wins_a_tie(self):
        same = {**ONE_BAR, 'fastBars': 2}  # momentum does not use the fast window
        for model in VERSIONS:
            for order in ([ONE_BAR, same], [same, ONE_BAR]):
                self.assertEqual(self.folds(model, order, fold((1, 3), (4, 5)))['folds'][0]['selected'], order[0])

    def test_refusals(self):
        good = fold((1, 3), (4, 5))
        for model in VERSIONS:
            with self.subTest(model=model.__module__):
                for bad in (fold((1, 4), (4, 5)), fold((3, 1), (4, 5)), fold((1, 3), (5, 4))):
                    self.refused('FOLD_OVERLAP_OR_ORDER', model, forward([ONE_BAR], bad))
                self.refused('EMPTY_TRAIN_WINDOW', model, forward([ONE_BAR], fold((0, 0), (4, 5))))
                self.refused('CANDIDATE_LIMIT', model, forward([ONE_BAR] * 21, good))
                self.refused('FOLD_LIMIT', model, forward([ONE_BAR], *[good] * 21))
                c = forward([ONE_BAR], good)
                c['walkForward']['selectionCriterion'] = 'best_test_return'
                self.refused('SELECTION_CRITERION', model, c)


class Reports(Refusals):
    def test_grid_regime_and_costs_by_hand(self):
        late = [dict(id='late', startDate=DAYS[5], endDate=DAYS[6])]
        for model in VERSIONS:
            with self.subTest(model=model.__module__):
                r = model({**case(sensitivityGrid=[ONE_BAR, TWO_BARS]), 'regimes': late})
                self.assertEqual([row['netReturn'] for row in r['sensitivity']['rows']], ['0.034550000000', '0.149500000000'])
                self.assertEqual((r['regimes'][0]['intervals'], r['regimes'][0]['netReturn'], r['regimes'][0]['buyAndHoldNetReturn']),
                                 (2, '-0.100000000000', '0.100000000000'))
        # One unit to open, then two units to turn short, at 1% each.
        paid = trend_100(case(('100', '110', '99', '99'), costBpsPerUnitTurnover=100))
        self.assertEqual(paid['costTotal'], '0.030000000000')
        # After the 10% fall equity is 0.89 and the long holding is worth 0.9. Turning it sells 0.9 and sells 0.89 short.
        paid = trend_110(case(('100', '110', '99', '99'), costBpsPerUnitTurnover=100))
        self.assertEqual(paid['costTotal'], dec(F(1, 100) + F(1, 100) * (F(89, 100) + F(9, 10)) / F(89, 100)))

    def test_limits(self):
        for model in VERSIONS:
            with self.subTest(model=model.__module__):
                self.refused('GRID_LIMIT', model, case(sensitivityGrid=[ONE_BAR] * 41))
                self.refused('BREAKOUT_HOLD_POLICY', model, case(breakoutHoldPolicy='sometimes'))
                self.refused('EXPOSURE_POLICY', model, case(exposurePolicy='double'))
                self.refused(None, model, case(parameters={**ONE_BAR, 'slowBars': 251}))


class SharedRules(Refusals):
    def test_decimal_text(self):
        # Half of the last place goes to the even digit, and a value that rounds to zero has no sign.
        self.assertEqual([dec(F(n, 10 ** 13)) for n in (5, 15, 25, -1)], ['0.000000000000', '0.000000000002', '0.000000000002', '0.000000000000'])

    def test_bars(self):
        bars = series(('100', '110', '121'))
        self.assertEqual(roll_aware_bars(case(('100', '110', '121')))[2], [1, F(11, 10), F(121, 100)])
        self.refused('BAR_LIMIT', roll_aware_bars, case(['100'] * 1001))
        self.refused('BAR_LIMIT', roll_aware_bars, case(('100', '110')))
        self.refused('NONPOSITIVE_PRICE', roll_aware_bars, case(('100', '110', '0')))
        bars[0]['rollFromClose'] = '99'
        self.refused('ROLL_ON_FIRST_BAR', roll_aware_bars, {**case(), 'bars': bars})

    def test_regimes(self):
        row = lambda key, a, b: dict(id=key, startDate=DAYS[a], endDate=DAYS[b])  # noqa: E731
        self.assertEqual(regimes([row('one', 2, 2)], DAYS), [('one', DAYS[2], DAYS[2])])
        self.refused('REGIME_TERMS', regimes, [row('one', 3, 2)], DAYS)
        self.refused('REGIME_TERMS', regimes, [row('one', 1, 2), row('one', 3, 4)], DAYS)
        self.refused('REGIME_LIMIT', regimes, [row(f'r{i}', 1, 2) for i in range(25)], DAYS)

    def test_a_short_that_loses_everything(self):
        # Short after the fall to 90, and the price then doubles.
        for model in VERSIONS:
            self.refused('RESEARCH_EQUITY_EXHAUSTED', model, case(('100', '90', '180', '180')))

    def test_break_even_and_cost_grid(self):
        self.assertEqual(break_even_cost([(1.0, 1.0, 1.0)])['status'], 'no_positive_return_before_costs')
        self.assertEqual(break_even_cost([(2.0, 0.5, 1.0)])['status'], 'above_declared_cap')
        self.assertEqual(break_even_cost([(1.02, 2.0, 1.0)])['breakEvenBps'], 100)
        self.refused('GRID_LIMIT', cost_grid, list(range(41)))
        # The declared cost plays no part in the break-even.
        rows = {**case(costBpsPerUnitTurnover=50), 'costGridBps': [0]}
        self.assertEqual(trend_cost_sensitivity(rows)['breakEvenCost'], trend_cost_sensitivity({**rows, 'costBpsPerUnitTurnover': 0})['breakEvenCost'])

    def test_fold_summary(self):
        folds = [dict(selected={'a': 1}, net=v) for v in ('0', '-0.5', None)]
        result = walk_forward_summary(folds, [('1', '2'), ('3', '4'), ('5', '6')], 'net')
        self.assertEqual((result['foldsWithTestReturn'], result['losingFolds'], result['losingFoldShare'], result['compoundedTestNetReturn']),
                         (2, 1, '0.500000000000', '-0.500000000000'))


class Accounting(Refusals):
    def step(self, target, **returns):
        return dict(target={a: F(w) for a, w in target.items()}, returns={a: F(r) for a, r in returns.items()}, end=[], date='d')

    def test_equity_that_reaches_zero(self):
        self.refused('RESEARCH_EQUITY_EXHAUSTED', lambda: run([self.step({'a': 1}, a=-1)], F(0), F(0), size_after_cost=True))
        # At a cost of 100% half is invested and half is paid. Selling it again would cost everything that is left.
        steps = [self.step({'a': 1}, a=0), self.step({})]
        self.assertEqual(run(steps[:1], F(1), F(0), size_after_cost=True)['netReturn'], F(-1, 2))
        self.refused('RESEARCH_EQUITY_EXHAUSTED', lambda: run(steps, F(1), F(0), size_after_cost=True))

    def test_a_trade_that_cannot_be_paid_is_refused_whatever_a_blocked_name_earns(self):
        # At a cost of 100% the book is 0.25 long and 0.25 short with equity of 0.5. The short doubles: equity is 0.25.
        # Buying the short back costs 0.5, which is not there, although the blocked long then earns 0.5.
        steps = [self.step({'a': F(1, 2), 'b': F(-1, 2)}, a=0, b=1), {**self.step({}, a=2), 'blocked': ['a']}]
        self.assertEqual(run(steps[:1], F(1), F(0), size_after_cost=True)['netReturn'], F(-3, 4))
        self.refused('RESEARCH_EQUITY_EXHAUSTED', lambda: run(steps, F(1), F(0), size_after_cost=True))

    def test_a_first_loss_is_a_drawdown(self):
        self.assertEqual(run([self.step({'a': 1}, a='-0.1')], F(0), F(0), size_after_cost=True)['maxDrawdown'], F(1, 10))

    def test_the_fee_is_a_share_of_what_is_invested(self):
        # 10/11 is invested after a cost of 10%, half of it short at a fee of 1%.
        row, = run([self.step({'a': F(1, 2), 'b': F(-1, 2)}, a=0, b=0)], F(1, 10), F(1, 100), size_after_cost=True)['rows']
        self.assertLess(abs(row['fee'] - F(1, 200)), F(1, 10 ** 20))


if __name__ == '__main__':
    unittest.main()
