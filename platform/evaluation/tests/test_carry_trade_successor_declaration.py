"""Versioned carry domain candidate binds the old calculation and a new guard."""
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator

from gefi_quant.carry_trade_110 import VERSION, carry_trade

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / 'services/quant-engine'


class CarrySuccessorDeclarationTests(unittest.TestCase):
    def test_pins_and_worked_output_validate(self):
        directory = ENGINE / 'declarations'
        d = json.loads((directory / f'{VERSION}.json').read_bytes())
        schema = PLATFORM / 'packages/schemas/src/domain/model-declaration.schema.json'
        Draft202012Validator(json.loads(schema.read_bytes())).validate(d)
        producer = d['producer']
        for p in [producer, *producer['dependencies'], d['evidence']['historical']]:
            self.assertEqual(sha256((PLATFORM / p['path']).read_bytes()).hexdigest(), p['sha256'])
        relative = str((PLATFORM / producer['path']).relative_to(ENGINE))
        closure = json.loads(subprocess.check_output([sys.executable, str(PLATFORM / 'ci/import_closure.py'),
                                                      str(ENGINE), relative]))[relative]
        self.assertEqual(closure, [str((PLATFORM / p['path']).relative_to(ENGINE)) for p in producer['dependencies']])
        request = json.loads((directory / 'carry-trade-1.0.0-example.json').read_bytes())['input']
        Draft202012Validator(d['inputSchema']).validate(request)
        output = Draft202012Validator(d['outputSchema'])
        output.validate(carry_trade(request))
        output.validate(carry_trade({**request, 'requestedAssurance': 'proof_required'}))
