"""Counted run of the #589 public parameter projection review (#64).

``projection_review.exercise`` compares the actual OpenDP component bounds with
the owner accountant's RDP curve for seven public parameter cases, and requires
eight rejections. This runs it in the Required Python lane under the pinned
mechanism interpreter, against the pinned accountant interpreter named by
``CI_ACCOUNTANT_PYTHON``. A missing interpreter or backend fails; nothing is
skipped. No noise is sampled, no participant data is read and no ledger
transition happens. The review approves no projection, policy or release.
"""
import os
from fractions import Fraction
from pathlib import Path
import sys
import unittest

HERE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(HERE), str(HERE.parent)]
import projection_review  # noqa: E402
from gefi_privacy_accountant import ORDERS  # noqa: E402

POSITIVE = ['minimum_noise_multiplier', 'half_noise_multiplier', 'ordinary_component', 'maximum_noise_multiplier',
            'mixed_model_composition', 'minimum_grid_radius', 'maximum_shape_radius']
REJECTED = ['understated_curve', 'changed_noise_requires_reaccounting', 'wrong_protected_scope', 'wrong_accountant_version',
            'lost_composed_release', 'unsupported_component_shape', 'actual_accountant_backend_absent',
            'actual_sampler_backend_absent']


class ProjectionReview(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        accountant = os.environ.get('CI_ACCOUNTANT_PYTHON')
        if not accountant or not Path(accountant).is_file():
            raise AssertionError('CI_ACCOUNTANT_PYTHON must name the pinned accountant interpreter')
        import opendp  # noqa: F401  The sampler backend must be present; an ImportError fails the suite.
        cls.cases = projection_review.exercise(Path(accountant).absolute())

    def test_all_fifteen_cases_in_declared_order(self):
        self.assertEqual([c['name'] for c in self.cases], POSITIVE + REJECTED)
        self.assertEqual([c['outcome'] for c in self.cases],
                         ['dominated_at_all_declared_orders'] * len(POSITIVE) + ['rejected'] * len(REJECTED))

    def test_positive_cases_dominate_with_nonnegative_exact_margins(self):
        for case in self.cases[:len(POSITIVE)]:
            with self.subTest(case['name']):
                self.assertEqual(case['orders'], list(ORDERS))
                margins = [Fraction(m) for m in case['rdpMarginsExact']]
                self.assertEqual(len(margins), len(ORDERS))
                self.assertTrue(all(m >= 0 for m in margins))
                self.assertEqual(case['accountantResult']['exposure_count'], len(case['components']))
                self.assertGreater(Fraction(case['composedRhoUpperBoundExact']), 0)
                self.assertEqual(case['accountantResult']['assurance'], 'conditional_accounting_only')

    def test_composition_sums_component_bounds(self):
        mixed = self.cases[POSITIVE.index('mixed_model_composition')]
        total = sum(Fraction.from_float(c['actualOpenDPRhoUpperBound']) for c in mixed['components'])
        self.assertEqual(len(mixed['components']), 2)
        self.assertEqual(Fraction(mixed['composedRhoUpperBoundExact']), total)


if __name__ == '__main__':
    unittest.main()
