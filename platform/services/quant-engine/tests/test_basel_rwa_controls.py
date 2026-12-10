"""Input controls and independent exact supplied-pack arithmetic, no certification."""
from copy import deepcopy
from fractions import Fraction as F
import unittest
from unittest.mock import patch

from gefi_quant.basel_rwa import basel_rwa
from gefi_quant.basel_rwa_controls import basel_rwa_controls,VERSION
from gefi_quant.cash import NumericalError
from test_basel_rwa import BOOK


def config():
    return {'requestedAssurance':'none','currency':'EUR','minorDigits':2,'reportingDate':'2026-12-07',
        'rulePack':{'id':'synthetic-controls-pack','version':'research-1','jurisdiction':'research-only',
            'effectiveFrom':'2026-01-01','effectiveUntil':None,'references':{},
            'saRiskWeights':{'corporate':{'obligor':'1'},'sovereign':{'guarantor':'0.2'}},
            'ltvBands':[{'maxLtv':None,'riskWeight':'1'}],'defaultedRiskWeight':'1',
            'ccf':{'commitment':'0.5'},'collateralHaircuts':{'eligible':'0.1'},'fxHaircut':'0.05',
            'irbFoundationCorporate':{'lgdSeniorUnsecured':'0.45','maturityYears':'2.5','pdFloor':'0.0003','scalingFactor':'1'},
            'capitalMinimums':{'cet1':'0.045','tier1':'0.06','total':'0.08'}},
        'approvals':[], 'exposures':[{'id':'exposure','exposureClass':'corporate','approach':'sa','grade':'obligor',
            'ltv':None,'defaulted':False,'onBalanceMinor':'100','offBalance':[{'type':'commitment','amountMinor':'40'}],
            'collateral':[{'type':'eligible','valueMinor':'20','currencyMismatch':False}],
            'guarantee':{'guarantorClass':'sovereign','guarantorGrade':'guarantor','coveredMinor':'30'},'pd':None}],
        'capital':{'cet1GrossMinor':'20','at1Minor':'3','tier2Minor':'2','deductions':[{'id':'deduction','amountMinor':'1'}]}}


def fraction(q):return F(int(q['numerator']),int(q['denominator']))


