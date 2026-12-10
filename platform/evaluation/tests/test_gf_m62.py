import copy
import unittest
from unittest.mock import patch

import gfm_experiments as gfm


def outcomes_with(corrupt):
    """Run GF-M62 with the engine's output passed through `corrupt` (the measure must catch it)."""
    real = gfm.Runner.__init__

    def broken(self, spec):
        real(self, spec)
        model = self.function

        def wrapped(data):
            out = model(data)
            return corrupt(copy.deepcopy(out)) if out.get('cycles') else out
        self.function = wrapped
    with patch.object(gfm.Runner, '__init__', broken):
        return gfm.run_experiment('GF-M62')


class GfM62Tests(unittest.TestCase):
    def test_registered_outcome_and_unavailable_market_metrics(self):
        report = gfm.run_experiment('GF-M62')
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        metrics = {m['id']: m for m in report['metrics']}
        self.assertEqual(metrics['reference-check-agreement']['value'], 25)
        self.assertEqual(metrics['opportunity-breakeven-fee-grid-bps']['value'], 44)
        self.assertEqual(metrics['opportunity-latency-headroom']['value'], 400)
        for name in ('market-opportunity-rate', 'market-net-after-cost-margin', 'market-delay-sensitivity'):
            self.assertIsNone(metrics[name]['value'])
            self.assertEqual(report['unavailableMetrics'][name]['source'], 'protocol')

    def test_a_wrong_margin_fails_the_economics_criterion(self):
        def corrupt(out):
            out['cycles'][0]['netBps']['exact']['numerator'] = str(int(out['cycles'][0]['netBps']['exact']['numerator']) + 1)
            return out
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['cycle-economics-mismatch-count'], 'failed')
        self.assertEqual(report['status'], 'failed')

    def test_a_stale_cycle_reported_as_an_opportunity_fails_classification(self):
        def corrupt(out):
            for cycle in out['cycles']:
                if cycle['status'] == 'rejected_stale_quote':
                    cycle['status'], cycle['staleQuoteIds'] = 'opportunity', []
            return out
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['classification-mismatch-count'], 'failed')

    def test_a_synthesised_inverse_cycle_fails_enumeration(self):
        def corrupt(out):
            extra = copy.deepcopy(out['cycles'][0])
            extra['path'] = [extra['path'][0], 'JPY', extra['path'][2], extra['path'][0]]
            out['cycles'].append(extra)
            return out
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['cycle-enumeration-mismatch-count'], 'failed')


if __name__ == '__main__':
    unittest.main()
