import copy
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import gfm_experiments as gfm  # noqa: E402

EXPERIMENTS = ['GF-M31', 'GF-M32', 'GF-M38', 'GF-M46', 'GF-M47', 'GF-M48', 'GF-M49']
# Registered population sizes: reference cases plus the declared perturbation grid.
EXECUTIONS = {'GF-M31': 12, 'GF-M32': 15, 'GF-M38': 12, 'GF-M46': 16, 'GF-M47': 11, 'GF-M48': 17, 'GF-M49': 13}


def bump(container, key, by=1):
    container[key] = str(int(container[key]) + by)


def corrupting(mutate):
    """A Runner.__init__ replacement whose producer output is corrupted by ``mutate`` when it applies."""
    real = gfm.Runner.__init__

    def broken(self, spec):
        real(self, spec)
        model = self.function

        def wrong(data):
            out = copy.deepcopy(model(data))
            if 'errorCode' not in out:
                mutate(out)
            return out
        self.function = wrong
    return broken


class VentureExperimentTests(unittest.TestCase):
    def test_every_venture_experiment_passes_its_preregistered_criteria(self):
        for experiment in EXPERIMENTS:
            with self.subTest(experiment=experiment):
                report = gfm.run_experiment(experiment)
                protocol, digest = gfm.load_protocol(experiment)
                self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
                self.assertEqual(report['protocolSha256'], digest)
                self.assertEqual(report['population']['modelExecutions'], EXECUTIONS[experiment])
                registered = {c['metricId'] for c in protocol['criteria']} | {d['metricId'] for d in protocol['descriptiveMetrics']}
                self.assertEqual({m['id'] for m in report['metrics']}, registered)
                for criterion in protocol['criteria']:
                    measured = next(m for m in report['metrics'] if m['id'] == criterion['metricId'])
                    self.assertEqual(measured['unit'], criterion['unit'])
                    self.assertGreater(measured['denominator'], 0, criterion['id'])

    def test_broken_models_fail_the_matching_invariant(self):
        def first_computed_vc(out):
            if out.get('computationStatus') == 'computed':
                bump(out, 'impliedPreMoneyMinor')

        def first_dso(out):
            dso = out['periods'][0]['ratios']['dso']
            if dso['status'] == 'finite':
                dso['numerator'] = str(int(dso['numerator']) + 1)
        broken = [
            ('GF-M31', lambda o: bump(o['periods'][0], 'closingCashMinor'), 'cash-roll-forward-residual-max'),
            ('GF-M31', lambda o: o['periods'][-1]['cohorts'][0].update(customers=o['periods'][-1]['cohorts'][0]['customers'] + 1), 'cohort-retention-violation-count'),
            ('GF-M32', first_computed_vc, 'pre-plus-investment-residual-max'),
            ('GF-M38', lambda o: bump(o['hiringCostByPeriodMinor'], 0), 'hiring-proration-residual-max'),
            ('GF-M38', lambda o: o['projection'].update(thresholdCrossing={'status': 'not_reached', 'date': None, 'pointIndex': None}), 'crossing-logic-violation-count'),
            ('GF-M46', lambda o: bump(o['periods'][0], 'noiMinor'), 'noi-definition-residual-max'),
            ('GF-M47', lambda o: bump(o['cashFlows'][0], 'buyCostMinor'), 'cash-flow-construction-mismatch-count'),
            ('GF-M48', lambda o: bump(o['periods'][0]['facilities'][0], 'accruedInterestMinor'), 'accrual-residual-max'),
            ('GF-M48', lambda o: bump(o['periods'][0]['facilities'][-1], 'sweepPrincipalPaidMinor'), 'repayment-order-violation-count'),
            ('GF-M49', first_dso, 'period-length-conversion-residual-max'),
            ('GF-M49', lambda o: bump(o['periods'][0]['closing'], 'payablesMinor'), 'balance-roll-forward-residual-max'),
        ]
        for experiment, mutate, criterion in broken:
            with self.subTest(experiment=experiment, criterion=criterion):
                with patch.object(gfm.Runner, '__init__', corrupting(mutate)):
                    report = gfm.run_experiment(experiment)
                self.assertEqual(report['criterionOutcomes'][criterion], 'failed')
                self.assertEqual(report['status'], 'failed')


if __name__ == '__main__':
    unittest.main()
