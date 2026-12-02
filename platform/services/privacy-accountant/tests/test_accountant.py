from dataclasses import asdict, replace
import importlib.metadata
import json
import math
import unittest
from unittest.mock import patch

from gefi_privacy_accountant import (
    ACCOUNTANT, ORDERS, AccountingError, CapabilityUnavailable, Exposure,
    GaussianPolicy, account, require_production_release,
)
from gefi_privacy_accountant.reference import (
    analytic_gaussian_epsilon, basic_rdp_epsilon, clip_public_fixture, rdp_curve,
)


def exposure(index=0, sigma=2.0, model="model-a", scope="protected-a"):
    return Exposure(f"exposure-{index}", scope, model, f"{index:064x}", GaussianPolicy(1.0, sigma, 2, 3))


class GaussianAccounting(unittest.TestCase):
    def test_empty_history(self):
        result = account("protected-a", [], 1e-5)
        self.assertEqual(result.epsilon, 0.0)
        self.assertEqual(result.rdp, (0.0,) * len(ORDERS))
        self.assertEqual(result.exposure_count, 0)
        self.assertEqual(result.assurance, "conditional_accounting_only")

    def test_real_accountant_matches_independent_curve_and_safety_bounds(self):
        for multipliers in ([1.0], [2.0], [3.0], [1.0, 2.0], [2.0] * 10):
            with self.subTest(multipliers=multipliers):
                result = account("protected-a", [exposure(i, s) for i, s in enumerate(multipliers)], 1e-5)
                expected = rdp_curve(multipliers)
                for measured, oracle in zip(result.rdp, expected):
                    self.assertTrue(math.isclose(measured, oracle, rel_tol=2e-14, abs_tol=1e-14))
                # A valid upper bound must not go below exact Gaussian privacy loss.
                self.assertGreaterEqual(result.epsilon + 1e-10, analytic_gaussian_epsilon(multipliers, 1e-5))
                self.assertLessEqual(result.epsilon, basic_rdp_epsilon(multipliers, 1e-5) + 1e-10)
                self.assertEqual(result.accountant, ACCOUNTANT)
                self.assertIn(result.optimal_order, ORDERS)
                self.assertEqual(result.exposure_count, len(multipliers))

    def test_monotonic_composition_and_delta(self):
        one = account("protected-a", [exposure()], 1e-5)
        two = account("protected-a", [exposure(), exposure(1)], 1e-5)
        tighter_delta = account("protected-a", [exposure()], 1e-8)
        more_noise = account("protected-a", [exposure(sigma=3)], 1e-5)
        self.assertGreater(two.epsilon, one.epsilon)
        self.assertGreater(tighter_delta.epsilon, one.epsilon)
        self.assertLess(more_noise.epsilon, one.epsilon)
        self.assertNotEqual(one.epsilon, 0.5)

    def test_models_do_not_reset_the_protected_scope(self):
        events = [exposure(0, model="model-a"), exposure(1, model="model-b")]
        result = account("protected-a", events, 1e-5)
        self.assertEqual(result, account("protected-a", list(reversed(events)), 1e-5))
        self.assertGreater(result.epsilon, account("protected-a", events[:1], 1e-5).epsilon)
        with self.assertRaises(AccountingError):
            account("protected-a", [*events, exposure(2, scope="protected-b")], 1e-5)

    def test_delivery_retry_is_deduplicated_but_new_release_is_composed(self):
        event = exposure()
        original = account("protected-a", [event], 1e-5)
        retry = account("protected-a", [event, event], 1e-5)
        self.assertEqual(original.epsilon, retry.epsilon)
        self.assertEqual(retry.exposure_count, 1)
        self.assertEqual(retry.duplicate_deliveries, 1)
        new_release = account("protected-a", [event, exposure(1)], 1e-5)
        self.assertEqual(new_release.exposure_count, 2)
        self.assertGreater(new_release.epsilon, original.epsilon)

    def test_changed_immutable_release_identity_is_rejected(self):
        event = exposure()
        for changed in (replace(event, artifact_digest="b" * 64), replace(event, model_id="model-b"), replace(event, policy=replace(event.policy, noise_multiplier=3))):
            with self.subTest(changed=changed):
                with self.assertRaises(AccountingError):
                    account("protected-a", [event, changed], 1e-5)

    def test_rehydrated_records_recompute_identically(self):
        events = [exposure(0), exposure(1, sigma=3, model="model-b")]
        records = json.loads(json.dumps([asdict(e) for e in events]))
        restored = [Exposure(**{**r, "policy": GaussianPolicy(**r["policy"])}) for r in records]
        self.assertEqual(account("protected-a", restored, 1e-5), account("protected-a", events, 1e-5))
        # This is deterministic rehydration, not a claim of a durable ledger.

    def test_public_sum_mean_scaling_preserves_noise_to_sensitivity_ratio(self):
        policy = exposure().policy
        self.assertEqual(policy.sensitivity, 1 / 3)
        self.assertEqual(policy.noise_standard_deviation, 2 / 3)
        sum_policy = replace(policy, query="sum")
        self.assertEqual(sum_policy.sensitivity, 1)
        self.assertEqual(sum_policy.noise_standard_deviation, 2)
        sum_event = replace(exposure(), policy=sum_policy)
        self.assertEqual(account("protected-a", [sum_event], 1e-5).epsilon, account("protected-a", [exposure()], 1e-5).epsilon)

    def test_policy_rejects_unsupported_and_malformed_parameters(self):
        original = exposure().policy
        bad = {
            "profile": ["unknown", None], "adjacency": ["replace_one", "add_remove"],
            "query": ["weighted_mean", "max"], "sampling_rate": [0, 0.1, 1.1, True],
            "clip_norm": [0, -1, 1e10, float("nan"), float("inf"), True, "1"],
            "noise_multiplier": [0, -1, 0.001, 1001, float("nan"), float("inf"), True],
            "dimensions": [0, 4097, 1.5, True], "roster_size": [0, 10001, 3.0, True],
        }
        for name, values in bad.items():
            for value in values:
                with self.subTest(name=name, value=value):
                    with self.assertRaises(AccountingError):
                        replace(original, **{name: value})
        with self.assertRaises(TypeError):
            GaussianPolicy(**{**asdict(original), "seed": 42})
        GaussianPolicy(1e-9, 0.01, 1, 1)
        GaussianPolicy(1e9, 1000, 4096, 10000)

    def test_invalid_delta_identifiers_and_records(self):
        for value in (0, -1, 1, float("nan"), float("inf"), True, "1e-5"):
            with self.subTest(delta=value):
                with self.assertRaises(AccountingError):
                    account("protected-a", [], value)
        for value in ("", "scope\n", "a" * 129, None):
            with self.assertRaises(AccountingError):
                account(value, [], 1e-5)
        for events in ([{"dpApplied": True}], iter([]), [None]):
            with self.assertRaises(AccountingError):
                account("protected-a", events, 1e-5)
        for digest in ("a" * 63, "A" * 64, "a" * 64 + "\n", None):
            with self.assertRaises(AccountingError):
                replace(exposure(), artifact_digest=digest)

    def test_resource_bound_precedes_backend_execution(self):
        with patch("gefi_privacy_accountant._backend") as backend:
            with self.assertRaises(AccountingError):
                account("protected-a", [exposure()] * 10001, 1e-5)
            backend.assert_not_called()

    def test_backend_unavailable_or_wrong_version_never_yields_zero_cost(self):
        for failure in (importlib.metadata.PackageNotFoundError("dp-accounting"), "0.5.0"):
            kwargs = {"side_effect": failure} if isinstance(failure, Exception) else {"return_value": failure}
            with patch("gefi_privacy_accountant.importlib.metadata.version", **kwargs):
                with self.assertRaises(CapabilityUnavailable):
                    account("protected-a", [], 1e-5)

    def test_production_release_remains_unavailable(self):
        with self.assertRaisesRegex(CapabilityUnavailable, "sampler.*boundary"):
            require_production_release()

    def test_public_fixture_clipping_and_shape_bounds(self):
        policy = GaussianPolicy(1, 2, 2, 3)
        self.assertEqual(clip_public_fixture([0, 0], policy), (0, 0))
        clipped = clip_public_fixture([3, 4], policy)
        self.assertAlmostEqual(clipped[0], 0.6)
        self.assertAlmostEqual(clipped[1], 0.8)
        self.assertAlmostEqual(math.hypot(*clipped), 1.0)
        for value in ([1], [1, 2, 3], [True, 1], [float("nan"), 1], [float("inf"), 1], [1e101, 1], ["1", 1]):
            with self.assertRaises(AccountingError):
                clip_public_fixture(value, policy)
        # Exact extreme neighboring scalar values for zero-out sensitivity C.
        scalar = replace(policy, dimensions=1)
        self.assertEqual(clip_public_fixture([-100], scalar), (-1,))
        self.assertEqual(clip_public_fixture([100], scalar), (1,))
        self.assertEqual(clip_public_fixture([0], scalar), (0,))


if __name__ == "__main__":
    unittest.main(verbosity=2)
