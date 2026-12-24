"""GF-M51 and GF-M52 1.1.0 against a separate record of units and cash, in which every trade pays."""
import copy
from fractions import Fraction as F
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.cross_sectional_reversion import cross_sectional_reversion as reversion_100
from gefi_quant.cross_sectional_reversion_110 import cross_sectional_reversion
from gefi_quant.position_accounting import run
from gefi_quant.trend_following import trend_following as trend_100
from gefi_quant.trend_following_110 import trend_following
import test_cross_sectional_reversion as reversion_cases
import test_trend_following as trend_cases

CLOSE = F(1, 10 ** 11)


def rolled(n, seed, every):
    """Synthetic bars with a roll every `every` bars. The new contract trades 3% above the old one."""
    bars, contract, level = [], 0, F(1)
    for t, row in enumerate(trend_cases.series(trend_cases.walk(n, seed))):
        old = F(row['close']) * level
        if t and t % every == 0:
            contract, level = contract + 1, level * F(103, 100)
            row['rollFromClose'] = f'{float(old):.4f}'
        bars.append({**row, 'contractId': f'C{contract}', 'close': f"{float(F(row['close']) * level):.4f}"})
    return bars


def trend_books(bars, exposure, rate):
    """Units of the held contract and cash. A roll sells every old unit and buys new ones."""
    cash, units, traded = F(1), F(0), F(0)
    for t, bar in enumerate(bars[:-1]):
        price, sale = F(bar['close']), F(bar['rollFromClose'] or bar['close'])
        equity, wanted = cash + units * sale, F(exposure[t])
        if bar['rollFromClose']:
            notional = abs(units * sale) + abs(wanted * equity)
        else:
            notional = abs(wanted * equity - units * price)
        units = wanted * equity / price
        cash, traded = equity - units * price - rate * notional, traded + notional / equity
    last = bars[-1]
    return cash + units * F(last['rollFromClose'] or last['close']) - 1, traded


def reversion_books(panel, rebalances, rate, borrow):
    """Units priced from 100 and cash. Each date trades to target weights of what is left after paying."""
    scale = 10 ** 40
    targets = {r['tradeDate']: {a: F(w) for a, w in r['weights'].items()} for r in rebalances}
    price, units, target, cash, traded = {}, {}, {}, F(1), F(0)
    for now, after in zip(panel, panel[1:]):
        target = targets.get(now['date'], target)
        at = lambda a: price.setdefault(a, F(100))  # noqa: E731
        equity = cash + sum(n * at(a) for a, n in units.items())
        rows = {a['id']: a for a in now['assets']}
        kept = {a: n for a, n in units.items() if rows[a]['status'] != 'active'}
        wanted = {a: w for a, w in target.items() if a in rows and rows[a]['status'] == 'active'}
        base = equity
        for _ in range(60):  # pay, resize, pay again, until the books close
            notional = sum(abs(wanted.get(a, 0) * base - units.get(a, 0) * at(a)) for a in (wanted.keys() | units.keys()) - kept.keys())
            base = F(round((equity - rate * notional) * scale), scale)
        units = {**kept, **{a: w * base / at(a) for a, w in wanted.items()}}
        cash = base - sum(n * at(a) for a, n in units.items()) - borrow * sum(-n * at(a) for a, n in units.items() if n < 0)
        traded += notional / equity
        rows = {a['id']: a for a in after['assets']}
        for a in list(units):
            price[a] = at(a) * (1 + F(rows[a]['returnSincePrior']))
            if rows[a]['status'] == 'delisted':
                cash += units.pop(a) * price[a]
                target = {k: w for k, w in target.items() if k != a}
    return cash + sum(n * price[a] for a, n in units.items()) - 1, traded


