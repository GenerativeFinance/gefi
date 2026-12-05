import importlib.metadata
import json
import math
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
from mechanism import (AccountingError, CapabilityUnavailable, GaussianPolicy,
                       SCALE, clip_quantize, measurement, sample)


class MechanismTests(unittest.TestCase):
    def policy(self, **changes):
        return GaussianPolicy(**({'clip_norm': 1, 'noise_multiplier': 2,
                                  'dimensions': 2, 'roster_size': 3} | changes))

    def test_exact_joint_clip_and_inward_quantization(self):
        self.assertEqual(clip_quantize([3, -4], self.policy()), [39321, -52428])
        self.assertEqual(clip_quantize([0, 0], self.policy()), [0, 0])
        for vector in ([3, 4], [1e100, -1e100], [1, 1e-100], [.1, .2], [-.999999, 0]):
            clipped = clip_quantize(vector, self.policy())
            self.assertLessEqual(sum(x*x for x in clipped), SCALE*SCALE)
        self.assertEqual(clip_quantize([.5, -.25], self.policy()), [32768, -16384])

    def test_no_roster_or_denominator_shrink(self):
        with self.assertRaisesRegex(AccountingError, 'fixed_roster'):
            sample([[0, 0], [1, 0]], self.policy(), allow_contrib=True)
        result = sample([[0, 0]] * 3, self.policy(), allow_contrib=True)
        self.assertEqual(result['publicDenominator'], 3)
        result = sample([[0, 0]] * 3, self.policy(query='sum'), allow_contrib=True)
        self.assertEqual(result['publicDenominator'], 1)

    def test_invalid_private_inputs_do_not_become_empty_payloads(self):
        for vector in ([], [0], [True, 0], [float('nan'), 0], [float('inf'), 0], ['1', 0], [10**1000, 0]):
            with self.subTest(vector_type=str(type(vector))):
                with self.assertRaises(AccountingError):
                    clip_quantize(vector, self.policy())

    def test_bounded_supported_profile(self):
        for changes in ({'clip_norm': .1}, {'dimensions': 65}, {'roster_size': 65}, {'clip_norm': 2048}):
            with self.assertRaises(AccountingError):
                measurement(self.policy(**changes), allow_contrib=True)
        with self.assertRaises(AccountingError):
            self.policy(sampling_rate=.1)
        with self.assertRaises(AccountingError):
            self.policy(adjacency='replace_one')

    def test_contrib_and_version_are_explicit(self):
        with self.assertRaisesRegex(CapabilityUnavailable, 'review_required'):
            measurement(self.policy())
        with patch('importlib.metadata.version', return_value='unknown'):
            with self.assertRaisesRegex(CapabilityUnavailable, 'version_unapproved'):
                measurement(self.policy(), allow_contrib=True)
        with patch('importlib.metadata.version', side_effect=importlib.metadata.PackageNotFoundError()):
            with self.assertRaisesRegex(CapabilityUnavailable, 'backend_unavailable'):
                measurement(self.policy(), allow_contrib=True)

    def test_actual_backend_privacy_map_is_conservative(self):
        for noise in (.01, .5, 2, 1000):
            m, scale, rho = measurement(self.policy(noise_multiplier=noise), allow_contrib=True)
            self.assertLessEqual(rho, 1/(2*noise*noise))
            self.assertGreaterEqual(scale, noise*SCALE)
            self.assertTrue(m.input_domain.member([0, 0]))

    def test_actual_randomized_calls_do_not_export_noise_or_inputs(self):
        results = [sample([[0, 0]]*3, self.policy(), allow_contrib=True) for _ in range(8)]
        self.assertGreater(len({tuple(x['aggregateUnits']) for x in results}), 1)
        for result in results:
            self.assertEqual(set(result), {'aggregateUnits', 'unitsPerValue', 'publicDenominator', 'mechanism'})
            self.assertTrue(result['mechanism']['samplerExecuted'])
            self.assertEqual(result['mechanism']['scope'], 'trusted_curator_component_only')
            self.assertTrue(result['mechanism']['productionRelease'].startswith('blocked_'))
            self.assertNotIn('seed', json.dumps(result))

    def test_backend_exception_does_not_echo_private_input(self):
        def broken(_):
            raise ValueError('private-input-sentinel')
        with patch('mechanism.measurement', return_value=(broken, 2, .125)):
            with self.assertRaisesRegex(CapabilityUnavailable, '^sampler_execution_failed$'):
                sample([[0, 0]]*3, self.policy(), allow_contrib=True)

    def test_private_stdio_and_seed_injection_rejection(self):
        request = {'policy': {'clip_norm': 1, 'noise_multiplier': 2, 'dimensions': 2, 'roster_size': 3},
                   'vectors': [[0, 0]]*3, 'allowContrib': True}
        run = subprocess.run([sys.executable, str(HERE/'mechanism.py')], input=json.dumps(request),
                             capture_output=True, text=True, timeout=30)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(run.stderr, '')
        self.assertEqual(len(json.loads(run.stdout)['aggregateUnits']), 2)
        for extra in ({'seed': 1}, {'verified': True}):
            failed = subprocess.run([sys.executable, str(HERE/'mechanism.py')], input=json.dumps(request | extra),
                                    capture_output=True, text=True, timeout=30)
            self.assertEqual(failed.returncode, 2)
            self.assertEqual(json.loads(failed.stdout), {'status': 'rejected', 'code': 'mechanism_unavailable_or_invalid'})
            self.assertEqual(failed.stderr, '')

    def test_oversized_private_request_is_bounded(self):
        run = subprocess.run([sys.executable, str(HERE/'mechanism.py')], input=' '*1048577,
                             capture_output=True, text=True, timeout=30)
        self.assertEqual(run.returncode, 2)
        self.assertEqual(json.loads(run.stdout), {'status': 'rejected', 'code': 'mechanism_unavailable_or_invalid'})
        self.assertEqual(run.stderr, '')


if __name__ == '__main__':
    unittest.main(verbosity=2)
