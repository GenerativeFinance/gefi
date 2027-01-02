"""The registered experiment of regulatory-change-1.2.0 (#130): it passes, and it fails for an engine that is wrong."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import gfm_protocol_versions as versions
from gefi_quant import regulatory_change_120 as engine
from gefi_quant.regulatory_change_110 import regulatory_change as version_110


def failed(other=None):
    with patch.object(engine, 'regulatory_change', other or engine.regulatory_change):
        report = versions.run_experiment('GF-M17')
    return report, {name for name, outcome in report['criterionOutcomes'].items() if outcome != 'passed'}


class DocumentReviewsExperiment(unittest.TestCase):
    def altered(self, change):
        true = engine.regulatory_change

        def other(data):
            out = deepcopy(true(data))
            if out['computationStatus'] == 'computed':
                change(out)
            return out
        return failed(other)[1]

    def test_it_passes_as_recorded(self):
        report, wrong = failed()
        self.assertEqual((report['status'], report['experimentVersion'], wrong), ('passed', 'v2', set()))
        self.assertIn(('document-review-task-count', 146), [(m['id'], m['value']) for m in report['metrics']])

    def test_a_policy_that_nobody_is_asked_about_fails(self):
        for reason in ('rule_no_longer_applies', 'became_final', 'effective_date_changed'):
            self.assertEqual(self.altered(lambda out: out.update(reviewTasks=[t for t in out['reviewTasks'] if t.get('reason') != reason])),
                             {'reference-check-agreement', 'review-task-violation-count'}, reason)

    def test_a_gap_that_is_not_listed_fails(self):
        for name in ('passagesWithoutObligation', 'obligationsWithoutPassage', 'documentFindings'):
            self.assertEqual(self.altered(lambda out: out.update({name: []})), {'reference-check-agreement', 'catalogue-finding-mismatch-count'}, name)

    def test_the_earlier_version_fails(self):
        def earlier(data):
            return {'passagesWithoutObligation': [], 'obligationsWithoutPassage': [], 'documentFindings': [], **version_110(data)}
        self.assertLessEqual({'reference-check-agreement', 'review-task-violation-count', 'catalogue-finding-mismatch-count', 'list-order-change-count'}, failed(earlier)[1])

    def test_a_key_that_does_not_name_the_version_fails(self):
        def short(out):
            for row in out['events'] + out['reviewTasks']:
                row['eventKey'] = row['eventKey'][::-1]
        self.assertLessEqual({'event-derivation-mismatch-count', 'recapture-output-count'}, self.altered(short))


if __name__ == '__main__':
    unittest.main()
