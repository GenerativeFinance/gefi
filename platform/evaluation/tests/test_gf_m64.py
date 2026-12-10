import copy
import unittest
from unittest.mock import patch

import gfm_experiments as gfm


def outcomes_with(corrupt):
    """Run GF-M64 with every computed output passed through `corrupt` (the measure must catch it)."""
    real = gfm.Runner.__init__

    def broken(self, spec):
        real(self, spec)
        model = self.function

        def wrapped(data):
            out = model(data)
            if out.get('computationStatus') == 'computed_provisional':
                out = corrupt(copy.deepcopy(out))
            return out
        self.function = wrapped
    with patch.object(gfm.Runner, '__init__', broken):
        return gfm.run_experiment('GF-M64')


def priced(out):
    return [row for row in out['quotes'] if row.get('modelPrice') is not None]


class GfM64Tests(unittest.TestCase):
    def test_registered_outcome_keeps_the_crossed_quote_failure(self):
        report = gfm.run_experiment('GF-M64')
        failed = {k for k, v in report['criterionOutcomes'].items() if v != 'passed'}
        # The producer excludes a crossed c90 row (code CROSSED_QUOTE) and still computes; the registered
        # expectation was a whole-request refusal. Kept as measured, not amended.
        self.assertEqual(failed, {'controlled-refusal-mismatch-count'})
        self.assertEqual(report['status'], 'failed')
        metrics = {m['id']: m for m in report['metrics']}
        self.assertEqual(metrics['controlled-refusal-mismatch-count']['value'], 1)
        self.assertEqual(metrics['reference-check-agreement']['value'], 18)
        self.assertEqual(metrics['fit-separation-mismatch-count']['value'], 0)
        for name in ('market-mispricing-frequency', 'realised-hedged-pnl', 'executable-edge'):
            self.assertIsNone(metrics[name]['value'])
            self.assertEqual(report['unavailableMetrics'][name]['source'], 'protocol')

    def test_a_model_price_off_by_a_cent_fails_the_price_check(self):
        def corrupt(out):
            for row in priced(out)[:1]:
                row['modelPrice'] += 0.01
            return out
        self.assertEqual(outcomes_with(corrupt)['criterionOutcomes']['model-price-mismatch-count'], 'failed')

    def test_a_put_delta_with_the_call_sign_fails_the_greeks(self):
        def corrupt(out):
            for row in priced(out):
                if row['id'].startswith('p') and row.get('greeks'):
                    row['greeks']['deltaForward'] = abs(row['greeks']['deltaForward'])
            return out
        self.assertEqual(outcomes_with(corrupt)['criterionOutcomes']['greeks-mismatch-count'], 'failed')

    def test_a_swapped_role_fails_the_fit_separation(self):
        def corrupt(out):
            for row in out['quotes'][:1]:
                row['role'] = 'holdout' if row.get('role') == 'calibration' else 'calibration'
            return out
        self.assertEqual(outcomes_with(corrupt)['criterionOutcomes']['fit-separation-mismatch-count'], 'failed')

    def test_an_rmse_beyond_the_residual_tolerance_fails_the_fit(self):
        def corrupt(out):
            if out['fit'].get('holdoutRmse') is not None:
                out['fit']['holdoutRmse'] += 1e-8
            return out
        self.assertEqual(outcomes_with(corrupt)['criterionOutcomes']['fit-separation-mismatch-count'], 'failed')

    def test_ignoring_costs_fails_the_classification(self):
        def corrupt(out):
            for row in priced(out):
                row['classification'] = row['classification'].replace('_not_surviving_costs', '')
            return out
        self.assertEqual(outcomes_with(corrupt)['criterionOutcomes']['classification-mismatch-count'], 'failed')


if __name__ == '__main__':
    unittest.main()
