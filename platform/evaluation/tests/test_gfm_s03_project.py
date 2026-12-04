"""Session 03 project group: GF-M42..GF-M45 pre-registered experiments and broken-model checks."""
import copy
import unittest
from unittest.mock import patch

import gfm_experiments as gfm

EXPERIMENTS = {'GF-M42': 13, 'GF-M43': 9, 'GF-M44': 11, 'GF-M45': 10}


def corrupted(experiment, mutate):
    """Run an experiment with the producer's output corrupted by ``mutate`` (applied to a deep copy)."""
    real = gfm.Runner.__init__

    def broken(self, spec):
        real(self, spec)
        model = self.function

        def wrong(data):
            out = copy.deepcopy(model(data))
            mutate(out)
            return out
        self.function = wrong
    with patch.object(gfm.Runner, '__init__', broken):
        return gfm.run_experiment(experiment)


def bump(row, key, delta=1):
    row[key] = str(int(row[key]) + delta)


def bump_ratio(row, key):
    value = row[key]
    row[key] = dict(value, numerator=str(int(value['numerator']) + int(value['denominator'])))


class ProjectGroupExperimentTests(unittest.TestCase):
    def test_every_project_experiment_passes_its_preregistered_criteria(self):
        for experiment, executions in EXPERIMENTS.items():
            report = gfm.run_experiment(experiment)
            protocol, digest = gfm.load_protocol(experiment)
            self.assertEqual(report['status'], 'passed', (experiment, report['criterionOutcomes']))
            self.assertEqual(report['protocolSha256'], digest)
            self.assertEqual(report['population']['modelExecutions'], executions)
            self.assertEqual(report['proof'], 'not_run')
            for criterion in protocol['criteria']:
                measured = next(m for m in report['metrics'] if m['id'] == criterion['metricId'])
                self.assertEqual(measured['unit'], criterion['unit'])
                self.assertGreater(measured['denominator'], 0, (experiment, criterion['id']))

    def assert_fails(self, experiment, mutate, criterion):
        report = corrupted(experiment, mutate)
        self.assertEqual(report['status'], 'failed', experiment)
        self.assertEqual(report['criterionOutcomes'][criterion], 'failed', (experiment, report['criterionOutcomes']))

    def test_broken_project_finance_cash_and_coverage_fail(self):
        def cash(out):
            if len(out.get('periods', [])) > 1:
                bump(out['periods'][1], 'closingCashMinor')
        self.assert_fails('GF-M42', cash, 'cash-waterfall-residual-max')

        def infinite_dscr(out):
            for period in out.get('periods', []):
                if period['dscr']['status'] == 'undefined':
                    period['dscr'] = {'status': 'finite', 'numerator': '1', 'denominator': '1'}
        self.assert_fails('GF-M42', infinite_dscr, 'coverage-definition-violation-count')

        def reserve(out):
            if out.get('periods'):
                bump(out['periods'][-1], 'closingReserveMinor')
        self.assert_fails('GF-M42', reserve, 'reserve-constraint-violation-count')

    def test_broken_infrastructure_timeline_and_npv_fail(self):
        def active(out):
            out['operatingTimeline'][-1]['activeDays'] += 1
        self.assert_fails('GF-M43', active, 'timeline-ordering-violation-count')

        def npv(out):
            if out.get('projectNpvMinor') is not None:
                bump_ratio(out, 'projectNpvMinor')
        self.assert_fails('GF-M43', npv, 'npv-reconciliation-residual-max')

        def handback(out):
            bump(out['projectFinance']['periods'][-1], 'cfadsMinor', 10)
        self.assert_fails('GF-M43', handback, 'end-of-life-cfads-residual-max')

    def test_broken_renewable_generation_and_envelope_fail(self):
        def generation(out):
            bump_ratio(out['generation'][0], 'generationMwh')
        self.assert_fails('GF-M44', generation, 'generation-recomputation-residual-max')

        def above_envelope(out):
            row = out['generation'][0]
            envelope = row['physicalEnvelopeMwh']
            row['generationMwh'] = dict(envelope, numerator=str(int(envelope['numerator']) + int(envelope['denominator'])))
        self.assert_fails('GF-M44', above_envelope, 'envelope-exceedance-count')

        def hours(out):
            out['generation'][0]['activeHours'] = 8760 if out['generation'][0]['activeHours'] == 8784 else out['generation'][0]['activeHours'] + 24
        self.assert_fails('GF-M44', hours, 'dimensional-conversion-violation-count')

    def test_broken_development_units_budget_and_sales_fail(self):
        def unsold(out):
            bump(out['months'][-1]['units'][0], 'unsoldUnits')
        self.assert_fails('GF-M45', unsold, 'unit-conservation-violation-count')

        def variance(out):
            bump(out['phaseBudgets'][0], 'varianceMinor')
        self.assert_fails('GF-M45', variance, 'cost-budget-residual-max')

        real = gfm.Runner.__init__

        def presale(self, spec):
            real(self, spec)
            model = self.function

            def accept(data):
                try:
                    return model(data)
                except gfm.NumericalError as error:
                    if error.code == 'SALE_BEFORE_AVAILABILITY_OR_OVERSELL':
                        return {'computationStatus': 'computed'}
                    raise
            self.function = accept
        with patch.object(gfm.Runner, '__init__', presale):
            report = gfm.run_experiment('GF-M45')
        self.assertEqual(report['criterionOutcomes']['sale-before-availability-count'], 'failed')


if __name__ == '__main__':
    unittest.main()
