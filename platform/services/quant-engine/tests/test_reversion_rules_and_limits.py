"""GF-M52: formation, weights, rank correlation, half-life, walk-forward choices and limits (#1236)."""
import copy
from fractions import Fraction as F
import math
import statistics
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.cross_sectional_reversion import _form, _ranks, cross_sectional_reversion as reversion_100, reversion_cost_sensitivity
from gefi_quant.cross_sectional_reversion_110 import cross_sectional_reversion as reversion_110
from test_cross_sectional_reversion import config, synthetic

VERSIONS = (reversion_100, reversion_110)


def panel(*days, **every):
    """One dict per date: id -> return, or id -> dict of asset fields. The group is G unless given."""
    rows = []
    for t, day in enumerate(days):
        assets = []
        for a, value in day.items():
            own = value if isinstance(value, dict) else {'returnSincePrior': value}
            assets.append({'id': a, 'group': 'G', 'status': 'active', 'returnSincePrior': None, 'borrowable': True, 'factorLoadings': {},
                           **every.get(a, {}), **own})
        rows.append({'date': f'2026-01-{t + 1:02d}', 'assets': assets})
    return rows


def case(rows, **change):
    return config(rows, **{'lookbackDates': 1, 'holdingDates': 1, 'signalToTradeLagDates': 1, 'minimumGroupSize': 2, 'costBpsPerUnitTurnover': 0,
                           'borrowFeeBpsPerDate': 0, 'halfLife': None, 'walkForward': None, **change})


def day(**returns):
    return returns


START = day(A=None, B=None, C=None)
FLAT = day(A='0', B='0', C='0')


class Refusals(unittest.TestCase):
    def refused(self, code, call, *args):
        with self.assertRaises(NumericalError) as caught:
            call(*args)
        if code:
            self.assertEqual(caught.exception.code, code)


class Panels(Refusals):
    def test_limits(self):
        good = [START, FLAT, FLAT, FLAT]
        for model in VERSIONS:
            with self.subTest(model=model.__module__):
                model(case(panel(*good)))
                many = panel(START, FLAT, FLAT)
                many = [{**many[0], 'date': f'{2000 + i // 336}-{i // 28 % 12 + 1:02d}-{i % 28 + 1:02d}'} for i in range(521)]
                self.refused('PANEL_LIMIT', model, case(many))
                self.refused('UNIVERSE_LIMIT', model, case(panel({f'a{i}': None for i in range(501)}, FLAT, FLAT)))
                twice = panel(*good)
                twice[1]['assets'].append(twice[1]['assets'][0])
                self.refused('DUPLICATE_ASSET', model, case(twice))
                for field, value in (('status', 'gone'), ('borrowable', 1)):
                    self.refused('ASSET_STATUS', model, case(panel(*good, A={field: value})))
                self.refused('DELISTING_RETURN_REQUIRED', model, case(panel(START, {**FLAT, 'A': dict(status='delisted')}, FLAT)))
                self.refused('FACTOR_LIMIT', model, case(panel(*good, A=dict(factorLoadings={f'f{i}': '1' for i in range(9)}))))

    def test_no_formation_before_a_full_window(self):
        row = dict(group='G', status='active', r=F(1, 10), borrowable=True, loads={})
        rows = [{'A': row, 'B': {**row, 'r': F(0)}}] * 2
        self.assertIsNone(_form(rows, 0, 1, 2))
        self.assertEqual(_form(rows, 1, 1, 2), {'A': F(1, 20), 'B': F(-1, 20)})


