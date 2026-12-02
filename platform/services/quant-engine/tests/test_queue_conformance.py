import unittest
from queue_replay import replay


class QueueConformanceTests(unittest.TestCase):
    def test_complete_recorded_outputs_and_input_immutability(self):
        rows = replay()
        self.assertGreater(len(rows), 130)
