"""Synthetic arithmetic and corrupt-readback controls, not legal accuracy tests."""
from copy import deepcopy
import json
import subprocess
import sys
from pathlib import Path
import tempfile
import unittest

import tax_residency_boundary_matrix as study


class TaxBoundaryMatrixTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixture = study.load_fixture()
        cls.cases = {c['id']: c for c in cls.fixture['cases']}
        cls.report = study.score(cls.fixture)

    def result(self, cid, producer='v1'):
        return next(r['observed'] for r in self.report['rows'] if r['caseId'] == cid and r['producer'] == producer)

    def test_frozen_population_and_all_readbacks(self):
        plan = json.loads(study.PROTOCOL.read_text())
        self.assertEqual(len(self.fixture['cases']), plan['population']['caseCount'])
        self.assertEqual(len(self.cases), 36)
        self.assertEqual(self.report['status'], 'passed')
        self.assertEqual(self.report['counts']['exactReadbacks'], 72)
        study.validate_coverage(self.report)

    def test_independent_calendar_counts_at_threshold(self):
        for n in (182, 183, 184):
            with self.subTest(days=n):
                c = self.cases[f'threshold-{n}']
                self.assertEqual(study.calendar_evidence(c['input'])['counts'], {'AA': n, 'BB': 0})
                self.assertEqual(self.result(c['id'])['outcome'], 'resident' if n >= 183 else
                                 'not_resident_in_declared_jurisdictions')

    def test_leap_year_and_gregorian_century_exception(self):
        for cid, days, count in [('leap-pair-2028', 366, 183), ('leap-pair-2027', 365, 182),
                                 ('century-1900', 365, 59), ('century-2000', 366, 60)]:
            with self.subTest(case=cid):
                out = self.result(cid)
                self.assertEqual((out['periodDays'], out['trace'][0]['countedDays']), (days, count))

    def test_endpoint_policy_and_period_clipping(self):
        for cid, n in [('strict-interior-4', 4), ('strict-interior-5', 5),
                       ('clip-prior-year', 5), ('clip-next-year', 5)]:
            with self.subTest(case=cid):
                self.assertEqual(self.result(cid)['trace'][0]['countedDays'], n)
                self.assertEqual(self.result(cid)['unaccountedDays'], 0)

    def test_missing_decisive_facts_abstain_with_named_reason_and_dates(self):
        out = self.result('decisive-gap')
        self.assertEqual(out['outcome'], 'insufficient_information')
        self.assertIsNone(out['residentJurisdiction'])
        self.assertEqual(out['missingFacts'][0]['unaccountedRanges'], [{'start': '2026-01-05', 'end': '2026-01-05'}])
        self.assertEqual(self.result('empty-travel')['unaccountedDays'], 10)
        self.assertEqual(self.result('nondecisive-gap')['outcome'], 'resident')
        self.assertEqual(self.report['counts']['correctAbstentions'], 12)

    def test_cutoff_never_cites_withheld_fact_as_observed(self):
        for cid, fid in [('future-home-withheld', 'ph'), ('future-presence-withheld', 's0')]:
            for producer in study.PRODUCERS:
                with self.subTest(case=cid, producer=producer):
                    out = self.result(cid, producer)
                    self.assertEqual(out['withheldFactIds'], [fid])
                    self.assertNotIn(fid, out['factsUsed'])
                    self.assertTrue(out['missingFacts'])
        self.assertIn('s0', self.result('fact-at-cutoff')['factsUsed'])

    def test_conflicting_and_ordered_declarations_remain_distinct(self):
        self.assertEqual(self.result('conflicting-presence')['error']['code'], 'OVERLAPPING_STAYS')
        self.assertEqual(self.result('conflicting-home-missing-vital')['outcome'], 'insufficient_information')
        self.assertEqual(self.result('all-ties-unresolved')['outcome'], 'unresolved_mutual_agreement_required')
        out = self.result('ordered-facts-home-first')
        self.assertEqual(out['residentJurisdiction'], 'AA')
        self.assertNotIn('cv', out['factsUsed'])

    def test_unknown_and_ineffective_versions_never_fall_back(self):
        for producer in study.PRODUCERS:
            for cid in ('ineffective-before', 'ineffective-after', 'unknown-rule-version'):
                with self.subTest(case=cid, producer=producer):
                    self.assertIn('error', self.result(cid, producer))
            for cid in ('effective-inclusive-start', 'effective-inclusive-end', 'effective-open-end'):
                self.assertEqual(self.result(cid, producer)['outcome'], 'resident')
            self.assertEqual(self.result('selected-v2-threshold', producer)['ruleSet']['version'], 'hypothetical-v2')
            self.assertEqual(self.result('selected-v2-threshold', producer)['outcome'], 'not_resident_in_declared_jurisdictions')

    def test_invalid_dates_are_errors_not_observed_zero_or_legal_abstention(self):
        for cid in ('null-arrival', 'missing-departure', 'invalid-nonleap-date'):
            for producer in study.PRODUCERS:
                with self.subTest(case=cid, producer=producer):
                    self.assertEqual(self.result(cid, producer), {'error': self.cases[cid]['expectedError']})

    def test_diagnostic_baseline_exposes_missing_evidence_and_treaty_gap(self):
        baseline = {r['caseId']: r for r in self.report['baseline']}
        self.assertEqual(baseline['decisive-gap']['outcome'], 'not_resident_in_declared_jurisdictions')
        self.assertFalse(baseline['decisive-gap']['agrees'])
        self.assertEqual(baseline['both-homes-vital-BB']['outcome'], 'dual_resident')
        self.assertFalse(baseline['both-homes-vital-BB']['agrees'])
        self.assertEqual(self.report['counts']['baselineAgreements'], 18)

    def test_corrupt_results_rejected_including_scope_and_source_substitution(self):
        controls = study.negative_controls(self.report)
        self.assertEqual(len(controls), 42)
        for c in controls:
            with self.subTest(control=c):
                self.assertTrue(c['rejected'])

    def test_retained_coverage_and_input_identity_are_not_trusted_flags(self):
        mutations = [lambda r: r['rows'].pop(), lambda r: r['rows'].append(deepcopy(r['rows'][0])),
                     lambda r: r['rows'][0].update(inputSha256='0'*64),
                     lambda r: r.update(protocolSha256='0'*64),
                     lambda r: r.update(reportability='reportable'),
                     lambda r: r['counts'].update(exactReadbacks=100),
                     lambda r: r['baseline'][0].update(agrees=False),
                     lambda r: r['rows'][0]['observed'].update(outcome='dual_resident')]
        for mutate in mutations:
            changed = deepcopy(self.report)
            mutate(changed)
            with self.subTest(mutation=mutate), self.assertRaises(ValueError):
                study.validate_coverage(changed)

    def test_producers_do_not_mutate_frozen_inputs_and_keep_unassessed_scope(self):
        original = deepcopy(self.fixture)
        study.score(self.fixture)
        self.assertEqual(self.fixture, original)
        for row in self.report['rows']:
            if 'error' not in row['observed']:
                self.assertEqual(row['observed']['reportability'], 'not_assessed')
                self.assertEqual(row['observed']['experimentStatus'], 'not_run')
                self.assertTrue(row['observed']['notTaxAdvice'])

    def test_replay_cli_preserves_existing_attempt(self):
        with tempfile.TemporaryDirectory() as d:
            output = Path(d)/'attempt.json'
            command = [sys.executable, str(Path(study.__file__)), '--out', str(output)]
            first = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(first.returncode, 0, first.stderr)
            before = output.read_bytes()
            again = subprocess.run(command, capture_output=True, text=True)
            self.assertNotEqual(again.returncode, 0)
            self.assertEqual(output.read_bytes(), before)


if __name__ == '__main__':
    unittest.main()
