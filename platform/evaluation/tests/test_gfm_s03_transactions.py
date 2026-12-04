import copy
import unittest
from unittest.mock import patch

import gfm_experiments as gfm

EXPERIMENTS = ['GF-M25', 'GF-M26', 'GF-M27', 'GF-M28', 'GF-M29', 'GF-M30']
EXECUTIONS = {'GF-M25': 11, 'GF-M26': 16, 'GF-M27': 9, 'GF-M28': 14, 'GF-M29': 19, 'GF-M30': 9}


def run_with(experiment, mutate):
    """Run an experiment with every non-error producer output passed through ``mutate``."""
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
    with patch.object(gfm.Runner, '__init__', broken):
        return gfm.run_experiment(experiment)


def bump(row, key, by=1):
    row[key] = str(int(row[key]) + by)


class GfmS03TransactionsTests(unittest.TestCase):
    def test_every_transactions_experiment_passes_its_preregistered_criteria(self):
        for experiment in EXPERIMENTS:
            report = gfm.run_experiment(experiment)
            protocol, digest = gfm.load_protocol(experiment)
            self.assertEqual(report['status'], 'passed', (experiment, report['criterionOutcomes']))
            self.assertEqual(report['protocolSha256'], digest)
            self.assertEqual(report['population']['modelExecutions'], EXECUTIONS[experiment])
            agreement = next(m for m in report['metrics'] if m['id'] == 'reference-check-agreement')
            self.assertEqual(agreement['value'], agreement['denominator'])
            registered = {c['metricId'] for c in protocol['criteria']} | {d['metricId'] for d in protocol['descriptiveMetrics']}
            self.assertEqual({m['id'] for m in report['metrics']}, registered)
            for criterion in protocol['criteria']:
                measured = next(m for m in report['metrics'] if m['id'] == criterion['metricId'])
                self.assertGreater(measured['denominator'], 0, (experiment, criterion['id']))

    def test_broken_outputs_fail_the_matching_invariant(self):
        def spin_cash(out):
            for row in out['periods']:
                bump(row, 'spinOperatingCashMinor')

        def carve_allocation(out):
            if out['columns'] is not None:
                bump(out['columns']['allocatedHistory'], 'allocatedSharedCostMinor')

        def recap_distribution(out):
            bump(out, 'distributionMinor')

        def recap_principal(out):
            if out['debtSchedule'] is not None:
                bump(out['debtSchedule']['periods'][0]['facilities'][0], 'closingPrincipalMinor', -1)

        def ppa_goodwill(out):
            if out['goodwillMinor'] is not None:
                bump(out, 'goodwillMinor')

        def ppa_schedule(out):
            for asset in out['assets']:
                bump(asset['schedule'][0], 'chargeMinor')

        def growth_moic(out):
            if out['investorMoic'] is not None:
                moic = out['investorMoic']
                out['investorMoic'] = {'numerator': str(int(moic['numerator']) + int(moic['denominator'])), 'denominator': moic['denominator']}

        def growth_secondary_cash(out):
            bump(out, 'issuerClosingCashMinor', int(out['secondarySellerProceedsMinor']) or 1)

        def ipo_seller_cash_leak(out):
            for row in out['priceSensitivity']:
                bump(row, 'issuerClosingCashMinor', int(row['secondaryGrossMinor']) or 1)

        def ipo_shares(out):
            bump(out, 'postOfferingCommonShares')

        for experiment, mutate, criterion in [
            ('GF-M25', spin_cash, 'two-entity-reconciliation-residual-max'),
            ('GF-M26', carve_allocation, 'allocation-residual-max'),
            ('GF-M27', recap_distribution, 'funding-balance-residual-max'),
            ('GF-M27', recap_principal, 'debt-schedule-residual-max'),
            ('GF-M28', ppa_goodwill, 'allocation-residual-max'),
            ('GF-M28', ppa_schedule, 'amortization-schedule-residual-max'),
            ('GF-M29', growth_moic, 'moic-consistency-residual-max'),
            ('GF-M29', growth_secondary_cash, 'funding-reconciliation-residual-max'),
            ('GF-M30', ipo_seller_cash_leak, 'issuer-cash-isolation-residual-max'),
            ('GF-M30', ipo_shares, 'share-conservation-residual-max'),
        ]:
            with self.subTest(experiment=experiment, criterion=criterion):
                report = run_with(experiment, mutate)
                self.assertEqual(report['status'], 'failed')
                self.assertEqual(report['criterionOutcomes'][criterion], 'failed')

    def test_rejections_that_become_acceptances_are_counted(self):
        real = gfm.Runner.__init__

        def accept_everything(self, spec):
            real(self, spec)
            model = self.function

            def wrong(data):
                try:
                    return model(data)
                except gfm.NumericalError:
                    # Pretend the producer accepted the bad input by returning a valid reference result.
                    return model(copy.deepcopy(spec['cases'][0]['input']))
            self.function = wrong
        for experiment, criterion in [('GF-M25', 'unreconciled-input-acceptance-count'),
                                      ('GF-M29', 'ambiguous-terms-acceptance-count'),
                                      ('GF-M27', 'repayment-violation-count')]:
            with self.subTest(experiment=experiment):
                with patch.object(gfm.Runner, '__init__', accept_everything):
                    report = gfm.run_experiment(experiment)
                self.assertEqual(report['criterionOutcomes'][criterion], 'failed')

    def test_invariants_do_not_read_the_engine_residual_fields(self):
        for experiment, field, criterion in [
            ('GF-M25', lambda o: [r.update(combinedResidualMinor='999') for r in o['periods']], 'two-entity-reconciliation-residual-max'),
            ('GF-M27', lambda o: o.update(closingResidualMinor='999'), 'funding-balance-residual-max'),
            ('GF-M28', lambda o: o.update(allocationResidualMinor='999'), 'allocation-residual-max'),
            ('GF-M30', lambda o: [r.update(proceedsResidualMinor='999') for r in o['priceSensitivity']], 'proceeds-reconciliation-residual-max'),
        ]:
            with self.subTest(experiment=experiment):
                report = run_with(experiment, field)
                self.assertEqual(report['criterionOutcomes'][criterion], 'passed')


if __name__ == '__main__':
    unittest.main()
