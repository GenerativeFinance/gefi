"""Existing #73 contract and independent synthetic trace checks, no final rescore."""
from copy import deepcopy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import kyb_review_trace_study as study


class KybReviewStudyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report=study.run()

    def test_all_frozen_expectations_and_exact_population_match(self):
        self.assertEqual(self.report['counts'], {'cases':13,'computed':11,'expectedRefusals':2,'exactReadbacks':13,
                         'mutationControls':15,'baselineNumericFalseComplete':2,'reviewerFalseComplete':0})
        self.assertTrue(all(not r['issues'] for r in self.report['rows']))
        self.assertEqual(len({r['caseId'] for r in self.report['rows']}),13)

    def test_uses_existing_criterion_metric_state_contract(self):
        c=self.report['contract']; plan=json.loads(study.PLAN.read_text())
        self.assertEqual(c['criteria'],plan['criteria'])
        self.assertEqual(c['states']['computation'],study.retained.contract_status(c['criteria'],c['metrics']))
        self.assertEqual(c['states']['review'],'unreviewed')
        self.assertEqual(c['states']['privacy'],'not_run')
        self.assertTrue(all(m['unit']=='count' and m['value']==0 for m in c['metrics']))
        for criterion in c['criteria']:
            m=next(m for m in c['metrics'] if m['id']==criterion['metricId'])
            self.assertEqual(study.retained.criterion_outcome(criterion,m),'passed')

    def test_retained_readback_never_generates_fits_or_scores_the_final_population(self):
        with (patch.object(study.retained,'run',side_effect=AssertionError('no rescore')),
              patch.object(study.retained.dgp,'population',side_effect=AssertionError('no final access'))):
            records=study.retained_readback()
        self.assertEqual(len(records),2)
        self.assertTrue(all(r['unchangedAndContractConsistent'] for r in records))
        self.assertEqual(records[1]['model']['truePositives'],870)
        self.assertEqual(records[1]['model']['falsePositives'],442)
        self.assertTrue(all(r['states']['computation']=='passed' for r in records))

    def test_retained_tamper_is_detected_without_changing_original(self):
        with tempfile.TemporaryDirectory() as d:
            for name in study.RETAINED_HASHES:
                (Path(d)/name).write_bytes((study.retained.RESULTS/name).read_bytes())
            path=Path(d)/'final-attempt-1.json'; changed=json.loads(path.read_text())
            changed['holdout']['model']['truePositives']+=1;path.write_text(json.dumps(changed))
            with patch.object(study.retained,'RESULTS',Path(d)):
                records=study.retained_readback()
            self.assertFalse(records[1]['unchangedAndContractConsistent'])
        self.assertTrue(all(r['unchangedAndContractConsistent'] for r in study.retained_readback()))

    def test_all_source_identity_coverage_and_approval_mutations_rejected(self):
        controls=self.report['negativeControls']
        self.assertEqual(len(controls),15)
        self.assertTrue(all(c['rejected'] for c in controls))

    def test_independent_citation_audit_finds_changed_source_without_trusting_digest(self):
        row=next(c for c in study.fixture()['cases'] if c['id']=='nested-complete')
        out=deepcopy(next(r['observed'] for r in self.report['rows'] if r['caseId']==row['id']))
        owner=next(o for o in out['owners'] if o['entityId']=='P')
        owner['paths'][0]['hops'][0]['evidence'][0]['sourceId']='forged-source'
        issues=study.audit(row,out)
        self.assertIn('path.exactSource',[i['field'] for i in issues])

    def test_ambiguity_baseline_diagnostic_is_not_a_new_matching_quality_claim(self):
        self.assertEqual(self.report['dataKind'],'synthetic')
        self.assertEqual(self.report['counts']['baselineNumericFalseComplete'],2)
        self.assertEqual(self.report['counts']['reviewerFalseComplete'],0)
        self.assertTrue(all('no fresh holdout execution' in r['scope'] for r in self.report['originalStudyReadback']))

    def test_cli_cannot_overwrite_an_attempt(self):
        with tempfile.TemporaryDirectory() as d:
            output=Path(d)/'attempt.json';cmd=[sys.executable,str(Path(study.__file__)),'--out',str(output)]
            first=subprocess.run(cmd,capture_output=True,text=True)
            self.assertEqual(first.returncode,0,first.stderr)
            before=output.read_bytes();again=subprocess.run(cmd,capture_output=True,text=True)
            self.assertNotEqual(again.returncode,0);self.assertEqual(output.read_bytes(),before)


if __name__=='__main__':unittest.main()
