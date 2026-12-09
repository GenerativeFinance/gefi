"""The frozen GF-M57 stat-arb-causal-2026-12-09 reference re-executes, agrees with its plan and pins the causal formation rule."""
import copy
import json
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

import gfm57_causal_reference as ref

PLATFORM = Path(__file__).resolve().parents[2]
STUDIES = PLATFORM / 'services/quant-engine/tests/reference_studies'
PLAN = next(p for p in json.loads((PLATFORM / 'ci/financial-owner-reference-plans.json').read_bytes()) if p['id'] == ref.PROFILE)
SIX = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5']


class Gfm57CausalReferenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = ref.run_gfm57_causal_reference()
        cls.rows = {row['id']: row for row in cls.report['observations']}
        cls.spec = json.loads((STUDIES / f'{ref.PROFILE}-inputs.json').read_bytes())

    def test_report_passes_and_matches_its_plan(self):
        r = self.report
        self.assertEqual((r['status'], r['experiment_id'], r['experiment_status'], r['scope']),
                         ('passed', 'GF-M57', 'not_run', 'public_synthetic_reference'))
        self.assertEqual((PLAN['modelDefinitionId'], PLAN['producer']), ('model-statistical-arbitrage-engine', r['producer']))
        self.assertEqual((PLAN['fixtureSha256'], PLAN['archivedObservationsSha256'], PLAN['protocolDigest']),
                         (r['fixture_sha256'], r['archived_observations_sha256'], r['protocol']['protocol_digest']))
        self.assertEqual(PLAN['population'], r['protocol']['splits']['test'])
        self.assertEqual({k: {'unit': v['unit'], 'denominator': v['denominator']} for k, v in r['metrics'].items()}, PLAN['metrics'])
        self.assertTrue(all(m['matched'] == m['denominator'] for m in r['metrics'].values()))
        self.assertEqual((len(r['observations']), sum(m['denominator'] for m in r['metrics'].values())), (7, 29))

    def test_retained_inputs_are_reused_unchanged(self):
        retained = json.loads((STUDIES / 'stat-arb-causal-2026-12-07/causal-replay.json').read_bytes())['inputs']
        cases = {c['id']: c['input'] for c in self.spec['cases']}
        self.assertEqual([cases['no_delisting_all_names_formed'], cases['held_out_delisting_keeps_formation']], retained)

    def test_causal_formation_rule(self):
        held_out = self.rows['held_out_delisting_keeps_formation']['observed']['folds'][0]
        baseline = self.rows['no_delisting_all_names_formed']['observed']['folds'][0]
        # A delisting inside the test window changes neither universe nor any training-window fit or selection.
        for key in ('innerFormationNames', 'outerFormationNames', 'innerFits', 'fits', 'candidateScores', 'selectedThreshold'):
            self.assertEqual(held_out[key], baseline[key], key)
        training = self.rows['training_delisting_drops_outer_name_only']['observed']['folds'][0]
        self.assertEqual((training['innerFormationNames'], training['outerFormationNames']), (SIX, SIX[1:]))
        self.assertNotIn('a0', training['fits'])

    def test_identity_binding_and_controlled_refusals(self):
        binding = PLAN['unitBinding']
        self.assertEqual((binding['experimentId'], binding['algorithmVersion']), ('GF-M57', 'stat-arb-causal-1.0.0'))
        for case_id, row in self.rows.items():
            if case_id in binding['unitlessOutcomes']:
                self.assertEqual(row['observed'], binding['unitlessOutcomes'][case_id])
            else:
                self.assertEqual((row['observed']['model'], row['observed']['modelVersion']), ('GF-M57', 'stat-arb-causal-1.0.0'))

    def test_inputs_were_committed_before_the_observations(self):
        archive = json.loads((STUDIES / f'{ref.PROFILE}-observed.json').read_bytes())
        self.assertEqual(archive['inputSha256'], ref.STUDY['input_digest'])
        self.assertEqual(archive['status'], 'passed')
        rev = archive['sourceRevision']
        base = 'platform/services/quant-engine/tests/reference_studies/' + ref.PROFILE
        present = subprocess.run(['git', 'cat-file', '-e', f'{rev}^{{commit}}'], cwd=PLATFORM, capture_output=True)
        if present.returncode == 0:  # a shallow CI checkout may not hold the recorded commit; the archive still names it
            inputs = subprocess.run(['git', 'cat-file', '-e', f'{rev}:{base}-inputs.json'], cwd=PLATFORM, capture_output=True)
            observed = subprocess.run(['git', 'cat-file', '-e', f'{rev}:{base}-observed.json'], cwd=PLATFORM, capture_output=True)
            self.assertEqual((inputs.returncode, observed.returncode != 0), (0, True))

    def test_a_changed_archive_or_unit_map_is_refused(self):
        with patch.dict(ref.STUDY, {'archive_digest': '0' * 64}):
            with self.assertRaisesRegex(ValueError, 'changed'):
                ref.run_gfm57_causal_reference()
        units = copy.deepcopy(ref.STUDY['units'])
        units.pop('folds.0.outerFormationNames')
        with patch.dict(ref.STUDY, {'units': units}):
            with self.assertRaisesRegex(ValueError, 'fully covered'):
                ref.run_gfm57_causal_reference()


if __name__ == '__main__':
    unittest.main()
