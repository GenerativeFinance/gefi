"""The frozen GF-M36 reference study comes back unchanged, agrees with its plan, and refuses a changed archive."""
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import gfm36_conversion_reference as ref

PLANS = json.loads((Path(__file__).resolve().parents[2] / 'ci/financial-owner-reference-plans.json').read_bytes())
PLAN = next(p for p in PLANS if p['id'] == ref.PROFILE)


class Gfm36ConversionReferenceTests(unittest.TestCase):
    def test_report_passes_and_matches_its_plan(self):
        r = ref.run_gfm36_conversion_reference()
        self.assertEqual((r['status'], r['experiment_id'], r['experiment_status'], r['scope']),
                         ('passed', 'GF-M36', 'not_run', 'public_synthetic_reference'))
        self.assertEqual((PLAN['modelDefinitionId'], PLAN['producer']), ('model-safe-note-conversion', r['producer']))
        self.assertEqual((PLAN['fixtureSha256'], PLAN['archivedObservationsSha256'], PLAN['protocolDigest']),
                         (r['fixture_sha256'], r['archived_observations_sha256'], r['protocol']['protocol_digest']))
        self.assertEqual(PLAN['population'], r['protocol']['splits']['test'])
        self.assertEqual({k: {'unit': v['unit'], 'denominator': v['denominator']} for k, v in r['metrics'].items()}, PLAN['metrics'])
        self.assertEqual((len(r['observations']), sum(m['matched'] for m in r['metrics'].values())), (7, 21))
        binding = PLAN['unitBinding']
        for row in r['observations']:
            if row['id'] in binding['unitlessOutcomes']:
                self.assertEqual(row['observed'], binding['unitlessOutcomes'][row['id']])
            else:
                self.assertEqual((row['observed']['model'], row['observed']['modelVersion'], row['observed']['currency']),
                                 (binding['experimentId'], binding['algorithmVersion'], 'USD'))

    def test_a_changed_archive_or_unit_map_is_refused(self):
        with patch.dict(ref.STUDY, {'archive_digest': '0' * 64}), self.assertRaisesRegex(ValueError, 'changed'):
            ref.run_gfm36_conversion_reference()
        units = {k: v for k, v in ref.STUDY['units'].items() if k != 'newMoneyShares'}
        with patch.dict(ref.STUDY, {'units': units}), self.assertRaisesRegex(ValueError, 'fully covered'):
            ref.run_gfm36_conversion_reference()


if __name__ == '__main__':
    unittest.main()
