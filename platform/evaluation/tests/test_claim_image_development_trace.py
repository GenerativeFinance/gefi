"""Development diagnostics preserve failed holdout; no new model acceptance claim."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import claim_image_development_trace as study


class ClaimImageDevelopmentTraceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pop=study.development.population();cls.report=study.run(cls.pop)
        cls.images,cls.hashes=study.prepared(cls.pop)

    def test_registered_population_and_separate_development_scope(self):
        self.assertEqual(self.report['population'],{'groups':6,'families':3,'images':60,'claims':54,
                         'syntheticPositiveClaims':36,'syntheticNegativeClaims':18,'hashAvailableImages':54})
        self.assertEqual(self.report['stage'],'development_diagnostic_only')
        self.assertEqual(self.report['seed'],12531)
        self.assertFalse(self.report['comparisonDecision']['newHoldoutOpened'])
        self.assertIsNone(self.report['comparisonDecision']['thresholdSelected'])

    def test_pixel_generation_is_call_order_independent_and_avoids_libc_noise(self):
        with patch.object(study.development.Image,'effect_noise',side_effect=AssertionError('no libc noise')):
            a=study.development.population(groups=list(reversed(self.pop['spec']['groups'])))
        self.assertEqual({k:sha256(v).hexdigest() for k,v in a['payloads'].items()},
                         {k:sha256(v).hexdigest() for k,v in self.pop['payloads'].items()})

    def test_payloads_reproduce_in_fresh_processes(self):
        worker=("import sys,json,hashlib;sys.path.insert(0,sys.argv[1]);import synthetic_claim_image_development as d;"
                "print(json.dumps({k:hashlib.sha256(v).hexdigest() for k,v in d.population()['payloads'].items()},sort_keys=True))")
        outputs=[subprocess.check_output([sys.executable,'-c',worker,str(study.HERE)],text=True) for _ in range(2)]
        self.assertEqual(outputs[0],outputs[1])
        self.assertEqual(json.loads(outputs[0]),{k:sha256(v).hexdigest() for k,v in self.pop['payloads'].items()})

    def test_exact_copy_is_byte_equal_and_perceptual_baseline_is_named_precisely(self):
        copies=[r for r in self.report['images'] if r['variant']=='exact_copy']
        self.assertEqual(len(copies),6)
        self.assertTrue(all(r['sourceBytesEqual'] and r['hammingDistanceToSource']==0 for r in copies))
        self.assertEqual(self.report['thresholdDiagnostics'][0]['method'],'exact_pHash_bits')
        self.assertIn('not the accepted exact_hash_baseline',self.report['byteEqualityDiagnostic']['admission'])

    def test_compression_crop_rotation_and_device_transforms_have_real_payloads(self):
        rows=[r for r in self.report['images'] if r['variant'] in ('jpeg_q70','jpeg_q40','crop_8pct','rotate_3deg','authorized_device_reencode','independent_device_recapture')]
        self.assertEqual(len(rows),36)
        self.assertTrue(all(not r['sourceBytesEqual'] for r in rows))
        self.assertTrue(all(0<=r['hammingDistanceToSource']<=64 for r in rows))
        self.assertTrue(all(r['dimensions']==[136,102] for r in rows if r['variant'] in ('crop_8pct','authorized_device_reencode')))

    def test_legitimate_same_claim_edit_is_not_a_cross_claim_referral_reason(self):
        group='DV0';ids={group+'.original',group+'.legitimate_brightness_same_claim'}
        pop=deepcopy(self.pop);images=[m for m in self.images if m['id'] in ids]
        pop['claims']=[c for c in pop['claims'] if c['id']==group+'.claim.original']
        r=study.producer.screen_claims(study.config(pop,images,16))
        self.assertEqual(r['referralQueue'],[])
        self.assertEqual(r['notReferred'][0]['status'],'no_rule_triggered_not_cleared')

    def test_device_metadata_is_not_physical_camera_validation_or_fraud_truth(self):
        self.assertTrue(self.report['deviceObservation']['metadataOnlyScreeningInvariant'])
        self.assertEqual(self.report['deviceObservation']['physicalDeviceValidation'],'not_measured')
        for r in self.report['images']:
            if r['variant']=='authorized_device_reencode':
                self.assertFalse(r['requiresReview']);self.assertTrue(r['contentReuse'])
            if r['variant']=='independent_device_recapture':self.assertFalse(r['contentReuse'])

    def test_missing_hash_and_metadata_abstain_without_creating_reasons(self):
        missing={m['id'] for m in self.images if m['perceptualHash'] is None};self.assertEqual(len(missing),6)
        self.assertTrue(all(not r['encodedExifPresent'] for r in self.report['images']))
        self.assertEqual(sum(r['suppliedExifPresent'] for r in self.report['images']),54)
        self.assertTrue(all(r['metadataOrigin']=='authored_sidecar_fixture_not_extracted' for r in self.report['images']))
        for threshold in (0,2,4,8,16):
            r=study.producer.screen_claims(study.config(self.pop,self.images,threshold))
            self.assertEqual(r['abstentionCounts']['hash_missing'],6)
            self.assertFalse(any(x.get('imageId') in missing for q in r['referralQueue'] for x in q['reasons']))
            self.assertEqual(r['automatedDenial'],'not_supported')

    def test_independent_pairs_and_workload_match_existing_producer_contract(self):
        self.assertEqual(self.report['contract']['states']['computation'],'passed')
        self.assertTrue(all(m['value']==0 for m in self.report['contract']['metrics']))
        self.assertTrue(all(x=='passed' for x in self.report['contract']['criterionOutcomes'].values()))
        self.assertEqual(self.report['contract']['states']['review'],'unreviewed')
        self.assertEqual([r['threshold'] for r in self.report['thresholdDiagnostics']],[0,2,4,8,16])

    def test_false_investigation_workload_keeps_claim_and_pair_denominators_separate(self):
        for r in self.report['thresholdDiagnostics']:
            m=r['referral'];self.assertEqual(m['falsePositive']+m['trueNegative'],18)
            self.assertEqual(m['truePositive']+m['falseNegative'],36)
            self.assertEqual(len(r['falseInvestigationClaimIds']),m['falsePositive'])
            self.assertEqual(sum(r['falseInvestigationByCategory'].values()),m['falsePositive'])
            self.assertEqual(m['falseInvestigationRate'],study.rate(m['falsePositive'],18))
            self.assertEqual(r['pairCounts']['labelledCrossClaimReusePairs'],210)
            self.assertEqual(r['pairCounts']['hashAvailableLabelledPairs'],162)

    def test_original_failed_study_readback_never_generates_or_scores_final_seed(self):
        with (patch.object(study.retained,'run',side_effect=AssertionError('no final scoring')),
              patch.object(study.retained.dgp,'population',side_effect=AssertionError('no original population'))):rows=study.retained_readback()
        self.assertTrue(all(r['unchangedFailedOutcome'] for r in rows))
        self.assertEqual(rows[1]['seed'],125);self.assertEqual(rows[1]['chosenThreshold'],0)
        self.assertEqual(rows[1]['states']['computation'],'failed')
        self.assertEqual(rows[1]['holdout']['model']['truePositives'],41)
        self.assertEqual(rows[1]['referral']['rules']['falsePositive'],41)
        self.assertEqual(rows[1]['referral']['exact_hash_baseline']['falsePositive'],27)

    def test_archive_tamper_cannot_turn_failed_original_into_pass(self):
        with tempfile.TemporaryDirectory() as d:
            for name in study.RETAINED_HASHES:(Path(d)/name).write_bytes((study.retained.RESULTS/name).read_bytes())
            path=Path(d)/'final-attempt-1.json';r=json.loads(path.read_text());r['contract']['states']['computation']='passed';path.write_text(json.dumps(r))
            with patch.object(study.retained,'RESULTS',Path(d)):rows=study.retained_readback()
            self.assertFalse(rows[1]['unchangedFailedOutcome'])
        self.assertTrue(all(r['unchangedFailedOutcome'] for r in study.retained_readback()))

    def test_archived_payload_replay_and_result_substitution_detection(self):
        with tempfile.TemporaryDirectory() as d:
            for iid,data in self.pop['payloads'].items():(Path(d)/(iid+'.jpg')).write_bytes(data)
            study.verify_result(self.report,Path(d))
            changed=deepcopy(self.report);changed['thresholdDiagnostics'][0]['referral']['falsePositive']=0
            with self.assertRaises(ValueError):study.verify_result(changed,Path(d))
            # Replace one source with an unrelated valid JPEG: identity/readback must reject.
            (Path(d)/'DV0.original.jpg').write_bytes(self.pop['payloads']['DV5.original'])
            with self.assertRaises(ValueError):study.verify_result(self.report,Path(d))

    def test_cli_preserves_prior_attempt(self):
        with tempfile.TemporaryDirectory() as d:
            out=Path(d)/'result.json';command=[sys.executable,str(Path(study.__file__)),'--out',str(out)]
            first=subprocess.run(command,capture_output=True,text=True);self.assertEqual(first.returncode,0,first.stderr)
            before=out.read_bytes();second=subprocess.run(command,capture_output=True,text=True)
            self.assertNotEqual(second.returncode,0);self.assertEqual(out.read_bytes(),before)


if __name__=='__main__':unittest.main()
