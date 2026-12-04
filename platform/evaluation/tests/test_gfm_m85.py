import copy
import unittest
from unittest.mock import patch

import gfm_experiments as gfm

EXPERIMENT = 'GF-M85'


def broken_runner(mutate):
    real = gfm.Runner.__init__

    def init(self, spec):
        real(self, spec)
        model = self.function

        def wrong(data):
            out = copy.deepcopy(model(data))
            if str(out.get('computationStatus', '')).startswith('computed'):
                mutate(out)
            return out
        self.function = wrong
    return patch.object(gfm.Runner, '__init__', init)


class GfM85Tests(unittest.TestCase):
    def test_registered_outcome_and_populated_criteria(self):
        report = gfm.run_experiment(EXPERIMENT)
        protocol, digest = gfm.load_protocol(EXPERIMENT)
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        self.assertEqual(report['protocolSha256'], digest)
        metrics = {m['id']: m for m in report['metrics']}
        for criterion in protocol['criteria']:
            self.assertGreater(metrics[criterion['metricId']]['denominator'], 0, criterion['id'])
        for name in ('real-world-label-precision-recall', 'real-world-false-positive-review-rate'):
            self.assertIsNone(metrics[name]['value'])

    def test_inflated_finalized_inbound_fails_reconciliation(self):
        def mutate(out):
            rec = out['inboundReconciliation']
            rec['finalizedInboundBaseUnits'] = str(int(rec['finalizedInboundBaseUnits']) + 1)
        with broken_runner(mutate):
            report = gfm.run_experiment(EXPERIMENT)
        self.assertEqual(report['status'], 'failed')
        self.assertEqual(report['criterionOutcomes']['exposure-reconciliation-residual-max'], 'failed')

    def test_wrong_path_bound_and_applied_stale_label_fail(self):
        def mutate(out):
            for dim in out['dimensions']:
                for source in dim['inbound']['sources']:
                    source['evidencePathUpperBoundBaseUnits'] = str(int(source['evidencePathUpperBoundBaseUnits']) + 1)
            for decision in out['labelDecisions']:
                if decision['status'] == 'excluded_stale':
                    decision['status'] = 'applied'
        with broken_runner(mutate):
            report = gfm.run_experiment(EXPERIMENT)
        self.assertEqual(report['criterionOutcomes']['evidence-path-violation-count'], 'failed')
        self.assertEqual(report['criterionOutcomes']['constructed-label-precision'], 'failed')


if __name__ == '__main__':
    unittest.main()
