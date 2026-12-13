"""Fixed cash, unit and horizon anchors plus meaningful bad-result controls."""
from copy import deepcopy
from decimal import Decimal as D,localcontext
import hashlib
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from irrbb_fixed_floating_replay import (apply_reset_basis,oracle,compare_result,replay_fixture,ratio_decimal,posted,TOLERANCE)
from gefi_quant.irrbb import irrbb
from gefi_quant.cash import NumericalError

ROOT=Path(__file__).resolve().parents[3]
FIXTURE=ROOT/'platform/evaluation/fixtures/irrbb-fixed-floating-replay-v1.json'
PLAN=ROOT/'platform/evaluation/protocols/gfm82-irrbb-fixed-floating-replay-v1.json'
FIXED=json.loads(FIXTURE.read_bytes())


def corruptions(observed):
    controls=[]
    def add(name,mutate):
        out=deepcopy(observed);mutate(out);controls.append((name,out))
    add('first-coupon-repriced',lambda o:o['results'][1]['instruments'][1].update(horizonInterest={'numerator':'850','denominator':'1'}))
    add('discounted-nii',lambda o:o['results'][0].update(nii={'numerator':'1900','denominator':'1'}))
    add('principal-as-income',lambda o:o['results'][0].update(nii={'numerator':'21950','denominator':'1'}))
    add('truncated-eve',lambda o:o['results'][0].update(eve={'numerator':'1950','denominator':'1'}))
    add('same-period-replacement',lambda o:o['results'][0]['instruments'][1].update(horizonInterest={'numerator':'1100','denominator':'1'}))
    add('wrong-curve-bp-unit',lambda o:o['results'][1].update(shockedCurvePpm=[30100]*4))
    add('wrong-posted-eve',lambda o:o['results'][0].update(eveMinor='0'))
    add('wrong-posted-delta',lambda o:o['results'][1].update(deltaNiiMinor='-149'))
    add('delta-from-rounded-levels',lambda o:o['results'][1].update(deltaEveMinor=str(int(o['results'][1]['eveMinor'])-int(o['results'][0]['eveMinor']))))
    add('swapped-instrument',lambda o:o['results'][0]['instruments'][0].update(id='another-asset'))
    add('wrong-configuration',lambda o:o.update(configurationSha256='0'*64))
    add('wrong-producer',lambda o:o.update(modelVersion='irrbb-gap-ledger-1.0.0'))
    add('nii-treated-as-eve',lambda o:o['balanceSheetTreatment'].update(eve='constant_balance_sheet'))
    add('missing-shock',lambda o:o['results'].pop())
    add('zero-denominator',lambda o:o['results'][0]['eve'].update(denominator='0'))
    return controls


class FixedFloatingReplayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.replay=replay_fixture(FIXED)
        cls.runs={(r['caseId'],r['configurationRole']):r for r in cls.replay['executions']}

    def test_all_eight_executions_and_32_curve_rows_match_independent_reference(self):
        self.assertEqual(len(self.replay['executions']),8)
        self.assertEqual(sum(len(r['observed']['results']) for r in self.replay['executions']),32)
        for r in self.replay['executions']:
            self.assertEqual(r['validation']['status'],'passed',(r['caseId'],r['configurationRole'],[c for c in r['validation']['checks'] if not c['matches']]))

    def test_literal_nii_anchors_and_paired_basis_relationships(self):
        for case in FIXED['cases']:
            parent=self.runs[(case['id'],'parent')]['observed'];child=self.runs[(case['id'],'reset-basis')]['observed']
            p={r['shockId']:r for r in parent['results']};b={r['shockId']:r for r in child['results']};e=case['expected']
            self.assertEqual(p['base']['niiMinor'],e['baseNiiMinor'])
            self.assertEqual(p['curve-up100']['niiMinor'],e['curveUp100NiiMinor'])
            self.assertEqual(b['base']['niiMinor'],e['basisOnlyNiiMinor'])
            self.assertEqual(b['curve-up100']['niiMinor'],e['combinedNiiMinor'])
            self.assertEqual(p['curve-up100']['deltaNiiMinor'],e['curveNiiDeltaMinor'])
            paired=next(r for r in self.replay['pairedResetBasis'] if r['caseId']==case['id'])
            self.assertEqual(paired['rows'][0]['resetBasisDeltaNiiMinor'],e['basisNiiDeltaMinor'])

    def test_hand_cash_schedule_opens_then_pays_interest_then_principal(self):
        r=self.runs[('run_off-h2','parent')]['reference'][0]
        for instrument in r['instruments']:
            hand=FIXED['handBaseCash'][instrument['id']]
            self.assertEqual([D(x['interestMinor']) for x in instrument['originalCash']],[D(x) for x in hand['interest']])
            self.assertEqual([D(x['principalMinor']) for x in instrument['originalCash']],[D(x) for x in hand['principal']])
            for row in instrument['originalCash']:
                self.assertEqual(D(row['openingPrincipalMinor'])-D(row['principalMinor']),D(row['closingPrincipalMinor']))
                self.assertEqual(row['yearsAfterValuation'],f"{row['periodEnd']}/4")

    def test_replacement_starts_next_period_and_never_enters_eve(self):
        base=self.runs[('constant_balance_sheet-h2','parent')]['reference'][0]
        by_id={r['id']:r for r in base['instruments']}
        self.assertEqual([D(r['interestMinor']) for r in by_id['floating-asset']['replacementNiiOnly']],[D(0),D(200)])
        self.assertEqual([D(r['interestMinor']) for r in by_id['fixed-liability']['replacementNiiOnly']],[D(0),D(240)])
        for tag in ('parent','reset-basis'):
            runoff=self.runs[('run_off-h2',tag)]['observed'];constant=self.runs[('constant_balance_sheet-h2',tag)]['observed']
            self.assertEqual([r['eve'] for r in runoff['results']],[r['eve'] for r in constant['results']])

    def test_nii_horizon_does_not_truncate_eve_or_discount_earnings(self):
        for tag in ('parent','reset-basis'):
            one=self.runs[('run_off-h1',tag)]['observed'];two=self.runs[('run_off-h2',tag)]['observed']
            self.assertEqual([r['eve'] for r in one['results']],[r['eve'] for r in two['results']])
            self.assertEqual({r['niiMinor'] for r in one['results']},{'1050'})
            self.assertEqual(one['measures']['nii'],'interest_over_1_periods_run_off')

    def test_reset_basis_is_not_a_discount_curve_shock_or_first_coupon_change(self):
        case=FIXED['cases'][0];c=case['input'];child=apply_reset_basis(c,case['basisStress'])
        self.assertEqual(child['baseCurvePpm'],c['baseCurvePpm']);self.assertEqual(child['shocks'],c['shocks'])
        old=c['instruments'][2];new=child['instruments'][2]
        self.assertEqual(new['spreadPpm']-old['spreadPpm'],2500)
        self.assertEqual(new['couponPpm'],old['couponPpm'])
        with localcontext() as ctx:
            ctx.prec=80
            for p,b in zip(oracle(c),oracle(child)):
                expected=-D(50)*sum(p['discountFactors'][1:])
                self.assertLessEqual(abs((b['eve']-p['eve'])-expected),TOLERANCE)
                self.assertEqual(b['nii']-p['nii'],D(-50))

    def test_bps_ppm_annual_and_quarterly_units_are_distinct(self):
        c=FIXED['cases'][0]['input'];out=self.runs[('run_off-h2','parent')]['observed']
        rows={r['shockId']:r for r in out['results']}
        self.assertEqual(rows['curve-up100']['shockedCurvePpm'],[40000]*4)
        self.assertEqual(rows['unit-up1']['shockedCurvePpm'],[30100]*4)
        self.assertEqual(rows['unit-up1']['deltaNiiMinor'],'-2') # exact -1.5 minor units, half-even
        for unit in ('percent','ppm','quarterly_basis_points'):
            s={**FIXED['cases'][0]['basisStress'],'unit':unit}
            with self.assertRaisesRegex(ValueError,'BASIS_UNIT'):apply_reset_basis(c,s)
        s={**FIXED['cases'][0]['basisStress'],'instrumentId':'fixed-asset'}
        with self.assertRaisesRegex(ValueError,'BASIS_REQUIRES'):apply_reset_basis(c,s)
        bad=deepcopy(c);bad['shocks'][0]['bps']=0.01
        with self.assertRaises(NumericalError):irrbb(bad)

    def test_curve_and_reset_basis_eve_are_repriced_not_added_after_rounding(self):
        with localcontext() as ctx:
            ctx.prec=80
            p=self.runs[('run_off-h2','parent')]['observed']['results'];b=self.runs[('run_off-h2','reset-basis')]['observed']['results']
            curve=ratio_decimal(p[1]['eve'])-ratio_decimal(p[0]['eve'])
            basis=ratio_decimal(b[0]['eve'])-ratio_decimal(p[0]['eve'])
            combined=ratio_decimal(b[1]['eve'])-ratio_decimal(p[0]['eve'])
            self.assertNotEqual(combined,curve+basis)
            rows=next(r for r in self.replay['pairedResetBasis'] if r['caseId']=='run_off-h2')['rows']
            self.assertEqual(rows[1]['combinedDeltaEveFromOriginalBaseMinor'],posted(combined))

    def test_fifteen_corruptions_fail_the_independent_comparison(self):
        run=self.runs[('run_off-h2','parent')];reference=oracle(run['input']);bad=corruptions(run['observed'])
        self.assertEqual(len(bad),15)
        for name,out in bad:
            with self.subTest(control=name):
                self.assertEqual(compare_result(run['input'],out,reference)['status'],'failed')

    def test_oracle_uses_no_accepted_pricing_rounding_or_principal_helpers(self):
        c=deepcopy(FIXED['cases'][0]['input']);before=deepcopy(c)
        with patch('gefi_quant.irrbb.irrbb',side_effect=AssertionError('no producer')),patch('gefi_quant.irrbb._principal',side_effect=AssertionError('no scheduler')),patch('gefi_quant.irrbb.posted',side_effect=AssertionError('no shared rounding')):
            self.assertEqual(len(oracle(c)),4)
        self.assertEqual(c,before)
        c['floorPpm']=0
        with self.assertRaisesRegex(ValueError,'ORACLE_PROFILE'):oracle(c)

    def test_original_primary_supplement_and_gap_owner_remain_distinct(self):
        plan=json.loads(PLAN.read_bytes())
        self.assertEqual(hashlib.sha256(FIXTURE.read_bytes()).hexdigest(),plan['population']['sha256'])
        for p,h in plan['sourcePins'].items():self.assertEqual(hashlib.sha256((ROOT/p).read_bytes()).hexdigest(),h,p)
        folder=ROOT/'platform/services/quant-engine/tests/reference_studies'
        primary=json.loads((folder/'irrbb-2026-12-04-observed.json').read_bytes());nmd=json.loads((folder/'irrbb-nmd-stress-2026-12-05-observed.json').read_bytes())
        self.assertEqual(len(primary['cases']),6);self.assertEqual(len(nmd['cases']),33)
        self.assertEqual(nmd['experimentStatus'],'not_run')
        self.assertEqual(self.replay['unmeasured']['behavioralModelError'],None)
        self.assertEqual(self.replay['unmeasured']['optionalityValue'],None)


if __name__=='__main__':unittest.main()
