import json
from hashlib import sha256
import unittest
from allowance_bridge_view import build,PLAN,PLATFORM
class AllowanceBridgeViewTests(unittest.TestCase):
    def setUp(self):self.report=build();self.rows={c['id']:json.loads(c['record']['json']) for c in self.report['cases']}
    def output(self,id):return self.rows[id]['readback']['output']
    def test_extraction_preserves_all_original_readback_bytes(self):
        for c in self.report['cases']:
            self.assertEqual(c['record']['json'],(PLATFORM/c['source']).read_text());self.assertEqual(c['record']['sha256'],sha256((PLATFORM/c['source']).read_bytes()).hexdigest())
        self.assertEqual(len(self.rows),8)
        for p,digest in self.report['pins'].items():self.assertEqual(digest,sha256((PLATFORM/p).read_bytes()).hexdigest())
    def test_known_new_exposure_and_transfer_are_source_membership_not_causal_claims(self):
        r=self.rows['reference-ifrs9-stages-bridge'];i=r['manifest']['body']['parameters']['input'];o=r['readback']['output']
        self.assertEqual(o['bridge'],{'openingMinor':'30000','movements':{'derecognised':'-5000','new_exposures':'440000','remeasurement':'1455','transfer_stage_1_to_2':'8388'},'closingMinor':'474843','residualMinor':'0'})
        self.assertNotIn('loan-c',{e['id'] for e in i['priorAllowances']})
        self.assertEqual(next(e for e in i['priorAllowances'] if e['id']=='loan-b'),{'id':'loan-b','allowanceMinor':'13000','stage':1})
        self.assertEqual(next(e for e in o['exposures'] if e['id']=='loan-b')['stage'],2)
    def test_empty_prior_does_not_supply_comparable_report_total_or_date(self):
        r=self.rows['ifrs9-monthly-horizons'];i=r['manifest']['body']['parameters']['input'];o=r['readback']['output']
        self.assertEqual(i['priorAllowances'],[]);self.assertEqual(o['bridge']['openingMinor'],'0');self.assertEqual(o['allowanceMinor'],'52')
        self.assertFalse(any(k in i for k in ['priorReportingDate','priorReportedAllowanceMinor','comparablePeriodTotal']))
        self.assertEqual([(e['stage'],e['horizonPeriods'],e['allowanceMinor']) for e in o['exposures']],[(1,12,'1'),(2,24,'1'),(3,0,'50')])
    def test_policy_only_comparison_and_wide_amounts_preserved(self):
        a=self.rows['cecl-straight-line-reversion']['manifest']['body']['parameters']['input'].copy();b=self.rows['cecl-immediate-reversion']['manifest']['body']['parameters']['input'].copy();a.pop('policy');b.pop('policy');self.assertEqual(a,b)
        self.assertEqual(int(self.output('cecl-immediate-reversion')['allowanceMinor'])-int(self.output('cecl-straight-line-reversion')['allowanceMinor']),-6667)
        for id in ['cecl-wide-minor','ifrs9-wide-minor']:self.assertEqual(self.output(id)['allowanceMinor'],'9007199254740993')
        self.assertIsNone(self.output('cecl-wide-minor')['exposures'][0]['stage'])
    def test_public_artifact_matches_presentation_archive(self):
        p=PLATFORM/'apps/web/src/lib/m8/allowance-bridge-observed.json';public=PLATFORM/'apps/web/public/evidence/ecl/allowance-bridge-v1.json';m=json.loads(p.with_name('allowance-bridge-manifest.json').read_text());self.assertEqual(json.loads(p.read_text()),self.report);self.assertEqual(p.read_bytes(),public.read_bytes());self.assertEqual(m['artifactSha256'],sha256(public.read_bytes()).hexdigest())
