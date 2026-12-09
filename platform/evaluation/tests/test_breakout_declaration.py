"""breakout-1.0.0 declaration: closed contract for the unchanged GF-M53 producer, bound to its retained evidence."""
import copy
import hashlib
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, ValidationError

from gefi_quant.breakout import VERSION, breakout_signals
from gefi_quant.cash import NumericalError

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / 'services/quant-engine'


def sha(path):
    return hashlib.sha256((PLATFORM / path).read_bytes()).hexdigest()


class BreakoutDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads((QUANT / 'declarations' / f'{VERSION}.json').read_bytes())
        cls.example = json.loads((QUANT / 'declarations' / f'{VERSION}-example.json').read_bytes())
        cls.iv, cls.ov = Draft202012Validator(cls.d['inputSchema']), Draft202012Validator(cls.d['outputSchema'])

    def run_valid(self, c):
        self.iv.validate(c)
        out = breakout_signals(copy.deepcopy(c))
        self.ov.validate(out)
        return out

    def test_identity_and_every_declared_field(self):
        for key in ('inputSchema', 'outputSchema', 'units', 'horizon', 'rounding', 'missingValues', 'permittedUse', 'limitations'):
            self.assertTrue(self.d[key], key)
        for key in ('inputSchema', 'outputSchema'):
            Draft202012Validator.check_schema(self.d[key])
        self.assertEqual((self.d['experimentId'], self.d['modelDefinitionId'], self.d['issue']), ('GF-M53', 'model-breakout-signal-engine', 165))
        self.assertEqual(self.d['producer']['modelVersionId'], 'breakout-1_0_0')

    def test_worked_example_reproduces_with_failed_and_unobserved_outcomes(self):
        out = self.run_valid(self.example['input'])
        self.assertEqual(out, self.example['output'])
        up, down = out['events']
        self.assertEqual((up['signalState'], down['signalState'], down['outcome']), ('confirmed', 'failed', None))
        self.assertLess(float(down['distance']), 0)
        self.assertEqual(out['confirmationScore']['status'], 'unavailable')

    def test_pins_bind_the_bytes_the_retained_attempt_measured(self):
        for pin in [self.d['producer'], *self.d['producer']['dependencies'], *(v for v in self.d['evidence'].values() if isinstance(v, dict))]:
            self.assertEqual(sha(pin['path']), pin['sha256'], pin['path'])
        attempt = json.loads((PLATFORM / self.d['evidence']['finalAttempt']['path']).read_bytes())
        for pin in [self.d['producer'], *self.d['producer']['dependencies']]:
            self.assertEqual(attempt['sources']['platform/' + pin['path']], pin['sha256'], pin['path'])
        self.assertEqual((attempt['status'], attempt['fullModelExperimentStatus'], attempt['admission']), ('passed', 'not_run', 'not_admitted'))

    def test_hand_fixtures_fit_the_schemas(self):
        for case in json.loads((PLATFORM / self.d['evidence']['independentInputs']['path']).read_bytes())['cases']:
            self.run_valid(case['input'])

    def test_as_of_replay_equals_the_truncated_series_and_levels_are_prior_only(self):
        c = self.example['input']
        for index in range(len(c['bars'])):
            replay = self.run_valid({**copy.deepcopy(c), 'asOfIndex': index})
            prefix = self.run_valid({**copy.deepcopy(c), 'bars': c['bars'][:index + 1], 'asOfIndex': None}) if index >= 2 else None
            if prefix:
                self.assertEqual(replay['events'], prefix['events'])
            for event in replay['events']:
                self.assertLessEqual(event['eventDate'], replay['asOf'])
                if event['outcome']:
                    self.assertLessEqual(event['outcome']['availableAt'], replay['asOf'])
        moved = copy.deepcopy(c)
        event_bar = next(i for i, b in enumerate(c['bars']) if b['date'] == self.example['output']['events'][0]['eventDate'])
        moved['bars'][event_bar]['high'] = '12'
        self.assertEqual(self.run_valid(moved)['events'][0]['levelPrice'], self.example['output']['events'][0]['levelPrice'])

    def test_blocked_and_refusals(self):
        c = copy.deepcopy(self.example['input'])
        self.ov.validate(breakout_signals({**c, 'requestedAssurance': 'proof_required'}))
        broken = copy.deepcopy(c)
        broken['bars'][3]['close'] = '20'  # above the bar's high
        with self.assertRaises(NumericalError):
            breakout_signals(broken)
        with self.assertRaises(NumericalError):
            breakout_signals({**c, 'outcomeHorizonBars': 1, 'confirmationBars': 2})
        with self.assertRaises(ValidationError):
            self.iv.validate({**c, 'extra': 1})


if __name__ == '__main__':
    unittest.main()