class Formation(Refusals):
    def first(self, rows, **change):
        return reversion_100(case(rows, **change))['rebalances'][0]

    def test_returns_compound_and_an_unavailable_date_excludes_a_name(self):
        twice = day(A='0.1', B='0', C='0.3')
        rows = panel(START, {**twice, 'C': dict(returnSincePrior='0.3', status='unavailable')}, twice, FLAT, FLAT)
        # 1.1 * 1.1 - 1 = 0.21 against 0. C has returns for both dates but could not be traded on the first.
        self.assertEqual(self.first(rows, lookbackDates=2)['groupRelativeDeviations'], {'A': '0.105000000000', 'B': '-0.105000000000'})

    def test_the_smaller_side_sets_the_size_of_a_group(self):
        returns = day(A='0.4', B='0.2', C='-0.1', D='-0.1', E=dict(returnSincePrior='0.1', group='H'), F=dict(returnSincePrior='-0.1', group='H'))
        rows = panel(dict.fromkeys(returns), returns, dict.fromkeys(returns, '0'), dict.fromkeys(returns, '0'), A=dict(borrowable=False))
        # G has a mean of 0.1 and cannot sell A: 0.1 short in B against 0.4 long becomes 0.1 a side. H has 0.1 a side.
        row = self.first(rows)
        self.assertEqual(row['weights'], {'B': '-0.250000000000', 'C': '0.125000000000', 'D': '0.125000000000', 'E': '-0.250000000000', 'F': '0.250000000000'})
        self.assertEqual(row['shortAvailability'], {'shortCandidates': 3, 'shortsHeld': 2})

    def test_ties_share_a_rank(self):
        row = self.first(panel(START, day(A='-0.05', B='-0.05', C='0.1'), FLAT, FLAT))
        self.assertEqual(row['ranks'], {'A': '3/2', 'B': '3/2', 'C': '3'})
        self.assertEqual(row['shortAvailability'], {'shortCandidates': 1, 'shortsHeld': 1})
        self.assertEqual(_ranks({'x': 1, 'y': 1, 'z': 0}), {'x': F(5, 2), 'y': F(5, 2), 'z': 1})

    def test_a_missing_loading_is_named(self):
        loads = {'factorLoadings': {'size': '1'}}
        row = self.first(panel(START, day(A='-0.1', B='0', C='0.1'), FLAT, FLAT, A=loads, C=loads))
        self.assertEqual(row['factorLoadingsMissing'], [])  # B is at the group mean and is not held
        row = self.first(panel(START, day(A='-0.1', B='0', C='0.1'), FLAT, FLAT, A=loads))
        self.assertEqual((row['factorLoadingsMissing'], row['factorExposure']), (['size'], {'size': '0.500000000000'}))


class RankCorrelation(Refusals):
    FORMED = day(A='-0.1', B='0', C='0.1')

    def ic(self, *days, **every):
        return [r['rankIc'] for r in reversion_100(case(panel(*days, **every), holdingDates=2))['rebalances']]

    def test_covers_the_holding_period_after_the_trade(self):
        # The signal ranks A, B, C. Over both held dates A earns 0.5, B 0.32 and C 0.2, in the same order.
        # The first held date alone is in the opposite order, and so is a period that starts on the trade date.
        held = day(A='0', B='0.1', C='0.2'), day(A='0.5', B='0.2', C='0')
        self.assertEqual(self.ic(START, self.FORMED, day(A='-0.5', B='0', C='0'), *held), [1.0])

    def test_a_delisting_ends_the_return_of_a_name(self):
        last = day(A='0.1', B='0.1', C='0.1')
        ended = {**self.FORMED, 'C': dict(status='delisted', returnSincePrior='-0.9')}
        # A ends at 0.9 * 1.1, B at 1.1 and C at 0.1, so the order is B, A, C. The signal ranks A, B, C.
        self.assertEqual(self.ic(START, self.FORMED, FLAT, ended, day(A=last['A'], B=last['B'])), [0.5])

    def test_needs_three_names_with_a_return(self):
        two = day(A='-0.1', B='0.1')
        self.assertEqual(self.ic(dict.fromkeys(two), two, two, two, two), [None])
        # C rose most but cannot be borrowed, so it is ranked and not held. It has no return on the last date.
        formed = day(A='-0.1', B='0.05', C='0.1')
        last = {**formed, 'C': None}
        self.assertEqual(self.ic(START, formed, formed, formed, last, C=dict(borrowable=False)), [None])

    def test_the_mean_leaves_out_a_rebalance_without_one(self):
        gone = {**self.FORMED, 'C': dict(status='unavailable', returnSincePrior='0.1')}
        for model in VERSIONS:
            r = model(case(panel(START, self.FORMED, gone, self.FORMED, self.FORMED)))
            self.assertEqual([x['rankIc'] for x in r['rebalances']], [-1.0, None])
            self.assertEqual((r['strategy']['meanRankIc'], r['strategy']['rankIcObservations']), (-1.0, 1))


