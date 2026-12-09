import copy
import unittest
from unittest.mock import patch

import gfm_experiments as gfm


def outcomes_with(corrupt):
    """Run GF-M65 with each computed variant passed through `corrupt` (the measure must catch it)."""
    real = gfm.Runner.__init__

    def broken(self, spec):
        real(self, spec)
        model = self.function

        def wrapped(data):
            out = model(data)
            if out.get('computationStatus') == 'computed_provisional':
                out = copy.deepcopy(out)
                out['variants'] = [corrupt(v) for v in out['variants']]
            return out
        self.function = wrapped
    with patch.object(gfm.Runner, '__init__', broken):
        return gfm.run_experiment('GF-M65')


def bump(number, delta):
    number['exact']['numerator'] = str(int(number['exact']['numerator']) + delta * int(number['exact']['denominator']))
    return number


class GfM65Tests(unittest.TestCase):
    def test_registered_outcome_and_unavailable_market_metrics(self):
        report = gfm.run_experiment('GF-M65')
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        metrics = {m['id']: m for m in report['metrics']}
        self.assertEqual(metrics['reference-check-agreement']['value'], 10)
        self.assertEqual(metrics['boundary-touch-minus-through-fills']['value'], 2)
        for name in ('market-fill-rate', 'market-adverse-selection', 'market-realized-pnl'):
            self.assertIsNone(metrics[name]['value'])
            self.assertEqual(report['unavailableMetrics'][name]['source'], 'protocol')

    def test_a_dropped_fill_fails_the_fill_replay(self):
        def corrupt(variant):
            variant['fills'] = variant['fills'][1:]
            return variant
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['fill-replay-mismatch-count'], 'failed')
        self.assertEqual(report['status'], 'failed')

    def test_a_cash_error_fails_accounting(self):
        def corrupt(variant):
            bump(variant['finalCash'], 1)
            return variant
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['accounting-mismatch-count'], 'failed')

    def test_a_quote_off_its_rounding_fails_the_formula(self):
        def corrupt(variant):
            if variant['quotes']:
                variant['quotes'][0]['price']['exact']['numerator'] = str(int(variant['quotes'][0]['price']['exact']['numerator']) - 1)
            return variant
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['quote-formula-mismatch-count'], 'failed')

    def test_a_wrong_quote_state_fails_the_lifecycle(self):
        def corrupt(variant):
            for quote in variant['quotes']:
                if quote['state'] == 'unfilled_at_end':
                    quote['state'] = 'cancelled'
            return variant
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['quote-lifecycle-mismatch-count'], 'failed')


if __name__ == '__main__':
    unittest.main()
