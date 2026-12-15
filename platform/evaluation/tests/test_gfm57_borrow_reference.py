"""The GF-M57 borrow/funding/delisting readback re-executes, matches its retained report and detects ledger defects."""
import copy
import json
import subprocess
import unittest
from unittest.mock import patch

import gefi_quant.stat_arb_causal as producer
import gfm57_borrow_reference as ref

REAL = producer.stat_arb_causal


class Gfm57BorrowReferenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = ref.run_gfm57_borrow_reference()
        cls.cases = {c['id']: c for c in cls.report['cases']}
        cls.retained = json.loads(ref.REPORT.read_bytes())
        cls.spec = json.loads(ref.FIXTURE.read_bytes())

    def test_every_declared_case_passes_and_stays_not_run(self):
        r = self.report
        self.assertEqual((r['status'], r['failedChecks'], r['experimentStatus'], r['admission'], r['algorithmVersion']),
                         ('passed', 0, 'not_run', 'not_admitted', 'stat-arb-causal-1.0.0'))
        self.assertEqual(list(self.cases), [c['id'] for c in self.spec['cases']])
        self.assertTrue(all(c['status'] == 'passed' and c['checks'] > 0 for c in r['cases']))

    def test_retained_report_matches_reexecution_and_current_sources(self):
        def shape(report):
            return {k: report[k] for k in ('status', 'checks', 'failedChecks', 'sources', 'base', 'experimentStatus', 'admission')}, \
                [(c['id'], c['status'], c['checks'], c['observed']['positionedFills'] if 'positionedFills' in c['observed'] else c['observed'])
                 for c in report['cases']]
        self.assertEqual(shape(self.retained), shape(self.report))

    def test_measured_borrow_and_delisting_outcomes(self):
        self.assertEqual(self.cases['short_borrow_unavailable_at_fill_refuses_basket']['observed']['refusals'],
                         {'123': 'short_borrow_unavailable'})
        self.assertEqual(self.cases['short_borrow_unavailable_at_fill_refuses_basket']['observed']['positionedFills'], [169])
        for case in ('short_borrow_unavailable_only_at_decision_bar_does_not_refuse', 'long_name_borrow_unavailable_at_fill_does_not_refuse'):
            self.assertEqual(self.cases[case]['observed']['refusals'], {})
        funded = self.cases['nonzero_funding_and_borrow_costs_reconcile']['observed']['summary']
        self.assertGreater(funded['fundingCost'], 0)
        self.assertEqual(self.cases['proof_required_blocked']['observed'],
                         {'computationStatus': 'blocked', 'code': 'UNSUPPORTED_CAPABILITY'})

    def test_fixture_was_committed_before_the_checker(self):
        self.assertEqual(self.retained['fixtureCommit'], ref.FIXTURE_COMMIT)
        # Without history, the retained report's digest still pins the fixture bytes the checker observed.
        fixture = 'evaluation/fixtures/gfm57-borrow-funding-cases-v1.json'
        self.assertEqual(self.retained['sources'][fixture], ref.sha256(ref.FIXTURE))
        rev, root = ref.FIXTURE_COMMIT, 'platform/evaluation/'
        present = subprocess.run(['git', 'cat-file', '-e', f'{rev}^{{commit}}'], cwd=ref.PLATFORM, capture_output=True)
        if present.returncode:  # a shallow CI checkout may not hold the recorded commit; checked wherever history is present
            return
        frozen = subprocess.run(['git', 'show', f'{rev}:{root}fixtures/gfm57-borrow-funding-cases-v1.json'], cwd=ref.PLATFORM,
                                capture_output=True)
        self.assertEqual((frozen.returncode, frozen.stdout), (0, ref.FIXTURE.read_bytes()))
        for later in ('gfm57_borrow_reference.py', 'results/gfm57-borrow-reference/report.json'):
            absent = subprocess.run(['git', 'cat-file', '-e', f'{rev}:{root}{later}'], cwd=ref.PLATFORM, capture_output=True)
            self.assertNotEqual(absent.returncode, 0, later)

    def _run_with(self, mutate):
        def wrapped(case):
            output = REAL(case)
            mutate(case, output)
            return output
        with patch.object(producer, 'stat_arb_causal', wrapped):
            return {c['id']: c for c in ref.run_gfm57_borrow_reference()['cases']}

    def test_a_producer_ignoring_fill_bar_borrow_is_detected(self):
        def ignore_refusal(case, output):
            for fold in output.get('folds', []):
                for row in fold['rows']:
                    if row['reason'] == 'short_borrow_unavailable':
                        row['reason'], row['unavailableBorrowIds'] = None, []
        cases = self._run_with(ignore_refusal)
        self.assertEqual(cases['short_borrow_unavailable_at_fill_refuses_basket']['status'], 'failed')

    def test_a_misstated_funding_cost_is_detected(self):
        def double_funding(case, output):
            for fold in output.get('folds', []):
                for row in fold['rows']:
                    row['fundingCost'] *= 2
        cases = self._run_with(double_funding)
        self.assertEqual(cases['nonzero_funding_and_borrow_costs_reconcile']['status'], 'failed')
        self.assertEqual(cases['baseline_retained_input']['status'], 'passed')  # zero funding doubles to zero

    def test_a_second_settlement_is_detected(self):
        def settle_twice(case, output):
            for fold in output.get('folds', []):
                for row in fold['rows']:
                    if row['fillBar'] == 170 and 'a0' in [r['id'] for r in case['assets'] if r['prices'][170] is None]:
                        row['delistedIds'] = ['a0']
        cases = self._run_with(settle_twice)
        self.assertEqual(cases['short_constrained_name_delisted_in_test_settles_once']['status'], 'failed')

    def test_a_changed_base_input_is_refused(self):
        spec = copy.deepcopy(self.spec)
        spec['base']['sha256'] = '0' * 64
        with patch.object(ref.json, 'loads', side_effect=[spec]):
            with self.assertRaisesRegex(ValueError, 'retained base input changed'):
                ref.load_fixture()


if __name__ == '__main__':
    unittest.main()
