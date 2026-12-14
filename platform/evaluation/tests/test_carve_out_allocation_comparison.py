"""Independent precommitted expected comparison; no empirical/holdout score."""
from copy import deepcopy
import json
import unittest
from carve_out_allocation_comparison import build, apply_policy, SPEC, PLATFORM


class AllocationComparisonTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.spec = json.loads(SPEC.read_bytes())
        cls.report = build()

    def test_independent_expected_policy_outcomes(self):
        for pair, planned in zip(self.report['pairs'], self.spec['pairs'], strict=True):
            outcomes = [json.loads(p['output']['json']) for p in pair['policies']]
            expected = planned['expected']
            for out in outcomes:
                self.assertEqual(out['modelVersion'], 'carve-out-1.0.0')
                self.assertEqual(out['unresolvedDependencyIds'], expected['unresolvedDependencyIds'])
                self.assertEqual(out['unmappedLedgerIds'], expected['unmappedLedgerIds'])
                self.assertEqual(out['experimentStatus'], 'not_run')
            revenue, usage = outcomes
            if expected['reportedContributionMinor'] is None:
                for out in outcomes:
                    self.assertEqual(out['computationStatus'], 'blocked_unmapped_ledger')
                    self.assertIsNone(out['columns']); self.assertIsNone(out['separation'])
                continue
            for out in outcomes:
                self.assertEqual(out['columns']['reportedHistory']['directContributionMinor'], expected['reportedContributionMinor'])
                self.assertEqual(out['separation']['periods'][0]['parentStrandedCostMinor'], expected['strandedMinor'])
                self.assertEqual(out['columns']['standaloneForecast'][0]['operatingCashMinor'], expected['standaloneOperatingCashMinor'])
            self.assertEqual(revenue['columns']['allocatedHistory']['allocatedSharedCostMinor'], expected['revenueAllocatedMinor'])
            self.assertEqual(usage['columns']['allocatedHistory']['allocatedSharedCostMinor'], expected['usageAllocatedMinor'])
            delta = int(usage['columns']['allocatedHistory']['allocatedContributionMinor'])-int(revenue['columns']['allocatedHistory']['allocatedContributionMinor'])
            self.assertEqual(str(delta), expected['allocatedContributionChangeMinor'])
            self.assertEqual(str(int(usage['separation']['periods'][0]['parentStrandedCostMinor'])-int(revenue['separation']['periods'][0]['parentStrandedCostMinor'])), expected['strandedChangeMinor'])

    def test_policy_changes_only_supported_historical_basis_and_drivers(self):
        for pair in self.report['pairs']:
            source = json.loads(pair['source']['json'])
            for observed, policy in zip(pair['policies'],self.spec['policies'],strict=True):
                config = json.loads(observed['input']['json'])
                self.assertEqual(config, apply_policy(source,policy))
                copy = deepcopy(config)
                for i,pool in enumerate(copy['separation']['pools']):
                    for field in ['basis','parentDriver','spinDriver']:pool[field]=source['separation']['pools'][i][field]
                self.assertEqual(copy,source)
            self.assertNotEqual(pair['policies'][0]['input']['sha256'],pair['policies'][1]['input']['sha256'])

    def test_frozen_source_and_original_full_outputs_replay_without_rewrite(self):
        self.assertEqual(build(),self.report)
        self.assertEqual(len(self.report['pairs']),3)
        self.assertEqual(self.report['originalStudySha256'],self.spec['sourceStudySha256'])

    def test_recorded_artifact_matches_actual_current_producers_and_sources(self):
        p=PLATFORM/'apps/web/src/lib/m8/carve-out-allocation-observed.json'
        retained=json.loads(p.read_bytes()); current=build()
        self.assertTrue(retained.pop('python'));current.pop('python')
        self.assertEqual(retained,current)
