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

from gefi_quant.paper_book_execution import VERSION, replay_paper_execution



class PaperBookDeclarationTests(unittest.TestCase):
    def setUp(self):
        self.declaration = json.loads((DECLARATIONS / f'{VERSION}.json').read_text())
        self.example = json.loads((DECLARATIONS / f'{VERSION}-example.json').read_text())
        self.input_schema = Draft202012Validator(self.declaration['inputSchema'])
        self.output_schema = Draft202012Validator(self.declaration['outputSchema'])

    def test_actual_import_closure_and_all_file_pins(self):
        producer = self.declaration['producer']
        relative = Path(producer['path']).relative_to(ENGINE.relative_to(PLATFORM)).as_posix()
        closure = json.loads(subprocess.check_output([
            sys.executable, str(PLATFORM / 'ci/import_closure.py'), str(ENGINE), relative,
        ]))[relative]
        self.assertEqual([item['path'] for item in producer['dependencies']],
                         [f'services/quant-engine/{path}' for path in closure])
        for pin in [producer, *producer['dependencies'], self.declaration['evidence']['workedFixture'],
                    self.declaration['evidence']['independentNumericalTests']]:
            with self.subTest(path=pin['path']):
                self.assertEqual(hashlib.sha256((PLATFORM / pin['path']).read_bytes()).hexdigest(), pin['sha256'])

    def test_complete_worked_interface_and_blocked_shape(self):
        for schema in (self.input_schema, self.output_schema):
            Draft202012Validator.check_schema(schema.schema)
        config = self.example['input']
        self.input_schema.validate(config)
        actual = replay_paper_execution(config)
        self.output_schema.validate(actual)
        self.assertEqual(actual, self.example['observedOutput'])
        blocked = {**config, 'requestedAssurance': 'proof_required'}
        self.input_schema.validate(blocked)
        refusal = replay_paper_execution(blocked)
        self.output_schema.validate(refusal)
        self.assertEqual(refusal['computationStatus'], 'blocked')

    def test_input_and_output_reject_unbound_fields(self):
        input_ = copy.deepcopy(self.example['input'])
        input_['book'][0]['quote']['venue'] = 'unbound'
        with self.assertRaises(ValidationError):
            self.input_schema.validate(input_)
        output = copy.deepcopy(self.example['observedOutput'])
        output['runs'][0]['schedules']['supplied']['feesMinor']['denominator'] = '0'
        with self.assertRaises(ValidationError):
            self.output_schema.validate(output)
