"""Declarations of the GF-M11 grounding (#124) and GF-M12 image (#125) evaluators, versions 1.1.0."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import random
import unittest

from jsonschema import Draft202012Validator, FormatChecker

import importlib
from gefi_quant.cash import NumericalError
from gefi_quant.tm_grounding_eval_110 import evaluate_cases_110
import import_closure

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / 'services/quant-engine'
DECLARATIONS = ENGINE / 'declarations'
NAMES = ('tm-grounding-eval-1.1.0', 'claim-image-eval-localisation-1.1.0', 'claim-image-eval-hash-robustness-1.1.0')
EDGES = (0, 1, -1, True, None, '0', '1', '0.5', '1001-01-01', '2026-03-02', '9998-12-31T23:59:59Z', 'accept', 'review', 'x', 'S1', 'O1', 'tx:T1',
         '0' * 16, 'transfer', ['tx:T1', 'Transaction'], ['inbound'], [], {})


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
                self.assertEqual(producer['modelVersionId'], producer['version'].replace('.', '_'))
                accepts, returns = (Draft202012Validator(declared[k], format_checker=FormatChecker()) for k in ('inputSchema', 'outputSchema'))
                entry = getattr(importlib.import_module(producer['module']), producer['entry'].rsplit('.', 1)[1])
                accepts.validate(example['input'])
                returns.validate(example['output'])
                self.assertEqual(entry(deepcopy(example['input'])), example['output'])
                codes = set(declared['errors']['codes'])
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

    def test_the_longest_masked_sentence_fits_the_schema(self):
        declared = json.loads((DECLARATIONS / 'tm-grounding-eval-1.1.0.json').read_text())
        case = json.loads((DECLARATIONS / 'tm-grounding-eval-1.1.0-example.json').read_text())['input']
        case['cases'][0]['input']['sensitiveValues'] = ['QXZ']
        case['cases'][0]['input']['draft']['sentences'][0]['text'] = ' '.join(['QXZ'] * 500) + ' '
        Draft202012Validator(declared['inputSchema']).validate(case)
        out = evaluate_cases_110(case)
        self.assertEqual(len(out['sentences'][0]['text']), 5500)
        Draft202012Validator(declared['outputSchema']).validate(out)


if __name__ == '__main__':
    unittest.main()
