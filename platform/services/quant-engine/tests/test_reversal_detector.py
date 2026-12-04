import copy
import json
import unittest
from pathlib import Path
from gefi_quant.reversal_detector import reversal_detector, turning_points, features_at, leakage_trap, purge
from gefi_quant.cash import NumericalError
from reference_study import execute, replay

# Hand-traced reference: top at bar 5 (105, confirmed at bar 9 when 101 <= 105*0.97),
# bottom at bar 10 (100, confirmed at bar 13 when 103 >= 100*1.03).
HAND = [100, 101, 102, 103, 104, 105, 104, 103, 102, 101, 100, 101, 102, 103, 104, 105, 106, 107]


def zigzag(cycles=6):
    prices, p = [], 100
    for _ in range(cycles):
        for _ in range(6):
            prices.append(p)
            p += 1
        for _ in range(6):
            prices.append(p)
            p -= 1
    return prices


def config(prices=None):
    prices = prices or zigzag()
    n = len(prices)
    tops = {i for i in range(1, n - 1) if prices[i] > prices[i - 1] and prices[i] > prices[i + 1]}
    bottoms = {i for i in range(1, n - 1) if prices[i] < prices[i - 1] and prices[i] < prices[i + 1]}
    signals = []
    for i in range(n):
        if i in tops:
            signals.append({'direction': 'top', 'probability': '0.9'})
        elif i in bottoms:
            signals.append({'direction': 'bottom', 'probability': '0.9'})
        else:
            signals.append({'direction': 'top', 'probability': '0.1'})
    half = n // 2
    return {'prices': [str(v) for v in prices], 'regimes': ['calm' if i < 54 else 'volatile' for i in range(n)],
            'event': {'minimumMove': '0.03', 'priorBars': 3, 'horizonBars': 6},
            'features': {'lookbackBars': 4},
            'partitions': [{'id': 'train', 'role': 'train', 'start': 0, 'end': half},
                           {'id': 'test', 'role': 'test', 'start': half, 'end': n}],
            'embargoBars': 2, 'signals': signals,
            'evaluation': {'threshold': '0.5', 'matchToleranceBars': 1, 'signalDelayBars': 0,
                           'costPerTrade': '0.001', 'calibrationBins': 5},
            'requestedAssurance': 'none'}


