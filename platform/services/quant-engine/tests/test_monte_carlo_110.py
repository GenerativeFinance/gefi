"""monte-carlo-1.1.0 (#200) returns the numbers of 1.0.0, with a status and a digest of the input."""
import copy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.monte_carlo import monte_carlo as version_100
from gefi_quant.monte_carlo_110 import VERSION, monte_carlo

CONFIG = {'process': 'correlated_geometric_index', 'currency': None, 'stateUnit': 'dimensionless_index_level', 'timeBasis': 'ACT/365F',
          'startDate': '2026-01-01', 'stepDays': 30, 'steps': 12, 'paths': 300, 'rng': 'pcg32-xsh-rr-64-32-box-muller-v1', 'seed': '42', 'stream': '54',
          'driftConvention': 'arithmetic_sde_drift', 'correlation': [[1, 0.5], [0.5, 1]], 'samplePaths': 2,
          'states': [{'id': name, 'initialLevel': 100, 'annualDriftPpm': 50000, 'annualVolatilityPpm': 200000} for name in ('a', 'b')]}


class MonteCarlo110(unittest.TestCase):
    def test_the_numbers_are_those_of_the_first_version(self):
        out, before = monte_carlo({**CONFIG, 'requestedAssurance': 'none'}), version_100(CONFIG)
        new = {'modelVersion', 'configurationSha256', 'sourceIdentityStatus', 'computationStatus'}
        self.assertEqual({k: v for k, v in out.items() if k not in new}, {k: v for k, v in before.items() if k not in ('modelVersion', 'runtimeStatus')})
        self.assertEqual((out['modelVersion'], out['computationStatus']), (VERSION, 'computed'))

    def test_a_proof_is_refused_before_anything_is_simulated(self):
        out = monte_carlo({**CONFIG, 'paths': 10 ** 9, 'requestedAssurance': 'proof_required'})
        self.assertEqual((out['computationStatus'], out['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_refusals(self):
        for change, code in (({}, 'INPUT_FIELDS'), ({'requestedAssurance': 'some'}, 'ASSURANCE_POLICY'),
                             ({'requestedAssurance': 'none', 'extra': 1}, 'INPUT_FIELDS'), ({'requestedAssurance': 'none', 'paths': 20001}, 'INVALID_INTEGER')):
            with self.subTest(change), self.assertRaises(NumericalError) as raised:
                monte_carlo({**CONFIG, **change})
            self.assertEqual(raised.exception.code, code)
        with self.assertRaises(NumericalError):
            monte_carlo([])

    def test_the_input_is_left_alone(self):
        data = {**CONFIG, 'requestedAssurance': 'none'}
        before = copy.deepcopy(data)
        monte_carlo(data)
        self.assertEqual(data, before)


if __name__ == '__main__':
    unittest.main()
