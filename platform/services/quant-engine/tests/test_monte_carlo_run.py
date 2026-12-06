import copy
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

    def test_unsupported_proof_and_excess_compute(self):
        proof = run_monte_carlo({'configuration': BASE, 'requestedAssurance': 'proof_required'})
        self.assertEqual((proof['computationStatus'], proof['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        self.assertNotIn('modelResult', proof)
        with self.assertRaisesRegex(NumericalError, 'SIMULATION_RESOURCE_LIMIT'):
            run_monte_carlo({'configuration': {**BASE, 'paths': 20_000, 'steps': 120}, 'requestedAssurance': 'none'})
