from copy import deepcopy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.vendor_risk import replay_incidents
from gefi_quant.vendor_risk_replay_maturity import replay_mature_incidents
from test_vendor_risk import inc, replay_config


def config():
    return dict(labelSnapshotId='synthetic-release-1', evidenceAsOf='2026-03-15',
                outcomesCompleteThrough='2026-03-03', replay=replay_config())


class VendorReplayMaturityTests(unittest.TestCase):
    def test_pending_checkpoint_is_not_counted_as_a_false_positive(self):
        c = config()
        result = replay_mature_incidents(c)
        self.assertEqual(result['matureCheckpoints'], ['2026-01-01', '2026-02-01'])
        self.assertEqual(result['pendingCheckpoints'], [
            {'checkpoint': '2026-03-01', 'requiredThrough': '2026-03-31', 'reason': 'OUTCOME_WINDOW_NOT_MATURE'}])
        model = result['replay']['policies']['model']
        self.assertEqual((model['truePositiveAlerts'], model['alerts']), (1, 2))
        self.assertEqual(model['alertPrecision'], {'numerator': '1', 'denominator': '2'})
        legacy = replay_incidents(c['replay'])['policies']['model']
        self.assertEqual(legacy['alertPrecision'], {'numerator': '1', 'denominator': '3'})

    def test_label_reporting_after_the_freeze_does_not_change_the_replay(self):
        c = config()
        base = replay_mature_incidents(c)
        mutated = deepcopy(c)
        mutated['replay']['incidents'].append(inc('future-backfill', 'A', '2026-02-15', '2026-03-16', 'material'))
        after = replay_mature_incidents(mutated)
        self.assertEqual(after['replay'], base['replay'])
        mutated['replay']['incidents'][-1]['reportedOn'] = '2026-03-15'
        known = replay_mature_incidents(mutated)
        self.assertEqual(known['replay']['policies']['model']['alertPrecision'], {'numerator': '1', 'denominator': '1'})
        self.assertEqual(known['replay']['perCheckpoint'], [
            # Same actions, one additional unpublished report at each checkpoint.
            {**row, 'withheld': {**row['withheld'],
                                'incidentsReportedAfterAsOf': row['withheld']['incidentsReportedAfterAsOf'] + 1}}
            for row in base['replay']['perCheckpoint']])

    def test_none_mature_withholds_metrics_and_future_completeness_fails(self):
        c = config()
        c['outcomesCompleteThrough'] = '2026-01-30'
        result = replay_mature_incidents(c)
        self.assertEqual(result['status'], 'inconclusive_no_mature_checkpoints')
        self.assertEqual(len(result['pendingCheckpoints']), 3)
        self.assertIsNone(result['replay'])
        c['outcomesCompleteThrough'] = '2026-03-16'
        with self.assertRaisesRegex(NumericalError, 'FUTURE_OUTCOME_COMPLETENESS'):
            replay_mature_incidents(c)

    def test_full_maturity_retains_the_original_known_case_scores(self):
        c = config()
        c['outcomesCompleteThrough'] = '2026-03-31'
        c['evidenceAsOf'] = '2026-04-01'
        self.assertEqual(replay_mature_incidents(c)['replay'], replay_incidents(c['replay']))