class Equity(Refusals):
    FORMED = day(A='-0.1', B='0.1')

    def test_the_drawdown_is_from_the_highest_equity(self):
        rows = panel(dict.fromkeys(self.FORMED), self.FORMED, day(A='0', B='0'), day(A='0.2', B='0'), day(A='-0.2', B='0'))
        # Half long A: 1.1, then 1.1 * 0.9. The fall is 10% of the peak.
        self.assertEqual(reversion_100(case(rows, holdingDates=2))['strategy']['maxDrawdown'], '0.100000000000')

    def test_losing_everything_is_refused(self):
        rows = panel(dict.fromkeys(self.FORMED), self.FORMED, day(A='0', B='0'), day(A='-1', B='1'))
        for model in VERSIONS:
            self.refused('RESEARCH_EQUITY_EXHAUSTED', model, case(rows))

    def test_a_name_absent_on_the_trade_date_is_opened_later(self):
        # 1.1.0 lists it as not traded, holds only the short, and buys it one date later.
        rows = panel(dict.fromkeys(self.FORMED), self.FORMED, day(B='0'), day(A='0', B='0'), day(A='0.2', B='0'))
        first, second = reversion_110(case(rows, holdingDates=2))['dated'][2:]
        self.assertEqual((first['notTraded'], first['netExposure'], second['notTraded'], second['netExposure']),
                         (['A'], '-0.500000000000', [], '0.000000000000'))

    def test_a_delisted_name_leaves_the_target(self):
        formed = day(A='-0.1', B='0.1', C='0.1')
        rows = panel(START, formed, FLAT, {**FLAT, 'A': dict(status='delisted', returnSincePrior='0')},
                     *[day(B='0.1', C='-0.1'), day(B='0', C='0'), day(B='0', C='0')])
        r = reversion_110(case(rows, holdingDates=3))
        self.assertEqual([d['notTraded'] for d in r['dated']], [[]] * len(r['dated']))
        # 1 to open. Then B and C go from -1/4 each to -1/2 and 1/2, which is 1/4 and 3/4. A has already left.
        self.assertEqual(r['strategy']['targetChangeTurnover'], '2.000000000000')


def reference(rows, group=lambda a: 'G'):
    """Observations, slope and t statistic from the definition, with the level restarted after a gap."""
    level, pairs = {}, []
    for row in rows[1:]:
        usable = {a['id']: 1 + float(a['returnSincePrior']) for a in row['assets'] if a['status'] == 'active' and a['returnSincePrior'] is not None}
        now = {}
        for a, growth in usable.items():
            peers = [g for b, g in usable.items() if group(b) == group(a)]
            if len(peers) > 1:
                change = math.log(growth / statistics.fmean(peers))
                if a in level:
                    pairs.append((level[a], change))
                now[a] = level.get(a, 0) + change
        level = now
    xs, ys = zip(*pairs)
    slope, intercept = statistics.linear_regression(xs, ys)
    residual = sum((y - intercept - slope * x) ** 2 for x, y in pairs)
    spread = sum((x - statistics.fmean(xs)) ** 2 for x in xs)
    return len(pairs), slope, slope / math.sqrt(residual / (len(pairs) - 2) / spread)


class HalfLife(Refusals):
    def rows(self):
        # Six names in G, one alone in its group, and a gap in the history of one name.
        rows = synthetic(12, 11, groups=1)
        for t, row in enumerate(rows):
            row['assets'].append({**row['assets'][0], 'id': 'alone', 'group': 'Z', 'returnSincePrior': '0.05' if t else None})
        rows[6]['assets'][2]['status'] = 'unavailable'
        # Each return undoes most of the one before it, so that relative levels come back.
        for k in range(6):
            draws = [0.0] + [float(row['assets'][k]['returnSincePrior']) for row in rows[1:]]
            for row, now, before in zip(rows[1:], draws[1:], draws):
                row['assets'][k]['returnSincePrior'] = f'{now - before * 0.6:.6f}'
        return rows

    def test_matches_a_separate_regression(self):
        rows = self.rows()
        count, slope, t = reference(rows, lambda a: 'Z' if a == 'alone' else 'G')
        self.assertTrue(-1 < slope < 0)
        for model in VERSIONS:
            with self.subTest(model=model.__module__):
                fit = model(case(rows, halfLife=dict(minimumObservations=count, tStatisticThreshold='-0.1')))['halfLife']
                self.assertEqual(fit['observations'], count)
                self.assertAlmostEqual(fit['beta'], slope, delta=1e-10)
                self.assertAlmostEqual(fit['tStatistic'], t, delta=2e-6)
                self.assertEqual(fit['status'], 'estimated_conditional_on_declared_threshold')
                self.assertAlmostEqual(fit['halfLifeDates'], math.log(.5) / math.log(1 + slope), delta=2e-6)
                fit = model(case(rows, halfLife=dict(minimumObservations=count + 1, tStatisticThreshold='-0.1')))['halfLife']
                self.assertEqual(fit['status'], 'flagged_insufficient_observations')

    def test_no_half_life_without_support(self):
        for model in VERSIONS:
            fit = model(case(self.rows(), halfLife=dict(minimumObservations=10, tStatisticThreshold='-1000')))['halfLife']
            self.assertEqual((fit['status'], fit['halfLifeDates']), ('flagged_unsupported_stationarity', None))
            self.refused('T_THRESHOLD_SIGN', model, case(self.rows(), halfLife=dict(minimumObservations=10, tStatisticThreshold='0')))
            # Two names move apart once and never again: the slope is zero, so nothing returns.
            still = panel(day(A=None, B=None), day(A='0.1', B='-0.1'), *[day(A='0', B='0')] * 8)
            fit = model(case(still, halfLife=dict(minimumObservations=10, tStatisticThreshold='-1')))['halfLife']
            self.assertEqual((fit['beta'], fit['status']), (0, 'flagged_unsupported_stationarity'))

    def test_half_of_the_value_is_not_a_total_loss(self):
        rows = self.rows()
        rows[4]['assets'][1]['returnSincePrior'] = '-0.5'
        fit = reversion_110(case(rows, halfLife=dict(minimumObservations=10, tStatisticThreshold='-0.1')))['halfLife']
        self.assertEqual(fit['excludedAfterTotalLoss'], [])
        self.assertEqual(fit['observations'], reference(rows, lambda a: 'Z' if a == 'alone' else 'G')[0])


