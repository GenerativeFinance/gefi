import copy
import unittest
from unittest.mock import patch

import gfm_experiments as gfm
from gefi_quant.reference_common import NumericalError


def outcomes_with(corrupt):
    """Run GF-M66 with the engine wrapped by `corrupt(model, data)` (the measure must catch it)."""
    real = gfm.Runner.__init__

    def broken(self, spec):
        real(self, spec)
        model = self.function
        self.function = lambda data: corrupt(model, data)
    with patch.object(gfm.Runner, '__init__', broken):
        return gfm.run_experiment('GF-M66')


def emitted(out):
    return [row for block in out.get('signalByDelay') or [] for row in block['samples'] if row['status'] == 'emitted']


def nudge(number, delta):
    number['exact']['numerator'] = str(int(number['exact']['numerator']) + delta * int(number['exact']['denominator']))
    number['value'] += delta


class GfM66Tests(unittest.TestCase):
    def test_registered_outcome_and_unavailable_market_metrics(self):
        report = gfm.run_experiment('GF-M66')
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        metrics = {m['id']: m for m in report['metrics']}
        self.assertEqual(metrics['reference-check-agreement']['value'], 19)
        # Non-vacuous populations: every invariant covered real rows.
        self.assertGreater(metrics['causal-window-mismatch-count']['denominator'], 500)
        self.assertGreater(metrics['arrival-mutation-unreliable-rows']['value'], 0)
        for name in ('market-predictive-loss', 'market-signal-calibration', 'market-signal-decay-by-latency',
                     'throughput-and-resource-use', 'queue-and-fill-model-uncertainty'):
            self.assertIsNone(metrics[name]['value'])
            self.assertEqual(report['unavailableMetrics'][name]['source'], 'protocol')

    def test_a_feature_that_reads_past_the_cutoff_fails_causality(self):
        def corrupt(model, data):
            out = model(data)
            last = max(m['timestampNs'] for m in data['messages'])
            for row in emitted(out):
                if last > row['observationCutoffNs']:
                    nudge(row['microprice'], 1)
            return out
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['causal-window-mismatch-count'], 'failed')

    def test_a_forecast_copied_from_the_label_fails_separation(self):
        def corrupt(model, data):
            out = model(data)
            for row in emitted(out):
                if row.get('label'):
                    row['label']['forecast'] = copy.deepcopy(row['label']['midChange'])
            return out
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['label-mismatch-count'], 'failed')

    def test_an_uncounted_duplicate_fails_the_replay_diagnostics(self):
        def corrupt(model, data):
            out = model(data)
            if out.get('replayDiagnostics', {}).get('duplicates'):
                out['replayDiagnostics']['duplicates'] -= 1
            return out
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['replay-diagnostic-mismatch-count'], 'failed')

    def test_size_dependent_microprice_fails_invariance(self):
        def corrupt(model, data):
            out = model(data)
            large = any(level['size'] >= 1000 for m in data['messages'] if m['type'] == 'snapshot' for level in m['bids'])
            for row in emitted(out) if large else []:
                nudge(row['microprice'], 1)
            return out
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['invariance-mismatch-count'], 'failed')

    def test_a_hawkes_log_likelihood_drift_fails(self):
        def corrupt(model, data):
            out = model(data)
            if out.get('hawkes'):
                out['hawkes']['logLikelihood'] += 1e-6
            return out
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['hawkes-mismatch-count'], 'failed')

    def test_silently_deduplicating_sample_times_fails_the_refusals(self):
        def corrupt(model, data):
            try:
                return model(data)
            except NumericalError as error:
                if error.code != 'SAMPLE_ORDER':
                    raise
                return model({**data, 'sampleTimesNs': sorted(set(data['sampleTimesNs']))})
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['controlled-refusal-mismatch-count'], 'failed')


if __name__ == '__main__':
    unittest.main()
