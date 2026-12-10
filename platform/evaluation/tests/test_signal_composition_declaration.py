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

from gefi_quant.signal_composition import VERSION, compose_signals
from gefi_quant.strategy_construction import construct_strategy


class SignalCompositionDeclarationTests(unittest.TestCase):
    def setUp(self):
        self.declaration = json.loads((DECLARATIONS / f'{VERSION}.json').read_bytes())
        self.fixture = json.loads((DECLARATIONS / f'{VERSION}-example.json').read_bytes())
        self.input_schema = Draft202012Validator(self.declaration['inputSchema'])
        self.output_schema = Draft202012Validator(self.declaration['outputSchema'])

    def test_declaration_checks_exact_files_and_transitive_imports(self):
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

    def test_worked_output_and_existing_constructor_readback(self):
        for schema in (self.input_schema, self.output_schema):
            Draft202012Validator.check_schema(schema.schema)
        config = self.fixture['input']
        self.input_schema.validate(config)
        observed = compose_signals(config)
        self.output_schema.validate(observed)
        self.assertEqual(observed, self.fixture['observedOutput'])
        constructor = self.fixture['existingConstructorInput']
        for key in ('signals', 'signalPolicy', 'decisionDate'):
            self.assertEqual(constructor[key], observed[key])
        result = construct_strategy(constructor)
        expected = self.fixture['existingConstructorReadback']
        self.assertEqual(result['targets'], expected['targets'])
        self.assertEqual(result['modelVersion'], expected['modelVersion'])
        self.assertEqual(result['configurationSha256'], expected['configurationSha256'])
        self.assertEqual(result['stages']['costs']['totalCostMinor'], expected['feesMinor'])
        self.assertEqual(result['stages']['sizing']['budgetIdentityResidualMinor'], expected['budgetIdentityResidualMinor'])

    def test_partial_unavailable_and_closed_shapes(self):
        config = copy.deepcopy(self.fixture['input'])
        config['observations'] = [row for row in config['observations'] if row['assetId'] == 'A']
        partial = compose_signals(config)
        self.output_schema.validate(partial)
        self.assertEqual(partial['computationStatus'], 'computed_partial')
        config['observations'] = []
        result = compose_signals(config)
        self.output_schema.validate(result)
        self.assertEqual(result['computationStatus'], 'unavailable')
        blocked = compose_signals({**config, 'requestedAssurance': 'proof_required'})
        self.output_schema.validate(blocked)
        self.assertEqual(blocked['computationStatus'], 'blocked')
        config['sources'][0]['weightPpm'] = '750000'
        with self.assertRaises(ValidationError):
            self.input_schema.validate(config)
        partial['assets'][0]['components'][0]['observation']['unbound'] = True
        with self.assertRaises(ValidationError):
            self.output_schema.validate(partial)
