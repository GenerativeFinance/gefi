import itertools
import math
from pathlib import Path
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from experiment import *

class ContributionTests(unittest.TestCase):
    def test_analytic_two_player_signed_scores(self):
        models=[Predictor("a","a",0,1,1),Predictor("b","b",0,3,1)]
        result=evaluate(models,[0,0],[0,0],bootstrap=4)
        # v(a)=-1, v(b)=-9, v(ab)=-4: phi(a)=2, phi(b)=-6.
        self.assertEqual([r["heldout_contribution"] for r in result["contributions"]],[2,-6])
        self.assertEqual(result["grand_coalition_mse_improvement"],-4)
        self.assertEqual(result["efficiency_residual"],0)

    def test_independent_permutation_oracle(self):
        models=[Predictor("a","a",.5,0,1),Predictor("b","b",1,1,2),Predictor("c","c",-1,0,3)]
        xs,ys=[-1,0,2],[1,0,2]
        expected=[0.]*3
        def utility(cohort):
            if not cohort:return 0.
            return sum(y*y-(y-sum(models[i].slope*x+models[i].intercept for i in cohort)/len(cohort))**2 for x,y in zip(xs,ys))/3
        for permutation in itertools.permutations(range(3)):
            cohort=[]
            for i in permutation:
                before=utility(cohort);cohort.append(i);expected[i]+=(utility(cohort)-before)/6
        result=evaluate(models,xs,ys,4)
        for row,reference in zip(result["contributions"],expected):self.assertAlmostEqual(row["heldout_contribution"],reference,places=12)

    def test_counts_and_duplicates_are_distinct(self):
        models=[Predictor("a","a",1,0,1),Predictor("b","b",0,0,1)]
        a=evaluate(models,[1,2],[1,2],4)
        b=evaluate([replace(models[0],declared_count=999),models[1]],[1,2],[1,2],4)
        self.assertEqual([r["heldout_contribution"] for r in a["contributions"]],[r["heldout_contribution"] for r in b["contributions"]])
        self.assertNotEqual(a["contributions"][0]["unverified_sample_weight_share"],b["contributions"][0]["unverified_sample_weight_share"])
        with self.assertRaisesRegex(ValueError,"duplicate"):evaluate([models[0],models[0]],[1,2],[1,2],4)
        clone=evaluate([*models,replace(models[0],id="clone")],[1,2],[1,2],4)
        self.assertNotAlmostEqual(sum(r["heldout_contribution"] for r in clone["contributions"] if r["owner"]=="a"),a["contributions"][0]["heldout_contribution"])

    def test_bootstrap_reproducibility_and_interval_scope(self):
        models=[Predictor("a","a",1,0,1)]
        a=evaluate(models,[1,2,3],[1,1,4],20)
        self.assertEqual(a,evaluate(models,[1,2,3],[1,1,4],20))
        row=a["contributions"][0];lo,hi=row["nominal_normal_95_interval"]
        self.assertLess(lo,row["heldout_contribution"]);self.assertGreater(hi,row["heldout_contribution"])
        self.assertGreater(row["bootstrap_standard_error"],0)
        self.assertIsNone(a["cost"]["private_epsilon"])

    def test_denied_or_private_access_precedes_loader(self):
        calls=[];rows=synthetic_rows(2);d=digest([asdict(r) for r in rows])
        store=PublicHoldout("v1",d,lambda:(calls.append(1) or rows),lambda a:a.reader=="allowed")
        for access in [Access("denied","v1",d,"public_synthetic"),Access("allowed","v1",d,"private"),Access("allowed","v2",d,"public_synthetic"),Access("allowed","v1","0"*64,"public_synthetic")]:
            with self.assertRaises(PermissionError):store.read(access)
        self.assertEqual(calls,[]);self.assertEqual(store.reads,0)
        self.assertEqual(store.read(Access("allowed","v1",d,"public_synthetic")),rows)
        self.assertEqual(store.reads,1)
        store.loader=lambda:[replace(rows[0],actual=999),rows[1]]
        with self.assertRaisesRegex(ValueError,"changed"):store.read(Access("allowed","v1",d,"public_synthetic"))

    def test_contract_rejects_tuning_reuse_and_temporal_leakage(self):
        p=protocol();ledger=ProtocolLedger();ledger.register(p);ledger.use_holdout(p,"a")
        with self.assertRaises(ValueError):ledger.use_holdout(p,"a")
        with self.assertRaises(ValueError):ledger.use_holdout(p,"b",purpose="tuning")
        rows=synthetic_rows(2);rows[0]=replace(rows[0],feature_available_at="2026-03-04T00:00:00Z")
        with self.assertRaises(ValueError):split(rows,p)

    def test_bounds_nonfinite_and_bool(self):
        m=Predictor("a","a",1,0,1)
        for models,xs,ys,b in [([], [1,2],[1,2],4),([m]*9,[1,2],[1,2],4),([replace(m,declared_count=True)],[1,2],[1,2],4),([m],[float("nan"),2],[1,2],4),([m],[True,2],[1,2],4),([m],[1,2],[1],4),([replace(m,slope=float("inf"))],[1,2],[1,2],4),([m],[1,2],[1,2],201),([m],[1,2],[1,2],True)]:
            with self.assertRaises(ValueError):evaluate(models,xs,ys,b)

    def test_complete_predeclared_sensitivity_run(self):
        report=run(4)
        self.assertEqual(len(report["scenarios"]),5)
        self.assertEqual(report["access_cost"]["actual_holdout_reads"],5)
        self.assertEqual(report["observations"]["count_manipulation_score_delta"],0)
        self.assertGreater(report["observations"]["count_manipulation_share_delta"],.6)
        self.assertLess(report["observations"]["max_efficiency_residual"],1e-10)
        self.assertNotEqual(report["observations"]["sybil_owner_score_delta"],0)
        self.assertNotEqual(report["observations"]["cohort_owner_score_delta"],0)

if __name__=="__main__":unittest.main()
