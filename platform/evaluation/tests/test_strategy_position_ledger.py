"""GF-M51 and GF-M52 equity rebuilt from units and cash, and the trades their cost rule leaves out (#163, #164)."""
from copy import deepcopy
from datetime import date, timedelta
from fractions import Fraction as F
import random
import unittest

from gefi_quant.cross_sectional_reversion import cross_sectional_reversion
from gefi_quant.trend_following import trend_following
from strategy_position_ledger import compare, ledger, reversion_steps, trend_steps

EXACT = F(1, 10 ** 12)


def bar(offset, contract, close, roll=None):
    return {'date': (date(2027, 1, 4) + timedelta(days=offset)).isoformat(), 'contractId': contract, 'close': close, 'rollFromClose': roll}


def trend(bars, cost=10, rule='time_series_momentum', slow=1, lag=1):
    return {'priceAdjustmentPolicy': 'explicit_roll_closes', 'bars': bars, 'parameters': {'rule': rule, 'fastBars': 1, 'slowBars': slow},
            'executionLagBars': lag, 'exposurePolicy': 'long_short_unit', 'breakoutHoldPolicy': 'hold_until_opposite',
            'costBpsPerUnitTurnover': cost, 'regimes': [], 'sensitivityGrid': [], 'walkForward': None, 'requestedAssurance': 'none'}


def rebuild_trend(config):
    output = trend_following(config)
    exposures = [row['exposureOverNextInterval'] for row in output['bars']]
    return output, compare(trend_steps(config['bars'], exposures), F(config['costBpsPerUnitTurnover'], 10_000), size_after_cost=False)


def panel(seed, days, exits=()):
    rng, rows = random.Random(seed), []
    for t in range(days):
        assets = []
        for k in range(12):
            name, end = f'N{k}', dict(exits).get(f'N{k}', days)
            if t <= end:
                assets.append({'id': name, 'group': f'G{k % 2}', 'status': 'delisted' if t == end else 'active', 'factorLoadings': {},
                               'returnSincePrior': None if t == 0 else f'{rng.randint(-400, 400) / 10_000:.4f}', 'borrowable': k != 5})
        rows.append({'date': (date(2027, 1, 1) + timedelta(days=t)).isoformat(), 'assets': assets})
    return rows


def reversion(rows, cost=10, borrow=1, hold=3):
    return {'returnPolicy': 'total_return_adjusted_simple_single_currency', 'lookbackDates': 2, 'holdingDates': hold, 'signalToTradeLagDates': 1,
            'minimumGroupSize': 2, 'costBpsPerUnitTurnover': cost, 'borrowFeeBpsPerDate': borrow,
            'neutralisation': 'group_demeaned_dollar_neutral_per_group', 'halfLife': None, 'walkForward': None, 'panel': rows, 'requestedAssurance': 'none'}


def rebuild_reversion(config):
    output = cross_sectional_reversion(config)
    return output, compare(reversion_steps(config['panel'], output['rebalances']), F(config['costBpsPerUnitTurnover'], 10_000),
                           borrow_rate=F(config['borrowFeeBpsPerDate'], 10_000), size_after_cost=True)


class TrendLedgerTests(unittest.TestCase):
    def check(self, config):
        output, rebuilt = rebuild_trend(config)
        self.assertLess(abs(rebuilt['netReturn'] - F(output['strategy']['netReturn'])), EXACT)
        self.assertLess(abs(rebuilt['chargedTurnover'] - F(output['strategy']['turnover'])), EXACT)
        for row, reported in zip(rebuilt['rows'], output['bars'][1:]):
            self.assertLess(abs(row['closeEquity'] - F(reported['researchEquity'])), EXACT)
        return rebuilt

    def test_a_losing_short_is_cut_back_at_no_charge(self):
        # Short from 80. At 88 a tenth is lost: equity 9/10 against a short of 11/10, so 2/10 is bought back.
        rebuilt = self.check(trend([bar(i, 'X', c) for i, c in enumerate(('100', '80', '88', '80', '80'))], cost=0, lag=2))
        third = rebuilt['rows'][2]
        self.assertEqual(rebuilt['rows'][1]['tradedTurnover'], 0)
        self.assertEqual((third['openEquity'], third['targetTurnover'], third['tradedTurnover']), (1, 1, 1))
        steps = trend_steps([bar(i, 'X', c) for i, c in enumerate(('80', '88', '88'))], ['-1', '-1', '-1'])
        first, second = ledger(steps, F(0), size_after_cost=False, charge='target_changes')
        self.assertEqual((first['closeEquity'], second['targetTurnover'], second['tradedTurnover']), (F(9, 10), 0, F(2, 9)))

    def test_holding_through_a_roll_trades_both_contracts_at_no_charge(self):
        bars = [bar(0, 'A', '100'), bar(1, 'A', '110'), bar(2, 'B', '50', '121'), bar(3, 'B', '55')]
        rebuilt = self.check(trend(bars))
        roll = rebuilt['rows'][2]
        self.assertEqual(roll['targetTurnover'], 0)
        # The long is 1.1; equity is 1.1 less the 0.001 entry cost. One is sold and the other bought.
        self.assertEqual(roll['tradedTurnover'], (F(11, 10) + F('1.099')) / F('1.099'))

    def test_long_without_costs_never_needs_a_trade(self):
        rebuilt = self.check(trend([bar(i, 'X', c) for i, c in enumerate(('100', '110', '121', '130', '140'))], cost=0))
        self.assertEqual(rebuilt['chargedTurnover'], rebuilt['tradedTurnover'])

    def test_random_series_with_rolls_reversals_and_every_rule(self):
        rng = random.Random(163)
        for index in range(60):
            bars, contract, price = [bar(0, 'C0', '100.00')], 0, F(100)
            for t in range(1, 50):
                price *= 1 + F(rng.randint(-300, 300), 10_000)
                roll = None
                if rng.random() < 0.1:
                    contract, roll, price = contract + 1, f'{float(price):.2f}', price * F(rng.randint(90, 110), 100)
                bars.append(bar(t, f'C{contract}', f'{float(price):.2f}', roll))
            rule = ('time_series_momentum', 'channel_breakout')[index % 2]
            rebuilt = self.check(trend(bars, cost=rng.randint(1, 50), rule=rule, slow=rng.randint(1, 8), lag=rng.randint(1, 3)))
            self.assertGreater(rebuilt['tradedTurnover'], rebuilt['chargedTurnover'])
            self.assertLess(rebuilt['netReturnEveryTradeCharged'], rebuilt['netReturn'])


