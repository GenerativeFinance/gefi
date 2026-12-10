import copy
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, ValidationError

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / 'services/quant-engine'
DECLARATIONS = ENGINE / 'declarations'
sys.path.insert(0, str(ENGINE))

from gefi_quant.execution_completion_policy import VERSION, train_completion_policy


class CompletionPolicyDeclarationTests(unittest.TestCase):
    def setUp(self):
        self.declaration = json.loads((DECLARATIONS / f'{VERSION}.json').read_text())
        self.example = json.loads((DECLARATIONS / f'{VERSION}-example.json').read_text())
        self.input_schema = Draft202012Validator(self.declaration['inputSchema'])
        self.output_schema = Draft202012Validator(self.declaration['outputSchema'])

    def test_complete_import_closure_and_pins(self):
        producer = self.declaration['producer']
        relative = Path(producer['path']).relative_to(ENGINE.relative_to(PLATFORM)).as_posix()
        closure = json.loads(subprocess.check_output([
            sys.executable, str(PLATFORM / 'ci/import_closure.py'), str(ENGINE), relative,
        ]))[relative]
        self.assertEqual([row['path'] for row in producer['dependencies']],
                         [f'services/quant-engine/{path}' for path in closure])
        pins = [producer, *producer['dependencies'], *(row for row in self.declaration['evidence'].values()
                                                     if isinstance(row, dict))]
        for row in pins:
            with self.subTest(path=row['path']):
                self.assertEqual(hashlib.sha256((PLATFORM / row['path']).read_bytes()).hexdigest(), row['sha256'])

    def test_complete_worked_replay_and_blocked_shape(self):
        for schema in (self.input_schema, self.output_schema):
            Draft202012Validator.check_schema(schema.schema)
        config = self.example['input']
        self.input_schema.validate(config)
        observed = train_completion_policy(config)
        self.output_schema.validate(observed)
        self.assertEqual(observed, self.example['observedOutput'])
        blocked = train_completion_policy({**config, 'requestedAssurance': 'proof_required'})
        self.output_schema.validate(blocked)
        self.assertEqual(blocked['computationStatus'], 'blocked')

    def test_transport_rejects_inexact_seed_and_extra_output_field(self):
        config = copy.deepcopy(self.example['input'])
        config['learning']['seed'] = 2**64 - 1
        with self.assertRaises(ValidationError):
            self.input_schema.validate(config)
        observed = self.example['observedOutput']
        observed['test']['records'][0]['schedules']['learned']['unbound'] = True
        with self.assertRaises(ValidationError):
            self.output_schema.validate(observed)
