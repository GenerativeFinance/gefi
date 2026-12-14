"""Reviewer evidence projection: synthetic cases, not legal or registry validation."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.kyb_review_trace import build_kyb_review_trace as build, validate_kyb_review_trace as validate

FIXTURE = Path(__file__).resolve().parents[3]/'evaluation/fixtures/gfm15-review-trace-v1.json'


class KybReviewerTraceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cases = {c['id']: c for c in json.loads(FIXTURE.read_text())['cases']}

    def result(self, cid):
        return build(self.cases[cid]['input'])

    def test_nested_path_preserves_direct_indirect_and_each_source(self):
        r = self.result('nested-complete'); owners = {o['entityId']: o for o in r['owners']}
        self.assertIsNone(owners['P']['declaredDirectShare'])
        self.assertEqual(owners['P']['effectiveEconomicInterest'], {'numerator':'3','denominator':'5'})
        path = owners['P']['paths'][0]
        self.assertEqual(path['entities'], ['P','H','S'])
        self.assertEqual([h['evidence'][0]['id'] for h in path['hops']], ['ph','hs'])
        self.assertEqual(path['entityRecordIds'], [['P'],['H'],['S']])
        self.assertEqual(owners['Q']['declaredDirectShare'], {'numerator':'2','denominator':'5'})
        self.assertEqual(r['reviewCoverageStatus'], 'complete')
        self.assertEqual(r['reviewStatus'], 'unreviewed')
        self.assertEqual(r['overallKYBAssessment'], 'not_assessed')

    def test_cycle_preserves_witness_and_null_interest_instead_of_zero(self):
        r = self.result('ownership-cycle')
        self.assertEqual(r['cycles'], [['H','S']])
        p = next(o for o in r['owners'] if o['entityId']=='P')
        self.assertEqual(p['status'], 'cycle_detected')
        self.assertIsNone(p['effectiveEconomicInterest']); self.assertIsNone(p['paths'])
        self.assertIsNone(r['arithmeticUnattributedShare'])
        self.assertEqual(r['reviewCoverageStatus'], 'incomplete')

    def test_competing_match_score_is_not_identity_probability(self):
        r = self.result('ambiguous-competing-name')
        candidate = next(c for c in r['competingMatches'] if c['decision']=='review')
        self.assertEqual((candidate['recordA'],candidate['recordB']), ('P','X'))
        self.assertEqual(candidate['score'], {'numerator':'2','denominator':'3'})
        self.assertEqual(r['numericCoverageStatus'], 'complete')
        self.assertEqual(r['reviewCoverageStatus'], 'incomplete')
        self.assertIsNone(r['unresolvedIdentityExposureShare'])
        self.assertTrue(any('not calibrated' in s for s in r['limitations']))

    def test_name_only_merged_person_keeps_all_members_and_requires_review(self):
        r = self.result('ambiguous-name-only-merge')
        person = next(e for e in r['relevantEntities'] if e['type']=='person')
        self.assertEqual(person['memberRecordIds'], ['P','X'])
        self.assertEqual(person['mergeEvidence'][0]['rule'], 'name_score_at_or_above_merge_threshold')
        self.assertIn('name_only_entity_merge', r['blockingReasons'])
        self.assertEqual(r['reviewCoverageStatus'], 'incomplete')

    def test_conflicting_registry_shares_preserve_both_sources_without_selection(self):
        r = self.result('conflicting-registry-ownership'); edge=r['consolidatedEdges'][0]
        self.assertEqual(edge['status'], 'conflicting_evidence')
        self.assertEqual(edge['declaredShares'], [{'numerator':'3','denominator':'5'},{'numerator':'4','denominator':'5'}])
        self.assertEqual(edge['evidenceEdgeIds'], ['ps','psB'])
        self.assertEqual({e['sourceId'] for e in r['ownershipEvidence']}, {'registry-A','registry-B'})
        self.assertEqual({e['share'] for e in r['ownershipEvidence']}, {'0.6','0.8'})
        self.assertIsNone(r['owners'][0]['effectiveEconomicInterest'])
        # The original evidence ids remain resolvable in the selected input.
        inputs=self.cases['conflicting-registry-ownership']['input']
        self.assertEqual({e['sourceId'] for e in inputs['ownershipEdges']}, {'registry-A','registry-B'})

    def test_unresolved_organisation_is_not_a_beneficial_person(self):
        r = self.result('unresolved-beneficial-owner')
        self.assertEqual(r['beneficialOwners'], [])
        self.assertEqual(r['unresolvedNodes'][0]['entityId'], 'H')
        self.assertEqual(r['arithmeticUnattributedShare'], {'numerator':'1','denominator':'1'})
        self.assertEqual(r['reviewCoverageStatus'], 'incomplete')

    def test_freshness_boundary_inclusive_and_stale_owner_excluded(self):
        fresh = self.result('fresh-owner-day30'); stale = self.result('stale-owner-day31')
        a = next(s for s in fresh['sourceFreshness'] if s['recordId']=='P')
        b = next(s for s in stale['sourceFreshness'] if s['recordId']=='P')
        self.assertEqual((a['ageDays'],a['status']), (30,'fresh'))
        self.assertEqual((b['ageDays'],b['status']), (31,'stale'))
        self.assertEqual(stale['excludedEdges'][0]['edgeId'], 'ps')
        self.assertEqual(stale['owners'], [])

    def test_stale_subject_is_unavailable_not_an_empty_complete_graph(self):
        r = self.result('stale-subject')
        self.assertEqual(r['reviewCoverageStatus'], 'undetermined')
        self.assertIsNone(r['freshGraphConfigurationSha256']); self.assertEqual(r['owners'], [])
        self.assertIn('ownership_undetermined_subject_stale',r['blockingReasons'])

    def test_future_records_and_reports_never_cited_as_current_owners(self):
        r = self.result('future-owner-and-report')
        self.assertEqual(r['withheld']['records'], ['P'])
        self.assertEqual(r['withheld']['edges'][0]['edgeId'], 'ps')
        self.assertEqual(r['owners'], [])
        self.assertEqual(next(s for s in r['sourceFreshness'] if s['recordId']=='P')['status'], 'withheld_after_cutoff')

    def test_zero_numeric_exposure_cannot_override_stale_conflict_guard(self):
        r = self.result('excluded-conflict-zero-numeric-exposure')
        self.assertEqual(r['arithmeticUnattributedShare'], {'numerator':'0','denominator':'1'})
        self.assertEqual(r['numericCoverageStatus'], 'incomplete_stale_evidence_excluded')
        self.assertEqual(r['reviewCoverageStatus'], 'incomplete')
        self.assertIn('stale_chain_evidence',r['blockingReasons'])

    def test_unsupported_registry_state_and_missing_policy_fail_typed(self):
        for cid in ('unsupported-legal-registry-status','missing-freshness-policy'):
            with self.subTest(case=cid),self.assertRaises(NumericalError) as caught:
                self.result(cid)
            self.assertEqual({'code':caught.exception.code,'field':caught.exception.field},self.cases[cid]['expectedError'])

    def test_selected_input_and_source_substitutions_are_rejected(self):
        c=deepcopy(self.cases['nested-complete']['input']); r=build(c)
        c['ownershipEdges'][0]['sourceId']='different-document'
        with self.assertRaises(ValueError):validate(c,r)
        changed=deepcopy(r);changed['subjectRecordId']='another-subject'
        with self.assertRaises(ValueError):validate(self.cases['nested-complete']['input'],changed)

    def test_record_freshness_does_not_claim_an_unimplemented_edge_age_policy(self):
        c=deepcopy(self.cases['fresh-owner-day30']['input'])
        c['ownershipEdges'][0]['observedDate']='2025-01-01'
        r=build(c)
        self.assertEqual(r['edgeFreshnessPolicy'],'not_defined_cutoff_only')
        self.assertEqual(r['owners'][0]['paths'][0]['hops'][0]['evidence'][0]['observedDate'],'2025-01-01')
        self.assertEqual(r['registryOperatingState'],'not_available_in_record_schema')
        self.assertEqual(r['screeningStatus'],'not_assessed')

    def test_inputs_immutable_and_later_asof_requires_new_freshness_result(self):
        c=deepcopy(self.cases['fresh-owner-day30']['input']); before=deepcopy(c); r=build(c)
        self.assertEqual(c,before)
        c['asOfDate']='2026-02-01'
        self.assertEqual(build(c)['reviewCoverageStatus'],'undetermined')
        with self.assertRaises(ValueError):validate(c,r)


if __name__=='__main__':unittest.main()