class WalkForward(Refusals):
    CANDIDATES = [dict(lookbackDates=k, holdingDates=h) for k, h in ((1, 1), (2, 2), (3, 1))]

    def forward(self, rows, candidates, *folds):
        return case(rows, costBpsPerUnitTurnover=5, walkForward=dict(candidates=candidates, folds=[
            dict(id=f'f{i}', trainEndIndex=a, testEndIndex=b) for i, (a, b) in enumerate(folds)]))

    def test_the_best_training_result_is_the_one_tested(self):
        chosen = set()
        for model in VERSIONS:
            for seed in range(6):
                rows = synthetic(20, seed)
                fold, = model(self.forward(rows, self.CANDIDATES, (11, 18)))['walkForward']['folds']
                alone = lambda p, last: model(case(rows[:last + 1], costBpsPerUnitTurnover=5, **p))  # noqa: E731
                train = [F(alone(p, 11)['strategy']['netReturn']) for p in self.CANDIDATES]
                best = max(range(3), key=train.__getitem__)
                chosen.add(best)
                growth = F(1)
                for row in alone(self.CANDIDATES[best], 18)['dated']:
                    if row['date'] > rows[11]['date']:
                        growth *= 1 + F(row['netReturn'])
                self.assertEqual((fold['selected'], F(fold['trainNetReturn'])), (self.CANDIDATES[best], train[best]))
                self.assertLess(abs(F(fold['testNetReturn']) - growth + 1), F(1, 10 ** 10))
        self.assertGreater(len(chosen), 1)

    def test_the_first_candidate_wins_a_tie(self):
        # Training ends before the first trade, so every candidate returns zero.
        for model in VERSIONS:
            for order in (self.CANDIDATES, self.CANDIDATES[::-1]):
                fold, = model(self.forward(synthetic(8, 1), order, (2, 6)))['walkForward']['folds']
                self.assertEqual((fold['selected'], fold['trainNetReturn']), (order[0], '0.000000000000'))

    def test_limits(self):
        rows, one = synthetic(20, 1), self.CANDIDATES[:1]
        for model in VERSIONS:
            with self.subTest(model=model.__module__):
                self.refused('CANDIDATE_LIMIT', model, self.forward(rows, one * 13, (11, 18)))
                self.refused('FOLD_LIMIT', model, self.forward(rows, one, *[(11, 18)] * 13))
                for bad in ((11, 11), (1, 18), (18, 20)):
                    self.refused(None, model, self.forward(rows, one, bad))
                self.refused(None, model, self.forward(rows, [dict(lookbackDates=261, holdingDates=1)], (11, 18)))

    def test_grid_limit(self):
        grid = {**copy.deepcopy(case(synthetic(6, 1))), 'costGridBps': list(range(11)), 'borrowFeeGridBps': list(range(10))}
        self.refused('GRID_LIMIT', reversion_cost_sensitivity, grid)


if __name__ == '__main__':
    unittest.main()
