import copy
import unittest
from unittest.mock import patch

import gfm_experiments as gfm


def outcomes_with(corrupt):
    """Run GF-M61 with every non-error output passed through `corrupt` (the measure must catch it)."""
    real = gfm.Runner.__init__

    def broken(self, spec):
        real(self, spec)
        model = self.function

        def wrapped(data):
            out = model(data)
            return corrupt(copy.deepcopy(out)) if isinstance(out, dict) and 'signalStatus' in out else out
        self.function = wrapped
    with patch.object(gfm.Runner, '__init__', broken):
        return gfm.run_experiment('GF-M61')


def bump(number):
    number['exact']['numerator'] = str(int(number['exact']['numerator']) + int(number['exact']['denominator']))
    return number


class GfM61Tests(unittest.TestCase):
    def test_registered_outcome_and_unavailable_market_metrics(self):
        report = gfm.run_experiment('GF-M61')
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        metrics = {m['id']: m for m in report['metrics']}
        self.assertEqual(metrics['reference-check-agreement']['value'], 36)
        self.assertEqual(metrics['reference-spread-percent']['value'], 1 / 24)
        self.assertEqual(metrics['failure-grid-breakevens-outside-unit-interval']['value'], 2)
        self.assertGreater(metrics['suspended-executions']['value'], 0)
        for name in ('market-deal-completion-rate', 'realised-spread-return', 'calibrated-completion-probability'):
            self.assertIsNone(metrics[name]['value'])
            self.assertEqual(report['unavailableMetrics'][name]['source'], 'protocol')

    def test_a_wrong_consideration_fails(self):
        def corrupt(out):
            if out['spread']:
                bump(out['spread']['considerationPerShare'])
            return out
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['consideration-mismatch-count'], 'failed')
        self.assertEqual(report['status'], 'failed')

    def test_a_wrong_breakeven_fails_the_scenarios(self):
        def corrupt(out):
            for row in out['scenarios']:
                if row['breakevenCompletionLevel']:
                    bump(row['breakevenCompletionLevel'])
            return out
        self.assertEqual(outcomes_with(corrupt)['criterionOutcomes']['scenario-mismatch-count'], 'failed')

    def test_a_leaked_future_event_fails_point_in_time(self):
        def corrupt(out):
            out['timeline'].append({'date': '2099-01-01', 'id': 'leak', 'kind': 'completion', 'sourceId': 'leak'})
            return out
        self.assertEqual(outcomes_with(corrupt)['criterionOutcomes']['point-in-time-violation-count'], 'failed')

    def test_a_dropped_suspension_reason_fails(self):
        def corrupt(out):
            if out['signalStatus'] == 'suspended':
                out['suspensionReasons'] = out['suspensionReasons'][1:]
            return out
        self.assertEqual(outcomes_with(corrupt)['criterionOutcomes']['suspension-mismatch-count'], 'failed')

    def test_a_wrong_annualisation_fails_the_spread(self):
        def corrupt(out):
            if out['spread']:
                bump(out['spread']['annualisedSpreadToExpectedClose'])
            return out
        self.assertEqual(outcomes_with(corrupt)['criterionOutcomes']['spread-mismatch-count'], 'failed')


if __name__ == '__main__':
    unittest.main()
