from fractions import Fraction as F
import unittest

from credit_concentration_study import exact_distribution, metrics, sampled_distribution


class CreditConcentrationTests(unittest.TestCase):
    def test_exact_independent_and_shared_marginals_match_hand_calculation(self):
        pd = F(1, 50)
        self.assertEqual(exact_distribution([25, 75], pd, 0),
                         {0: F(2401, 2500), 25: F(49, 2500), 75: F(49, 2500), 100: F(1, 2500)})
        self.assertEqual(exact_distribution([25, 75], pd, 1), {0: F(49, 50), 100: F(1, 50)})
        for common in (0, F(1, 4), 1):
            distribution = exact_distribution([25, 75], pd, common)
            self.assertEqual(sum(distribution.values()), 1)
            self.assertEqual(metrics(distribution, 100, F(3, 5))['expectedLoss'], F(3, 250))

    def test_tail_mean_splits_atom_and_quantile_boundary_is_inclusive(self):
        distribution = {0: F(99, 100), 50: F(7, 1000), 100: F(3, 1000)}
        self.assertEqual(metrics(distribution, 100, F(1)),
                         {'expectedLoss': F(13, 2000), 'var99': 0, 'expectedShortfall99': F(13, 20)})
        distribution = {0: F(49, 50), 50: F(17, 1000), 100: F(3, 1000)}
        result = metrics(distribution, 100, F(1))
        self.assertEqual(result['var99'], F(1, 2))
        self.assertEqual(result['expectedShortfall99'], F(13, 20))

    def test_seed_and_exposure_concentration_preserve_histogram_support(self):
        arguments = ([55] + [5] * 9, F(1, 50), F(1, 4), 3000, 171)
        a = sampled_distribution(*arguments)
        self.assertEqual(a, sampled_distribution(*arguments))
        self.assertEqual(sum(a.values()), 3000)
        self.assertNotIn(50, a)  # the nine small borrowers can only reach 45
        self.assertIn(100, a)
