"""The registered experiment of monte-carlo-1.1.0 (#200): it passes, and it fails for an engine that is wrong."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import gfm_protocol_versions as versions
from gefi_quant import monte_carlo_110 as engine


def failed(other=None):
    with patch.object(engine, 'monte_carlo', other or engine.monte_carlo):
        report = versions.run_experiment('GF-M88')
    return report, {name for name, outcome in report['criterionOutcomes'].items() if outcome != 'passed'}


class PairedMovementExperiment(unittest.TestCase):
    def altered(self, change=lambda out: None, before=lambda data: data):
        true = engine.monte_carlo

        def other(data):
            out = deepcopy(true(before(data)))
            if out['computationStatus'] == 'computed':
                change(out)
            return out
        return failed(other)[1]

    def test_it_passes_as_recorded(self):
        report, wrong = failed()
        self.assertEqual((report['status'], report['experimentVersion'], wrong), ('passed', 'v4', set()))

    def test_indices_that_ignore_each_other_fail(self):
        """The criteria of the earlier versions let this pass: each index alone is right."""
        def apart(data):
            valid = len(data['states']) == 2 and len(data['correlation']) == 2 and all(len(row) == 2 for row in data['correlation'])
            return {**data, 'correlation': [[1, 0], [0, 1]]} if valid and data['correlation'][0][1] in (-0.9, -0.5, 0.5, 0.9) and data['steps'] == 120 else data
        self.assertEqual(self.altered(before=apart), {'paired-movement-violation-count', 'first-version-mismatch-count'})

    def test_an_average_path_that_ends_elsewhere_fails(self):
        def shifted(out):
            out['meanPath'][-1] = [value * 1.00001 for value in out['meanPath'][-1]]
        self.assertLessEqual({'mean-path-mismatch-count', 'first-version-mismatch-count', 'zero-volatility-violation-count'}, self.altered(shifted))

    def test_a_generator_that_ignores_the_seed_fails(self):
        self.assertLessEqual({'seed-collision-count', 'first-version-mismatch-count'}, self.altered(before=lambda data: {**data, 'seed': '42'}))

    def test_a_number_that_differs_from_the_first_version_fails(self):
        def other(out):
            out['terminal'][0]['meanStandardError'] = 1.0
        self.assertLessEqual({'first-version-mismatch-count'}, self.altered(other))


if __name__ == '__main__':
    unittest.main()
