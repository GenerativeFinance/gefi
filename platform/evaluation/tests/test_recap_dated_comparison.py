import json
from fractions import Fraction
from hashlib import sha256
from pathlib import Path
import unittest
from recap_dated_comparison import build, SPEC, OWNER, PLATFORM

class RecapDatedComparisonTests(unittest.TestCase):
    def setUp(self):
        self.report=build(); self.plan=json.loads(SPEC.read_bytes())
    def test_replay_and_public_bytes(self):
        stored=PLATFORM/'apps/web/src/lib/m8/recap-dated-observed.json'
        public=PLATFORM/'apps/web/public/evidence/recapitalization/dated-comparison-v1.json'
        manifest=json.loads(stored.with_name('recap-dated-manifest.json').read_bytes())
        self.assertEqual(json.loads(stored.read_bytes()),self.report)
        self.assertEqual(stored.read_bytes(),public.read_bytes())
        self.assertEqual(manifest['artifactSha256'],sha256(public.read_bytes()).hexdigest())
        self.assertEqual(manifest['reportJsonSha256'],sha256(json.dumps(self.report,ensure_ascii=False,separators=(',',':')).encode()).hexdigest())
        for c in self.report['cases']:
            for field in ('input','output'):
                self.assertEqual(c[field]['sha256'],sha256(c[field]['json'].encode()).hexdigest())
    def test_independent_money_ratio_and_headroom(self):
        for spec,c in zip(self.plan['cases'],self.report['cases']):
            i,o=json.loads(c['input']['json']),json.loads(c['output']['json'])
            p=o['debtSchedule']['periods'][0];f=p['facilities'][0]
            self.assertEqual(o['closingResidualMinor'],'0')
            self.assertEqual(int(o['sourcesMinor']),110+5+100+5)
            self.assertEqual(p['cashResidualMinor'],'0')
            self.assertEqual(f['principalResidualMinor'],'0')
            self.assertEqual(p['closingCashMinor'],spec['expected']['endCashMinor'])
            self.assertEqual(f['closingPrincipalMinor'],spec['expected']['remainingPrincipalMinor'])
            self.assertEqual(f['mandatoryPrincipalPaidMinor'],spec['expected']['mandatoryPrincipalMinor'])
            self.assertEqual(o['suppliedCovenantHeadroom'],spec['expected']['afterHeadroom'])
            if int(i['covenantEbitdaMinor'])>0:
                self.assertEqual(o['netLeverage'],{'numerator':'39','denominator':'10'})
                self.assertEqual(Fraction(4)-Fraction(200-5,50),Fraction(1,10))
                self.assertEqual(Fraction(4)-Fraction(100-20,50),Fraction(12,5))
            else:
                self.assertIsNone(o['netLeverage']);self.assertIsNone(o['suppliedCovenantHeadroom'])
                self.assertEqual(o['netLeverageStatus'],'undefined_nonpositive_ebitda')
    def test_maturity_shift_does_not_pay_debt(self):
        a,b=self.report['cases'][1:3]
        ai,bi=[json.loads(x['input']['json']) for x in (a,b)]
        ai['proposedDebt']['facilities'][0]['maturityDate']='2030-01-01'
        self.assertEqual(ai,bi)
        ends=[json.loads(c['output']['json'])['debtSchedule']['periods'][-1] for c in (a,b)]
        self.assertEqual([int(p['closingCashMinor'])-int(p['facilities'][0]['closingPrincipalMinor']) for p in ends],[35,35])
        self.assertEqual(ends[1]['remainingMaturityConcentrationMinor'],{'2030-01-01':'200'})
    def test_original_owner_output_and_sources_preserved(self):
        owner=json.loads(OWNER.read_bytes())
        self.assertEqual(json.loads(self.report['cases'][0]['output']['json']),owner['observed']['baseline'])
        self.assertEqual(self.report['ownerReceiptSha256'],sha256(OWNER.read_bytes()).hexdigest())
        self.assertEqual(self.plan['beforeTerms'][0]['maturityDate'],'2027-01-01')
        self.assertGreaterEqual(len(self.plan['unresolvedTerms']),4)
