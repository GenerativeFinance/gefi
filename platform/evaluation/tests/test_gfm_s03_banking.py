"""Session 03 banking-group GF-M experiments (GF-M81..GF-M84) and broken-model controls."""
import copy
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import gfm_experiments as gfm  # noqa: E402

EXPERIMENTS = {'GF-M81': 25, 'GF-M82': 12, 'GF-M83': 12, 'GF-M84': 26}


def broken_run(experiment, mutate):
    """Run an experiment with the producer's output passed through ``mutate(input, output)``."""
    real = gfm.Runner.__init__

    def init(self, spec):
        real(self, spec)
        model = self.function

        def wrong(data):
            out = copy.deepcopy(model(data))
            if 'errorCode' not in out and out.get('computationStatus') != 'blocked':
                mutate(data, out)
            return out
        self.function = wrong
    with patch.object(gfm.Runner, '__init__', init):
        return gfm.run_experiment(experiment)


class BankingExperimentTests(unittest.TestCase):
    def test_every_banking_experiment_passes_its_preregistered_criteria(self):
        for experiment, executions in EXPERIMENTS.items():
            report = gfm.run_experiment(experiment)
            protocol, digest = gfm.load_protocol(experiment)
            self.assertEqual(report['status'], 'passed', (experiment, report['criterionOutcomes']))
            self.assertEqual(report['protocolSha256'], digest)
            self.assertEqual(report['population']['modelExecutions'], executions, experiment)
            self.assertEqual(report['proof'], 'not_run')
            agreement = next(m for m in report['metrics'] if m['id'] == 'reference-check-agreement')
            self.assertEqual(agreement['value'], agreement['denominator'])
            for criterion in protocol['criteria']:
                measured = next(m for m in report['metrics'] if m['id'] == criterion['metricId'])
                self.assertGreater(measured['denominator'], 0, (experiment, criterion['id']))
                self.assertEqual(measured['unit'], criterion['unit'])

    def assertCaught(self, experiment, mutate, *criteria):
        report = broken_run(experiment, mutate)
        self.assertEqual(report['status'], 'failed', experiment)
        for criterion in criteria:
            self.assertEqual(report['criterionOutcomes'][criterion], 'failed', (experiment, criterion))

    # GF-M81 ECL
    def test_ecl_allowance_posting_error_is_caught(self):
        def mutate(data, out):
            out['exposures'][0]['allowanceMinor'] = str(int(out['exposures'][0]['allowanceMinor']) + 1)
        self.assertCaught('GF-M81', mutate, 'allowance-reconciliation-residual-max')

    def test_ecl_wrong_loss_timing_and_staging_are_caught(self):
        def timing(data, out):
            row = out['exposures'][0]
            for s, v in row['scenarioEcl'].items():
                row['scenarioEcl'][s] = {'numerator': str(int(v['numerator']) + int(v['denominator'])), 'denominator': v['denominator']}
        self.assertCaught('GF-M81', timing, 'loss-timing-residual-max', 'scenario-weighting-residual-max')

        def staging(data, out):
            for row in out['exposures']:
                if row['stage'] == 1:
                    row['stage'] = 2
        self.assertCaught('GF-M81', staging, 'stage-rule-violation-count')

    def test_ecl_accepted_framework_crossover_is_caught(self):
        real = gfm.Runner.__init__

        def init(self, spec):
            real(self, spec)
            model = self.function

            def lenient(data):
                # The producer rejects a policy of the other framework; this broken model silently
                # computes under whichever framework the policy fields belong to.
                try:
                    return model(data)
                except gfm.NumericalError as error:
                    if (error.code, error.field) != ('INPUT_FIELDS', 'policy'):
                        raise
                    return model(dict(data, framework='cecl' if data['framework'] == 'ifrs9' else 'ifrs9'))
            self.function = lenient
        with patch.object(gfm.Runner, '__init__', init):
            report = gfm.run_experiment('GF-M81')
        self.assertEqual(report['criterionOutcomes']['framework-crossover-violation-count'], 'failed')

    # GF-M82 IRRBB
    def test_irrbb_shock_unit_and_valuation_errors_are_caught(self):
        def bp_as_percent(data, out):
            for result in out['results'][1:]:
                result['shockedCurvePpm'] = [r + 1 for r in result['shockedCurvePpm']]
        self.assertCaught('GF-M82', bp_as_percent, 'shock-unit-violation-count')

        def mispriced(data, out):
            pv = out['results'][0]['instruments'][0]['presentValue']
            pv['numerator'] = str(int(pv['numerator']) + int(pv['denominator']))
        self.assertCaught('GF-M82', mispriced, 'valuation-residual-max')

    def test_irrbb_eve_depending_on_nii_settings_is_caught(self):
        def leak(data, out):
            if data['niiHorizonPeriods'] == 3:
                eve = out['results'][0]['eve']
                eve['numerator'] = str(int(eve['numerator']) + int(eve['denominator']))
        self.assertCaught('GF-M82', leak, 'measure-separation-violation-count')

    def test_irrbb_gap_that_loses_principal_is_caught(self):
        def lose(data, out):
            out['repricingGap'][-1]['assetsMinor'] = str(int(out['repricingGap'][-1]['assetsMinor']) - 1)
        self.assertCaught('GF-M82', lose, 'repricing-gap-reconciliation-residual-max')

    # GF-M83 deposit behaviour
    def test_deposit_future_leakage_is_caught(self):
        def leak(data, out):
            if any(o['date'] > data['informationCutoff'] and o['date'] >= '2099' for o in data['rateObservations']):
                out['segments'][0]['pricingBeta']['cumulativeBeta'] = {'numerator': '1', 'denominator': '1'}
        self.assertCaught('GF-M83', leak, 'future-leakage-violation-count', 'estimate-recomputation-residual-max')

    def test_deposit_dropped_surge_denominator_and_miscounted_exclusions_are_caught(self):
        def drop(data, out):
            balances = out['segments'][0]['balances']
            balances['denominatorAccounts'] -= 1
            out['excludedAfterCutoff']['balanceSnapshots'] += 1
        self.assertCaught('GF-M83', drop, 'cohort-denominator-violation-count', 'cutoff-exclusion-mismatch-count')

    # GF-M84 Basel RWA
    def test_basel_unpinned_rule_pack_and_allocation_errors_are_caught(self):
        def unpinned(data, out):
            out['rulePack']['sha256'] = '0' * 64
        self.assertCaught('GF-M84', unpinned, 'rule-pack-control-violation-count')

        def misallocated(data, out):
            out['totalRwaMinor'] = str(int(out['totalRwaMinor']) + 1)
        self.assertCaught('GF-M84', misallocated, 'rwa-allocation-residual-max')

    def test_basel_float_and_posting_errors_are_caught(self):
        def drift(data, out):
            for row in out['exposures']:
                if 'riskWeightFloat' in row:
                    row['riskWeightFloat'] += 1e-9
        self.assertCaught('GF-M84', drift, 'irb-risk-weight-deviation-max')

        def posting(data, out):
            row = next(r for r in out['exposures'] if 'rwaExact' in r)
            row['rwaMinor'] = str(int(row['rwaMinor']) + 1)
            out['totalRwaMinor'] = str(int(out['totalRwaMinor']) + 1)
        self.assertCaught('GF-M84', posting, 'rwa-posting-residual-max', 'capital-reconciliation-violation-count')


if __name__ == '__main__':
    unittest.main()
