"""GF-M04 (#117): the registered information cutoff of the rolling-origin evaluation.

The issue asks that the information cutoff be registered before statistical execution. yield-curve-evaluation-1.1.0
requires the field but never compares it with the curves it scores. These tests pin that historical behaviour (the
pinned producer is not edited) and check that yield-curve-evaluation-1.2.0 refuses any scored origin published at or
before the cutoff, while leaving every 1.1.0 number and refusal unchanged when the cutoff is respected.
"""
import copy
import hashlib
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant import yield_curve
from gefi_quant.yield_curve import rolling_forecast as rolling_110
from gefi_quant.yield_curve_evaluation_120 import EVALUATION_VERSION, rolling_forecast as rolling_120
from test_yield_curve import rolling

# yield-curve-1.0.0's declaration pins these bytes; the successor must not edit them.
PINNED_PRODUCER_SHA256 = '355c986481bc9c4d4b0c06c85b0a213cdb26ea548884485e57288f9cfde23c8f'


def with_cutoff(value, **changes):
    c = rolling(**changes)
    c['registration']['informationCutoff'] = value
    return c


class InformationCutoffTests(unittest.TestCase):
    def assertRefused(self, c, code, field):
        with self.assertRaises(NumericalError) as raised:
            rolling_120(c)
        self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

    def test_pinned_110_producer_is_unchanged(self):
        self.assertEqual(hashlib.sha256(Path(yield_curve.__file__).read_bytes()).hexdigest(), PINNED_PRODUCER_SHA256)

    def test_110_ignores_the_cutoff_historical_behaviour(self):
        # Origins are curves 2..4 (2024-03..05, published on the 28th at 21:00 UTC). A cutoff after every origin is
        # still accepted and scored by 1.1.0. This is the defect the successor closes; 1.1.0 is not changed.
        late = with_cutoff('2024-12-31T00:00:00Z')
        self.assertEqual(rolling_110(late)['origins'], 3)
        self.assertEqual(rolling_110(late)['byTenor'], rolling_110(rolling())['byTenor'])

    def test_respected_cutoff_reproduces_110_exactly(self):
        for cutoff in ['2024-02-28T00:00:00Z', '2024-03-28T20:59:59Z']:
            c = with_cutoff(cutoff)
            before = copy.deepcopy(c)
            new, old = rolling_120(c), rolling_110(copy.deepcopy(c))
            with self.subTest(cutoff=cutoff):
                self.assertEqual(c, before)
                self.assertEqual(new['evaluationVersion'], EVALUATION_VERSION)
                self.assertEqual(old['evaluationVersion'], 'yield-curve-evaluation-1.1.0')
                self.assertEqual({**new, 'evaluationVersion': old['evaluationVersion']}, old)

    def test_origin_at_or_before_the_cutoff_is_refused(self):
        # The cutoff boundary is exclusive: an origin published exactly at the cutoff was available to the registrant.
        cases = [
            ('first origin exactly at cutoff', '2024-03-28T21:00:00Z', 'curves.2.asOf'),
            ('first origin one second before cutoff', '2024-03-28T21:00:01Z', 'curves.2.asOf'),
            ('cutoff after every origin', '2024-12-31T00:00:00Z', 'curves.2.asOf'),
        ]
        for name, cutoff, field in cases:
            with self.subTest(name):
                self.assertRefused(with_cutoff(cutoff), 'HOLDOUT_BEFORE_CUTOFF', field)

    def test_only_scored_origins_are_bound_by_the_cutoff(self):
        # Training-only history (curves 0..1) may be published before the cutoff, and the final curve is only an
        # outcome (horizon 1), so its position is governed by THRESHOLD_AFTER_OUTCOME, not by the cutoff.
        c = with_cutoff('2024-03-01T00:00:00Z')
        self.assertEqual(rolling_120(c)['origins'], 3)
        c = with_cutoff('2024-03-01T00:00:00Z', n=8)
        c['horizonMonths'] = 2
        self.assertEqual(rolling_120(c)['origins'], 4)
        c['registration']['informationCutoff'] = '2024-06-28T21:00:00Z'  # last scored origin (index 5) at the cutoff
        self.assertRefused(c, 'HOLDOUT_BEFORE_CUTOFF', 'curves.2.asOf')

    def test_110_refusals_keep_their_precedence(self):
        c = with_cutoff('2024-12-31T00:00:00Z')
        c['registration']['registeredAt'] = '2024-05-01T00:00:00Z'
        self.assertRefused(c, 'THRESHOLD_AFTER_OUTCOME', 'registration.registeredAt')
        c = with_cutoff('not-a-time')
        self.assertRefused(c, 'INVALID_TIMESTAMP', 'registration.informationCutoff')
        c = with_cutoff('2024-12-31T00:00:00Z')
        c['curves'][1]['asOf'] = '2024-03-28T21:00:00Z'
        self.assertRefused(c, 'CURVE_AVAILABILITY_ORDER', 'curves.2.asOf')


if __name__ == '__main__':
    unittest.main()
