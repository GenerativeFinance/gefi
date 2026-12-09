"""The three frozen GF-M73 execution reference studies replay exactly and agree with their financial-tier plans."""
import copy
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import gfm73_execution_references as refs

PLATFORM = Path(__file__).resolve().parents[2]
PLANS = {p['id']: p for p in json.loads((PLATFORM / 'ci/financial-owner-reference-plans.json').read_bytes())}


class Gfm73ExecutionReferenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.reports = {r['profile']: r for r in refs.run_gfm73_execution_references()}

    def test_every_study_passes_and_matches_its_plan(self):
        self.assertEqual(set(self.reports), set(refs.STUDIES))
        for profile, report in self.reports.items():
            plan = PLANS[profile]
            self.assertEqual((report['status'], report['experiment_id'], report['scope']), ('passed', 'GF-M73', 'public_synthetic_reference'))
            self.assertEqual((plan['modelDefinitionId'], plan['producer']), ('model-rl-execution-agent', report['producer']))
            self.assertEqual((plan['fixtureSha256'], plan['archivedObservationsSha256']),
                             (report['fixture_sha256'], report['archived_observations_sha256']))
            self.assertEqual(plan['protocolDigest'], report['protocol']['protocol_digest'])
            self.assertEqual(plan['population'], report['protocol']['splits']['test'])
            self.assertEqual({k: {'unit': v['unit'], 'denominator': v['denominator']} for k, v in report['metrics'].items()}, plan['metrics'])
            for metric in report['metrics'].values():
                self.assertEqual(metric['matched'], metric['denominator'])

    def test_identity_binding_and_controlled_refusals(self):
        counts = {}
        for profile, report in self.reports.items():
            binding = PLANS[profile]['unitBinding']
            self.assertEqual(binding['experimentId'], 'GF-M73')
            for row in report['observations']:
                observed = row['observed']
                if row['id'] in binding['unitlessOutcomes']:
                    self.assertEqual(observed, binding['unitlessOutcomes'][row['id']])
                    continue
                self.assertEqual((observed['model'], observed['modelVersion'], observed['experimentStatus']),
                                 ('GF-M73', binding['algorithmVersion'], 'not_run'))
                if observed['computationStatus'] != 'blocked':
                    self.assertEqual(observed['routing'], 'not_supported_simulation_only')
            counts[profile] = (len(report['observations']), sum(m['denominator'] for m in report['metrics'].values()))
        self.assertEqual(counts, {'execution-sim-2026-12-04': (7, 26), 'execution-policy-2026-12-04': (8, 29),
                                  'execution-stress-2026-12-04': (8, 38)})

    def test_a_changed_archive_or_unit_map_is_refused(self):
        study = refs.STUDIES['execution-sim-2026-12-04']
        with patch.dict(refs.STUDIES, {'execution-sim-2026-12-04': {**study, 'archive_digest': '0' * 64}}):
            with self.assertRaisesRegex(ValueError, 'changed'):
                refs.run_gfm73_execution_reference('execution-sim-2026-12-04')
        units = copy.deepcopy(study['units'])
        units.pop('cashMinor')
        with patch.dict(refs.STUDIES, {'execution-sim-2026-12-04': {**study, 'units': units}}):
            with self.assertRaisesRegex(ValueError, 'fully covered'):
                refs.run_gfm73_execution_reference('execution-sim-2026-12-04')


if __name__ == '__main__':
    unittest.main()
