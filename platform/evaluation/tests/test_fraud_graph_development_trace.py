"""Paired synthetic graph mechanics and reviewer workload; preserve failed AP."""
from copy import deepcopy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import fraud_graph_development_trace as study


class FraudGraphDevelopmentTraceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report=study.run();cls.rows={r['caseId']:r for r in cls.report['rows']};cls.cases={r['id']:r for r in study.fixture()['cases']}
    def target(self,cid,tid):return next(t for t in self.rows[cid]['targets'] if t['transactionId']==tid)

    def test_all_frozen_hand_expectations_and_exact_population(self):
        self.assertEqual(self.report['counts'],{'panels':15,'computed':13,'typedRefusals':2,'targets':52,'exactPanels':15})
        self.assertTrue(all(not r['issues'] for r in self.report['rows']))
        self.assertEqual(self.report['contract']['states']['computation'],'passed')
        self.assertTrue(all(m['value']==0 for m in self.report['contract']['metrics']))
        self.assertEqual(self.report['contract']['states']['review'],'unreviewed')

    def test_baseline_points_and_attribution_are_independently_reconciled(self):
        h=self.target('base','T_H');m=self.target('base','T_M')
        self.assertEqual((h['score'],m['score']),(5,4))
        self.assertEqual(h['features']['sharedDeviceLinks'],2)
        self.assertEqual([t['points'] for t in h['pointContributions']],[3,2,0,0,0])
        self.assertEqual(m['features']['fanOut'],5);self.assertEqual(m['features']['outflowMinor'],'500')
        self.assertEqual(self.rows['base']['observed']['ranking'][0]['transactionId'],'T_H')

    def test_edges_at_or_after_decision_are_excluded_from_score_and_reason(self):
        for cid in ('device-link-at-cutoff','device-link-after-cutoff'):
            h=self.target(cid,'T_H');self.assertEqual(h['score'],2)
            self.assertNotIn('H3_D',h['evidence']['evidenceSubgraph']['edgeIds'])
            self.assertEqual(h['evidence']['reasonCodes'],['rule:sharedAccount'])
        self.assertEqual(self.target('base','T_H')['score'],5)

    def test_old_and_recent_admitted_history_have_same_points_without_recency_feature(self):
        a=self.rows['base']['observed']['ranking'];b=self.rows['old-admitted-history']['observed']['ranking']
        self.assertEqual(a,b)
        self.assertEqual(self.rows['old-admitted-history']['mechanicalIntervention']['targets'][0]['pointChanges'],[])

    def test_current_amount_changes_value_metric_and_amount_baseline_not_graph_rank(self):
        base=self.rows['base'];low=self.rows['current-payment-amount-low']
        self.assertEqual([r['transactionId'] for r in base['observed']['ranking']],[r['transactionId'] for r in low['observed']['ranking']])
        self.assertEqual(low['amountOrder'],['T_M','T_H','T_C','T_B'])
        b=base['observed']['precisionRecallCurve'][1];a=low['observed']['precisionRecallCurve'][1]
        self.assertEqual((b['truePositives'],a['truePositives']),(1,1))
        self.assertEqual(b['fraudValueCapture'],study.ratio(1,51))
        self.assertEqual(a['fraudValueCapture'],study.ratio(200,201))

    def test_historical_amount_and_distinct_fanout_are_separate(self):
        high=self.target('historical-outflow-high','T_M');one=self.target('fanout-one-payee','T_M')
        self.assertEqual((high['features']['outflowMinor'],high['score']),('50000',4))
        self.assertEqual((one['features']['paymentsOut'],one['features']['fanOut'],one['score']),(5,1,3))
        self.assertEqual(one['features']['outflowMinor'],'500')

    def test_top_review_changes_are_attributed_to_removed_link_or_device_evidence(self):
        for cid,score in [('household-account-link-removed',3),('household-devices-disconnected',2)]:
            r=self.rows[cid];self.assertEqual(self.target(cid,'T_H')['score'],score)
            top=r['observed']['precisionRecallCurve'][0]
            self.assertEqual((top['truePositives'],top['falsePositiveReviewVolume']),(1,0))
        top=self.rows['base']['observed']['precisionRecallCurve'][0]
        self.assertEqual((top['truePositives'],top['falsePositiveReviewVolume']),(0,1))

    def test_disconnection_probe_finds_admitted_identity_join_with_source_path(self):
        base=self.rows['base']['identitySeparationProbe'];joined=self.rows['identity-bridge-before']['identitySeparationProbe']
        self.assertEqual(base['status'],'disconnected_holdout_verified')
        self.assertEqual(joined['status'],'holdout_connected_to_training')
        self.assertEqual(joined['violations'][0]['pathEntities'],['account:TRAIN','device:HD','account:H'])
        self.assertIn('TRAIN_BRIDGE',joined['violations'][0]['pathEdgeIds'])

    def test_future_identity_join_is_cutoff_scoped_not_permanent_disconnection(self):
        for cid in ('identity-bridge-equal','identity-bridge-after'):
            r=self.rows[cid]
            self.assertEqual(r['identitySeparationProbe']['violatingHoldoutEntities'],0)
            self.assertEqual(r['identitySeparationProbe']['connectedOnlyViaWithheldEdges'][0]['holdoutEntity'],'account:H')
            self.assertEqual(r['laterIdentityProbe']['violatingHoldoutEntities'],1)
            self.assertNotIn('TRAIN_BRIDGE',self.target(cid,'T_H')['evidence']['evidenceSubgraph']['edgeIds'])

    def test_unseen_payers_are_defaults_not_observed_zero_history(self):
        for tid in ('T_B','T_C'):
            t=self.target('base',tid)
            self.assertEqual(t['featureOrigin'],'unseen_default_not_observed')
            self.assertEqual(t['payerHistory'],'new');self.assertFalse(t['features']['seen'])
            self.assertEqual(t['evidence']['evidenceSubgraph']['edgeIds'],[])
        self.assertEqual(self.target('base','T_H')['payerHistory'],'established')

    def test_delayed_label_keeps_unknown_review_volume_and_denominator_explicit(self):
        r=self.rows['late-label-at-evaluation-end'];t=self.target('late-label-at-evaluation-end','T_B')
        self.assertFalse(t['labelAvailable']);self.assertEqual(t['score'],0)
        curve=r['observed']['precisionRecallCurve'][2]
        self.assertEqual((curve['effectiveAlerts'],curve['truePositives'],curve['falsePositiveReviewVolume'],curve['alertedUnlabelled']),(3,1,1,1))
        self.assertEqual(curve['fraudValueCapture'],study.ratio(1))

    def test_tenant_and_unsupported_observation_timestamp_fail_before_scoring(self):
        self.assertEqual(self.rows['foreign-tenant-edge']['error'],{'code':'CROSS_TENANT_ACCESS','field':'edges.tenantId'})
        self.assertEqual(self.rows['unsupported-delayed-edge-availability']['error'],{'code':'INPUT_FIELDS','field':'edges'})
        self.assertFalse(self.report['candidateDecision']['featurePromoted'])
        self.assertFalse(self.report['candidateDecision']['newHoldoutOpened'])

    def test_original_failed_ap_is_read_only_and_failed_outcome_cannot_be_relabelled(self):
        with (patch.object(study.retained,'run',side_effect=AssertionError('no final scoring')),
              patch.object(study.retained.dgp,'population',side_effect=AssertionError('no original population'))):rows=study.retained_readback()
        self.assertTrue(all(r['unchangedFailedOutcome'] for r in rows))
        self.assertEqual(rows[1]['seed'],123);self.assertEqual(rows[1]['states']['computation'],'failed')
        self.assertAlmostEqual(rows[1]['averagePrecision']['graph']['value'],0.07916042871166547)
        self.assertAlmostEqual(rows[1]['averagePrecision']['amount']['value'],0.42182701938902745)
        with tempfile.TemporaryDirectory() as d:
            for name in study.RETAINED_HASHES:(Path(d)/name).write_bytes((study.retained.RESULTS/name).read_bytes())
            path=Path(d)/'final-attempt-1.json';bad=json.loads(path.read_text());bad['averagePrecision']['graph']['value']=1;path.write_text(json.dumps(bad))
            with patch.object(study.retained,'RESULTS',Path(d)):self.assertFalse(study.retained_readback()[1]['unchangedFailedOutcome'])

    def test_readback_substitution_rejected_and_cli_cannot_overwrite_attempt(self):
        study.verify_result(self.report)
        bad=deepcopy(self.report);bad['rows'][0]['targets'][0]['score']=999
        with self.assertRaises(ValueError):study.verify_result(bad)
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/'result.json';cmd=[sys.executable,str(Path(study.__file__)),'--out',str(path)]
            first=subprocess.run(cmd,capture_output=True,text=True);self.assertEqual(first.returncode,0,first.stderr)
            before=path.read_bytes();again=subprocess.run(cmd,capture_output=True,text=True)
            self.assertNotEqual(again.returncode,0);self.assertEqual(path.read_bytes(),before)


if __name__=='__main__':unittest.main()
