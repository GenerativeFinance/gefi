"""Later versions of a GF-M protocol: they type v1's randomness (#1835), or measure a corrected engine in a plan of their own (#1232)."""
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import gfm_experiments as gfm
import gfm_protocol_versions as versions

REVISED = ('GF-M65', 'GF-M66', 'GF-M88', 'GF-M90', 'GF-M92')
# The newest version of each measures a corrected engine, in a plan of its own. GF-M66 had a version 2 about version 1's engine.
CORRECTED = {'GF-M17': ('regulatory-change-1.0.0', 'regulatory-change-1.2.0'),
             'GF-M18': ('esg-materiality-1.0.0', 'esg-materiality-1.2.0'),
             'GF-M24': ('mbo-1.0.0', 'mbo-1.1.0'),
             'GF-M44': ('renewable-1.0.0', 'renewable-1.1.0'),
             'GF-M62': ('fx-triangular-cycle-1.0.0', 'fx-triangular-cycle-1.1.0'),
             'GF-M63': ('calendar-spread-1.0.1', 'calendar-spread-1.2.0', 'calendar-spread-1.3.0'),
             'GF-M66': ('l2-replay-imbalance-hawkes-1.0.0', 'l2-replay-exact-clock-1.0.0'),
             'GF-M77': ('credit-memo-facts-1.0.0', 'credit-memo-facts-1.1.0'),
             'GF-M85': ('wallet-risk-1.0.0', 'wallet-risk-1.1.0'),
             'GF-M88': ('monte-carlo-1.0.0', 'monte-carlo-1.1.0'),
             'GF-M92': ('reserving-1.0.1', 'reserving-1.1.0')}
# The newest version that measures what v1 does.
NEWEST = {**dict.fromkeys(REVISED, 'v2'), 'GF-M88': 'v3'}
PCG32 = 'pcg32-xsh-rr-64-32-box-muller-v1'
WALL_CLOCK = 'simulation-runtime'


def comparable(report):
    """The report without its protocol identity and its one wall-clock value."""
    rest = {k: v for k, v in report.items() if k not in ('experimentVersion', 'protocolSha256')}
    return {**rest, 'metrics': [m for m in report['metrics'] if m['id'] != WALL_CLOCK]}


