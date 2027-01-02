"""The registered experiment of fx-triangular-cycle-1.1.0 (#174): it passes, and it fails for an engine that is wrong."""
from copy import deepcopy
from fractions import Fraction
import unittest
from unittest.mock import patch

import gfm_protocol_versions as versions
from gefi_quant import fx_triangular_110 as engine


def failed():
    outcomes = versions.run_experiment('GF-M62')['criterionOutcomes']
    return {name for name, outcome in outcomes.items() if outcome != 'passed'}


class RoundingExperiment(unittest.TestCase):
    def test_it_passes_as_recorded(self):
        report = versions.run_experiment('GF-M62')
        self.assertEqual((report['status'], report['experimentVersion']), ('passed', 'v2'))
        found = {m['id']: (m['value'], m['denominator']) for m in report['metrics']}
        self.assertEqual(found['rounded-market-opportunity-count'], (0, 160))
        # Version 1.0.0 would have called these an opportunity.
        self.assertEqual(found['rounded-market-phantom-edge-count'], (77, 160))

    def test_an_engine_that_ignores_rounding_fails(self):
        with patch.object(engine, '_precision', lambda quote: Fraction(0)):
            self.assertLessEqual({'worst-edge-mismatch-count', 'rounded-market-opportunity-count', 'reference-check-agreement'}, failed())

    def test_a_whole_unit_instead_of_half_a_unit_fails(self):
        true = engine._precision
        with patch.object(engine, '_precision', lambda quote: 2 * true(quote)):
            self.assertIn('worst-edge-mismatch-count', failed())

    def test_an_edge_that_is_only_marked_but_still_counted_fails(self):
        true = engine.fx_triangular

        def counted(data):
            out = deepcopy(true(data))
            if out.get('roundingRejectionCount'):
                out['opportunityCount'] += 1
            return out
        with patch.object(engine, 'fx_triangular', counted):
            self.assertIn('worst-edge-mismatch-count', failed())


if __name__ == '__main__':
    unittest.main()
