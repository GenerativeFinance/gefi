from copy import deepcopy
import json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.kyb_registry_correction import registry_snapshot, validate_registry_snapshot, replay_investigation_reference, compare_registry_correction

FIXTURE=Path(__file__).resolve().parents[3]/'evaluation/fixtures/kyb-registry-corrections-v1.json'

class RegistryCorrectionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows={r['id']:r for r in json.loads(FIXTURE.read_text())['cases']}

    def sequence(self, kind):
        row=deepcopy(self.rows[kind]);old=registry_snapshot(row['before']['source'],row['before']['configuration'])
        new=registry_snapshot(row['after']['source'],row['after']['configuration'],old['snapshotId'])
        annotation={**row['reviewAnnotation'],'sourceVersionId':old['sourceVersion']['id'],'snapshotId':old['snapshotId'],'packetConfigurationSha256':old['packetConfigurationSha256']}
        return row,old,new,annotation

    def test_earlier_investigation_replays_exact_old_source_after_either_correction(self):
        for kind in ['link','split']:
            row,old,new,ref=self.sequence(kind);prior=replay_investigation_reference(old,ref)
            result=compare_registry_correction(old,new,row['correction'],ref)
            self.assertEqual(prior,replay_investigation_reference(old,ref))
            self.assertEqual(result['earlierInvestigationReadback'],prior)
            self.assertEqual(prior['sourceVersion']['revision'],'1')
            self.assertNotEqual(old['snapshotId'],new['snapshotId'])

    def test_link_retains_both_conflicting_registry_shares_as_unknown_not_summed_to_complete(self):
        _,old,new,_=self.sequence('link');packet=new['packet']
        group=next(e for e in packet['relevantEntities'] if 'A' in e['memberRecordIds'])
        self.assertEqual(group['memberRecordIds'],['A','B'])
        conflict=next(e for e in packet['consolidatedEdges'] if e['status']=='conflicting_evidence')
        self.assertEqual(conflict['declaredShares'],[{'numerator':'2','denominator':'5'},{'numerator':'3','denominator':'5'}])
        self.assertIsNone(packet['arithmeticUnattributedShare'])
        self.assertEqual(packet['reviewCoverageStatus'],'incomplete')
        self.assertEqual(old['packet']['arithmeticUnattributedShare'],{'numerator':'2','denominator':'5'})

    def test_split_retains_new_unresolved_owner_and_exact_seventy_percent_unattributed(self):
        _,old,new,_=self.sequence('split')
        self.assertEqual(next(e for e in old['packet']['relevantEntities'] if e['entityId']=='A')['memberRecordIds'],['A','B'])
        self.assertEqual(next(e for e in new['packet']['relevantEntities'] if e['entityId']=='B')['memberRecordIds'],['B'])
        self.assertEqual(new['packet']['arithmeticUnattributedShare'],{'numerator':'7','denominator':'10'})
        self.assertTrue({'B','U'} <= {r['entityId'] for r in new['packet']['unresolvedNodes']})
        self.assertEqual(new['packet']['reviewCoverageStatus'],'incomplete')

    def test_old_annotation_cannot_be_transplanted_to_new_snapshot(self):
        for kind in ['link','split']:
            _,old,new,ref=self.sequence(kind)
            with self.assertRaisesRegex(ValueError,'reference_source_mismatch'):replay_investigation_reference(new,ref)
            changed=deepcopy(ref);changed['sourceVersionId']=new['sourceVersion']['id']
            with self.assertRaisesRegex(ValueError,'reference_source_mismatch'):replay_investigation_reference(new,changed)
            self.assertEqual(replay_investigation_reference(old,ref)['snapshotId'],old['snapshotId'])

    def test_surviving_smallest_entity_id_does_not_transfer_membership_or_approval(self):
        for kind in ['link','split']:
            row,old,new,ref=self.sequence(kind);result=compare_registry_correction(old,new,row['correction'],ref)
            change=next(x for x in result['recordMembershipChanges'] if x['recordId']=='A')
            self.assertNotEqual(change['beforeMembers'],change['afterMembers'])
            self.assertEqual(result['newVersionReviewStatus'],'unreviewed')
            self.assertTrue(result['requiresIndependentNewReview'])
            self.assertEqual(result['overallKYBAssessment'],'not_assessed')

    def test_retroactive_effective_date_does_not_allow_future_available_correction_at_old_cutoff(self):
        row=self.rows['link'];cfg=deepcopy(row['after']['configuration']);cfg['informationCutoff']=cfg['asOfDate']='2026-01-31'
        self.assertEqual(row['after']['source']['effectiveFrom'],'2026-01-01')
        with self.assertRaisesRegex(ValueError,'not_available_at_cutoff'):registry_snapshot(row['after']['source'],cfg)

    def test_changed_source_input_packet_or_approval_cannot_reuse_snapshot(self):
        _,old,_,_=self.sequence('link')
        for mutate in [lambda s:s['sourceVersion'].update(revision='other'),lambda s:s['configuration']['records'][1].update(registryId='OTHER'),lambda s:s['packet'].update(reviewCoverageStatus='complete'),lambda s:s['packet'].update(reviewStatus='approved')]:
            changed=deepcopy(old);mutate(changed)
            with self.assertRaisesRegex(ValueError,'does_not_replay'):validate_registry_snapshot(changed)

    def test_wrong_parent_or_source_document_chain_refuses_correction(self):
        row,old,_,ref=self.sequence('split')
        for source,parent in [(row['after']['source'],'0'*64),({**row['after']['source'],'documentId':'another-document'},old['snapshotId']),({**row['after']['source'],'revision':'1'},old['snapshotId'])]:
            new=registry_snapshot(source,row['after']['configuration'],parent)
            with self.assertRaisesRegex(ValueError,'revision_chain_mismatch'):compare_registry_correction(old,new,row['correction'],ref)

    def test_declared_link_split_kind_and_two_record_anchors_must_match_actual_groups(self):
        row,old,new,ref=self.sequence('link')
        with self.assertRaisesRegex(ValueError,'membership_mismatch'):compare_registry_correction(old,new,{**row['correction'],'kind':'split'},ref)
        for ids in [['A','A'],['A'],['A','uninvestigated']]:
            with self.assertRaises(ValueError):compare_registry_correction(old,new,{**row['correction'],'recordIds':ids},ref)

    def test_correction_context_retains_available_and_effective_dates_and_version(self):
        row,old,new,ref=self.sequence('link')
        for patch in [{'sourceVersionId':'old'},{'availableOn':'2026-01-01'},{'effectiveFrom':'2026-02-09'}]:
            with self.assertRaisesRegex(ValueError,'source_context_mismatch'):compare_registry_correction(old,new,{**row['correction'],**patch},ref)

    def test_backdated_or_claimed_human_approved_annotation_is_not_inferred(self):
        _,old,_,ref=self.sequence('link')
        for patch in [{'recordedOn':'2026-01-01'},{'scope':'completed_human_review'},{'finding':'approved'}]:
            with self.assertRaises(ValueError):replay_investigation_reference(old,{**ref,**patch})
        with self.assertRaises(NumericalError):replay_investigation_reference(old,{**ref,'approval':'approved'})

    def test_inputs_and_packets_are_preserved_without_a_mutable_latest_version_store(self):
        row,old,new,ref=self.sequence('split');before=deepcopy((row,old,new,ref));result=compare_registry_correction(old,new,row['correction'],ref)
        self.assertEqual((row,old,new,ref),before)
        result['earlierInvestigationReadback']['packet']['reviewStatus']='changed-local-copy'
        self.assertEqual(replay_investigation_reference(old,ref)['packet']['reviewStatus'],'unreviewed')

if __name__=='__main__':unittest.main()