class ReversalDetectorTests(unittest.TestCase):
    def test_hand_reference_labels_and_confirmation_bars(self):
        labels = turning_points([float(v) for v in HAND], 0.03, 3, 6)
        self.assertEqual([(l['bar'], l['direction'], l['confirmationBar']) for l in labels],
                         [(5, 'top', 9), (10, 'bottom', 13)])
        self.assertTrue(all(l['confirmationBar'] > l['bar'] for l in labels))
        # Horizon too short to confirm: no label.
        self.assertEqual([l['bar'] for l in turning_points([float(v) for v in HAND], 0.03, 3, 3)], [10])
        self.assertEqual(turning_points([float(v) for v in HAND], 0.03, 3, 2), [])

    def test_features_read_no_future_bars_and_leakage_trap_detects_future_reads(self):
        prices = [float(v) for v in zigzag()]
        self.assertEqual(leakage_trap(prices, 4), [])
        for t in (10, 30, 50):
            changed = prices[:t + 1] + [p * 3 for p in prices[t + 1:]]
            self.assertEqual(features_at(prices, t, 4), features_at(changed, t, 4))
        self.assertIsNone(features_at(prices, 3, 4))
        # A deliberately leaking feature is caught by the same truncation trap.
        import gefi_quant.reversal_detector as module
        original = module.features_at
        try:
            module.features_at = lambda p, t, lb: None if t < lb else {'next': p[t + 1] if t + 1 < len(p) else None}
            self.assertTrue(module.leakage_trap(prices, 4))
            r = module.reversal_detector(config())
            self.assertEqual(r['computationStatus'], 'failed_separation')
            self.assertEqual(r['separation']['labelFeatureSeparation'], 'failed')
        finally:
            module.features_at = original

    def test_purge_and_embargo_prevent_overlapping_target_windows(self):
        parts = purge([{'id': 'a', 'role': 'train', 'start': 0, 'end': 40}, {'id': 'b', 'role': 'test', 'start': 40, 'end': 50},
                       {'id': 'c', 'role': 'train', 'start': 50, 'end': 72}], 72, 3, 6, 2)
        train_a, test, train_c = parts
        # Train windows [t-3, t+6] may not touch test windows [37, 55]: a keeps t <= 30, c keeps t >= 59, then embargo 2.
        self.assertEqual(max(train_a['bars']), 30)
        self.assertEqual(train_a['purgedBars'], 9)
        self.assertEqual(min(train_c['bars']), 59)
        self.assertEqual(train_c['purgedBars'], 9)
        self.assertEqual(test['bars'], list(range(40, 50)))
        parts = purge([{'id': 'a', 'role': 'train', 'start': 0, 'end': 40}, {'id': 'b', 'role': 'test', 'start': 40, 'end': 50},
                       {'id': 'c', 'role': 'train', 'start': 50, 'end': 72}], 72, 0, 0, 3)
        self.assertEqual(min(parts[2]['bars']), 53)
        self.assertEqual(parts[2]['embargoedBars'], 3)
        r = reversal_detector(config())
        self.assertEqual(r['separation'], {'featureLeakageBars': [], 'overlappingTargetWindows': 0, 'labelFeatureSeparation': 'passed'})
        with self.assertRaises(NumericalError) as e:
            purge([{'id': 'a', 'role': 'train', 'start': 0, 'end': 41}, {'id': 'b', 'role': 'test', 'start': 40, 'end': 50}], 72, 3, 6, 0)
        self.assertEqual(e.exception.code, 'PARTITION_OVERLAP')

    def test_perfect_signals_precision_recall_lead_lag_and_costs(self):
        r = reversal_detector(config())
        self.assertEqual(r['computationStatus'], 'computed_provisional')
        ev = r['evaluation']['overall']
        self.assertEqual(ev['precision'], 1.0)
        self.assertEqual(ev['recall'], 1.0)
        self.assertEqual(ev['missedReversals'], 0)
        self.assertEqual(r['evaluation']['leadLag']['onTime'], ev['signals'])
        # Each complete trade: 6-bar reversal leg of 6 points, less 2 x 0.1% cost.
        for t in r['evaluation']['trades']:
            if t['status'] == 'complete':
                entry = float(config()['prices'][t['entryBar']])
                self.assertAlmostEqual(t['grossReturn'], 6 / entry, places=12)
                self.assertAlmostEqual(t['netReturn'], 6 / entry - 0.002, places=12)
        self.assertEqual(set(r['evaluation']['byRegime']), {'calm', 'volatile'})
        self.assertLess(r['evaluation']['brierScore'], r['evaluation']['baselines']['trainingBaseRateBrier'])

    def test_missed_reversals_late_signals_and_calibration_bins(self):
        c = config()
        for i, s in enumerate(c['signals']):
            if s['probability'] == '0.9':
                c['signals'][i] = {'direction': s['direction'], 'probability': '0.4'}
        r = reversal_detector(c)
        ev = r['evaluation']['overall']
        self.assertEqual(ev['signals'], 0)
        self.assertEqual(ev['recall'], 0.0)
        self.assertEqual(ev['missedReversals'], ev['turningPoints'])
        bins = r['evaluation']['calibration']
        self.assertEqual(sum(b['count'] for b in bins), r['scoredBars'])
        self.assertEqual(bins[0]['observedFrequency'], 0.0)
        self.assertEqual(bins[2]['observedFrequency'], 1.0)
        # Shift every high-probability signal one bar late: still matched within tolerance, lag +1.
        c = config()
        shifted = [{'direction': 'top', 'probability': '0.1'} for _ in c['signals']]
        for i, s in enumerate(c['signals']):
            if s['probability'] == '0.9' and i + 1 < len(shifted):
                shifted[i + 1] = s
        c['signals'] = shifted
        lag = reversal_detector(c)['evaluation']['leadLag']
        self.assertEqual(lag['onTime'], 0)
        self.assertGreater(lag['late'], 0)
        self.assertEqual(lag['median'], 1)

    def test_abstention_invalid_inputs_proof_and_immutability(self):
        c = config()
        c['signals'] = [None] * len(c['signals'])
        r = reversal_detector(c)
        self.assertEqual(r['computationStatus'], 'abstained_insufficient_data')
        self.assertIsNone(r['evaluation'])
        for key, value in [('prices', ['1'] * 3), ('embargoBars', -1), ('signals', [None]),
                           ('event', {'minimumMove': '0', 'priorBars': 3, 'horizonBars': 6}),
                           ('partitions', [{'id': 'a', 'role': 'train', 'start': 0, 'end': 72}])]:
            c = config()
            c[key] = value
            with self.subTest(key=key), self.assertRaises(NumericalError):
                reversal_detector(c)
        c = config()
        c['signals'][10] = {'direction': 'top', 'probability': '1.5'}
        with self.assertRaises(NumericalError):
            reversal_detector(c)
        c = config()
        before = copy.deepcopy(c)
        reversal_detector(c)
        self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(reversal_detector(c)['code'], 'UNSUPPORTED_CAPABILITY')

    def test_independent_versioned_reference_outputs(self):
        spec = json.loads(Path(__file__).with_name('reference_studies').joinpath('reversal-detector-2026-12-04-inputs.json').read_text())
        self.assertEqual(len(execute(spec)), len(spec['cases']))
        self.assertEqual(len(replay('reversal-detector-2026-12-04')), len(spec['cases']))


if __name__ == '__main__':
    unittest.main()
