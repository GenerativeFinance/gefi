"""Every frozen venture reference study comes back unchanged, agrees with its plan, and refuses a changed archive."""
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import venture_references as ref

PLANS = {p['id']: p for p in json.loads((Path(__file__).resolve().parents[2] / 'ci/financial-owner-reference-plans.json').read_bytes())}
# Per study: its model, its cases and its hand-derived checks.
EXPECTED = {'conversion-s04-2026-12-04': ('model-safe-note-conversion', 7, 21),
            'waterfall-s04-2026-12-04': ('model-waterfall-distribution', 8, 23),
            'cap-table-s04-2026-12-04': ('model-cap-table-manager', 8, 35),
            'follow-on-s04-2026-12-04': ('model-follow-on-advisor', 7, 27),
            'capital-budgeting-101-2026-12-15': ('model-capital-budgeting-engine', 7, 31),
            'vc-portfolio-s04-2026-12-04': ('model-vc-portfolio-tracker', 7, 41),
            'fund-performance-101-2026-12-27': ('model-fund-performance-engine', 7, 62)}


class VentureReferenceTests(unittest.TestCase):
    def test_every_report_passes_and_matches_its_plan(self):
        self.assertEqual(set(EXPECTED), set(ref.STUDIES))
        for r in ref.run_venture_references():
            plan, (model, cases, checks) = PLANS[r['profile']], EXPECTED[r['profile']]
            with self.subTest(r['profile']):
                self.assertEqual((r['status'], r['experiment_id'], r['experiment_status'], r['scope']),
                                 ('passed', plan['unitBinding']['experimentId'], 'not_run', 'public_synthetic_reference'))
                self.assertEqual((plan['modelDefinitionId'], plan['producer']), (model, r['producer']))
                self.assertEqual((plan['fixtureSha256'], plan['archivedObservationsSha256'], plan['protocolDigest']),
                                 (r['fixture_sha256'], r['archived_observations_sha256'], r['protocol']['protocol_digest']))
                self.assertEqual(plan['population'], r['protocol']['splits']['test'])
                self.assertEqual({k: {'unit': v['unit'], 'denominator': v['denominator']} for k, v in r['metrics'].items()}, plan['metrics'])
                self.assertEqual((len(r['observations']), sum(m['matched'] for m in r['metrics'].values())), (cases, checks))
                binding = plan['unitBinding']
                for row in r['observations']:
                    if row['id'] in binding['unitlessOutcomes']:
                        self.assertEqual(row['observed'], binding['unitlessOutcomes'][row['id']])
                    else:
                        self.assertEqual((row['observed']['model'], row['observed']['modelVersion'], row['observed']['currency']),
                                         (binding['experimentId'], binding['algorithmVersion'], 'USD'))

    def test_a_changed_archive_or_unit_map_is_refused(self):
        for profile, study in ref.STUDIES.items():
            with self.subTest(profile):
                with patch.dict(study, {'archive_digest': '0' * 64}), self.assertRaisesRegex(ValueError, 'changed'):
                    ref.run_venture_reference(profile)
                units = {k: v for k, v in study['units'].items() if k != 'errorCode'}
                with patch.dict(study, {'units': units}), self.assertRaisesRegex(ValueError, 'fully covered'):
                    ref.run_venture_reference(profile)


if __name__ == '__main__':
    unittest.main()
