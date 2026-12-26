from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
from itertools import permutations
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock

from macro_vintage_replay import PROTOCOL as V1_PROTOCOL
import macro_vintage_replay_v2 as replay
from macro_vintage_replay_v2 import PROTOCOL, calendar, last_target_release, run

TARGETS = ('gdp_growth', 'inflation', 'unemployment')


class MacroVintageReplayV2Tests(unittest.TestCase):
    def setUp(self):
        self.protocol = json.loads(PROTOCOL.read_bytes())

    def test_all_target_orders_preserve_all_development_forecasts_and_labels(self):
        expected = run(self.protocol, 'development')
        self.assertEqual(sum(t['scoredOrigins'] for t in expected['targets'].values()), 48)
        for order in permutations(TARGETS):
            with self.subTest(order=order):
                reordered = {**self.protocol, 'targets': {key: self.protocol['targets'][key] for key in order}}
                self.assertEqual(run(reordered, 'development'), expected)

    def test_only_named_labels_shift_and_zero_stress_matches_independent_oracle(self):
        self.assertEqual(self.protocol['stress']['targetIds'], ['gdp_growth'])
        zero = deepcopy(self.protocol)
        for geo in zero['geographies'].values():
            geo['stressHundredths'] = 0
        # With all jitter disabled the levels and labels can be computed without replaying Random.
        for k in ('monthlyJitterInclusive', 'firstReleaseJitterHundredthsInclusive',
                  'revisionJitterHundredthsInclusive'):
            zero['syntheticParameters'][k] = 0
        stable = deepcopy(zero)
        stable['stress']['targetIds'] = []
        formula = {'gdp_growth': (120, 7, 0), 'inflation': (180, 5, 5), 'unemployment': (520, 3, 10)}
        shifted = []
        for geo, cycle_offset, delta in [('SYN-A', 0, Fraction(3, 4)), ('SYN-B', 3, Fraction(-3, 4))]:
            for target, (intercept, slope, series_offset) in formula.items():
                rows, labels, _, _ = calendar(self.protocol, geo, target, 19)
                unshifted = deepcopy(self.protocol)
                unshifted['stress']['targetIds'] = []
                control_rows, control_labels, _, _ = calendar(unshifted, geo, target, 19)
                _, zeros, _, _ = calendar(zero, geo, target, 19)
                self.assertEqual(calendar(stable, geo, target, 19)[1], zeros)
                for q, period in enumerate(labels):
                    expected_delta = delta if q >= 16 and target == 'gdp_growth' else 0
                    actual_delta = Fraction(labels[period]['value']) - Fraction(control_labels[period]['value'])
                    self.assertEqual(actual_delta, expected_delta, (geo, target, period))
                    if actual_delta:
                        shifted.append((geo, target, period))
                    level = 20 + (7 * q + cycle_offset + series_offset) % 19
                    self.assertEqual(Fraction(zeros[period]['value']), Fraction(intercept + slope * level, 100))
                for row, control in zip(rows, control_rows, strict=True):
                    self.assertEqual({k: v for k, v in row.items() if k != 'value'},
                                     {k: v for k, v in control.items() if k != 'value'})
                    if row['vintage'] == 2:
                        self.assertEqual(Fraction(row['value']) - Fraction(control['value']),
                                         delta if row['period'] >= '2044Q1' and target == 'gdp_growth' else 0)
        self.assertEqual(len(shifted), 8)

    def test_release_boundary_uses_earlier_quarter_and_its_available_vintage(self):
        rows, first, target, _ = calendar(self.protocol, 'SYN-A', 'gdp_growth', 12)
        self.assertEqual(first['2042Q4']['publishedAt'], '2043-01-20T00:00:00Z')
        self.assertEqual(last_target_release(rows, target, '2043Q1', '2043-01-19T23:59:59Z')['period'], '2042Q3')
        self.assertEqual(last_target_release(rows, target, '2043Q1', '2043-01-20T00:00:00Z'), first['2042Q4'])
        self.assertEqual(last_target_release(rows, target, '2043Q1', '2043-04-19T23:59:59Z'), first['2042Q4'])
        self.assertEqual(last_target_release(rows, target, '2043Q1', '2043-04-20T00:00:00Z')['vintage'], 2)

    def test_integrity_and_error_measures_reconcile_to_exact_observations(self):
        report = run(self.protocol, 'development')
        for target, result in report['targets'].items():
            self.assertEqual(result['unavailable'], [])
            self.assertEqual(result['integrity'], dict.fromkeys(
                ('futureRemovalMismatches', 'futureValueMismatches', 'earlyTargetPublications', 'baselineMismatches'), 0))
            rows = result['observations']
            self.assertEqual(len(rows), 16)
            self.assertTrue(all(r['actualPublishedAt'] > r['forecastOrigin'] for r in rows))
            model = sum(abs(Fraction(r['forecast']) - Fraction(r['actual'])) for r in rows)
            baseline = sum(abs(Fraction(r['baseline']) - Fraction(r['actual'])) for r in rows)
            coverage = sum(Fraction(r['lower']) <= Fraction(r['actual']) <= Fraction(r['upper']) for r in rows)
            self.assertEqual(result['intervalsCovering'], coverage)
            self.assertEqual(result['metrics']['criteria']['met'], model <= baseline)
            for label, total in [('model', model), ('baseline', baseline)]:
                observed = Fraction(result['metrics']['overall'][label]['mae'])
                self.assertLessEqual(abs(observed - total / len(rows)), Fraction(1, 10**12))
            self.assertEqual(set(result['metrics']['byHorizon']), {'m1', 'm2'})
            self.assertEqual(set(result['metrics']['byGeography']), {'SYN-A', 'SYN-B'})

    def test_unregistered_stress_target_fails_explicitly(self):
        self.protocol['stress']['targetIds'] = ['unknown']
        with self.assertRaisesRegex(ValueError, 'undeclared target'):
            run(self.protocol, 'development')

    def test_the_command_reproduces_both_retained_reports(self):
        # CI fetches shallow history, so Git is replaced by the one object the command may ask for.
        registered = '496ef20b6cebc678ff5279bdbbe8687964ba057c:platform/evaluation/protocols/gfm01-vintage-replay-v2.json'
        self.assertEqual(sha256(PROTOCOL.read_bytes()).hexdigest(),
                         '2871b3978a49a6ca5bbf1088a143cc3b4b8da600750ed029ef405f8028c03b91')
        git = {('show', registered): PROTOCOL.read_bytes(), ('status', '--porcelain'): '', ('rev-parse', 'HEAD'): 'test'}
        with tempfile.TemporaryDirectory() as folder:
            for stage in ('development', 'final'):
                out = Path(folder) / f'{stage}.json'
                with self.subTest(stage=stage), mock.patch('builtins.print'), \
                        mock.patch.object(replay, 'git_output', lambda *args, binary=False: git[args]), \
                        mock.patch('sys.argv', ['replay', '--stage', stage, '--out', str(out)]):
                    replay.main()
                    actual = json.loads(out.read_bytes())
                    retained = json.loads((PROTOCOL.parent.parent / 'results/gfm01-named-vintage-replay'
                                           / f'{stage}-attempt-1.json').read_bytes())
                    for report in (actual, retained):  # these describe the run, not its result
                        for key in ('sourceRevision', 'environment', 'sourceSha256'):
                            del report[key]
                    self.assertEqual(actual, retained)

    def test_the_command_refuses_a_protocol_that_differs_from_the_registered_bytes(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch('sys.stderr'), \
                mock.patch.object(replay, 'git_output', lambda *args, binary=False: b'{}' if binary else ''), \
                mock.patch('sys.argv', ['replay', '--stage', 'final', '--out', str(Path(folder) / 'out.json')]):
            with self.assertRaises(SystemExit):
                replay.main()
            self.assertEqual(list(Path(folder).iterdir()), [])

    def test_v1_protocol_and_both_attempts_keep_exact_bytes(self):
        results = V1_PROTOCOL.parent.parent / 'results/gfm01-vintage-replay'
        expected = {
            V1_PROTOCOL: '354db135a2a62e1d998416e6cfa5e778079593372fb1301064d5c7e83ad45291',
            results / 'development-attempt-1.json': '450b179e78f2cc78d39c00b140a1c3aa3151667d360d8d569039a697bbc23262',
            results / 'final-attempt-1.json': '32f1ccc1e23a26431c39ec4c00b4bada57a2d40fc2e65102be65caf93e59dfb8',
        }
        for path, digest in expected.items():
            self.assertEqual(sha256(path.read_bytes()).hexdigest(), digest, path.name)
        self.assertEqual(json.loads((results / 'final-attempt-1.json').read_bytes())['status'], 'failed')
