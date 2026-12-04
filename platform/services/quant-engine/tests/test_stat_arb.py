import copy
import json
import unittest
from pathlib import Path
from gefi_quant.stat_arb import stat_arb, weights_at, benjamini_hochberg, returns
from gefi_quant.cash import NumericalError
from reference_study import execute, replay


def uniform(seed):
    while True:
        seed = (1103515245 * seed + 12345) % 2 ** 31
        yield seed / 2 ** 31 - 0.5


def universe(n=240, names=6, delist_at=None):
    u = uniform(7)
    market, m = [], 100.0
    mret = []
    for _ in range(n):
        market.append(f'{m:.6f}')
        r = 0.02 * next(u)
        mret.append(r)
        m *= 1 + r
    assets = []
    for k in range(names):
        p, e, prices = 50.0 + k, 0.0, []
        reverting = k < names // 2
        for t in range(n):
            prices.append(f'{p:.6f}')
            shock = 0.01 * next(u)
            e = (-0.6 * e if reverting else 0.0) + shock
            p *= 1 + (0.5 + 0.2 * k) * mret[t] + e
        assets.append({'id': f'a{k}', 'prices': prices, 'delistingReturn': None})
    if delist_at is not None:
        assets[0]['prices'][delist_at:] = [None] * (n - delist_at)
        assets[0]['delistingReturn'] = '-0.3'
    return market, assets


def config(**kw):
    market, assets = universe(**kw)
    return {'market': market, 'assets': assets,
            'folds': [{'train': {'start': 5, 'end': 120}, 'test': {'start': 120, 'end': 180}},
                      {'train': {'start': 60, 'end': 180}, 'test': {'start': 180, 'end': 240}}],
            'signalBars': 1, 'thresholdCandidates': ['0.5', '1', '1.5'], 'innerValidationBars': 30,
            'costPerTurnover': '0.0005', 'borrowPerBar': '0.00002',
            'multipleTesting': {'alpha': '0.05', 'control': 'benjamini_hochberg'}, 'requestedAssurance': 'none'}


