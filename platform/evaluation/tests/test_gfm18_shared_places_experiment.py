"""The registered experiment of esg-materiality-1.2.0 (#131): it passes, and it fails for an engine that is wrong."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import gfm_protocol_versions as versions
from gefi_quant import esg_materiality_120 as engine
from gefi_quant.esg_materiality_110 import esg_materiality as version_110


def failed(other=None):
    with patch.object(engine, 'esg_materiality', other or engine.esg_materiality):
        report = versions.run_experiment('GF-M18')
    return report, {name for name, outcome in report['criterionOutcomes'].items() if outcome != 'passed'}


class SharedPlacesExperiment(unittest.TestCase):
    def altered(self, change):
        true = engine.esg_materiality

        def other(data):
            out = deepcopy(true(data))
            if out['computationStatus'] == 'computed':
                change(out)
            return out
        return failed(other)[1]

    def test_it_passes_as_recorded(self):
        report, wrong = failed()
        self.assertEqual((report['status'], report['experimentVersion'], wrong), ('passed', 'v2', set()))
        self.assertIn(('topics-sharing-a-rank-count', 46), [(m['id'], m['value']) for m in report['metrics']])

    def test_places_in_the_order_of_names_fail(self):
        def by_name(out):
            if out['compositeScore']:
                ranks = out['compositeScore']['ranks']
                out['compositeScore']['ranks'] = {t: n for n, t in enumerate(sorted(ranks, key=lambda t: (ranks[t], t)), 1)}
        self.assertEqual(self.altered(by_name), {'reference-check-agreement', 'aggregation-recomputation-mismatch-count', 'name-decides-rank-count'})

    def test_a_source_that_contradicts_itself_must_be_flagged(self):
        self.assertEqual(self.altered(lambda out: out.update(flags=[f for f in out['flags'] if not f.get('sameSource')])),
                         {'reference-check-agreement', 'same-measure-conflict-mismatch-count'})

    def test_the_rules_of_the_earlier_version_fail(self):
        def earlier(data):
            out = version_110(data)
            return out if out['computationStatus'] == 'blocked' else {**out, 'flags': [{**f, 'sameSource': False} if f['kind'] == 'conflicting_measurements' else f for f in out['flags']]}
        self.assertLessEqual({'aggregation-recomputation-mismatch-count', 'same-measure-conflict-mismatch-count', 'list-order-change-count', 'name-decides-rank-count'}, failed(earlier)[1])

    def test_a_topic_without_evidence_may_not_become_unimportant(self):
        def omitted(out):
            for row in out['topics']:
                if row['determination'] == 'undetermined':
                    row['determination'] = 'not_material'
        self.assertIn('missing-evidence-violation-count', self.altered(omitted))


if __name__ == '__main__':
    unittest.main()
