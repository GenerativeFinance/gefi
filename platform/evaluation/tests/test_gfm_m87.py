import copy
import unittest
from unittest.mock import patch

import gfm_experiments as gfm


def broken_runner(mutate=None, before=None):
    real = gfm.Runner.__init__

    def init(self, spec):
        real(self, spec)
        model = self.function

        def wrong(data):
            out = model(before(copy.deepcopy(data)) if before else data)
            if mutate and str(out.get('computationStatus', '')).startswith('computed'):
                out = copy.deepcopy(out)
                mutate(out)
            return out
        self.function = wrong
    return patch.object(gfm.Runner, '__init__', init)


class GfM87Tests(unittest.TestCase):
    def test_registered_outcome_and_nonempty_populations(self):
        report = gfm.run_experiment('GF-M87')
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        protocol, _ = gfm.load_protocol('GF-M87')
        metrics = {m['id']: m for m in report['metrics']}
        for criterion in protocol['criteria']:
            self.assertGreater(metrics[criterion['metricId']]['denominator'], 0, criterion['id'])
        self.assertEqual(metrics['synthetic-incident-detection-recall']['denominator'], 6)
        for item in protocol['descriptiveMetrics']:
            if 'availability' in item:
                self.assertIsNone(metrics[item['metricId']]['value'])

    def test_upgrade_ignored_by_assessment_status_fails(self):
        def keep_current(out):
            for a in out['dimensions']['smart_contract']['assessments']:
                if a['status'] == 'invalidated_code_changed_requires_review':
                    a['status'] = 'current'
        with broken_runner(keep_current):
            report = gfm.run_experiment('GF-M87')
        self.assertEqual(report['status'], 'failed')
        self.assertEqual(report['criterionOutcomes']['stale-assessment-invalidation-violation-count'], 'failed')

    def test_security_assurance_claim_and_averaged_away_floor_fail(self):
        def assure(out):
            out['composite']['isSecurityAssurance'] = True
        with broken_runner(assure):
            report = gfm.run_experiment('GF-M87')
        self.assertEqual(report['criterionOutcomes']['false-assurance-count'], 'failed')

    def test_ignored_incidents_fail_synthetic_recall(self):
        with broken_runner(before=lambda d: dict(d, incidents=[]) if d.get('incidents') else d):
            report = gfm.run_experiment('GF-M87')
        self.assertEqual(report['criterionOutcomes']['synthetic-incident-detection-recall'], 'failed')


if __name__ == '__main__':
    unittest.main()
