import unittest
from gefi_quant.latency_probe import measure, _rank, MAX_REPETITIONS
from gefi_quant.cash import NumericalError


class LatencyProbeTests(unittest.TestCase):
    def test_nearest_rank_percentiles_hand_computed(self):
        s = list(range(1, 21))  # 20 samples: p50 -> ceil(10) = 10th, p95 -> ceil(19) = 19th, p99 -> ceil(19.8) = 20th
        self.assertEqual((_rank(s, 50), _rank(s, 95), _rank(s, 99)), (10, 19, 20))
        self.assertEqual(_rank([7], 95), 7)

    def test_structure_and_ordering_without_asserting_timings(self):
        r = measure(lambda x: sum(range(x)), [10, 100], repetitions=5)
        self.assertEqual(r['samples'], 10)
        self.assertEqual(r['measurementKind'], 'environment_dependent_wall_clock')
        self.assertFalse(r['truncatedAtComputeBound'])
        self.assertLessEqual(r['minNs'], r['p50Ns'])
        self.assertLessEqual(r['p50Ns'], r['p95Ns'])
        self.assertLessEqual(r['p95Ns'], r['p99Ns'])
        self.assertLessEqual(r['p99Ns'], r['maxNs'])
        self.assertIn('python', r['environment'])

    def test_bounds_rejected(self):
        for kwargs, code in (({'repetitions': 0}, 'REPETITION_RANGE'),
                             ({'repetitions': MAX_REPETITIONS + 1}, 'REPETITION_RANGE'),
                             ({'repetitions': 1, 'warmup': 11}, 'WARMUP_RANGE')):
            with self.assertRaises(NumericalError) as e:
                measure(lambda x: x, [1], **kwargs)
            self.assertEqual(e.exception.code, code)
        with self.assertRaises(NumericalError) as e:
            measure(lambda x: x, [], 1)
        self.assertEqual(e.exception.code, 'LATENCY_INPUTS')


if __name__ == '__main__':
    unittest.main()
