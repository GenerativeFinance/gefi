"""#1610 fixture for unittest -v output. Named sample_case.py so no CI discovery (test*.py) collects it."""
import unittest


class Ledger(unittest.TestCase):
    def test_balanced(self):
        self.assertEqual(100 - 100, 0)

    def test_prints_before_result(self):
        print("noise from inside a test")
        self.assertTrue(True)

    def test_fails(self):
        self.assertEqual(1, 2)

    @unittest.skip("not on this runner")
    def test_skipped(self):
        pass

    @unittest.expectedFailure
    def test_known_gap(self):
        self.assertEqual(1, 2)
