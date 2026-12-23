"""#1610 fixture: every `unittest -v` output shape the reader must handle (Python 3.12). Not collected by CI (no test_*.py name)."""
import sys
import unittest


class Shapes(unittest.TestCase):
    def test_a_plain(self):
        pass

    def test_b_documented_fail(self):
        """A docstring moves the result word to its own line."""
        self.assertEqual(1, 2)

    def test_c_documented_pass(self):
        """Documented and passing."""

    def test_d_subtests_pass(self):
        for i in range(2):
            with self.subTest(i=i):
                pass

    def test_e_subtests_fail(self):
        """Documented, with one failing subtest."""
        for i in range(3):
            with self.subTest(i=i):
                self.assertNotEqual(i, 1)

    @unittest.skip("not on this runner")
    def test_f_skip(self):
        pass

    @unittest.expectedFailure
    def test_g_expected_failure(self):
        self.assertEqual(1, 2)

    @unittest.expectedFailure
    def test_h_unexpected_success(self):
        pass

    def test_i_prints_before_failing(self):
        print("noise ... ok")
        sys.stderr.write("more noise\n")
        self.assertTrue(False)

    def test_j_error(self):
        raise RuntimeError("boom")

    def test_k_subtest_skipped(self):
        with self.subTest(i=0):
            self.skipTest("inner")


class BrokenClass(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        raise RuntimeError("class fixture fails")

    def test_never_runs(self):
        pass