class ProtocolRevisionTests(unittest.TestCase):
    def test_the_newest_version_is_what_runs_and_measures_exactly_what_v1_does(self):
        self.assertEqual([e for e in gfm.experiments() if versions.load_protocol(e)[0]['version'] != 'v1'], sorted({*REVISED, *CORRECTED}))
        self.assertEqual(len(gfm.experiments()), 76)
        for experiment in REVISED:
            first, second = versions.run_experiment(experiment, 'v1'), versions.run_experiment(experiment, NEWEST[experiment])
            self.assertEqual((first['experimentVersion'], second['experimentVersion']), ('v1', NEWEST[experiment]), experiment)
            for report, name in ((first, f'{experiment}.json'), (second, f'{NEWEST[experiment]}.{experiment}.json')):
                self.assertEqual(report['protocolSha256'], gfm.sha256((gfm.PROTOCOLS / name).read_bytes()), name)
            self.assertEqual(comparable(first), comparable(second), experiment)

    def test_a_corrected_engine_is_measured_and_the_earlier_result_can_be_run_again(self):
        recorded = {}
        for row in json.loads((gfm.HERE.parent / 'ci/earlier-experiment-results.json').read_text())['results']:
            recorded.setdefault(row['experimentId'], []).append(row)
        self.assertEqual(sorted(recorded), sorted(CORRECTED))
        for experiment, producers in CORRECTED.items():
            self.assertEqual(len(recorded[experiment]) + 1, len(producers), experiment)
            for earlier, producer in zip([*recorded[experiment], None], producers):
                calls, original = [], gfm.Runner.__call__

                def record(run, data, *args, **kwargs):
                    calls.append(original(run, data, *args, **kwargs))
                    return calls[-1]
                with patch.object(gfm.Runner, '__call__', record):
                    report = versions.run_experiment(experiment, earlier and earlier['protocolVersion'])
                self.assertEqual({out['modelVersion'] for out in calls if 'modelVersion' in out}, {producer}, experiment)
                if earlier is None:
                    self.assertEqual(report['status'], 'passed', experiment)
                else:
                    self.assertEqual((report['experimentVersion'], report['protocolSha256'], report['status'], producer),
                                     tuple(earlier[key] for key in ('protocolVersion', 'protocolSha256', 'status', 'modelVersion')))

    def test_the_plan_of_a_corrected_engine_keeps_every_limit(self):
        plan_path = 'plans/v2.GF-M44.json'

        def refused(message, edit=lambda d: None, edit_plan=None, pin=True):
            folder = tempfile.TemporaryDirectory()
            self.addCleanup(folder.cleanup)
            copy = Path(folder.name) / 'gfm_protocols'
            shutil.copytree(gfm.PROTOCOLS, copy)
            document = json.loads((copy / 'v2.GF-M44.json').read_text())
            if edit_plan:
                plan = json.loads((copy / plan_path).read_text())
                edit_plan(plan)
                (copy / plan_path).write_text(json.dumps(plan))
                if pin:
                    document['catalogueRevision']['plan']['sha256'] = gfm.sha256((copy / plan_path).read_bytes())
            edit(document)
            (copy / 'v2.GF-M44.json').write_text(json.dumps(document))
            with patch.object(versions, 'PROTOCOLS', copy), self.assertRaisesRegex(RuntimeError, message):
                versions.load_protocol('GF-M44')
        first = json.loads((gfm.PROTOCOLS / 'GF-M44.json').read_text())
        refused('does not pin the plan', edit_plan=lambda p: p.update(issue=1), pin=False)
        refused('does not pin the plan', lambda d: d['catalogueRevision'].pop('plan'))
        refused('does not pin the plan', lambda d: d['catalogueRevision']['plan'].update(path='evaluation/gfm_protocols/plans/v2.GF-M45.json'))
        refused('changes the terms', edit_plan=lambda p: p['computeBounds'].update(wallSeconds=600))
        refused('changes the terms', edit_plan=lambda p: p.update(statusRule='passed'))
        refused('changes the terms', edit_plan=lambda p: p.update(version='v3'))
        refused('changes a limit', edit_plan=lambda p: p['criteria'][1].update(threshold=1))
        refused('changes a limit', edit_plan=lambda p: p['criteria'][1].update(operator='gte'))
        refused('changes a limit', edit_plan=lambda p: p['criteria'].pop(1))
        refused('changes a limit', edit_plan=lambda p: p['descriptiveMetrics'].pop(0))
        refused('the same producer on the same study', edit_plan=lambda p: p['population'].update(study=first['population']['study']))
        refused('names other studies', edit_plan=lambda p: p['population'].update(inputSha256='0' * 64))
        refused('changes the criteria', lambda d: d['criteria'][1].update(threshold=1))

    def test_the_measuring_code_of_each_version_can_be_named(self):
        named = versions.measures(['GF-M44', 'GF-M88'])
        self.assertEqual(named['GF-M44']['module'], 'renewable_v1_1_study.py')
        self.assertEqual(versions.measures(['GF-M44@v1']), {'GF-M44': gfm.measurement_identity('GF-M44')})
        self.assertEqual(named['GF-M88']['module'], 'gfm_measures/v4_gf_m88.py')
        self.assertEqual(versions.measures(['GF-M88@v3']), {'GF-M88': gfm.measurement_identity('GF-M88')})

    def test_the_runner_retained_results_name_is_unchanged_and_runs_v1(self):
        # Retained GF-M results record this digest as part of their measurement identity.
        self.assertEqual(gfm.sha256(Path(gfm.__file__).read_bytes()), 'ec8ed86217cdc510781cfb9be98923165a92a1b694ab7ab574c5f73c54ddf16f')
        before = gfm.load_protocol, gfm.Runner
        self.assertEqual(versions.run_experiment('GF-M65')['experimentVersion'], 'v2')
        self.assertEqual((gfm.load_protocol, gfm.Runner), before)
        self.assertEqual(gfm.run_experiment('GF-M65')['experimentVersion'], 'v1')

    def test_gf_m88_binds_its_seeds_generator_and_the_one_replay_on_stream_55(self):
        self.assertEqual(versions.load_protocol('GF-M88', 'v3')[0]['randomness'],
                         {'kind': 'seeded', 'seeds': [42, 7, 2026], 'generator': PCG32, 'streams': [54, 55]})
        drawn, original = [], gfm.Runner.__call__

        def record(run, data, *args, **kwargs):
            drawn.append((data.get('seed'), data.get('stream')))
            return original(run, data, *args, **kwargs)
        with patch.object(gfm.Runner, '__call__', record):
            versions.run_experiment('GF-M88', 'v3')
        # Named, not drawn: 11 of the 47 are invalid inputs that the model refuses before it uses its generator.
        self.assertEqual({pair: drawn.count(pair) for pair in drawn},
                         {('42', '54'): 47, ('7', '54'): 5, ('2026', '54'): 5, ('42', '55'): 1})

    def test_gf_m88_v2_is_unchanged_still_runs_and_is_the_only_version_that_may_omit_its_streams(self):
        path = gfm.PROTOCOLS / 'v2.GF-M88.json'
        self.assertEqual(versions.STREAMS_UNSTATED, {gfm.sha256(path.read_bytes())})
        self.assertEqual(gfm.sha256(path.read_bytes()), '6a42f1e8ad59d742b4853e6b46e850af0c67e4fff62e2069922d915ed736d677')
        second = versions.run_experiment('GF-M88', 'v2')
        self.assertEqual((second['experimentVersion'], second['status']), ('v2', 'passed'))
        self.assertEqual(comparable(second), comparable(versions.run_experiment('GF-M88', 'v3')))
        with self.edited('GF-M88', lambda d: None):
            copy = versions.PROTOCOLS / 'v2.GF-M88.json'
            copy.write_text(copy.read_text() + ' ')
            with self.assertRaisesRegex(RuntimeError, 'declared randomness differs'):
                versions.load_protocol('GF-M88', 'v2')

    def test_command_line_selects_a_version(self):
        with tempfile.TemporaryDirectory() as folder:
            for selection, version in (('GF-M65@v1', 'v1'), ('GF-M65@v2', 'v2'), ('GF-M65', 'v2')):
                self.assertEqual(versions.main([folder, selection]), 0)
                self.assertEqual(json.loads((Path(folder) / 'GF-M65.json').read_text())['experimentVersion'], version)
        for experiment in ('GF-M65', 'GF-M19'):
            with self.assertRaisesRegex(RuntimeError, 'no registered protocol v3'):
                versions.load_protocol(experiment, 'v3')

    def edited(self, experiment, edit):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        copy = Path(folder.name) / 'gfm_protocols'
        shutil.copytree(gfm.PROTOCOLS, copy)
        if experiment in CORRECTED:
            # What is tested here is the version that types v1's randomness, so the one after it does not stand in the way.
            (copy / f"v{int(NEWEST[experiment][1:]) + 1}.{experiment}.json").unlink()
        path = copy / f'{NEWEST[experiment]}.{experiment}.json'
        document = json.loads(path.read_text())
        edit(document)
        path.write_text(json.dumps(document))
        return patch.object(versions, 'PROTOCOLS', copy)

    def test_a_revision_that_disagrees_is_refused(self):
        def randomness(**changes):
            return lambda d: d['environment']['randomness'].update(changes)
        cases = [
            ('GF-M88', randomness(seeds=[42, 7]), 'declared randomness differs'),
            ('GF-M88', randomness(seeds=[42, 7, 2027]), 'declared randomness differs'),
            ('GF-M88', randomness(generator='mt19937'), 'declared randomness differs'),
            ('GF-M88', randomness(streams=[54]), 'declared randomness differs'),
            ('GF-M88', randomness(streams=[54, 55, 56]), 'declared randomness differs'),
            ('GF-M88', lambda d: d['environment']['randomness'].pop('streams'), 'declared randomness differs'),
            ('GF-M88', lambda d: d['environment'].update(randomness={'kind': 'deterministic'}), 'declared randomness differs'),
            ('GF-M90', lambda d: d['environment'].update(randomness={'kind': 'seeded', 'seeds': [1], 'generator': PCG32}), 'declared randomness differs'),
            ('GF-M88', randomness(streams=[54, 55, 55]), 'repeats a value'),
            ('GF-M88', randomness(seeds=[42, 42, 7, 2026]), 'repeats a value'),
            ('GF-M88', randomness(seeds=['42', '7', '2026']), 'malformed'),
            ('GF-M88', randomness(seeds=[-42, 7, 2026]), 'malformed'),
            ('GF-M88', randomness(seeds=[True, 7, 2026]), 'malformed'),
            ('GF-M88', randomness(streams=[-54, 55]), 'malformed'),
            ('GF-M88', randomness(streams=[True, 55]), 'malformed'),
            ('GF-M88', randomness(note='x'), 'malformed'),
            ('GF-M90', randomness(streams=[54]), 'malformed'),
            ('GF-M88', lambda d: d['data']['priorAccess'].update(kind='not_viewed'), 'already executed'),
            ('GF-M88', lambda d: d['criteria'][0].update(threshold=26), 'changes the criteria'),
            ('GF-M88', lambda d: d['metrics'].pop(), 'changes the criteria or metrics'),
            ('GF-M88', lambda d: d.update(version='v4'), 'does not supersede'),
            ('GF-M88', lambda d: d['catalogueRevision']['supersedes'].update(sha256='0' * 64), 'does not supersede'),
        ]
        for experiment, edit, message in cases:
            with self.edited(experiment, edit), self.assertRaisesRegex(RuntimeError, message):
                versions.load_protocol(experiment)

    def test_a_first_version_in_the_closed_format_runs_its_pinned_plan(self):
        plan_bytes = (gfm.PROTOCOLS / 'plans/GF-M36.json').read_bytes()
        plan, (protocol, digest) = json.loads(plan_bytes), versions.load_protocol('GF-M36')
        self.assertEqual(digest, gfm.sha256((gfm.PROTOCOLS / 'GF-M36.json').read_bytes()))
        self.assertEqual({**plan, 'randomness': {'kind': 'deterministic'}}, protocol)
        # The bytes committed before any measuring code existed.
        self.assertEqual(gfm.sha256(plan_bytes), '3648f7027cd398c1fd6741084a1a7cbd40c2a2b86e3582dc55d3724bfa879d12')
        self.assertEqual(sorted(p.name for p in (gfm.PROTOCOLS / 'plans').glob('GF-M*.json')), [f'GF-M{n:02d}.json' for n in (2, 3, 4, 5, 7, 8, 9, 13, 14, 33, 34, 35, 36, 37, 40, 41, 50, 52, 53, 54, 55, 57, 58, 60, 67, 69, 70, 73, 75)])

        def refused(message, edit=lambda d: None, change_plan=False):
            folder = tempfile.TemporaryDirectory()
            self.addCleanup(folder.cleanup)
            copy = Path(folder.name) / 'gfm_protocols'
            shutil.copytree(gfm.PROTOCOLS, copy)
            document = json.loads((copy / 'GF-M36.json').read_text())
            edit(document)
            (copy / 'GF-M36.json').write_text(json.dumps(document))
            if change_plan:
                (copy / 'plans/GF-M36.json').write_bytes(plan_bytes + b' ')
            with patch.object(versions, 'PROTOCOLS', copy), self.assertRaisesRegex(RuntimeError, message):
                versions.load_protocol('GF-M36')
        refused('does not pin the plan', change_plan=True)
        refused('does not pin the plan', lambda d: d.pop('cataloguePlan'))
        refused('does not pin the plan', lambda d: d['cataloguePlan'].update(path='evaluation/gfm_protocols/plans/GF-M35.json'))
        refused('does not pin the plan', lambda d: d.update(version='v2'))
        refused('names other studies', lambda d: d['data']['sources'][0].update(snapshotSha256='0' * 64))
        refused('changes the criteria', lambda d: d['criteria'][1].update(threshold=1))
        refused('changes the criteria or metrics', lambda d: d['metrics'].pop())
        refused('declared randomness differs', lambda d: d['environment'].update(randomness={'kind': 'seeded', 'seeds': [1], 'generator': PCG32}))

    def test_a_gap_in_the_versions_and_an_empty_selection_are_refused(self):
        with self.edited('GF-M88', lambda d: None):
            (versions.PROTOCOLS / 'v5.GF-M88.json').write_text('{}')
            with self.assertRaisesRegex(RuntimeError, 'version is missing'):
                versions.load_protocol('GF-M88')
        with tempfile.TemporaryDirectory() as folder, self.assertRaisesRegex(RuntimeError, 'no registered protocol'):
            versions.main([folder, 'GF-M65@'])

    def test_a_seed_generator_or_stream_used_at_execution_but_not_declared_is_refused(self):
        """The registered grid agrees here; only the inputs handed to the model do not."""
        real = gfm.measure_for('GF-M88')

        def with_input(changes):
            def measure(protocol, spec, run, observed):
                metrics = real(protocol, spec, run, observed)
                run({**spec['cases'][0]['input'], **changes})
                return metrics
            return patch.object(gfm, 'measure_for', lambda _: measure)
        identity = patch.object(gfm, 'measurement_identity', lambda _: {})
        with identity, with_input({}):
            self.assertEqual(versions.run_experiment('GF-M88', 'v3')['status'], 'passed')
        for changes in ({'seed': '99'}, {'rng': 'mt19937'}, {'stream': '56'}):
            with identity, with_input(changes), self.assertRaisesRegex(RuntimeError, 'declared randomness differs'):
                versions.run_experiment('GF-M88', 'v3')
            with identity, with_input(changes):
                self.assertEqual(versions.run_experiment('GF-M88', 'v1')['experimentVersion'], 'v1')


if __name__ == '__main__':
    unittest.main()
