"""The registered experiment of reserving-1.1.0 (#204): it passes, and it fails for an engine that is wrong."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import gfm_protocol_versions as versions
from gefi_quant import reserving_110 as engine


def failed(other=None):
    with patch.object(engine, 'reserving', other or engine.reserving):
        report = versions.run_experiment('GF-M92')
    return report, {name for name, outcome in report['criterionOutcomes'].items() if outcome != 'passed'}


class NamedGapsExperiment(unittest.TestCase):
    def altered(self, change):
        true = engine.reserving

        def other(data):
            out = deepcopy(true(data))
            if 'cohorts' in out:
                change(out)
            return out
        return failed(other)[1]

    def test_it_passes_as_recorded(self):
        report, wrong = failed()
        self.assertEqual((report['status'], report['experimentVersion'], wrong), ('passed', 'v3', set()))
        self.assertIn(('behind-year-execution-count', 240), [(m['id'], m['value']) for m in report['metrics']])

    def test_a_gap_that_is_not_named_fails(self):
        for name, criterion in (('cohortsBehindValuationDate', 'behind-year-mismatch-count'), ('factorsFromOneYear', 'one-year-factor-mismatch-count')):
            self.assertEqual(self.altered(lambda out: out.update({name: []})), {'reference-check-agreement', criterion}, name)

    def test_a_result_that_looks_complete_without_every_year_fails(self):
        self.assertEqual(self.altered(lambda out: out.update(computationStatus='computed_provisional')),
                         {'reference-check-agreement', 'additional-study-check-agreement', 'incomplete-total-count', 'first-version-mismatch-count'})

    def test_one_minor_unit_too_much_fails(self):
        def more(out):
            for row in out['cohorts']:
                if row['ultimateMinor'] is not None and row['developmentToUltimate'] != {'numerator': '1', 'denominator': '1'}:
                    row['ultimateMinor'] = str(int(row['ultimateMinor']) + 1)
        self.assertLessEqual({'reserve-reconciliation-residual-max', 'first-version-mismatch-count'}, self.altered(more))


if __name__ == '__main__':
    unittest.main()
