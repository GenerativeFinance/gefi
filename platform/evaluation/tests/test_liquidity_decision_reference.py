import copy
import json
from pathlib import Path
import unittest
from gefi_quant.funding_runoff import funding_runoff_sensitivity
from gefi_quant.reference_common import NumericalError
from liquidity_decision_reference import build_reference, INPUT, PLATFORM

class LiquidityDecisionReference(unittest.TestCase):
    def test_exact_archive_replays_without_any_forecast_scoring(self):
        expected=json.loads((PLATFORM/'apps/web/public/evidence/liquidity/decision-v1.json').read_text())
        self.assertEqual(build_reference(),expected)
        self.assertEqual(len(expected['records']),7)

    def test_independent_first_obligation_and_separate_pool_cash(self):
        r={r['id']:r for r in build_reference()['records']}
        # 100 - 40*1.5 =40 before withdrawals. 50/100 require gaps10/60.
        for name,required,gap in [('adverse','50','10'),('severe','100','60')]:
            ladder=r['runoff-'+name]['output']; first=ladder['firstUnmetObligation']
            self.assertEqual(first,{'id':'nmd','date':'2024-02-29','account':'free','requiredMinor':required,'availableMinor':'40','gapMinor':gap,'sourceId':'nmd-snapshot'})
            self.assertEqual((ladder['daysCovered'],ladder['closingFreeMinor'],ladder['closingRestrictedMinor']),(1,'40','40'))
            self.assertGreater(len(ladder['unprocessedEvents']),0)
        # 100-60-10+25+16-30=41; all4supplied calendar days covered.
        baseline=r['runoff-baseline']['output'];self.assertIsNone(baseline['firstUnmetObligation'])
        self.assertEqual((baseline['daysCovered'],baseline['closingFreeMinor']),(4,'41'))
        self.assertEqual(r['clustered']['output']['firstUnmetObligation']['gapMinor'],'20')

    def test_incomplete_annotations_do_not_mutate_accepted_observations(self):
        r={r['id']:r for r in build_reference()['records']}
        for id in ['clustered','no-breach']:
            self.assertEqual(r[id]['output'],r['incomplete-'+id]['output'])
            self.assertEqual(r['incomplete-'+id]['sourceCoverage']['status'],'incomplete')
            self.assertTrue(r['incomplete-'+id]['sourceCoverage']['missingSources'])

    def test_missing_cohort_rate_is_refused_not_defaulted_to_zero(self):
        c=json.loads(INPUT.read_text())['fundingInput'];c['profiles'][0]['rates']={}
        with self.assertRaisesRegex(NumericalError,'RUNOFF_COHORT_COVERAGE'):funding_runoff_sensitivity(c)

    def test_source_input_immutable_and_regulatory_ratios_unavailable(self):
        c=json.loads(INPUT.read_text())['fundingInput'];before=copy.deepcopy(c);out=funding_runoff_sensitivity(c)
        self.assertEqual(c,before)
        for p in out['profiles']:
            self.assertEqual(p['ladder']['regulatory'],{'LCR':None,'NSFR':None,'reason':'approved_jurisdiction_rule_pack_required'})

if __name__=='__main__':unittest.main()