class TrendTests(unittest.TestCase):
    def config(self, bars, **change):
        return trend_cases.config(bars, walkForward=None, sensitivityGrid=[], **change)

    def test_reconciles_to_units_and_cash_with_rolls(self):
        for seed in range(12):
            for policy in ('long_short_unit', 'long_only_unit'):
                bars = rolled(80, seed, 15)
                result = trend_following(self.config(bars, exposurePolicy=policy, costBpsPerUnitTurnover=25))
                net, traded = trend_books(bars, [b['exposureOverNextInterval'] for b in result['bars']], F(25, 10_000))
                self.assertLess(abs(F(result['strategy']['netReturn']) - net), CLOSE)
                self.assertLess(abs(F(result['strategy']['turnover']) - traded), CLOSE)
                self.assertGreater(F(result['strategy']['turnover']), F(result['strategy']['targetChangeTurnover']))

    def test_hand_roll_and_short_drift(self):
        bars = [dict(date=f'2026-01-0{i + 1}', contractId=k, close=p, rollFromClose=r)
                for i, (k, p, r) in enumerate((('A', '100', None), ('A', '110', None), ('B', '121', '110'), ('B', '121', None)))]
        hold = trend_following(self.config(bars, costBpsPerUnitTurnover=0))['baseline']
        # Fully invested and free of cost, a long never drifts: one unit to open, then two at the roll.
        self.assertEqual((hold['turnover'], hold['targetChangeTurnover'], hold['netReturn']), ('3.000000000000', '1.000000000000', '0.100000000000'))

    def test_without_costs_only_turnover_differs_from_1_0_0(self):
        c = self.config(rolled(80, 3, 15), costBpsPerUnitTurnover=0)
        old, new = trend_100(c), trend_following(c)
        self.assertEqual(old['bars'], new['bars'])
        for key in ('grossReturn', 'netReturn', 'maxDrawdown', 'averageAbsoluteExposure', 'averageNetExposure'):
            self.assertEqual(old['strategy'][key], new['strategy'][key])
        self.assertEqual(old['strategy']['turnover'], new['strategy']['targetChangeTurnover'])

    def test_later_bars_cannot_change_earlier_equity(self):
        bars = rolled(60, 5, 15)
        changed = copy.deepcopy(bars)
        changed[-1]['close'] = '1.0000'
        a, b = (trend_following(self.config(x, exposurePolicy='long_only_unit'))['bars'] for x in (bars, changed))
        self.assertEqual(a[:-1], b[:-1])

    def test_walk_forward_and_regimes_compound_the_same_equity(self):
        bars = rolled(60, 7, 15)
        day = lambda i: bars[i]['date']  # noqa: E731
        c = trend_cases.config(bars, costBpsPerUnitTurnover=25, sensitivityGrid=[])
        c['regimes'] = [dict(id='all', startDate=day(0), endDate=day(59)), dict(id='late', startDate=day(30), endDate=day(59))]
        c['walkForward'] = dict(selectionCriterion='train_net_return_then_grid_order', candidates=[c['parameters']],
                                folds=[dict(id='f', trainStart=day(1), trainEnd=day(29), testStart=day(30), testEnd=day(59))])
        result = trend_following(c)
        fold, = result['walkForward']['folds']
        self.assertEqual(result['regimes'][0]['netReturn'], result['strategy']['netReturn'])
        self.assertEqual(result['regimes'][1]['netReturn'], fold['testNetReturn'])
        both = (1 + F(fold['trainNetReturn'])) * (1 + F(fold['testNetReturn'])) - 1
        self.assertLess(abs(both - F(result['strategy']['netReturn'])), CLOSE)


