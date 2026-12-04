import copy
import unittest
from unittest.mock import patch

import gfm_experiments as gfm


def broken_runner(mutate):
    real = gfm.Runner.__init__

    def init(self, spec):
        real(self, spec)
        model = self.function

        def wrong(data):
            out = copy.deepcopy(model(data))
            if 'terminal' in out:
                mutate(data, out)
            return out
        self.function = wrong
    return patch.object(gfm.Runner, '__init__', init)


class GfM88Tests(unittest.TestCase):
    def test_report_outcome_and_population(self):
        report = gfm.run_experiment('GF-M88')
        protocol, _ = gfm.load_protocol('GF-M88')
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        for criterion in protocol['criteria']:
            measured = next(m for m in report['metrics'] if m['id'] == criterion['metricId'])
            self.assertGreater(measured['denominator'], 0, criterion['id'])
        unavailable = next(m for m in report['metrics'] if m['id'] == 'market-calibration-error')
        self.assertIsNone(unavailable['value'])

    def test_drifting_zero_volatility_path_fails(self):
        def drift(data, out):
            if all(s['annualVolatilityPpm'] == 0 for s in data['states']):
                out['meanPath'] = [[v * (1 + 1e-6) for v in row] for row in out['meanPath']]
        with broken_runner(drift):
            report = gfm.run_experiment('GF-M88')
        self.assertEqual(report['status'], 'failed')
        self.assertEqual(report['criterionOutcomes']['zero-volatility-violation-count'], 'failed')

    def test_biased_terminal_mean_fails_the_moment_tolerance(self):
        def bias(data, out):
            for state in out['terminal']:
                state['terminalMean'] += 3.0
        with broken_runner(bias):
            report = gfm.run_experiment('GF-M88')
        self.assertEqual(report['criterionOutcomes']['moment-tolerance-violation-count'], 'failed')


if __name__ == '__main__':
    unittest.main()
