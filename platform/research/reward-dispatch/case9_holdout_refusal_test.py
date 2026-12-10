"""#90 handoff case 9, read-only probe of the current fail-closed holdout refusal.

It uses the existing contribution-evaluation code unchanged. It turns on no private evaluation, disclosure mechanism or
ledger policy: the point is that nothing short of that owner change admits a protected holdout today.

    python3 -I platform/research/reward-dispatch/case9_holdout_refusal_test.py
"""
import sys
import unittest
from dataclasses import asdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "services/fl-coordinator/contribution-evaluation"))
from experiment import Access, Predictor, PublicHoldout, digest, evaluate, synthetic_rows  # noqa: E402


class HoldoutRefusal(unittest.TestCase):
    def setUp(self):
        self.rows = synthetic_rows(2)
        self.digest = digest([asdict(r) for r in self.rows])
        self.loads = []
        # An authorizer that says yes to everyone: admission must still refuse any non-public mode.
        self.store = PublicHoldout("v1", self.digest, lambda: (self.loads.append(1) or self.rows), lambda access: True)

    def test_every_non_public_mode_is_refused_before_the_loader_even_when_authorized(self):
        for mode in ["private", "protected", "protected_holdout", "holdout", "dp", "private_dp", "", "PUBLIC_SYNTHETIC", "public_synthetic "]:
            with self.subTest(mode=mode), self.assertRaisesRegex(PermissionError, "denied before read"):
                self.store.read(Access("owner", "v1", self.digest, mode))
        self.assertEqual(self.loads, [])
        self.assertEqual(self.store.reads, 0)

    def test_repeated_refusals_never_count_as_reads_or_load_data(self):
        for _ in range(25):
            with self.assertRaises(PermissionError):
                self.store.read(Access("owner", "v1", self.digest, "private"))
        self.assertEqual((self.store.reads, self.loads), (0, []))

    def test_public_synthetic_evaluation_reports_no_private_epsilon_or_release(self):
        result = evaluate([Predictor("a", "a", 1, 0, 1), Predictor("b", "b", 0, 1, 1)], [1, 2, 3], [1, 2, 4], 20)
        self.assertIsNone(result["cost"]["private_epsilon"])
        self.assertEqual(result["cost"]["private_release"], "unavailable")


if __name__ == "__main__":
    unittest.main()