class StatArbTests(unittest.TestCase):
    def test_weight_identities_hand_reference(self):
        fits = {k: {'alpha': 0.0, 'beta': 0.0, 'residualStd': 1.0} for k in 'abc'}
        rets = {'a': [None, 2.0], 'b': [None, 0.0], 'c': [None, -2.0]}
        w = weights_at(1, fits, rets, [None, 0.0], 1, 1.0)
        self.assertEqual(w, {'a': -0.5, 'c': 0.5})
        fits['b']['residualStd'] = 0.5
        rets['b'][1] = 1.0  # z = 2 for b as well: scores -2, -2, +2 -> demeaned -4/3, -4/3, 8/3 over gross 16/3
        w = weights_at(1, fits, rets, [None, 0.0], 1, 1.0)
        self.assertAlmostEqual(w['a'], -0.25, places=15)
        self.assertAlmostEqual(w['b'], -0.25, places=15)
        self.assertAlmostEqual(w['c'], 0.5, places=15)
        self.assertEqual(weights_at(1, {'a': fits['a']}, rets, [None, 0.0], 1, 1.0), {})

    def test_multiple_testing_hand_references(self):
        self.assertEqual(benjamini_hochberg([0.01, 0.04, 0.03, 0.5], 0.05), {0})
        self.assertEqual(benjamini_hochberg([0.01, 0.02, 0.03, 0.04], 0.05), {0, 1, 2, 3})
        self.assertEqual(benjamini_hochberg([0.2, 0.3], 0.05), set())
        self.assertEqual(returns([100.0, 110.0, None]), [None, 0.10000000000000009, None])

    def test_walk_forward_separation_and_nested_selection(self):
        r = stat_arb(config())
        self.assertEqual(r['computationStatus'], 'computed_provisional')
        for f in r['folds']:
            self.assertLessEqual(f['train'][1], f['test'][0])
            self.assertEqual(f['innerValidation'][1], f['train'][1])
            self.assertIn(f['selectedThreshold'], [0.5, 1.0, 1.5])
            best = max(s['innerValidationNetReturn'] for s in f['candidateScores'])
            self.assertEqual([s for s in f['candidateScores'] if s['threshold'] == f['selectedThreshold']][0]['innerValidationNetReturn'], best)
            for bar in f['outOfSample']['bars']:
                self.assertTrue(f['test'][0] <= bar['bar'] < f['test'][1] - 1)
        # Changing test-range prices cannot change loadings or the selected threshold of the same fold.
        c = config()
        for a in c['assets']:
            a['prices'][121:180] = [f'{float(v) * 1.5:.6f}' for v in a['prices'][121:180]]
        r2 = stat_arb(c)
        self.assertEqual(r2['folds'][0]['fits'], r['folds'][0]['fits'])
        self.assertEqual(r2['folds'][0]['selectedThreshold'], r['folds'][0]['selectedThreshold'])

    def test_mean_reverting_names_survive_controls_more_often(self):
        r = stat_arb(config())
        f = r['folds'][0]
        reverting = [f['fits'][k]['lag1Autocorrelation'] for k in ('a0', 'a1', 'a2')]
        random = [f['fits'][k]['lag1Autocorrelation'] for k in ('a3', 'a4', 'a5')]
        self.assertLess(max(reverting), min(random))
        mt = f['multipleTesting']
        self.assertEqual(mt['none']['candidates'], 6)
        self.assertLessEqual(mt['bonferroni']['candidates'], mt['benjamini_hochberg']['candidates'])
        self.assertLessEqual(mt['benjamini_hochberg']['candidates'], 6)

    def test_delisting_forced_exit_and_costs(self):
        c = config(delist_at=150)
        c['thresholdCandidates'] = ['0']  # every fitted name is traded, so a0 is held into its delisting
        c['multipleTesting']['control'] = 'none'
        r = stat_arb(c)
        f = r['folds'][0]
        rows = f['outOfSample']['bars']
        hit = [b for b in rows if 'a0' in b['delisted']]
        self.assertEqual([b['bar'] for b in hit], [149])
        self.assertEqual(f['outOfSample']['delistings'], ['a0'])
        self.assertTrue(all(b['names'] == 6 for b in rows if b['bar'] <= 149))
        self.assertTrue(all(b['names'] == 5 for b in rows if b['bar'] > 149))
        self.assertEqual(f['listedNames'], 6)
        self.assertEqual(r['folds'][1]['listedNames'], 5)
        for b in rows:
            self.assertAlmostEqual(b['netReturn'], b['grossReturn'] - 0.0005 * b['turnover'] - b['borrowCost'], places=15)

    def test_invalid_inputs_proof_and_immutability(self):
        for mutate in (lambda c: c['folds'][0]['test'].update(start=100),
                       lambda c: c['folds'][1]['test'].update(start=150),
                       lambda c: c['multipleTesting'].update(control='holm'),
                       lambda c: c['assets'][0]['prices'].__setitem__(100, None),
                       lambda c: c['assets'].pop() and c['assets'].pop() and c['assets'].pop() and c['assets'].pop()):
            c = config()
            mutate(c)
            with self.assertRaises(NumericalError):
                stat_arb(c)
        c = config(delist_at=150)
        c['assets'][0]['delistingReturn'] = None
        with self.assertRaises(NumericalError):
            stat_arb(c)
        c = config()
        before = copy.deepcopy(c)
        stat_arb(c)
        self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(stat_arb(c)['code'], 'UNSUPPORTED_CAPABILITY')

    def test_independent_versioned_reference_outputs(self):
        # stat-arb-2026-12-04 is retained as a failed receipt: its replay exposed hash-order-dependent
        # float summation, fixed before this deterministic study was recorded.
        spec = json.loads(Path(__file__).with_name('reference_studies').joinpath('stat-arb-deterministic-2026-12-04-inputs.json').read_text())
        self.assertEqual(len(execute(spec)), len(spec['cases']))
        self.assertEqual(len(replay('stat-arb-deterministic-2026-12-04')), len(spec['cases']))


if __name__ == '__main__':
    unittest.main()
