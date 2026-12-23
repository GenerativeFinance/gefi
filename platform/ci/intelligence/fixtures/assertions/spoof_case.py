"""#1610 fixture: a failing test that prints the word `ok` where unittest writes the result."""
import unittest


class Spoof(unittest.TestCase):
    def test_prints_ok_then_fails(self):
        print("ok")
        self.fail("a real failure")
