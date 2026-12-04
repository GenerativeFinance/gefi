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
            if mutate and 'cells' in out:
                out = copy.deepcopy(out)
                mutate(out)
            return out
        self.function = wrong
    return patch.object(gfm.Runner, '__init__', init)


def strip_forbidden(data):
    forbidden = set(data['ratingPolicy']['forbiddenFactors'])
    data['ratingPolicy']['ratingFactors'] = [f for f in data['ratingPolicy']['ratingFactors'] if f not in forbidden]
    for cell in data['cells']:
        cell['factors'] = {k: v for k, v in cell['factors'].items() if k not in forbidden}
    return data


class GfM91Tests(unittest.TestCase):
    def test_registered_outcome_and_nonempty_populations(self):
        report = gfm.run_experiment('GF-M91')
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        protocol, _ = gfm.load_protocol('GF-M91')
        metrics = {m['id']: m for m in report['metrics']}
        for criterion in protocol['criteria']:
            self.assertGreater(metrics[criterion['metricId']]['denominator'], 0, criterion['id'])
        for item in protocol['descriptiveMetrics']:
            if 'availability' in item:
                self.assertIsNone(metrics[item['metricId']]['value'])

    def test_unbalanced_premium_decomposition_fails(self):
        def shift(out):
            for row in out['cells']:
                if row.get('components'):
                    row['components']['riskMargin'] = {'numerator': '1', 'denominator': '1'}
        with broken_runner(shift):
            report = gfm.run_experiment('GF-M91')
        self.assertEqual(report['status'], 'failed')
        self.assertEqual(report['criterionOutcomes']['premium-decomposition-residual-max'], 'failed')

    def test_wrong_exposure_basis_fails(self):
        def act360(out):
            for row in out['cells']:
                value = gfm.rational(row['earnedExposureYears']) * 365 / 360
                row['earnedExposureYears'] = {'numerator': str(value.numerator), 'denominator': str(value.denominator)}
        with broken_runner(act360):
            report = gfm.run_experiment('GF-M91')
        self.assertEqual(report['criterionOutcomes']['exposure-normalisation-residual-max'], 'failed')

    def test_engine_silently_dropping_forbidden_factor_fails_policy(self):
        with broken_runner(before=strip_forbidden):
            report = gfm.run_experiment('GF-M91')
        self.assertEqual(report['criterionOutcomes']['forbidden-feature-policy-violation-count'], 'failed')


if __name__ == '__main__':
    unittest.main()
