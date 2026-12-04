"""Independent public arithmetic oracles for the executed simulation path."""
import math
import unittest
from unittest.mock import patch
import numpy as np
import coordinator as c
import flower_app


def oracle(x, y, weights, bias, lr, bound, noise):
    # Scalar loops deliberately avoid the implementation's matrix/mean/norm path.
    gradient = [0.0] * (len(weights) + 1)
    for row, target in zip(x, y):
        logit = sum(float(a) * float(b) for a, b in zip(row, weights)) + bias
        error = 1 / (1 + math.exp(-logit)) - float(target)
        for j, value in enumerate(row):
            gradient[j] += float(value) * error / len(y)
        gradient[-1] += error / len(y)
    norm = math.hypot(*gradient) + 1e-12
    scale = bound / norm if norm > bound else 1.0
    clipped = [value * scale for value in gradient]
    start = list(weights) + [bias]
    return np.array([v - lr * (g + n) for v, g, n in zip(start, clipped, noise)]), clipped


class FixedNoise:
    def __init__(self, values):
        self.values = np.array(values)
        self.calls = []

    def normal(self, *, scale, size):
        self.calls.append((scale, size))
        return self.values * scale


class MechanismPathTests(unittest.TestCase):
    def test_joint_weight_bias_clipping_precedes_local_noise_and_learning_rate(self):
        x, y = np.array([[12., -5.], [4., 7.]]), np.array([0., 0.])
        noise = FixedNoise([3., -2., 4.])
        w, b = c.train_logreg_step(x, y, np.zeros(2), 0., .2, .4, 1.1, noise)
        expected, clipped = oracle(x, y, [0., 0.], 0., .2, .4, np.array([3., -2., 4.]) * .44)
        np.testing.assert_allclose(np.r_[w, b], expected, rtol=1e-14, atol=1e-15)
        self.assertLessEqual(math.hypot(*clipped), .4)
        self.assertGreater(math.hypot(*(np.r_[w, b] / -.2)), .4)
        self.assertEqual(noise.calls, [(1.1 * .4, (3,))])

    def test_participant_mean_is_clipped_after_examples_are_averaged(self):
        # Per-example clipping would produce a different answer for these rows.
        x, y = np.array([[100.], [-2.]]), np.array([0., 0.])
        w, b = c.train_logreg_step(x, y, np.zeros(1), 0., 1., 1., 0., FixedNoise([0., 0.]))
        expected, _ = oracle(x, y, [0.], 0., 1., 1., [0., 0.])
        np.testing.assert_allclose(np.r_[w, b], expected)
        per_example = np.mean([np.array([v / 2, .5]) / math.hypot(v / 2, .5) for v in [100., -2.]], axis=0)
        self.assertGreater(np.linalg.norm(expected + per_example), .1)

    def test_unclipped_nonzero_model_matches_scalar_gradient(self):
        x, y = np.array([[1., -2.], [3., .5], [-1., 4.]]), np.array([1., 0., 1.])
        w, b = c.train_logreg_step(x, y, np.array([.2, -.3]), .1, .05, 100., 0., FixedNoise([0., 0., 0.]))
        expected, _ = oracle(x, y, [.2, -.3], .1, .05, 100., [0., 0., 0.])
        np.testing.assert_allclose(np.r_[w, b], expected, rtol=1e-14, atol=1e-15)

    def test_public_seed_reveals_perturbation_exactly(self):
        x, y = np.array([[8., -2.], [3., 5.]]), np.array([0., 1.])
        noise = np.random.default_rng(123).normal(scale=1.1, size=3)
        w, b = c.train_logreg_step(x, y, np.zeros(2), 0., .2, 1., 1.1, np.random.default_rng(123))
        _, clipped = oracle(x, y, [0., 0.], 0., .2, 1., [0., 0., 0.])
        np.testing.assert_allclose(-np.r_[w, b] / .2 - noise, clipped, atol=1e-15)

    def test_round_uses_equal_client_mean_with_unequal_row_counts(self):
        counts = [1, 7, 19]
        original_data, original_hash = c.synthetic_financial_risk, c.domain_hash
        model_bytes = []
        def capture_hash(label, payload):
            if label == 'model':
                model_bytes.append(payload)
            return original_hash(label, payload)
        def data(n=200, seed=0):
            if seed == 999:
                return original_data(n, seed)
            size = counts[seed - 42]
            return np.tile([float(seed - 40), 1., -2., .5], (size, 1)), np.zeros(size)
        random = np.random.default_rng(42)
        random.normal(size=(3, 5))  # Actual coordinator consumes masks before noise.
        deltas = []
        for i in range(3):
            x, y = data(seed=42 + i)
            delta, _ = oracle(x, y, [0.] * 4, 0., .2, 1., random.normal(scale=1.1, size=5))
            deltas.append(delta)
        equal = np.array([sum(row[j] for row in deltas) / 3 for j in range(5)])
        weighted = sum(row * n for row, n in zip(deltas, counts)) / sum(counts)
        self.assertGreater(np.linalg.norm(equal - weighted), .01)
        with patch.object(c, 'synthetic_financial_risk', side_effect=data), patch.object(c, 'domain_hash', side_effect=capture_hash):
            observed = c.run_round(seed=42, simulation=True)
        # Scalar and vector arithmetic can differ in final rounding bits; inspect
        # the actual model bytes before hashing, with an explicit tolerance.
        self.assertEqual(len(model_bytes), 1)
        np.testing.assert_allclose(np.frombuffer(model_bytes[0], dtype=np.float64), equal, rtol=1e-13, atol=1e-15)
        self.assertEqual(observed['model_version_hash'], original_hash('model', model_bytes[0]))
        self.assertEqual(observed['mechanism']['aggregation'], 'equal_client_mean_of_model_deltas')

    def test_fedavg_helper_is_also_equal_client_mean(self):
        w, b = c.fedavg([np.array([1., 3.]), np.array([7., -1.])], [2., 8.])
        np.testing.assert_array_equal(w, [4., 1.])
        self.assertEqual(b, 5.)

    def test_repeatability_and_capability_metadata(self):
        a, b = c.run_round(simulation=True), c.run_round(simulation=True)
        self.assertEqual(a, b)
        self.assertEqual(a['mechanism']['production_release'], 'blocked_sampler_unavailable')
        self.assertFalse(a['mechanism']['accountant_profile_executed'])
        self.assertIsNone(a['mechanism']['epsilon_spent'])
        self.assertIsNone(a['privacy']['epsilon_spent'])
        self.assertIsNone(a['privacy']['accountant_version'])
        self.assertEqual(a['differential_privacy'], 'unavailable')

    def test_flower_import_presence_does_not_claim_strategy_execution(self):
        for available in [True, False]:
            with patch.object(flower_app, 'HAS_FLWR', available):
                result = flower_app.run_with_flower_or_fallback(simulation=True)
            self.assertEqual(result['flower_available'], available)
            self.assertEqual(result['strategy'], 'numpy_equal_client_mean')
            self.assertFalse(result['flower_strategy_executed'])


if __name__ == '__main__':
    unittest.main()
