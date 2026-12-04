import copy
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import gfm_experiments as gfm

EXPERIMENTS = ['GF-M19', 'GF-M20', 'GF-M21', 'GF-M22', 'GF-M23', 'GF-M24']


class GfmExperimentTests(unittest.TestCase):
    def test_every_registered_experiment_passes_its_preregistered_criteria(self):
        for experiment in EXPERIMENTS:
            report = gfm.run_experiment(experiment)
            protocol, digest = gfm.load_protocol(experiment)
            self.assertEqual(report['status'], 'passed', (experiment, report['criterionOutcomes']))
            self.assertEqual(report['protocolSha256'], digest)
            self.assertEqual(report['proof'], 'not_run')
            self.assertEqual(protocol['dataSplit']['train'], [])
            self.assertEqual(protocol['dataSplit']['validation'], [])
            agreement = next(m for m in report['metrics'] if m['id'] == 'reference-check-agreement')
            self.assertEqual(agreement['value'], agreement['denominator'])
            # Invariant criteria must cover real executions, never an empty population.
            for criterion in protocol['criteria']:
                measured = next(m for m in report['metrics'] if m['id'] == criterion['metricId'])
                self.assertTrue(measured['denominator'] is None or measured['denominator'] > 0, (experiment, criterion['id']))

    def test_broken_liquidation_allocation_fails_the_experiment(self):
        real = gfm.Runner.__init__

        def broken(self, spec):
            real(self, spec)
            model = self.function

            def overpay(data):
                out = model(data)
                if out.get('claims'):
                    out = copy.deepcopy(out)
                    out['claims'][0]['paidMinor'] = str(int(out['claims'][0]['paidMinor']) + 1)
                return out
            self.function = overpay
        with patch.object(gfm.Runner, '__init__', broken):
            report = gfm.run_experiment('GF-M19')
        self.assertEqual(report['status'], 'failed')
        self.assertEqual(report['criterionOutcomes']['allocation-residual-max'], 'failed')

    def test_broken_mbo_payout_and_lbo_exit_fail(self):
        for experiment, module, mutate, criterion in [
            ('GF-M24', 'mbo', lambda o: o['exactPayoutsMinor'].update(sponsor={'numerator': '1', 'denominator': '1'}), 'payout-reconciliation-residual-max'),
            ('GF-M23', 'lbo', lambda o: o.update(equityProceedsMinor=str(int(o['equityProceedsMinor']) + 1)), 'exit-reconciliation-residual-max'),
        ]:
            real = gfm.Runner.__init__

            def broken(self, spec, real=real, mutate=mutate):
                real(self, spec)
                model = self.function

                def wrong(data):
                    out = copy.deepcopy(model(data))
                    if out.get('computationStatus') == 'computed':
                        mutate(out)
                    return out
                self.function = wrong
            with patch.object(gfm.Runner, '__init__', broken):
                report = gfm.run_experiment(experiment)
            self.assertEqual(report['criterionOutcomes'][criterion], 'failed', experiment)

    def test_changed_frozen_population_is_refused(self):
        protocol, _ = gfm.load_protocol('GF-M22')
        protocol = copy.deepcopy(protocol)
        protocol['population']['inputSha256'] = '0' * 64
        with self.assertRaisesRegex(RuntimeError, 'changed after registration'):
            gfm.load_study(protocol)

    def test_evaluation_matches_the_domain_rule(self):
        criteria = [{'id': 'a', 'metricId': 'a', 'unit': 'u', 'operator': 'eq', 'threshold': 0},
                    {'id': 'b', 'metricId': 'b', 'unit': 'u', 'operator': 'lte', 'threshold': 1}]
        self.assertEqual(gfm.evaluate(criteria, [gfm.metric('a', 0, 'u'), gfm.metric('b', 1, 'u')])[0], 'passed')
        self.assertEqual(gfm.evaluate(criteria, [gfm.metric('a', 0, 'u')])[0], 'inconclusive')
        self.assertEqual(gfm.evaluate(criteria, [gfm.metric('a', 0, 'other'), gfm.metric('b', 2, 'u')])[0], 'failed')

    def test_cli_writes_one_report_per_experiment(self):
        with tempfile.TemporaryDirectory() as folder:
            self.assertEqual(gfm.main([folder, 'GF-M19', 'GF-M21']), 0)
            self.assertEqual(sorted(p.name for p in Path(folder).iterdir()), ['GF-M19.json', 'GF-M21.json'])
            self.assertEqual(json.loads((Path(folder) / 'GF-M21.json').read_text())['status'], 'passed')


if __name__ == '__main__':
    unittest.main()
