"""GF-M44-V11 measures renewable-1.1.0 on its preregistered study while GF-M44 v1 keeps measuring renewable-1.0.0."""
import copy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

import gfm44_v11_reference as ref
import gfm_experiments as gfm
import renewable_v1_1_study as study
from gefi_quant import renewable

PLATFORM = Path(__file__).resolve().parents[2]
STUDIES = PLATFORM / 'services/quant-engine/tests/reference_studies'
PROTOCOLS = PLATFORM / 'evaluation/gfm_protocols'
PLANS = json.loads((PLATFORM / 'ci/financial-owner-reference-plans.json').read_bytes())
PLAN = next(p for p in PLANS if p['id'] == ref.PROFILE)
V1_PLAN = next(p for p in PLANS if p['id'] == 'renewable-2026-12-04')


def report_with(entry):
    """GF-M44-V11 with renewable_v1_1 replaced by `entry` (the measure must catch it)."""
    real = gfm.Runner.__init__

    def swapped(self, spec):
        real(self, spec)
        self.function = entry
    with patch.object(gfm.Runner, '__init__', swapped):
        return study.run_study()


def values(report):
    return {m['id']: m['value'] for m in report['metrics']}


class GfM44V11Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = study.run_study()
        cls.protocol = json.loads(study.PROTOCOL.read_bytes())
        cls.spec = json.loads((STUDIES / f'{ref.PROFILE}-inputs.json').read_bytes())

    def test_registered_outcome(self):
        r = self.report
        self.assertEqual(r['status'], 'passed', r['criterionOutcomes'])
        self.assertEqual((r['population']['referenceCases'], r['population']['modelExecutions']), (16, 21))
        v = values(r)
        self.assertEqual(v['reference-check-agreement'], 77)
        for name in ('policy-rule-mismatch-count', 'terminal-debt-completion-count', 'credit-without-operation-count',
                     'reexecution-mismatch-count', 'cash-waterfall-residual-max', 'settlement-cash-bridge-residual-max'):
            self.assertEqual(v[name], 0, name)
        # The terminal-debt case and the v1 leap-year grid point (computed with debt left under 1.0.0) are blocked.
        self.assertEqual((v['blocked-terminal-debt-count'], v['credit-refusal-count']), (2, 1))

    def test_retained_attempt_replays_byte_for_byte_and_binds_its_protocol(self):
        retained = study.RESULT.read_bytes()
        self.assertEqual(study.encode(self.report), retained)
        attempt = json.loads(retained)
        self.assertEqual((attempt['experimentId'], attempt['protocolSha256'], attempt['status'], attempt['admission']),
                         ('GF-M44-V11', sha256(study.PROTOCOL.read_bytes()).hexdigest(), 'passed', 'not_admitted'))
        self.assertEqual(attempt['contract']['states']['computation'], 'passed')
        self.assertEqual(gfm.evaluate(attempt['contract']['criteria'], attempt['contract']['metrics']),
                         ('passed', attempt['criterionOutcomes']))
        # A revision study, not a catalogue experiment: GF-M44 alone stays registered for this model.
        self.assertFalse((PROTOCOLS / 'GF-M44-V11.json').exists())

    def test_v1_protocol_population_and_report_are_retained(self):
        v1 = (PROTOCOLS / 'GF-M44.json').read_bytes()
        self.assertEqual(sha256(v1).hexdigest(), self.protocol['revisionOf']['protocolSha256'])
        self.assertEqual(json.loads(v1)['population']['study'], 'renewable-2026-12-04')
        frozen = json.loads((STUDIES / 'renewable-2026-12-04-inputs.json').read_bytes())['cases']
        cases = {c['id']: c for c in self.spec['cases']}
        for case in frozen:
            self.assertEqual(cases[case['id']]['input'], case['input'], case['id'])
            self.assertEqual([c for c in cases[case['id']]['checks'] if c['path'] != 'modelVersion'], case['checks'])
        self.assertEqual(self.protocol['population']['perturbationGrid'], json.loads(v1)['population']['perturbationGrid'])
        v1_report = gfm.run_experiment('GF-M44')
        self.assertEqual(v1_report['status'], 'passed', v1_report['criterionOutcomes'])
        self.assertEqual(V1_PLAN['unitBinding']['algorithmVersion'], 'renewable-1.0.0')

    def test_the_worked_example_is_a_study_case_and_runs_to_the_same_result(self):
        example = json.loads((PLATFORM / 'services/quant-engine/declarations/renewable-1.1.0-example.json').read_text())
        from gefi_quant.renewable import renewable_v1_1
        self.assertEqual(renewable_v1_1(example['input']), example['output'])

    def test_reference_study_replays_its_archive_and_matches_its_plan(self):
        r = ref.run_gfm44_v11_reference()
        # The owner reference binds the model identity (GF-M44) and the version the revision measures.
        self.assertEqual((r['status'], r['experiment_id'], r['producer']), ('passed', 'GF-M44', PLAN['producer']))
        self.assertEqual((PLAN['fixtureSha256'], PLAN['archivedObservationsSha256'], PLAN['protocolDigest']),
                         (r['fixture_sha256'], r['archived_observations_sha256'], r['protocol']['protocol_digest']))
        self.assertEqual(PLAN['population'], r['protocol']['splits']['test'])
        self.assertEqual({k: {'unit': v['unit'], 'denominator': v['denominator']} for k, v in r['metrics'].items()}, PLAN['metrics'])
        self.assertEqual(sum(m['matched'] for m in r['metrics'].values()), 77)
        self.assertEqual((PLAN['unitBinding']['experimentId'], PLAN['unitBinding']['algorithmVersion']),
                         ('GF-M44', 'renewable-1.1.0'))
        self.assertTrue(all(row['observed'].get('modelVersion', 'renewable-1.1.0') == 'renewable-1.1.0' for row in r['observations']))
        self.assertEqual(PLAN['fixtureSha256'], self.protocol['population']['inputSha256'])

    def test_inputs_and_protocol_were_committed_before_the_observations(self):
        archive = json.loads((STUDIES / f'{ref.PROFILE}-observed.json').read_bytes())
        self.assertEqual((archive['inputSha256'], archive['status']), (ref.STUDY['input_digest'], 'passed'))
        self.assertEqual(archive['sourceRevision'], study.REGISTRATION)
        base = 'platform/services/quant-engine/tests/reference_studies/' + ref.PROFILE
        present = subprocess.run(['git', 'cat-file', '-e', f'{study.REGISTRATION}^{{commit}}'], cwd=PLATFORM, capture_output=True)
        if present.returncode == 0:  # a shallow CI checkout may not hold the recorded commit; the archive still names it
            show = lambda path: subprocess.run(['git', 'show', f'{study.REGISTRATION}:{path}'], cwd=PLATFORM, capture_output=True)
            inputs, protocol, observed = show(f'{base}-inputs.json'), show(study.REGISTERED_PATH), show(f'{base}-observed.json')
            self.assertEqual((inputs.returncode, protocol.returncode, observed.returncode != 0), (0, 0, True))
            # The protocol registered then is the one measured now, moved byte for byte.
            self.assertEqual(sha256(protocol.stdout).hexdigest(), study.PROTOCOL_SHA256)
            self.assertEqual(sha256(inputs.stdout).hexdigest(), ref.STUDY['input_digest'])

    def test_the_1_0_0_entry_fails_the_revision(self):
        report = report_with(renewable.renewable)
        v = values(report)
        self.assertEqual(report['status'], 'failed')
        self.assertLess(v['reference-check-agreement'], 77)
        self.assertGreater(v['policy-rule-mismatch-count'], 0)
        self.assertEqual(v['terminal-debt-completion-count'], 2)
        self.assertEqual(v['credit-without-operation-count'], 1)

    def test_a_status_only_corruption_is_caught_by_the_policy_rule(self):
        def blocked_as_default(data):
            out = renewable.renewable_v1_1(data)
            if out.get('computationStatus') == 'blocked_terminal_debt':
                out = dict(out, computationStatus='blocked_default_terms_required')
            return out
        v = values(report_with(blocked_as_default))
        self.assertEqual((v['policy-rule-mismatch-count'], v['blocked-terminal-debt-count']), (2, 0))


if __name__ == '__main__':
    unittest.main()