class ReversionTests(unittest.TestCase):
    def config(self, seed, **change):
        return reversion_cases.config(reversion_cases.synthetic(24, seed), **{
            'lookbackDates': 2, 'holdingDates': 5, 'costBpsPerUnitTurnover': 20, 'borrowFeeBpsPerDate': 3, 'walkForward': None, 'halfLife': None, **change})

    def test_reconciles_to_units_and_cash_with_fees_and_a_delisting(self):
        for seed in range(12):
            c = self.config(seed)
            # One held name delists during a holding period and leaves the panel.
            name = next(iter(cross_sectional_reversion(c)['rebalances'][0]['weights']))
            c['panel'][6]['assets'] = [{**a, 'status': 'delisted', 'returnSincePrior': '-0.4'} if a['id'] == name else a for a in c['panel'][6]['assets']]
            for row in c['panel'][7:]:
                row['assets'] = [a for a in row['assets'] if a['id'] != name]
            result = cross_sectional_reversion(c)
            ending, = (d for d in result['dated'] if d['delisted'] == [name])
            self.assertLess(abs(F(ending['netExposure']) + F(result['rebalances'][0]['weights'][name])), CLOSE)
            net, traded = reversion_books(c['panel'], result['rebalances'], F(20, 10_000), F(3, 10_000))
            # Weights are reported to 12 places, so the books agree to about that.
            self.assertLess(abs(F(result['strategy']['netReturn']) - net), F(1, 10 ** 9))
            self.assertLess(abs(F(result['strategy']['turnover']) - traded), F(1, 10 ** 9))
            self.assertGreater(F(result['strategy']['turnover']), F(result['strategy']['targetChangeTurnover']))

    def mark(self, c, name, dates, status='unavailable'):
        for t in dates:
            next(a for a in c['panel'][t]['assets'] if a['id'] == name)['status'] = status

    def test_unavailable_names_reconcile_to_units_and_cash(self):
        blocked = 0
        for seed in range(12):
            c = self.config(seed, costBpsPerUnitTurnover=(20, 500)[seed % 2])
            rng = random.Random(seed)
            for row in c['panel'][3:]:
                for a in row['assets']:
                    if rng.random() < 0.1:
                        a['status'] = 'unavailable'
            result = cross_sectional_reversion(c)
            blocked += sum(len(d['notTraded']) for d in result['dated'])
            net, traded = reversion_books(c['panel'], result['rebalances'], F(c['costBpsPerUnitTurnover'], 10_000), F(3, 10_000))
            self.assertLess(abs(F(result['strategy']['netReturn']) - net), F(1, 10 ** 9))
            self.assertLess(abs(F(result['strategy']['turnover']) - traded), F(1, 10 ** 9))
        self.assertGreater(blocked, 100)

    def test_a_blocked_name_is_kept_by_hand(self):
        # a doubles to 1 and cannot be sold, b is flat: only b trades, back to half of the new equity of 1.5.
        step = lambda blocked, a: dict(target={'a': F(1, 2), 'b': F(1, 2)}, returns={'a': F(a), 'b': F(0)}, end=[], date='d', blocked=blocked)  # noqa: E731
        first, second, third = run([step([], 1), step(['a'], 0), step([], 0)], F(0), F(0), size_after_cost=True)['rows']
        self.assertEqual((first['equity'], second['exposure'], third['exposure']), (F(3, 2), F(7, 6), 1))
        for row in (second, third):
            self.assertLess(abs(row['trade'] - F(1, 6)), CLOSE)

    def test_an_unavailable_name_is_neither_opened_nor_closed(self):
        c = self.config(3)
        first, second = cross_sectional_reversion(c)['rebalances'][:2]
        day = lambda r: next(t for t, row in enumerate(c['panel']) if row['date'] == r['tradeDate'])  # noqa: E731
        opening, closing = day(first), day(second)
        entering = next(iter(first['weights']))
        # Unavailable on the first trade date: the position opens one date later.
        self.mark(c, entering, [opening])
        rows = {d['date']: d for d in cross_sectional_reversion(c)['dated']}
        at = lambda t: rows[c['panel'][t + 1]['date']]  # noqa: E731
        self.assertEqual((at(opening)['notTraded'], at(opening + 1)['notTraded']), ([entering], []))
        self.assertEqual(F(at(opening)['netExposure']), -F(first['weights'][entering]))
        self.assertEqual(F(at(opening + 1)['netExposure']), 0)
        # Never opened, so once it leaves the target its missing returns do not matter.
        self.mark(c, entering, range(opening, len(c['panel'])))
        for row in c['panel'][closing + 1:]:
            next(a for a in row['assets'] if a['id'] == entering)['returnSincePrior'] = None
        self.assertEqual({entering for d in cross_sectional_reversion(c)['dated'][closing:] if entering in d['notTraded']}, set())
        # Unavailable from the next rebalance on: it can never be sold, so its returns still reach the result.
        c = self.config(3)
        self.mark(c, entering, range(closing, len(c['panel'])))
        before = cross_sectional_reversion(c)
        self.assertTrue(all(entering in d['notTraded'] for d in before['dated'] if d['date'] > c['panel'][closing]['date']))
        last = next(a for a in c['panel'][-1]['assets'] if a['id'] == entering)
        last['returnSincePrior'] = '0.5'
        self.assertNotEqual(before['strategy']['netReturn'], cross_sectional_reversion(c)['strategy']['netReturn'])
        last['returnSincePrior'] = None
        with self.assertRaisesRegex(NumericalError, 'HELD_RETURN_MISSING'):
            cross_sectional_reversion(c)
        # A delisting ends it at the delisting return.
        last.update(status='delisted', returnSincePrior='-1')
        self.assertEqual(cross_sectional_reversion(c)['dated'][-1]['delisted'], [entering])

    def test_a_total_loss_leaves_the_half_life_fit_and_nothing_else(self):
        half = {'minimumObservations': 30, 'tStatisticThreshold': '-1'}
        c = self.config(5, halfLife=half)
        clean = cross_sectional_reversion(c)
        self.assertEqual(clean['halfLife'], {**reversion_100(c)['halfLife'], 'excludedAfterTotalLoss': []})
        gone = c['panel'][8]['assets'][0]
        gone['returnSincePrior'] = '-1'
        with self.assertRaisesRegex(ValueError, 'math domain|positive input'):  # the wording depends on the Python version
            reversion_100(c)
        result = cross_sectional_reversion(c)
        self.assertEqual(result['halfLife']['excludedAfterTotalLoss'], [gone['id']])
        # The fit equals one on a panel where the asset stops being usable on that date, and later returns do not bring it back.
        absent = copy.deepcopy(c)
        self.mark(absent, gone['id'], range(8, len(absent['panel'])))
        absent['panel'][8]['assets'][0]['returnSincePrior'] = '-0.5'
        same = {k: v for k, v in result['halfLife'].items() if k != 'excludedAfterTotalLoss'}
        self.assertEqual(same, reversion_100(absent)['halfLife'])
        self.assertNotEqual(same, reversion_100({**c, 'panel': self.config(5)['panel']})['halfLife'])
        # The loss itself still reaches the strategy.
        self.assertEqual(result['strategy'], cross_sectional_reversion({**c, 'halfLife': None})['strategy'])

    def test_every_trade_pays_for_itself_at_high_cost(self):
        for bps in (100, 300, 3_000):
            c = self.config(3, costBpsPerUnitTurnover=bps)
            result = cross_sectional_reversion(c)
            net, traded = reversion_books(c['panel'], result['rebalances'], F(bps, 10_000), F(3, 10_000))
            self.assertLess(abs(F(result['strategy']['netReturn']) - net), F(1, 10 ** 9))
            self.assertLess(abs(F(result['strategy']['turnover']) - traded), F(1, 10 ** 9))
            # The return of the target weights does not depend on what trading costs.
            self.assertEqual([d['grossReturn'] for d in result['dated']], [d['grossReturn'] for d in reversion_100(c)['dated']])

    def test_hand_trade_paid_from_its_own_proceeds(self):
        # 1 = S + 0.1 * (S / 2 + S / 2), so 10/11 is invested and 1/11 is paid.
        row, = run([dict(target={'a': F(1, 2), 'b': F(-1, 2)}, returns={'a': F(0), 'b': F(0)}, end=[], date='d')], F(1, 10), F(0), size_after_cost=True)['rows']
        self.assertLess(abs(row['cost'] - F(1, 11)), CLOSE)
        self.assertLess(abs(row['trade'] - F(10, 11)), CLOSE)

    def test_without_costs_only_turnover_differs_from_1_0_0(self):
        c = self.config(2, costBpsPerUnitTurnover=0, borrowFeeBpsPerDate=0)
        old, new = reversion_100(c), cross_sectional_reversion(c)
        self.assertEqual(old['rebalances'], new['rebalances'])
        self.assertEqual([d['researchEquity'] for d in old['dated']], [d['researchEquity'] for d in new['dated']])
        self.assertEqual(old['strategy']['turnover'], new['strategy']['targetChangeTurnover'])

    def test_holding_costs_more_than_1_0_0_reports(self):
        c = self.config(4)
        self.assertLess(F(cross_sectional_reversion(c)['strategy']['netReturn']), F(reversion_100(c)['strategy']['netReturn']))

    def test_test_dates_cannot_change_the_training_choice(self):
        c = self.config(6)
        c['walkForward'] = dict(candidates=[dict(lookbackDates=2, holdingDates=3), dict(lookbackDates=3, holdingDates=5)],
                                folds=[dict(id='f', trainEndIndex=14, testEndIndex=22)])
        fold, = cross_sectional_reversion(c)['walkForward']['folds']
        for row in c['panel'][15:]:
            for asset in row['assets']:
                asset['returnSincePrior'] = '0.01'
        other, = cross_sectional_reversion(c)['walkForward']['folds']
        self.assertEqual((fold['selected'], fold['trainNetReturn']), (other['selected'], other['trainNetReturn']))
        self.assertNotEqual(fold['testNetReturn'], other['testNetReturn'])

    def test_costs_that_exhaust_equity_are_refused(self):
        with self.assertRaisesRegex(NumericalError, 'RESEARCH_EQUITY_EXHAUSTED'):
            cross_sectional_reversion(self.config(1, costBpsPerUnitTurnover=10_000))


if __name__ == '__main__':
    unittest.main()