class BaselInputControlTests(unittest.TestCase):
    def test_independent_exact_ead_collateral_guarantee_and_capital(self):
        c=config();r=basel_rwa_controls(c);e=r['exposures'][0]
        # EAD100+.5*40=120; collateral20*.9=18; E*=102.
        # Protected30*.2+unprotected72*1=78. CET1=20-1=19, T1=22,total24.
        self.assertEqual(e['eadMinor'],'120');self.assertEqual(fraction(e['exposureAfterCollateral']),102)
        self.assertEqual(fraction(e['coveredByGuarantee']),30);self.assertEqual(fraction(e['rwaExact']),78)
        self.assertEqual(r['totalRwaMinor'],'78');self.assertEqual(r['capitalBridgeMinor']['cet1'],'19')
        self.assertEqual(fraction(r['capitalRatios']['cet1']['ratio']),F(19,78))
        self.assertEqual(fraction(r['capitalRatios']['tier1']['ratio']),F(11,39))
        self.assertEqual(fraction(r['capitalRatios']['total']['ratio']),F(4,13))
        self.assertEqual(r['regulatoryStatus'],'rule_pack_supplied_not_reviewed');self.assertEqual(r['eligibilityStatus'],'not_assessed')

    def test_valid_original_fixture_arithmetic_is_identical_and_immutable(self):
        c=deepcopy(BOOK);before=deepcopy(c);legacy=basel_rwa(c);out=basel_rwa_controls(c)
        self.assertEqual(c,before);self.assertEqual(out['modelVersion'],VERSION)
        for key,value in legacy.items():
            if key!='modelVersion':self.assertEqual(out[key],value,key)
        self.assertEqual(out,basel_rwa_controls(c));self.assertEqual(out['experimentScope'],'unregistered_input_controls_supplement')

    def test_negative_guarantee_is_refused_before_legacy_arithmetic(self):
        c=config();c['exposures'][0]['guarantee']['coveredMinor']='-1'
        old=basel_rwa(c);self.assertEqual(fraction(old['exposures'][0]['coveredByGuarantee']),-1)
        self.assertEqual(fraction(old['exposures'][0]['rwaExact']),F(514,5)) # -.2+103=102.8
        with patch('gefi_quant.basel_rwa_controls.basel_rwa',side_effect=AssertionError('legacy called')):
            with self.assertRaises(NumericalError) as error:basel_rwa_controls(c)
        self.assertEqual(error.exception.code,'NEGATIVE_GUARANTEE_COVER')

    def test_nonbeneficial_or_unresolved_guarantee_still_validates_coverage(self):
        for mutate in (lambda c:c['rulePack']['saRiskWeights']['sovereign'].update(guarantor='2'),
            lambda c:c['exposures'][0].update(grade=None)):
            c=config();mutate(c);c['exposures'][0]['guarantee']['coveredMinor']='-1'
            # The legacy nonbeneficial/unresolved branches ignore the invalid amount.
            basel_rwa(c)
            with self.assertRaises(NumericalError) as error:basel_rwa_controls(c)
            self.assertEqual(error.exception.code,'NEGATIVE_GUARANTEE_COVER')
        c=config();c['rulePack']['saRiskWeights']['sovereign']['guarantor']='2'
        c['exposures'][0]['guarantee']['coveredMinor']=False
        with self.assertRaises(NumericalError):basel_rwa_controls(c)

    def test_guarantee_zero_overcoverage_and_nonbeneficial_boundaries(self):
        for coverage,expected in [('0',F(102)),('102',F(102,5)),('999',F(102,5))]:
            c=config();c['exposures'][0]['guarantee']['coveredMinor']=coverage
            self.assertEqual(fraction(basel_rwa_controls(c)['exposures'][0]['rwaExact']),expected)
        c['rulePack']['saRiskWeights']['sovereign']['guarantor']='2'
        self.assertEqual(fraction(basel_rwa_controls(c)['exposures'][0]['rwaExact']),102)

    def test_negative_and_duplicate_deductions_cannot_create_or_double_charge_capital(self):
        c=config();c['capital']['deductions'][0]['amountMinor']='-1'
        self.assertEqual(basel_rwa(c)['capitalBridgeMinor']['cet1'],'21')
        with self.assertRaises(NumericalError) as error:basel_rwa_controls(c)
        self.assertEqual(error.exception.code,'NEGATIVE_DEDUCTION')
        c=config();c['capital']['deductions']*=2
        with self.assertRaises(NumericalError) as error:basel_rwa_controls(c)
        self.assertEqual(error.exception.code,'DUPLICATE_DEDUCTION')

    def test_negative_net_and_gross_cet1_remain_visible_without_clamping(self):
        c=config();c['capital']['deductions'][0]['amountMinor']='30';r=basel_rwa_controls(c)
        self.assertEqual(r['capitalBridgeMinor']['cet1'],'-10');self.assertEqual(r['capitalArithmeticStatus'],'negative_cet1_visible')
        self.assertEqual(fraction(r['capitalRatios']['cet1']['ratio']),F(-5,39));self.assertFalse(r['capitalRatios']['cet1']['meetsMinimum'])
        c['capital']['cet1GrossMinor']='-20';r=basel_rwa_controls(c);self.assertEqual(r['capitalBridgeMinor']['cet1'],'-50')
        for key in ('at1Minor','tier2Minor'):
            c=config();c['capital'][key]='-1'
            with self.assertRaises(NumericalError) as error:basel_rwa_controls(c)
            self.assertEqual(error.exception.code,'NEGATIVE_CAPITAL_COMPONENT')

    def test_missing_classifications_and_zero_denominator_stay_unavailable(self):
        c=config();c['exposures'][0]['grade']=None;r=basel_rwa_controls(c)
        self.assertEqual(r['computationStatus'],'incomplete_unresolved_classifications')
        self.assertEqual(r['capitalRatios']['cet1'],{'status':'unavailable','reason':'unresolved_classifications'})
        c=config();c['exposures'][0].update(onBalanceMinor='0',offBalance=[],collateral=[],guarantee=None)
        r=basel_rwa_controls(c);self.assertEqual(r['totalRwaMinor'],'0')
        self.assertEqual(r['capitalRatios']['cet1'],{'status':'unavailable','reason':'zero_rwa'})

    def test_irb_probability_and_maturity_arithmetic_domains(self):
        for change in ({'pdFloor':'1'},{'pdFloor':'-0.01'},{'lgdSeniorUnsecured':'1.01'},{'maturityYears':'0'}):
            c=deepcopy(BOOK);c['rulePack']['irbFoundationCorporate'].update(change)
            with self.assertRaises(NumericalError):basel_rwa_controls(c)
        for pd,maturity in [('0.000000000001','2.5'),('0.00001','0.01')]:
            c=deepcopy(BOOK);c['rulePack']['irbFoundationCorporate'].update(pdFloor='0',maturityYears=maturity)
            c['exposures'][-1]['pd']=pd
            with self.assertRaises(NumericalError) as error:basel_rwa_controls(c)
            self.assertEqual(error.exception.code,'IRB_MATURITY_DOMAIN')

    def test_ltv_and_band_domain_refusals_are_controlled(self):
        for bands in ([{'maxLtv':None,'riskWeight':'1'},{'maxLtv':None,'riskWeight':'1'}],
            [{'maxLtv':'0.5','riskWeight':'1'},{'maxLtv':'0.5','riskWeight':'1'},{'maxLtv':None,'riskWeight':'1'}]):
            c=config();c['rulePack']['ltvBands']=bands
            with self.assertRaises(NumericalError) as error:basel_rwa_controls(c)
            self.assertEqual(error.exception.code,'LTV_BANDS')
        c=config();c['exposures'][0]['ltv']='-0.1'
        with self.assertRaises(NumericalError) as error:basel_rwa_controls(c)
        self.assertEqual(error.exception.code,'NEGATIVE_LTV')

    def test_nested_resource_guard_precedes_legacy_and_invalid_collection_types(self):
        c=config();prototype=c['exposures'][0]
        c['exposures']=[{**deepcopy(prototype),'id':f'e{i}','offBalance':[{'type':'commitment','amountMinor':'1'}]*64,'collateral':[]} for i in range(320)]
        with patch('gefi_quant.basel_rwa_controls.basel_rwa',side_effect=AssertionError('legacy called')):
            with self.assertRaises(NumericalError) as error:basel_rwa_controls(c)
        self.assertEqual(error.exception.code,'NESTED_ROW_LIMIT')
        for mutate in (lambda c:c.update(approvals=None),lambda c:c['rulePack'].update(ltvBands=None),
            lambda c:c['exposures'][0].update(offBalance=None),lambda c:c['capital'].update(deductions=None),
            lambda c:c['rulePack'].update(ccf=[])):
            c=config();mutate(c)
            with self.assertRaises(NumericalError):basel_rwa_controls(c)

    def test_negative_nonfinite_or_overflow_rwa_output_is_not_returned(self):
        c=config();r=basel_rwa(c);r['exposures'][0]['rwaMinor']='-1'
        with patch('gefi_quant.basel_rwa_controls.basel_rwa',return_value=r):
            with self.assertRaises(NumericalError) as error:basel_rwa_controls(c)
        self.assertEqual(error.exception.code,'RWA_ARITHMETIC_DOMAIN')
        for value in (float('nan'),float('inf'),-0.1):
            r=basel_rwa(c);r['exposures'][0]['riskWeightFloat']=value
            with patch('gefi_quant.basel_rwa_controls.basel_rwa',return_value=r):
                with self.assertRaises(NumericalError):basel_rwa_controls(c)
        r=basel_rwa(c);r['exposures'][0]['rwaMinor']=str(2**63)
        with patch('gefi_quant.basel_rwa_controls.basel_rwa',return_value=r):
            with self.assertRaises(NumericalError):basel_rwa_controls(c)

    def test_maximum_exposure_and_nested_row_boundary_without_truncation(self):
        c=config();base=c['exposures'][0]
        c['exposures']=[{**deepcopy(base),'id':f'e{i}'} for i in range(5000)]
        for e in c['exposures'][:4998]:e['offBalance'].append(deepcopy(e['offBalance'][0]))
        out=basel_rwa_controls(c)
        self.assertEqual(out['controlCounts'],{'exposures':5000,'nestedRows':20000,'maximumNestedRows':20000})
        self.assertEqual(len(out['exposures']),5000)
        self.assertEqual(out['totalRwaMinor'],str(4998*98+2*78))
        c['exposures'][-1]['offBalance'].append(deepcopy(base['offBalance'][0]))
        with self.assertRaises(NumericalError) as error:basel_rwa_controls(c)
        self.assertEqual(error.exception.code,'NESTED_ROW_LIMIT')
        c=config();c['rulePack'].update(effectiveFrom='2026-12-07',effectiveUntil='2026-12-08')
        basel_rwa_controls(c)
        c['reportingDate']='2026-12-08'
        with self.assertRaises(NumericalError) as error:basel_rwa_controls(c)
        self.assertEqual(error.exception.code,'RULE_PACK_NOT_EFFECTIVE')

    def test_malformed_lookup_keys_and_missing_fields_are_controlled(self):
        changes=[lambda c:c['exposures'][0]['guarantee'].update(guarantorGrade=[]),
            lambda c:c['exposures'][0]['offBalance'][0].update(type=[]),
            lambda c:c['exposures'][0]['collateral'][0].update(type={}),
            lambda c:c['exposures'][0].update(grade=[]),lambda c:c.pop('reportingDate'),
            lambda c:c.update(exposures=[]),lambda c:c['capital'].update(at1Minor=None)]
        for change in changes:
            c=config();change(c)
            with self.assertRaises(NumericalError):basel_rwa_controls(c)

    def test_wide_aggregate_money_and_capital_ratios_remain_exact_strings(self):
        c=config();n=2**63-1;e=c['exposures'][0]
        e.update(onBalanceMinor=str(n),offBalance=[],collateral=[],guarantee=None)
        c['exposures']=[e,{**deepcopy(e),'id':'second'}]
        c['capital'].update(cet1GrossMinor=str(n),at1Minor=str(n),tier2Minor=str(n),deductions=[])
        r=basel_rwa_controls(c)
        self.assertEqual(r['totalRwaMinor'],str(2*n));self.assertEqual(r['capitalBridgeMinor']['total'],str(3*n))
        self.assertEqual(fraction(r['capitalRatios']['cet1']['ratio']),F(1,2))
        self.assertEqual(fraction(r['capitalRatios']['total']['ratio']),F(3,2))

    def test_existing_per_exposure_half_even_posting_is_preserved(self):
        c=config();e=c['exposures'][0]
        e.update(onBalanceMinor='0',offBalance=[{'type':'commitment','amountMinor':'1'}],collateral=[],guarantee=None)
        c['exposures']=[e,{**deepcopy(e),'id':'second','offBalance':[{'type':'commitment','amountMinor':'3'}]}]
        r=basel_rwa_controls(c)
        self.assertEqual([fraction(e['rwaExact']) for e in r['exposures']],[F(1,2),F(3,2)])
        self.assertEqual([e['rwaMinor'] for e in r['exposures']],['0','2']);self.assertEqual(r['totalRwaMinor'],'2')

if __name__=='__main__':unittest.main()
