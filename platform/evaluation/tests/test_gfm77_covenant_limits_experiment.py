"""The registered experiment of credit-memo-facts-1.1.0 (#189): it passes, and it fails for an engine that is wrong."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import gfm_protocol_versions as versions
from gefi_quant import credit_memo_thresholds as engine


def outcomes(change=None):
    true = engine.credit_memo_thresholds

    def other(data):
        out = deepcopy(true(data))
        if 'groundingPayload' in out:
            change(out['groundingPayload']['facts'])
        return out
    with patch.object(engine, 'credit_memo_thresholds', other if change else true):
        report = versions.run_experiment('GF-M77')
    return report, {name for name, outcome in report['criterionOutcomes'].items() if outcome != 'passed'}


class CovenantLimitsExperiment(unittest.TestCase):
    def test_it_passes_as_recorded(self):
        report, failed = outcomes()
        self.assertEqual((report['status'], report['experimentVersion'], failed), ('passed', 'v2', set()))

    def test_a_limit_that_is_missing_rounded_or_called_a_fact_of_the_accounts_fails(self):
        def rounded(facts):
            for row in facts:
                if row['id'].endswith('-limit'):
                    row['value'] = str(round(float(row['value'])))

        def relabelled(facts):
            for row in facts:
                if row['basis'] == 'requirement':
                    row['basis'] = 'historical'
        for change in (rounded, relabelled, lambda facts: facts.pop() if facts[-1]['id'].endswith('-limit') else None):
            self.assertIn('threshold-fact-mismatch-count', outcomes(change)[1])

    def test_a_changed_fact_of_the_first_version_fails(self):
        def critical(facts):
            facts[0]['severity'] = 'critical'
        self.assertEqual(outcomes(critical)[1], {'earlier-fact-change-count'})


if __name__ == '__main__':
    unittest.main()
