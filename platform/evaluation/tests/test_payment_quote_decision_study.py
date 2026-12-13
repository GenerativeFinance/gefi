"""Independent Decimal reconciliation and retained synthetic-world evidence."""
from copy import deepcopy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import payment_quote_decision_study as study


class PaymentDecisionStudyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):cls.report=study.run()

    def test_frozen_population_matches_all_independent_expected_decisions(self):
        self.assertEqual(self.report['counts'],{'cases':25,'computed':23,'expectedRefusals':2,'exactReadbacks':25,
                         'successfulRecommendations':18,'mutationControls':18})
        self.assertTrue(all(not r['issues'] for r in self.report['rows']))
        self.assertEqual(len({r['caseId'] for r in self.report['rows']}),25)

    def test_existing_evidence_contract_has_declared_zero_error_criteria(self):
        c=self.report['contract'];self.assertEqual(c['states']['computation'],'passed')
        self.assertEqual(c['states']['review'],'unreviewed')
        self.assertEqual(c['criteria'],json.loads(study.PLAN.read_text())['criteria'])
        self.assertEqual(study.retained.contract_status(c['criteria'],c['metrics']),'passed')
        self.assertTrue(all(m['value']==0 and m['unit']=='count' for m in c['metrics']))
        self.assertTrue(all(x=='passed' for x in c['criterionOutcomes'].values()))

    def test_retained_readback_never_creates_world_or_runs_final_study(self):
        with (patch.object(study.retained,'run',side_effect=AssertionError('no final scoring')),
              patch.object(study.retained.dgp,'World',side_effect=AssertionError('no execution world'))):r=study.retained_readback()
        self.assertTrue(all(x['unchangedAndContractConsistent'] for x in r))
        self.assertEqual(r[1]['comparablePayments'],726)
        self.assertTrue(all(x['states']['computation']=='passed' for x in r))

    def test_changed_retained_attempt_is_detected_without_touching_originals(self):
        with tempfile.TemporaryDirectory() as d:
            for name in study.RETAINED_HASHES:(Path(d)/name).write_bytes((study.retained.RESULTS/name).read_bytes())
            p=Path(d)/'final-attempt-1.json';r=json.loads(p.read_text());r['holdout']['comparable']+=1;p.write_text(json.dumps(r))
            with patch.object(study.retained,'RESULTS',Path(d)):rows=study.retained_readback()
            self.assertFalse(rows[1]['unchangedAndContractConsistent'])
        self.assertTrue(all(x['unchangedAndContractConsistent'] for x in study.retained_readback()))

    def test_independent_decimal_audit_detects_changed_fee_and_conversion(self):
        row=next(x for x in study.fixture()['cases'] if x['id']=='inverse-quote')
        out=deepcopy(next(x['observed'] for x in self.report['rows'] if x['caseId']==row['id']))
        # Keep the recommendation and feasible-route view consistent to exercise the independent math audit.
        out['feasibleRoutes'][0]['hops'][0]['feeMinor']='109';out['recommendedRoute']=deepcopy(out['feasibleRoutes'][0])
        issues=study.audit(row,out);self.assertIn('arithmetic.principalFeeNet',[i['field'] for i in issues])
        out['feasibleRoutes'][0]['hops'][0]['quote']['effectiveRate']={'numerator':'5','denominator':'4'}
        issues=study.audit(row,out);self.assertIn('arithmetic.conversionDirection',[i['field'] for i in issues])

    def test_all_substitutions_including_promoted_rejections_are_refused(self):
        c=self.report['negativeControls'];self.assertEqual(len(c),18)
        self.assertTrue(all(x['rejected'] for x in c))
        self.assertEqual(sum(x.get('mutation')=='promote rejected route to successful result' for x in c),3)

    def test_independent_caller_tier_binding_does_not_hide_missing_auto_selector(self):
        row=deepcopy(next(x for x in study.fixture()['cases'] if x['id']=='fee-tier-9999'))
        out=next(x['observed'] for x in self.report['rows'] if x['caseId']==row['id'])
        row['callerSelectedFeeTier']['maxAmountMinor']='9998'
        self.assertIn('callerTier.amountRange',[i['field'] for i in study.audit(row,out)])
        self.assertEqual(out['feeTierSelection'],'caller_selected_flat_quote_terms_only')

    def test_baseline_savings_remain_destination_denominated_and_conditional(self):
        rows={r['caseId']:r for r in self.report['baseline']}
        self.assertEqual(rows['base-nested-fees']['quotedSavingsDestinationMinor'],'48')
        self.assertEqual(rows['base-nested-fees']['destinationCurrency'],'EUR')
        self.assertEqual(rows['different-minor-digits']['destinationCurrency'],'JPY')
        self.assertIsNone(rows['all-routes-out']['quotedSavingsDestinationMinor'])
        self.assertIsNone(rows['truncated-no-survivor']['cheapestFeasibleDirect'])

    def test_replay_cli_is_append_only(self):
        with tempfile.TemporaryDirectory() as d:
            output=Path(d)/'attempt.json';cmd=[sys.executable,str(Path(study.__file__)),'--out',str(output)]
            a=subprocess.run(cmd,capture_output=True,text=True);self.assertEqual(a.returncode,0,a.stderr)
            before=output.read_bytes();b=subprocess.run(cmd,capture_output=True,text=True)
            self.assertNotEqual(b.returncode,0);self.assertEqual(output.read_bytes(),before)


if __name__=='__main__':unittest.main()
