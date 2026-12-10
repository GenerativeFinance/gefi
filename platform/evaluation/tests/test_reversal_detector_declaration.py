"""reversal-detector-1.0.0 declaration: closed contract for the unchanged GF-M54 producer, bound to its retained evidence."""
import copy
import hashlib
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, ValidationError

from gefi_quant.cash import NumericalError
from gefi_quant.reversal_detector import VERSION, reversal_detector

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / 'services/quant-engine'


def sha(path):
    return hashlib.sha256((PLATFORM / path).read_bytes()).hexdigest()


class ReversalDetectorDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads((QUANT / 'declarations' / f'{VERSION}.json').read_bytes())
        cls.example = json.loads((QUANT / 'declarations' / f'{VERSION}-example.json').read_bytes())
        cls.cases = {c['id']: c for c in json.loads((PLATFORM / cls.d['evidence']['independentInputs']['path']).read_bytes())['cases']}
        cls.iv, cls.ov = Draft202012Validator(cls.d['inputSchema']), Draft202012Validator(cls.d['outputSchema'])

    def run_valid(self, c):
        self.iv.validate(c)
        out = reversal_detector(copy.deepcopy(c))
        self.ov.validate(out)
        return out

    def test_identity_and_every_declared_field(self):
        for key in ('inputSchema', 'outputSchema', 'units', 'horizon', 'rounding', 'missingValues', 'permittedUse', 'limitations'):
            self.assertTrue(self.d[key], key)
        for key in ('inputSchema', 'outputSchema'):
            Draft202012Validator.check_schema(self.d[key])
        self.assertEqual((self.d['experimentId'], self.d['modelDefinitionId'], self.d['issue']), ('GF-M54', 'model-reversal-detector', 166))
        self.assertEqual(self.d['producer']['modelVersionId'], 'reversal-detector-1_0_0')

    def test_worked_example_reproduces(self):
        out = self.run_valid(self.example['input'])
        self.assertEqual(out, self.example['output'])
        self.assertEqual(out['computationStatus'], 'computed_provisional')
        self.assertEqual(out['separation'], {'featureLeakageBars': [], 'overlappingTargetWindows': 0, 'labelFeatureSeparation': 'passed'})
        for label in out['labels']:
            self.assertGreater(label['confirmationBar'], label['bar'])

    def test_pins_bind_the_bytes_the_retained_attempt_measured(self):
        for pin in [self.d['producer'], *self.d['producer']['dependencies'], *(v for v in self.d['evidence'].values() if isinstance(v, dict))]:
            self.assertEqual(sha(pin['path']), pin['sha256'], pin['path'])
        attempt = json.loads((PLATFORM / self.d['evidence']['finalAttempt']['path']).read_bytes())
        for pin in [self.d['producer'], *self.d['producer']['dependencies']]:
            self.assertEqual(attempt['sources']['platform/' + pin['path']], pin['sha256'], pin['path'])
        self.assertEqual((attempt['status'], attempt['fullModelExperimentStatus'], attempt['admission']), ('passed', 'not_run', 'not_admitted'))

    def test_reference_cases_fit_the_schemas_or_are_refused(self):
        for cid in ('hand_labels_purge_and_trade', 'zigzag_perfect_signals'):
            self.assertEqual(self.run_valid(self.cases[cid]['input'])['computationStatus'], 'computed_provisional', cid)
        blocked = self.run_valid(self.cases['proof_required_blocked']['input'])
        self.assertEqual((blocked['computationStatus'], blocked['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        self.iv.validate(self.cases['overlapping_partitions_rejected']['input'])
        with self.assertRaises(NumericalError):
            reversal_detector(copy.deepcopy(self.cases['overlapping_partitions_rejected']['input']))

    def test_purge_leaves_no_overlapping_target_windows_as_windows_grow(self):
        for horizon in (1, 3, 6, 9):
            c = copy.deepcopy(self.example['input'])
            c['event']['horizonBars'] = horizon
            out = self.run_valid(c)
            train = next(p for p in out['partitions'] if p['role'] == 'train')
            self.assertEqual(out['separation']['overlappingTargetWindows'], 0, horizon)
            self.assertEqual(train['purgedBars'], min(9, horizon + c['event']['priorBars']), horizon)

    def test_refusals(self):
        c = copy.deepcopy(self.example['input'])
        with self.assertRaises(NumericalError):
            reversal_detector({**c, 'regimes': c['regimes'][:-1]})
        with self.assertRaises(NumericalError):
            reversal_detector({**c, 'signals': c['signals'][:-1]})
        bad = copy.deepcopy(c)
        bad['prices'][0] = '0'
        with self.assertRaises(NumericalError):
            reversal_detector(bad)
        with self.assertRaises(ValidationError):
            self.iv.validate({**c, 'extra': 1})


if __name__ == '__main__':
    unittest.main()
