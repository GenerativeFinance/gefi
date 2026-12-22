"""GF-M05 (#118): the registered information cutoff against the time holdout ("hold out ports and time periods").

commodity-flows-evaluation-1.0.0 requires `registration.informationCutoff` but never compares it with the holdout.
These tests pin that historical behaviour (the pinned producer is not edited) and check that
commodity-flows-evaluation-1.1.0 refuses a time holdout that starts at or before the cutoff, while reproducing every
1.0.0 number and refusal when the cutoff is respected.
"""
import copy
import hashlib
from pathlib import Path
import unittest

from gefi_quant import commodity_flows
from gefi_quant.cash import NumericalError
from gefi_quant.commodity_flows import evaluate_flows as evaluate_100
from gefi_quant.commodity_flows_evaluation_110 import EVALUATION_VERSION, evaluate_flows as evaluate_110
from test_commodity_flows import evaluation

# commodity-flow-interface-1.0.0's declaration pins these bytes; the successor must not edit them.
PINNED_PRODUCER_SHA256 = '5ade9d9e1a30eeb0a183dbc69d6cc000d83081a5af4fd70e65b2c524aa52ebe6'


def with_cutoff(value):
    c = evaluation()  # time holdout from 2024-W10, which starts Monday 2024-03-04T00:00:00Z
    c['registration']['informationCutoff'] = value
    return c


class CommodityInformationCutoffTests(unittest.TestCase):
    def assertRefused(self, c, code, field):
        with self.assertRaises(NumericalError) as raised:
            evaluate_110(c)
        self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

    def test_pinned_100_producer_is_unchanged(self):
        self.assertEqual(hashlib.sha256(Path(commodity_flows.__file__).read_bytes()).hexdigest(), PINNED_PRODUCER_SHA256)

    def test_100_ignores_the_cutoff_historical_behaviour(self):
        # A cutoff after every holdout week is still accepted and scored by 1.0.0; 1.0.0 is not changed.
        late = with_cutoff('2024-03-31T00:00:00Z')
        self.assertEqual(evaluate_100(late)['overall'], evaluate_100(evaluation())['overall'])

    def test_respected_cutoff_reproduces_100_exactly(self):
        for cutoff in ['2024-02-01T00:00:00Z', '2024-03-03T23:59:59Z']:
            c = with_cutoff(cutoff)
            before = copy.deepcopy(c)
            new, old = evaluate_110(c), evaluate_100(copy.deepcopy(c))
            with self.subTest(cutoff=cutoff):
                self.assertEqual(c, before)
                self.assertEqual(new['evaluationVersion'], EVALUATION_VERSION)
                self.assertEqual(old['evaluationVersion'], 'commodity-flows-evaluation-1.0.0')
                self.assertEqual({**new, 'evaluationVersion': old['evaluationVersion']}, old)

    def test_time_holdout_starting_at_or_before_the_cutoff_is_refused(self):
        for name, cutoff in [('cutoff exactly at the first holdout instant', '2024-03-04T00:00:00Z'),
                             ('cutoff inside the first holdout week', '2024-03-06T12:00:00Z'),
                             ('cutoff after every holdout week', '2024-03-31T00:00:00Z')]:
            with self.subTest(name):
                self.assertRefused(with_cutoff(cutoff), 'TIME_HOLDOUT_BEFORE_CUTOFF', 'holdout.fromWeek')

    def test_iso_week_boundaries_across_a_year_end(self):
        # 2026-W01 starts Monday 2025-12-29; 2026 has 53 ISO weeks and 2025 has 52.
        c = with_cutoff('2025-12-28T23:59:59Z')
        c['holdout']['fromWeek'] = '2026-W01'
        for r in c['rows']:
            r['week'] = {'2024-W05': '2025-W40', '2024-W08': '2025-W50'}.get(r['week'], '2026-W02')
            r['actualPublishedAt'] = '2026-04-01T00:00:00Z'
        self.assertEqual(evaluate_110(c)['evaluationVersion'], EVALUATION_VERSION)
        c['registration']['informationCutoff'] = '2025-12-29T00:00:00Z'
        self.assertRefused(c, 'TIME_HOLDOUT_BEFORE_CUTOFF', 'holdout.fromWeek')
        c['registration']['informationCutoff'] = '2024-01-01T00:00:00Z'
        c['holdout']['fromWeek'] = '2025-W53'  # syntactically valid, but 2025 has no week 53
        for r in c['rows']:
            if r['split'] == 'train':
                r['week'] = '2025-W40'
        with self.assertRaises(NumericalError) as raised:
            evaluate_110(c)
        self.assertEqual((raised.exception.code, raised.exception.field), ('INVALID_WEEK', 'holdout.fromWeek'))

    def test_100_refusals_keep_their_precedence(self):
        c = with_cutoff('2024-03-31T00:00:00Z')
        c['rows'][3].update(port='ningbo')
        self.assertRefused(c, 'HOLDOUT_LEAKAGE', 'rows.3')
        c = with_cutoff('2024-03-31T00:00:00Z')
        c['registration']['registeredAt'] = '2024-05-01T00:00:00Z'
        self.assertRefused(c, 'THRESHOLD_AFTER_OUTCOME', 'registration.registeredAt')
        self.assertRefused(with_cutoff('2024-03-31'), 'INVALID_TIMESTAMP', 'registration.informationCutoff')


if __name__ == '__main__':
    unittest.main()
