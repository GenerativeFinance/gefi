import copy
import unittest
from unittest.mock import patch

import gfm_experiments as gfm


def broken_runner(mutate):
    real = gfm.Runner.__init__

    def broken(self, spec):
        real(self, spec)
        model = self.function

        def wrapped(data):
            out = model(data)
            if out.get('cohorts'):
                out = copy.deepcopy(out)
                mutate(data, out)
            return out
        self.function = wrapped
    return broken


class GfM92Tests(unittest.TestCase):
    def test_registered_outcome_and_populations(self):
        report = gfm.run_experiment('GF-M92')
        protocol, _ = gfm.load_protocol('GF-M92')
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        metrics = {m['id']: m for m in report['metrics']}
        for criterion in protocol['criteria']:
            self.assertGreater(metrics[criterion['metricId']]['denominator'], 0, criterion['id'])
        self.assertEqual(metrics['additional-study-check-agreement']['denominator'], 22)
        self.assertEqual(metrics['runoff-error-paid-chain-ladder']['denominator'], 15)
        for metric in protocol['descriptiveMetrics']:
            missing = metrics[metric['metricId']]['value'] is None
            self.assertEqual(missing, 'availability' in metric, metric['metricId'])

    def test_overstated_ultimate_breaks_reserve_reconciliation(self):
        def mutate(data, out):
            for cohort in out['cohorts']:
                if cohort['status'] == 'computed_provisional':
                    cohort['ultimateMinor'] = str(int(cohort['ultimateMinor']) + 1)
                    cohort['outstandingMinor'] = str(int(cohort['outstandingMinor']) + 1)
                    cohort['ibnrMinor'] = str(int(cohort['ibnrMinor']) + 1)
        with patch.object(gfm.Runner, '__init__', broken_runner(mutate)):
            report = gfm.run_experiment('GF-M92')
        self.assertEqual(report['status'], 'failed')
        self.assertEqual(report['criterionOutcomes']['reserve-reconciliation-residual-max'], 'failed')

    def test_missing_cell_filled_with_zero_breaks_conversion(self):
        def mutate(data, out):
            for cohort in out['cohorts']:
                cohort['incrementalMinor'] = ['0' if v is None else v for v in cohort['incrementalMinor']]
        with patch.object(gfm.Runner, '__init__', broken_runner(mutate)):
            report = gfm.run_experiment('GF-M92')
        self.assertEqual(report['criterionOutcomes']['conversion-mismatch-count'], 'failed')

    def test_accepting_undocumented_recovery_fails(self):
        real = gfm.Runner.__init__

        def broken(self, spec):
            real(self, spec)
            model = self.function

            def lenient(data):
                if data.get('triangle') == [['100', '90', '120'], ['200', '220', None], ['300', None, None]] and not data['recoveries']:
                    data = dict(data, recoveries=[{'accidentYear': 2023, 'developmentMonth': 24, 'amountMinor': '10', 'authorId': 'a',
                                                   'sourceId': 's', 'rationale': 'injected'}])
                return model(data)
            self.function = lenient
        with patch.object(gfm.Runner, '__init__', broken):
            report = gfm.run_experiment('GF-M92')
        self.assertEqual(report['criterionOutcomes']['recovery-documentation-violation-count'], 'failed')


if __name__ == '__main__':
    unittest.main()
