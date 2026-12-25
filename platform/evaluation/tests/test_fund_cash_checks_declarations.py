"""Declarations of the GF-M39 fund-cash checks 1.1.0 (#151)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import random
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant import fund_cash_checks
from gefi_quant.cash import NumericalError
import import_closure

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / 'services/quant-engine'
DECLARATIONS = ENGINE / 'declarations'
NAMES = ('fund-cash-forecast-error-1.1.0', 'fund-cash-reconciliation-1.1.0')
EDGES = (0, 1, -1, True, None, '0', '1', '999', '9' * 18, '9223372036854775807', '0001-01-01', '9999-12-31', '2026-04-01', 'EUR', 'x', [], {})


def places(value, at=()):
    for key in value if isinstance(value, dict) else range(len(value)) if isinstance(value, list) else ():
        yield (*at, key)
        yield from places(value[key], (*at, key))


class DeclarationTests(unittest.TestCase):
    def test_pins_example_and_altered_inputs(self):
        for name in NAMES:
            with self.subTest(name):
                declared = json.loads((DECLARATIONS / f'{name}.json').read_text())
                example = json.loads((DECLARATIONS / f'{name}-example.json').read_text())
                producer = declared['producer']
                files = {producer['path']: producer['sha256'], **{d['path']: d['sha256'] for d in producer['dependencies']}}
                self.assertEqual(files, {p: sha256((PLATFORM / p).read_bytes()).hexdigest() for p in files})
                self.assertEqual({p for p in files if p != producer['path']},
                                 {f'services/quant-engine/{p}' for p in import_closure.closure(ENGINE, PLATFORM / producer['path'])})
                self.assertEqual(producer['modelVersionId'], name.replace('.', '_'))
                accepts, returns = (Draft202012Validator(declared[k], format_checker=FormatChecker()) for k in ('inputSchema', 'outputSchema'))
                entry = getattr(fund_cash_checks, producer['entry'].rsplit('.', 1)[1])
                accepts.validate(example['input'])
                returns.validate(example['output'])
                self.assertEqual(entry(deepcopy(example['input'])), example['output'])
                codes = set(declared['errors']['modelCodes']) | set(declared['errors']['innerProducerCodes'])
                rng, ran = random.Random(name), 0
                pool = [(at, value) for at in places(example['input']) for value in EDGES]
                for at, value in rng.sample(pool, len(pool)):
                    case = deepcopy(example['input'])
                    holder = case
                    for key in at[:-1]:
                        holder = holder[key]
                    holder[at[-1]] = value
                    if not accepts.is_valid(case):
                        continue
                    ran += 1
                    try:
                        out = entry(case)
                    except NumericalError as error:
                        self.assertIn(error.code, codes)
                    else:
                        returns.validate(json.loads(json.dumps(out)))
                self.assertGreater(ran, 60)


if __name__ == '__main__':
    unittest.main()
