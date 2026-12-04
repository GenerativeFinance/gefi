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
            mutate(out)
            return out
        self.function = wrong
    return patch.object(gfm.Runner, '__init__', init)


class GfM89Tests(unittest.TestCase):
    def test_report_outcome_and_population(self):
        report = gfm.run_experiment('GF-M89')
        protocol, _ = gfm.load_protocol('GF-M89')
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        for criterion in protocol['criteria']:
            measured = next(m for m in report['metrics'] if m['id'] == criterion['metricId'])
            self.assertGreater(measured['denominator'], 0, criterion['id'])
        for id in ('market-heldout-error', 'realised-volatility-forecast-error'):
            self.assertIsNone(next(m for m in report['metrics'] if m['id'] == id)['value'])

    def test_wrong_interpolated_total_variance_fails(self):
        def shift(out):
            for row in out.get('queryResults', []):
                if row.get('totalVarianceExact'):
                    row['totalVarianceExact'] = dict(row['totalVarianceExact'], numerator=str(int(row['totalVarianceExact']['numerator']) + 1))
                    return
        with broken_runner(shift):
            report = gfm.run_experiment('GF-M89')
        self.assertEqual(report['status'], 'failed')
        self.assertEqual(report['criterionOutcomes']['interpolation-mismatch-count'], 'failed')

    def test_biased_implied_volatility_fails_recovery(self):
        def bias(out):
            for row in out.get('quotes', []):
                if row.get('impliedVolatility') is not None:
                    row['impliedVolatility'] += 1e-8
        with broken_runner(bias):
            report = gfm.run_experiment('GF-M89')
        self.assertEqual(report['criterionOutcomes']['known-volatility-recovery-error-max'], 'failed')


if __name__ == '__main__':
    unittest.main()
