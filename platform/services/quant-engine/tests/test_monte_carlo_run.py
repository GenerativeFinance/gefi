import copy
import json
import math
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.monte_carlo import monte_carlo
from gefi_quant.monte_carlo_run import run_monte_carlo
from test_monte_carlo_dependence import BASE


class MonteCarloExecutionTests(unittest.TestCase):
    def test_request_retains_seed_core_outcome_and_runtime_identity(self):
        request = {'configuration': {**BASE, 'seed': '42', 'paths': 256, 'samplePaths': 1}, 'requestedAssurance': 'none'}
        before = copy.deepcopy(request)
        result = run_monte_carlo(request)
        self.assertEqual(result, run_monte_carlo(request))
        self.assertEqual(result['modelResult'], monte_carlo(request['configuration']))
        self.assertEqual(result['scope'], 'synthetic_index_simulation')
        self.assertEqual((result['modelResult']['seed'], result['modelResult']['stream']), ('42', '54'))
        self.assertRegex(result['runtimeObservation']['executableSha256'], '^[0-9a-f]{64}$')
        self.assertEqual(request, before)

    def test_replays_the_published_1_0_0_example(self):
        example_path = Path(__file__).resolve().parent.parent / 'declarations' / 'monte-carlo-run-1.0.0-example.json'
        example = json.loads(example_path.read_text())
        observed = run_monte_carlo(example['input'])
        expected = example['output']
        self.assertEqual(observed.keys(), expected.keys())

        for key in expected.keys() - {'runtimeObservation', 'modelResult'}:
            self.assertEqual(observed[key], expected[key], key)
        self.assertEqual(observed['runtimeObservation'].keys(), expected['runtimeObservation'].keys())
        self.assertRegex(observed['runtimeObservation']['executableSha256'], '^[0-9a-f]{64}$')

        # Trigonometry and accumulation can vary slightly with libm; IDs, counts and labels remain exact.
        def compare(actual, reference, path):
            if isinstance(reference, dict):
                self.assertEqual(actual.keys(), reference.keys(), path)
                for key in reference:
                    compare(actual[key], reference[key], f'{path}.{key}')
            elif isinstance(reference, list):
                self.assertEqual(len(actual), len(reference), path)
                for i, (value, target) in enumerate(zip(actual, reference)):
                    compare(value, target, f'{path}[{i}]')
            elif isinstance(reference, float):
                self.assertIs(type(actual), float, path)
                self.assertTrue(math.isclose(actual, reference, rel_tol=1e-12, abs_tol=1e-10),
                                f'{path}: {actual} != {reference}')
            else:
                self.assertIs(type(actual), type(reference), path)
                self.assertEqual(actual, reference, path)

        compare(observed['modelResult'], expected['modelResult'], 'modelResult')

    def test_unsupported_proof_and_excess_compute(self):
        proof = run_monte_carlo({'configuration': BASE, 'requestedAssurance': 'proof_required'})
        self.assertEqual((proof['computationStatus'], proof['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        self.assertNotIn('modelResult', proof)
        with self.assertRaisesRegex(NumericalError, 'SIMULATION_RESOURCE_LIMIT'):
            run_monte_carlo({'configuration': {**BASE, 'paths': 20_000, 'steps': 120}, 'requestedAssurance': 'none'})
