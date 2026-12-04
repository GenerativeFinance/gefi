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
            if out.get('computationStatus') in ('computed_provisional', 'infeasible_scenario_constraints'):
                out = copy.deepcopy(out)
                mutate(out)
            return out
        self.function = wrapped
    return broken


class GfM90Tests(unittest.TestCase):
    def test_registered_outcome_and_populations(self):
        report = gfm.run_experiment('GF-M90')
        protocol, _ = gfm.load_protocol('GF-M90')
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        metrics = {m['id']: m for m in report['metrics']}
        for criterion in protocol['criteria']:
            self.assertGreater(metrics[criterion['metricId']]['denominator'], 0, criterion['id'])
        for metric in protocol['descriptiveMetrics']:
            missing = metrics[metric['metricId']]['value'] is None
            self.assertEqual(missing, 'availability' in metric, metric['metricId'])

    def test_overstated_closing_assets_break_balance_conservation(self):
        def mutate(out):
            for res in out['scenarios']:
                res['periods'][-1]['closingAssetsMinor'] = str(int(res['periods'][-1]['closingAssetsMinor']) + 1)
        with patch.object(gfm.Runner, '__init__', broken_runner(mutate)):
            report = gfm.run_experiment('GF-M90')
        self.assertEqual(report['status'], 'failed')
        self.assertEqual(report['criterionOutcomes']['balance-conservation-residual-max'], 'failed')

    def test_spent_restricted_cash_breaks_maturity_availability(self):
        def mutate(out):
            for res in out['scenarios']:
                account = next(iter(res['periods'][-1]['accounts'].values()))
                account['restrictedMinor'] = str(int(account['restrictedMinor']) + 1)
        with patch.object(gfm.Runner, '__init__', broken_runner(mutate)):
            report = gfm.run_experiment('GF-M90')
        self.assertEqual(report['criterionOutcomes']['maturity-availability-violation-count'], 'failed')

    def test_missed_floor_breaks_limit_enforcement(self):
        def mutate(out):
            if out['acceptedProposalIds']:
                for res in out['scenarios']:
                    for account in res['periods'][-1]['accounts'].values():
                        account['freeMinor'] = '0'
        with patch.object(gfm.Runner, '__init__', broken_runner(mutate)):
            report = gfm.run_experiment('GF-M90')
        self.assertEqual(report['criterionOutcomes']['limit-breach-count'], 'failed')


if __name__ == '__main__':
    unittest.main()
