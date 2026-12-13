"""trend-following-1.0.0 declaration: closed contract for the unchanged GF-M51 producer, bound to its retained evidence."""
import copy
import hashlib
import json
from fractions import Fraction as F
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, ValidationError

from gefi_quant.cash import NumericalError
from gefi_quant.trend_following import VERSION, signal_at, trend_following

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / 'services/quant-engine'


def sha(path):
    return hashlib.sha256((PLATFORM / path).read_bytes()).hexdigest()


class TrendFollowingDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads((QUANT / 'declarations' / f'{VERSION}.json').read_bytes())
        cls.example = json.loads((QUANT / 'declarations' / f'{VERSION}-example.json').read_bytes())
        cls.iv, cls.ov = Draft202012Validator(cls.d['inputSchema']), Draft202012Validator(cls.d['outputSchema'])

    def run_valid(self, c):
        self.iv.validate(c)
        out = trend_following(copy.deepcopy(c))
        self.ov.validate(out)
        return out

    def test_identity_and_every_declared_field(self):
        for key in ('inputSchema', 'outputSchema', 'units', 'horizon', 'rounding', 'missingValues', 'permittedUse', 'limitations'):
            self.assertTrue(self.d[key], key)
        for key in ('inputSchema', 'outputSchema'):
            Draft202012Validator.check_schema(self.d[key])
        self.assertEqual((self.d['experimentId'], self.d['modelDefinitionId'], self.d['issue']), ('GF-M51', 'model-trend-following-engine', 163))
        self.assertEqual((self.d['producer']['version'], self.d['producer']['modelVersionId']), (VERSION, 'trend-following-1_0_0'))

    def test_worked_example_reproduces_and_keeps_the_losing_fold(self):
        out = self.run_valid(self.example['input'])
        self.assertEqual(out, self.example['output'])
        self.assertEqual((out['experimentStatus'], out['output']), ('not_run', 'research_simulation_no_orders'))
        fold = out['walkForward']['folds'][0]
        self.assertEqual((fold['testOutcome'], out['walkForward']['foldsRetainedIncludingLosses']), ('loss', 1))

    def test_pins_bind_the_bytes_the_retained_attempts_measured(self):
        for pin in [self.d['producer'], *self.d['producer']['dependencies'], *(v for v in self.d['evidence'].values() if isinstance(v, dict))]:
            self.assertEqual(sha(pin['path']), pin['sha256'], pin['path'])
        for name in ('developmentAttempt', 'finalAttempt'):
            attempt = json.loads((PLATFORM / self.d['evidence'][name]['path']).read_bytes())
            self.assertEqual(attempt['producerSha256']['gefi_quant.trend_following'], self.d['producer']['sha256'])
            self.assertEqual(attempt['producerVersions']['gefi_quant.trend_following'], VERSION)
        final = json.loads((PLATFORM / self.d['evidence']['finalAttempt']['path']).read_bytes())
        self.assertEqual(final['contract']['criterionOutcomes']['sharpe-difference'], self.d['evidence']['finalOutcome'])

    def test_hand_fixture_inputs_and_outputs_fit_the_schemas(self):
        fixtures = json.loads((PLATFORM / self.d['evidence']['independentInputs']['path']).read_bytes())
        for case in fixtures['cases']:
            self.run_valid(case['input'])

    def test_exposure_is_the_lagged_closed_bar_signal(self):
        base = self.example['input']
        index = [F(1)]
        closes = [F(b['close']) for b in base['bars']]
        for t in range(1, len(closes)):
            end = F(base['bars'][t]['rollFromClose'] or base['bars'][t]['close'])
            index.append(index[-1] * end / closes[t - 1])
        for lag in (1, 2, 3):
            for policy in ('long_short_unit', 'long_only_unit'):
                c = copy.deepcopy(base)
                c.update(executionLagBars=lag, exposurePolicy=policy, walkForward=None, sensitivityGrid=[])
                out = self.run_valid(c)
                for t, row in enumerate(out['bars']):
                    src = t - lag + 1
                    held = 0 if src < 0 else signal_at(index, src, 'time_series_momentum', 1, 1) or 0
                    held = max(held, 0) if policy == 'long_only_unit' else held
                    self.assertEqual(F(row['exposureOverNextInterval']), held, (lag, policy, t))

    def test_warmup_empty_windows_blocked_and_refusals(self):
        c = copy.deepcopy(self.example['input'])
        c.update(parameters={'rule': 'moving_average_crossover', 'fastBars': 2, 'slowBars': 4}, walkForward=None, sensitivityGrid=[],
                 regimes=[{'id': 'before-data', 'startDate': '2026-01-01', 'endDate': '2026-01-02'}])
        out = self.run_valid(c)
        self.assertEqual([b['signal'] for b in out['bars'][:3]], [None, None, None])
        self.assertEqual({b['exposureOverNextInterval'] for b in out['bars'][:3]}, {'0.000000000000'})
        self.assertEqual((out['regimes'][0]['intervals'], out['regimes'][0]['netReturn']), (0, None))
        self.ov.validate(trend_following({**copy.deepcopy(c), 'requestedAssurance': 'proof_required'}))
        broken = copy.deepcopy(c)
        broken['bars'][3]['rollFromClose'] = None
        with self.assertRaises(NumericalError):
            trend_following(broken)
        with self.assertRaises(ValidationError):
            self.iv.validate({**c, 'extra': 1})


if __name__ == '__main__':
    unittest.main()
