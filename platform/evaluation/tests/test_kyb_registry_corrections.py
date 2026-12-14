from hashlib import sha256
from pathlib import Path
import unittest
from kyb_registry_corrections import run
from kyb_review_trace_study import retained_readback

ROOT=Path(__file__).resolve().parents[3]

class RegistryCorrectionStudy(unittest.TestCase):
    def test_fixed_membership_unresolved_expectations_and_exact_old_replay(self):
        result=run()
        self.assertEqual(result['checks'],{'sequences':2,'snapshots':4,'oldReplayMismatchCount':0,'changedMembershipMissedCount':0,'newUnresolvedPresentedCompleteCount':0,'annotationRebindAcceptedCount':0,'futureCorrectionAtOldCutoffAcceptedCount':0})
        self.assertEqual(len(result['executedRefusals']),4)
        for row in result['cases']:
            self.assertEqual(row['originalReadback'],row['reopenedReadback'])
            self.assertEqual(row['comparison']['newVersionReviewStatus'],'unreviewed')

    def test_original_matching_and_reviewer_attempts_remain_exact(self):
        self.assertTrue(all(r['unchangedAndContractConsistent'] for r in retained_readback()))
        expected={'result.json':'becd5396a20f4e3c168f7fde61b1f61fc37fec2b3053c5dd0272a13206653a14','receipt.json':'141b028b4beeb24e29b272c6a524ab0a34522763114d17375c9646e9811494ae'}
        for name,digest in expected.items():
            path=ROOT/'platform/evaluation/results/gfm15-review-trace/attempt-1'/name
            self.assertEqual(sha256(path.read_bytes()).hexdigest(),digest)

if __name__=='__main__':unittest.main()
