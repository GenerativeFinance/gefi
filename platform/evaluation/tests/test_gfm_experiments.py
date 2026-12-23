import copy
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import gfm_experiments as gfm

EXPERIMENTS = gfm.experiments()
# Registered outcomes that are not `passed`, kept as measured (#176): each names exactly the criteria that failed,
# so any other criterion failing, or these starting to pass, still fails this suite.
RECORDED_FAILURES = {'GF-M64': {'controlled-refusal-mismatch-count'}}


class GfmExperimentTests(unittest.TestCase):
    def test_every_registered_experiment_passes_its_preregistered_criteria(self):
        for experiment in EXPERIMENTS:
            report = gfm.run_experiment(experiment)
            protocol, digest = gfm.load_protocol(experiment)
            failed = {k for k, v in report['criterionOutcomes'].items() if v != 'passed'}
            self.assertEqual(failed, RECORDED_FAILURES.get(experiment, set()), (experiment, report['criterionOutcomes']))
            self.assertEqual(report['status'], 'failed' if failed else 'passed', experiment)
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

    def _measure_returning(self, experiment, edit):
        real = gfm.measure_for(experiment)

        def measure(protocol, spec, run, observed):
            return edit(real(protocol, spec, run, observed))
        return patch.object(gfm, 'measure_for', lambda e: measure if e == experiment else real)

    def test_a_registered_metric_that_was_never_measured_is_refused(self):
        for experiment in ('GF-M21', 'GF-M88', 'GF-M42'):
            def drop_value(metrics):
                target = next(m for m in metrics if m['value'] is not None)
                target.update(value=None, denominator=None)
                return metrics
            with self._measure_returning(experiment, drop_value):
                with self.assertRaisesRegex(RuntimeError, 'was never measured'):
                    gfm.run_experiment(experiment)

    def test_a_protocol_unavailable_metric_cannot_carry_a_value(self):
        def give_value(metrics):
            target = next(m for m in metrics if m['id'] == 'market-calibration-error')
            target.update(value=0.0)
            return metrics
        with self._measure_returning('GF-M88', give_value):
            with self.assertRaisesRegex(RuntimeError, 'registered or reported unavailable but has a value'):
                gfm.run_experiment('GF-M88')

    def test_an_execution_unmeasurable_criterion_is_inconclusive_with_its_reason(self):
        def unmeasurable(metrics):
            i = next(i for i, m in enumerate(metrics) if m['id'] == 'drift-convention-ratio-error-max')
            metrics[i] = gfm.unavailable(metrics[i]['id'], metrics[i]['unit'], 'test: no pathwise ratio')
            return metrics
        with self._measure_returning('GF-M88', unmeasurable):
            report = gfm.run_experiment('GF-M88')
        self.assertEqual(report['criterionOutcomes']['drift-convention-ratio-error-max'], 'inconclusive')
        self.assertEqual(report['status'], 'inconclusive')
        self.assertEqual(report['unavailableMetrics']['drift-convention-ratio-error-max'],
                         {'source': 'execution', 'reason': 'test: no pathwise ratio'})
        self.assertEqual(report['unavailableMetrics']['market-calibration-error']['source'], 'protocol')
        self.assertTrue(all(set(m) == {'id', 'value', 'unit', 'denominator', 'interval'} for m in report['metrics']))
        with self.assertRaises(ValueError):
            gfm.unavailable('x', 'ratio', ' ')

    def test_each_experiment_has_exactly_one_measurement_implementation(self):
        sources = {}
        for experiment in EXPERIMENTS:
            module = 'gfm_measures.' + experiment.lower().replace('-', '_')
            builtin = experiment in gfm.MEASURES
            external = gfm.importlib.util.find_spec(module) is not None
            self.assertTrue(builtin != external, experiment)
            sources[experiment] = gfm.measure_for(experiment)
        self.assertEqual(len(sources), 47)
        with patch.dict(gfm.MEASURES, {'GF-M85': gfm.MEASURES['GF-M19']}):
            with self.assertRaisesRegex(RuntimeError, 'measured both'):
                gfm.measure_for('GF-M85')

    def test_cli_writes_one_report_per_experiment(self):
        with tempfile.TemporaryDirectory() as folder:
            self.assertEqual(gfm.main([folder, 'GF-M19', 'GF-M21']), 0)
            self.assertEqual(sorted(p.name for p in Path(folder).iterdir()), ['GF-M19.json', 'GF-M21.json'])
            self.assertEqual(json.loads((Path(folder) / 'GF-M21.json').read_text())['status'], 'passed')


    def test_measurement_identity_binds_local_imports(self):
        # gfm_s03_common.py decides what counts as computed for every Session 03 measure; it is part of the identity.
        identity = gfm.measurement_identity('GF-M38')
        self.assertEqual(identity['module'], 'gfm_s03_venture.py')
        self.assertEqual([d['module'] for d in identity['dependencies']], ['gfm_s03_common.py'])
        common = gfm.HERE / 'gfm_s03_common.py'
        self.assertEqual(identity['dependencies'][0]['sha256'], gfm.sha256(common.read_bytes()))
        # A gfm_measures module imports the runner and, through it, the Session 03 modules.
        modules = [d['module'] for d in gfm.measurement_identity('GF-M85')['dependencies']]
        self.assertIn('gfm_experiments.py', modules)
        self.assertEqual(modules, sorted(modules))

    def test_local_imports_cover_packages_relative_imports_and_submodules(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'pkg').mkdir()
            files = {'pkg/__init__.py': 'SHARED = 1\n', 'pkg/measure.py': 'from .helper import f\nfrom pkg import sub\nimport top\n',
                     'pkg/helper.py': 'from . import deep\n', 'pkg/deep.py': '', 'pkg/sub.py': '', 'top.py': 'import json\n', 'unused.py': ''}
            for name, text in files.items():
                (root / name).write_text(text)
            with patch.object(gfm, 'HERE', root.resolve()):
                found = sorted(p.relative_to(root.resolve()).as_posix() for p in gfm.local_imports((root / 'pkg/measure.py').resolve()))
        # The package __init__ runs implicitly; relative, nested-relative and `from pkg import submodule` imports are followed.
        self.assertEqual(found, ['pkg/__init__.py', 'pkg/deep.py', 'pkg/helper.py', 'pkg/sub.py', 'top.py'])

    def test_a_later_protocol_version_must_pin_v1_and_keep_its_criteria(self):
        protocol, digest = gfm.load_protocol('GF-M88')
        self.assertEqual(protocol['version'], 'v2')
        self.assertEqual(protocol['randomness'], {'kind': 'seeded', 'seeds': [42, 7, 2026]})
        first, second = (gfm.PROTOCOLS / f'{name}.json' for name in ('GF-M88', 'GF-M88-v2'))
        self.assertEqual(digest, gfm.sha256(second.read_bytes()))
        self.assertEqual(protocol['population'], json.loads(first.read_text())['population'])
        self.assertNotIn('GF-M88-v2', EXPERIMENTS)
        edits = {'base': lambda v: v['extends'].update(sha256='0' * 64), 'criteria': lambda v: v['criteria'][0].update(threshold=1),
                 'version': lambda v: v.update(version='v3'), 'experiment': lambda v: v.update(experimentId='GF-M65')}
        for name, edit in edits.items():
            with self.subTest(name), tempfile.TemporaryDirectory() as folder:
                value = json.loads(second.read_text())
                edit(value)
                (Path(folder) / first.name).write_bytes(first.read_bytes())
                (Path(folder) / second.name).write_text(json.dumps(value))
                with self.assertRaisesRegex(RuntimeError, 'GF-M88-v2: does not extend'):
                    gfm.load_protocol('GF-M88', Path(folder))


if __name__ == '__main__':
    unittest.main()
