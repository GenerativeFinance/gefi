import copy
import hashlib
from itertools import product
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, ValidationError

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / 'services/quant-engine'
DECLARATIONS = ENGINE / 'declarations'
sys.path[:0] = [str(ENGINE), str(PLATFORM / 'evaluation')]

from gefi_quant.paper_book_execution import VERSION, replay_paper_execution
from gefi_quant.reference_common import NumericalError
from gfm_measures.gf_m73 import grid_input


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

    def test_the_frozen_study_replays_exactly_and_conforms(self):
        study = json.loads((ENGINE / 'tests/reference_studies/paper-book-execution-2026-12-27-observed.json').read_bytes())
        self.assertEqual((study['status'], len(study['cases'])), ('passed', 15))
        for case in study['cases']:
            with self.subTest(case=case['id']):
                if 'errorCode' in case['observed']:
                    with self.assertRaises(NumericalError) as refusal:
                        replay_paper_execution(copy.deepcopy(case['input']))
                    self.assertEqual(refusal.exception.code, case['observed']['errorCode'])
                else:
                    self.input_schema.validate(case['input'])
                    self.output_schema.validate(case['observed'])
                    self.assertEqual(replay_paper_execution(copy.deepcopy(case['input'])), case['observed'])

    def test_the_registered_grid_conforms(self):
        grid = json.loads((PLATFORM / 'evaluation/gfm_protocols/plans/GF-M73.json').read_bytes())['population']['perturbationGrid']
        base = json.loads((ENGINE / 'tests/reference_studies/paper-book-execution-2026-12-27-inputs.json').read_bytes())['cases'][0]['input']
        for parts in product(*(grid[name] for name in ('markets', 'orders', 'limits', 'costs'))):
            with self.subTest(case=[part['id'] for part in parts]):
                data = grid_input(base, grid, *parts)
                self.input_schema.validate(data)
                self.output_schema.validate(replay_paper_execution(data))

    def test_input_and_output_reject_unbound_fields(self):
        input_ = copy.deepcopy(self.example['input'])
        input_['book'][0]['quote']['venue'] = 'unbound'
        with self.assertRaises(ValidationError):
            self.input_schema.validate(input_)
        output = copy.deepcopy(self.example['observedOutput'])
        output['runs'][0]['schedules']['supplied']['feesMinor']['denominator'] = '0'
        with self.assertRaises(ValidationError):
            self.output_schema.validate(output)
