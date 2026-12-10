from fractions import Fraction
from hashlib import sha256
import json
import sys
import unittest
from debt_maturity_view import build,PLAN,PLATFORM
sys.path.insert(0,str(PLATFORM/'services/quant-engine'))
from gefi_quant.debt import debt_schedule

class DebtMaturityViewTests(unittest.TestCase):
    def setUp(self):
        self.report=build();self.plan=json.loads(PLAN.read_text())
    def test_known_output_replay_and_independent_bucket_totals(self):
        for c,spec in zip(self.report['cases'],self.plan['cases']):
            i,o=json.loads(c['input']['json']),json.loads(c['output']['json'])
            self.assertEqual(o,debt_schedule(i))
            self.assertEqual(str(sum(int(f['openingPrincipalMinor']) for f in i['facilities'])),spec['expectedOpeningTotalMinor'])
            p=o['periods'][-1];buckets={}
            for f in p['facilities']:
                buckets[f['maturityDate']]=str(int(buckets.get(f['maturityDate'],'0'))+int(f['closingPrincipalMinor']))
            self.assertEqual(buckets,p['remainingMaturityConcentrationMinor']);self.assertEqual(buckets,spec['expectedBuckets'])
            self.assertEqual(str(sum(map(int,buckets.values()))),spec['expectedClosingTotalMinor'])
            for name in ('input','output'):
                self.assertEqual(c[name]['sha256'],sha256(c[name]['json'].encode()).hexdigest())
    def test_balloon_paid_at_boundary_not_outside_or_still_outstanding(self):
        c=self.report['cases'][1];i,o=[json.loads(c[k]['json']) for k in ('input','output')];p=o['periods'][0];f=p['facilities'][0]
        self.assertEqual(f['maturityDate'],p['endExclusive']);self.assertEqual(f['mandatoryPrincipalDueMinor'],'1000');self.assertEqual(f['mandatoryPrincipalPaidMinor'],'1000');self.assertEqual(f['closingPrincipalMinor'],'0');self.assertEqual(i['facilities'][0]['openingPrincipalMinor'],'1000')
    def test_window_filter_cannot_erase_exposure_or_change_denominator(self):
        p=json.loads(self.report['cases'][0]['output']['json'])['periods'][0];rows=p['facilities'];total=sum(int(f['closingPrincipalMinor']) for f in rows)
        self.assertEqual(total,393993)
        for end,inside,outside in [('2028-01-01',50000,343993),('2026-12-31',0,393993)]:
            self.assertEqual(sum(int(f['closingPrincipalMinor']) for f in rows if p['endExclusive']<f['maturityDate']<=end),inside)
            self.assertEqual(sum(int(f['closingPrincipalMinor']) for f in rows if f['maturityDate']>end),outside)
            self.assertEqual(inside+outside,total)
        self.assertEqual(max(Fraction(int(f['closingPrincipalMinor']),total) for f in rows),Fraction(343993,393993))
    def test_zero_principal_is_not_undrawn_commitment_and_shortfall_is_retained(self):
        zero=json.loads(self.report['cases'][2]['output']['json'])['periods'][0];self.assertEqual(zero['facilities'][0]['closingPrincipalMinor'],'0');self.assertEqual(zero['facilities'][0]['undrawnCapacityMinor'],'1000');self.assertEqual(zero['facilities'][0]['feesPaidMinor'],'110')
        short=json.loads(self.report['cases'][3]['output']['json'])['periods'][0];self.assertEqual(short['unpaidMandatoryMinor'],'300');self.assertEqual(short['fundingShortfallMinor'],'300')
    def test_public_artifact_and_original_admission_identity(self):
        stored=PLATFORM/'apps/web/src/lib/m8/debt-maturity-observed.json';public=PLATFORM/'apps/web/public/evidence/debt/maturity-view-v1.json';manifest=json.loads(stored.with_name('debt-maturity-manifest.json').read_text())
        self.assertEqual(json.loads(stored.read_text()),self.report);self.assertEqual(stored.read_bytes(),public.read_bytes());self.assertEqual(manifest['artifactSha256'],sha256(public.read_bytes()).hexdigest())
        self.assertEqual(self.report['admittedExperiment']['sha256'],'68b4c2ff8b33667ba4e14570bdb3133ec03c709d9dde752dbefdc4a23fa1be33')
        self.assertEqual(self.report['admittedExperiment']['modelVersionId'],'debt-1_0_0')
        self.assertEqual(self.report['debtProducerSha256'],'18276846e0c79251db3592852e7f48a186d57b2ea0c1b8979fa636510a4d353e')
