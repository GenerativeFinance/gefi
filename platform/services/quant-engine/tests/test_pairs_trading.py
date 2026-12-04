import copy
import json
import math
import unittest
from fractions import Fraction as F
from pathlib import Path
from gefi_quant.pairs_trading import pairs_trading, rolling_fit, dickey_fuller
from gefi_quant.cash import NumericalError
from reference_study import execute, replay

SPIKE = 70


def lcg(seed, n, step=0.5):
    """Deterministic random walk for unrelated control pairs (no external RNG state)."""
    values, v = [], 100.0
    for _ in range(n):
        seed = (1103515245 * seed + 12345) % 2 ** 31
        v += (seed / 2 ** 31 - 0.5) * 2 * step
        values.append(round(v, 6))
    return values


def pair(n=120, spike=SPIKE, size=3.0):
    x = [100 + 0.5 * i for i in range(n)]
    noise = [0.1 if i % 2 else -0.1 for i in range(n)]
    for k in range(spike, spike + 3):
        noise[k] = size
    y = [2 * xi + 1 + e for xi, e in zip(x, noise)]
    return [f'{v:.6f}' for v in y], [f'{v:.6f}' for v in x]


def config():
    y, x = pair()
    return {'y': y, 'x': x, 'formation': {'start': 0, 'end': 60}, 'evaluation': {'start': 60, 'end': 120},
            'lookbackBars': 20, 'thresholds': {'entryZ': '2', 'exitZ': '0.5', 'stopZ': '100'}, 'fillDelayBars': 1,
            'costPerUnitGross': '0.0001', 'adfCriticalValue': '-3.37',
            'controlPairs': [{'id': f'rw{s}', 'y': [str(v) for v in lcg(s, 120)], 'x': [str(v) for v in lcg(s + 17, 120)]}
                             for s in (1, 2, 3)],
            'requestedAssurance': 'none'}


class PairsTradingTests(unittest.TestCase):
    def test_rolling_fit_matches_exact_ols_on_strictly_prior_bars(self):
        y, x = ([float(v) for v in s] for s in pair())
        fit = rolling_fit(y, x, 50, 20)
        ys, xs = [F(v) for v in pair()[0][30:50]], [F(v) for v in pair()[1][30:50]]
        mx, my = sum(xs) / 20, sum(ys) / 20
        b = sum((u - mx) * (v - my) for u, v in zip(xs, ys)) / sum((u - mx) ** 2 for u in xs)
        self.assertAlmostEqual(fit['beta'], float(b), places=9)
        self.assertAlmostEqual(fit['intercept'], float(my - b * mx), places=7)
        # No future hedge fitting: changing bar t and later leaves the fit at t unchanged.
        y2 = y[:50] + [v * 5 for v in y[50:]]
        self.assertEqual(rolling_fit(y2, x, 50, 20), fit)
        self.assertIsNone(rolling_fit(y, x, 19, 20))

    def test_dickey_fuller_hand_reference(self):
        # e = 1, -1, 1, -1: lag (1,-1,1), diff (-2,2,-2); g = -6/3 = -2; residuals 0 -> statistic undefined.
        self.assertIsNone(dickey_fuller([1, -1, 1, -1]))
        # e = 4, 2, 2, 0, 1: lag (4,2,2,0), diff (-2,0,-2,1); g=(-8-4)/24=-.5; resid (0,1,-1,1); s2=3/3=1; t=-.5/sqrt(1/24)
        self.assertAlmostEqual(dickey_fuller([4, 2, 2, 0, 1]), -0.5 / math.sqrt(1 / 24), places=12)

    def test_spike_trade_with_delayed_fill_and_reconciled_costs(self):
        r = pairs_trading(config())
        self.assertEqual(r['computationStatus'], 'computed_provisional')
        trades = r['heldOut']['trades']
        self.assertEqual(len(trades), 1)
        t = trades[0]
        self.assertEqual((t['decisionBar'], t['entryBar'], t['direction']), (SPIKE, SPIKE + 1, 'short_spread'))
        # The spike contaminates the next 20 rolling fits (beta and residual scale rise), so the first
        # |z| <= 0.5 decision is bar 81 and the exit fills at 82.
        self.assertEqual((t['exitBar'], t['exitReason']), (SPIKE + 12, 'exit'))
        # Short spread from bar 71 (noise +3) to 82 (noise -0.1): ~ +3.1 with the locked ~2.003 hedge.
        self.assertAlmostEqual(t['grossPnl'], 3.1, delta=0.05)
        self.assertAlmostEqual(t['netPnl'], t['grossPnl'] - t['entryCost'] - t['exitCost'], places=12)
        self.assertAlmostEqual(r['heldOut']['netPnl'], sum(tr['netPnl'] for tr in trades), places=12)
        self.assertAlmostEqual(r['heldOut']['timeInPosition'], 11 / 60, places=12)
        self.assertTrue(r['formation']['rejectsUnitRoot'])

    def test_longer_delay_misses_reversion(self):
        c = config()
        c['fillDelayBars'] = 3
        t = pairs_trading(c)['heldOut']['trades'][0]
        self.assertEqual(t['entryBar'], SPIKE + 3)
        # Three bars late the spike has already reverted: the trade captures noise, not the 3.1 move.
        self.assertLess(abs(t['grossPnl']), 0.5)
        self.assertLess(t['netPnl'], pairs_trading(config())['heldOut']['trades'][0]['netPnl'])

    def test_false_discovery_controls_and_stability(self):
        r = pairs_trading(config())
        self.assertEqual(len(r['falseDiscovery']['controls']), 3)
        self.assertIsNotNone(r['falseDiscovery']['controlRejectionRate'])
        for cp in r['falseDiscovery']['controls']:
            self.assertEqual(cp['rejectsUnitRoot'], cp['adfStatistic'] < -3.37)
        st = r['relationshipStability']
        self.assertLess(abs(st['meanHedgeRatio'] - 2), 0.1)
        self.assertLessEqual(st['minHedgeRatio'], st['maxHedgeRatio'])

    def test_invalid_inputs_proof_and_immutability(self):
        for mutate in (lambda c: c.update(fillDelayBars=0), lambda c: c['evaluation'].update(start=50),
                       lambda c: c['thresholds'].update(exitZ='3'), lambda c: c['x'].pop(),
                       lambda c: c.update(lookbackBars=80)):
            c = config()
            mutate(c)
            with self.assertRaises(NumericalError):
                pairs_trading(c)
        c = config()
        before = copy.deepcopy(c)
        pairs_trading(c)
        self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(pairs_trading(c)['code'], 'UNSUPPORTED_CAPABILITY')

    def test_independent_versioned_reference_outputs(self):
        spec = json.loads(Path(__file__).with_name('reference_studies').joinpath('pairs-trading-2026-12-04-inputs.json').read_text())
        self.assertEqual(len(execute(spec)), len(spec['cases']))
        self.assertEqual(len(replay('pairs-trading-2026-12-04')), len(spec['cases']))


if __name__ == '__main__':
    unittest.main()
