import copy
import unittest
from unittest.mock import patch

import gfm_experiments as gfm

EXPERIMENT = 'GF-M86'


def broken_runner(mutate):
    real = gfm.Runner.__init__

    def init(self, spec):
        real(self, spec)
        model = self.function

        def wrong(data):
            out = copy.deepcopy(model(data))
            if 'reserve' in out:
                mutate(out)
            return out
        self.function = wrong
    return patch.object(gfm.Runner, '__init__', init)


class GfM86Tests(unittest.TestCase):
    def test_registered_outcome_and_populated_criteria(self):
        report = gfm.run_experiment(EXPERIMENT)
        protocol, digest = gfm.load_protocol(EXPERIMENT)
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        self.assertEqual(report['protocolSha256'], digest)
        metrics = {m['id']: m for m in report['metrics']}
        for criterion in protocol['criteria']:
            self.assertGreater(metrics[criterion['metricId']]['denominator'], 0, criterion['id'])
        for name in ('stress-model-calibration', 'historical-incident-detection'):
            self.assertIsNone(metrics[name]['value'])

    def test_shifted_deviation_and_retained_thin_quote_fail(self):
        def mutate(out):
            if out['computationStatus'] == 'computed_observed':
                out['deviationBps'] = {'numerator': str(int(out['deviationBps']['numerator']) + 1), 'denominator': out['deviationBps']['denominator']}
            for row in out['venueDecisions']:
                if row['decision'] == 'excluded_thin_depth':
                    row['decision'] = 'eligible'
        with broken_runner(mutate):
            report = gfm.run_experiment(EXPERIMENT)
        self.assertEqual(report['status'], 'failed')
        self.assertEqual(report['criterionOutcomes']['reference-conversion-residual-max'], 'failed')
        self.assertEqual(report['criterionOutcomes']['venue-eligibility-mismatch-count'], 'failed')

    def test_suppressed_alerts_that_notify_and_outage_resolution_fail(self):
        def mutate(out):
            alert = out['alert']
            if alert['action'] == 'continue_suppressed':
                alert['notify'] = True
            if alert['action'] == 'data_unavailable_alert_held':
                alert['action'] = 'resolve'
        with broken_runner(mutate):
            report = gfm.run_experiment(EXPERIMENT)
        self.assertEqual(report['criterionOutcomes']['duplicate-notification-count'], 'failed')
        self.assertEqual(report['criterionOutcomes']['outage-silent-resolution-count'], 'failed')


if __name__ == '__main__':
    unittest.main()