class ReversionLedgerTests(unittest.TestCase):
    def check(self, config):
        output, rebuilt = rebuild_reversion(config)
        # Reported weights are rounded to 12 places, so the rebuilt equity can differ in the last few.
        self.assertLess(abs(rebuilt['netReturn'] - F(output['strategy']['netReturn'])), 1000 * EXACT)
        self.assertLess(abs(rebuilt['chargedTurnover'] - F(output['strategy']['turnover'])), 1000 * EXACT)
        return output, rebuilt

    def test_unequal_moves_pull_a_neutral_book_off_target(self):
        # Half long A, half short B. A gains 10% and B loses 10%: equity 1.1, holdings 0.55 and -0.45 against 0.55 and -0.55.
        steps = [{'prices': {'A': F(1), 'B': F(1)}, 'closing': {'A': F(11, 10), 'B': F(9, 10)}, 'target': {'A': F(1, 2), 'B': F(-1, 2)}},
                 {'prices': {'A': F(11, 10), 'B': F(9, 10)}, 'closing': {'A': F(1), 'B': F(1)}, 'target': {'A': F(1, 2), 'B': F(-1, 2)}}]
        _, second = ledger(steps, F(0), size_after_cost=True, charge='target_changes')
        self.assertEqual((second['openEquity'], second['targetTurnover'], second['tradedTurnover']), (F(11, 10), 0, F(1, 11)))

    def test_random_panels_costs_borrow_and_delistings(self):
        ended = 0
        for seed in range(30):
            hold = 2 + seed % 6
            # Formation is every `hold` dates from the second. A name delisted the day after one is refused by the producer.
            safe = [day for day in range(18, 40) if (day - 3) % hold]
            rows = panel(seed, 40, exits=(('N1', safe[0]), ('N4', safe[5])))
            output, rebuilt = self.check(reversion(rows, cost=5 + seed, borrow=seed % 4, hold=hold))
            self.assertGreater(rebuilt['tradedTurnover'], rebuilt['chargedTurnover'])
            self.assertLess(rebuilt['netReturnEveryTradeCharged'], rebuilt['netReturn'])
            ended += sum(bool(step['ends']) for step in reversion_steps(rows, output['rebalances']))
        self.assertGreater(ended, 0)

    def test_later_returns_do_not_change_earlier_rows(self):
        rows = panel(5, 30)
        base = self.check(reversion(rows))[1]['rows']
        altered = deepcopy(rows)
        for snapshot in altered[21:]:
            for asset in snapshot['assets']:
                asset['returnSincePrior'] = '0.2000' if asset['id'] in ('N0', 'N3') else '-0.1000'
        self.assertEqual(self.check(reversion(altered))[1]['rows'][:20], base[:20])


class LedgerRuleTests(unittest.TestCase):
    def test_charging_rule_is_named_and_lost_equity_stops_the_run(self):
        steps = trend_steps([bar(0, 'X', '100'), bar(1, 'X', '200')], ['-1', '-1'])
        with self.assertRaisesRegex(ValueError, 'equity_exhausted'):
            ledger(steps, F(0), size_after_cost=False, charge='all_trades')
        with self.assertRaisesRegex(ValueError, 'charge'):
            ledger(steps, F(0), size_after_cost=False, charge='some')


if __name__ == '__main__':
    unittest.main()
