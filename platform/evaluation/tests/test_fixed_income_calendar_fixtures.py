from copy import deepcopy
from datetime import date
from fractions import Fraction as F
import json
import unittest
from jsonschema import ValidationError
from fixed_income_calendar_fixtures import (FIXTURE, canonical, configuration, compare, calendar_identity, control_input, fraction, run, validators)
from gefi_quant.fixed_income_arb import fixed_income_arb

class FixedIncomeCalendarFixturesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixture=json.loads(FIXTURE.read_bytes()); cls.report=run()
        cls.rows={r['id']:r for r in cls.report['cases']}; cls.controls={r['id']:r for r in cls.report['controls']}
    def row(self,id): return self.rows[id]

    def test_frozen_population_and_every_expected_observed_contract_check(self):
        self.assertEqual(self.report['status'],'passed',self.report['mismatches'])
        self.assertEqual((self.report['summary']['cases'],self.report['summary']['controls']),(20,16))
        self.assertEqual(self.report['summary']['mismatches'],0)
        self.assertTrue(all(r['matches'] for c in self.rows.values() for r in c['checks']))
        self.assertTrue(all(r['matches'] for r in self.controls.values()))

    def test_leap_day_uses_each_declared_period_basis(self):
        a=self.row('leap-semiannual-30-360')['observed']['legs']['long'];b=self.row('leap-semiannual-actual-icma')['observed']['legs']['long']
        self.assertEqual(fraction(a['accruedFraction']),F(26,45));self.assertEqual(fraction(a['accruedPer100']),F(26,15))
        self.assertEqual(fraction(b['accruedFraction']),F(53,91));self.assertEqual(fraction(b['accruedPer100']),F(159,91))

    def test_end_february_handling_is_version_pinned_not_silently_replaced(self):
        a=self.row('february-eom-pinned-30-360')['observed']['legs']['long'];b=self.row('february-eom-pinned-actual-icma')['observed']['legs']['long']
        self.assertEqual(fraction(a['accruedPer100']),F(48,91));self.assertEqual(fraction(b['accruedPer100']),F(93,184))
        self.assertEqual(a['nextCoupon'],'2028-08-31');self.assertEqual(b['nextCoupon'],'2028-08-31')

    def test_before_on_after_coupon_boundary_resets_without_double_counting(self):
        for suffix,before,after in [('30-360',F(179,60),F(1,60)),('actual-icma',F(543,182),F(3,184))]:
            a=self.row('before-coupon-'+suffix);b=self.row('on-coupon-'+suffix);c=self.row('after-coupon-'+suffix)
            self.assertEqual(fraction(a['observed']['legs']['long']['accruedPer100']),before)
            self.assertEqual(fraction(b['observed']['legs']['long']['accruedPer100']),0)
            self.assertEqual(fraction(c['observed']['legs']['long']['accruedPer100']),after)
            self.assertEqual(a['observed']['paths'][0]['cashFlows'],[{'date':'2028-05-15','leg':'long','amount':3000.0},{'date':'2028-05-15','leg':'short','amount':-3000.0}])
            self.assertEqual(b['observed']['paths'][0]['cashFlows'],[]);self.assertEqual(c['observed']['paths'][0]['cashFlows'],[])

    def test_coupon_cash_signs_and_split_windows_reconcile(self):
        for suffix in ('30-360','actual-icma'):
            p=self.row('before-coupon-'+suffix)['observed']['paths'][0]
            self.assertEqual([m['couponCashToDate'] for m in p['marks']],[0.0,0.0])
            self.assertEqual(sum(f['amount'] for f in p['cashFlows']),0)
            self.assertEqual([(f['leg'],f['amount']>0) for f in p['cashFlows']],[('long',True),('short',False)])

    def test_weekend_coupon_is_literal_not_an_invented_following_adjustment(self):
        self.assertEqual(date(2028,9,30).weekday(),5)
        for suffix in ('30-360','actual-icma'):
            r=self.row('weekend-coupon-unadjusted-'+suffix)
            self.assertEqual([f['date'] for f in r['observed']['paths'][0]['cashFlows']],['2028-09-30']*2)
            self.assertEqual(r['calendarIdentity']['status'],'unavailable_not_in_native_contract')
            self.assertIsNone(r['calendarIdentity']['adjustedSettlement'])

    def test_missing_calendar_metadata_does_not_mean_a_known_business_day_rule(self):
        for r in self.rows.values():
            self.assertIsNone(r['calendarIdentity']['calendarId']);self.assertIsNone(r['calendarIdentity']['businessDayRule'])
            self.assertEqual(r['calendarIdentity']['suppliedSettlement'],r['input']['settlement'])
        r=self.row('synthetic-holiday-settlement-literal-actual-icma')
        self.assertIn(r['input']['settlement'],r['calendarContext']['syntheticExcludedDates'])
        self.assertEqual(r['input']['settlement'],'2028-05-29')
        self.assertEqual(fraction(r['observed']['legs']['long']['accruedPer100']),F(21,92))

    def test_annual_and_quarterly_reference_period_denominators(self):
        self.assertEqual(fraction(self.row('annual-leap-period-actual-icma')['observed']['legs']['long']['accruedPer100']),F(1,61))
        self.assertEqual(fraction(self.row('annual-leap-period-30-360')['observed']['legs']['long']['accruedPer100']),F(1,60))
        self.assertEqual(fraction(self.row('quarterly-clamped-period-actual-icma')['observed']['legs']['long']['accruedPer100']),F(93,184))
        self.assertEqual(fraction(self.row('quarterly-clamped-period-30-360')['observed']['legs']['long']['accruedPer100']),F(12,23))

    def test_zero_coupon_is_exact_zero_and_missing_coupon_is_refused(self):
        for suffix in ('30-360','actual-icma'):
            r=self.row('zero-coupon-'+suffix);self.assertEqual(fraction(r['observed']['legs']['long']['accruedPer100']),0)
        for id in ('missing-coupon-rate','null-coupon-rate'):
            self.assertTrue(self.controls[id]['schemaRefused']);self.assertIsNone(self.controls[id]['observedOutput'])

    def test_true_irregular_stub_metadata_is_refused_not_priced_as_a_regular_coupon(self):
        for id in ('irregular-first-stub','irregular-coupon-schedule'):
            r=self.controls[id];self.assertTrue(r['schemaRefused']);self.assertEqual(r['runtimeError']['code'],'INPUT_FIELDS')
            self.assertIsNone(r['observedOutput']);self.assertIsNone(r['stubAccrual'])

    def test_settlement_calendar_adjustment_and_lag_require_another_reviewed_contract(self):
        for id in ('settlement-calendar-not-supported','business-day-rule-not-supported','trade-date-lag-not-supported'):
            self.assertTrue(self.controls[id]['schemaRefused']);self.assertEqual(self.controls[id]['runtimeError']['code'],'INPUT_FIELDS')

    def test_required_metadata_and_invalid_dates_never_default(self):
        for id in ('missing-day-count','null-day-count','missing-frequency','missing-maturity','missing-settlement','invalid-leap-date','unsupported-day-count'):
            r=self.controls[id];self.assertTrue(r['schemaRefused']);self.assertIsNone(r['observedOutput'])
        self.assertEqual(self.controls['settlement-at-maturity']['runtimeError']['code'],'SETTLEMENT_AFTER_MATURITY')
        self.assertEqual(self.controls['negative-coupon-rate']['runtimeError']['code'],'COUPON_RANGE')

    def test_json_roundtrip_retains_exact_rational_strings_and_calendar_unavailable(self):
        for row in json.loads(json.dumps(self.report))['cases']:
            for leg in row['observed']['legs'].values():
                fraction(leg['accruedFraction']);fraction(leg['accruedPer100'])
            self.assertEqual(row['calendarIdentity']['status'],'unavailable_not_in_native_contract')
        with self.assertRaises(ValueError):fraction({'numerator':0,'denominator':'1'})
        with self.assertRaises(ValueError):fraction({'numerator':'2','denominator':'4'})

    def test_wrong_accrual_convention_next_coupon_or_cash_does_not_pass(self):
        row=self.row('leap-semiannual-actual-icma');case=next(c for c in self.fixture['cases'] if c['id']==row['id'])
        for change in (lambda r:r['legs']['long'].update(accruedPer100={'numerator':'26','denominator':'15'}),lambda r:r['legs']['long'].update(nextCoupon='2028-05-16')):
            out=deepcopy(row['observed']);change(out);self.assertTrue(any(not c['matches'] for c in compare(case,row['input'],out)))
        row=self.row('before-coupon-30-360');case=next(c for c in self.fixture['cases'] if c['id']==row['id'])
        out=deepcopy(row['observed']);out['paths'][0]['cashFlows'][0]['amount']=0
        self.assertTrue(any(not c['matches'] for c in compare(case,row['input'],out)))

    def test_forged_native_calendar_claim_or_missing_model_field_is_refused(self):
        row=self.row('on-coupon-30-360');out=deepcopy(row['observed']);out['calendarId']='fabricated'
        with self.assertRaises(ValidationError):calendar_identity(row['input'],out)
        c=deepcopy(row['input']);del c['long']['dayCount']
        with self.assertRaises(ValidationError):calendar_identity(c,row['observed'])

    def test_supported_conventions_source_pins_primary_outcome_and_inputs_are_preserved(self):
        self.assertEqual(self.fixture['supportedDayCounts'],['30/360','ACT/ACT_ICMA'])
        self.assertEqual(self.report['primaryExperimentStatus'],'not_run')
        self.assertEqual(self.fixture['referenceContext']['report']['sha256'],'997ba0b7d50323fd0baa1e0e599cd39e535077305c599cd513369dec56342e6c')
        for case in self.fixture['cases']:
            c=configuration(self.fixture,case);before=canonical(c);fixed_income_arb(c);self.assertEqual(canonical(c),before)
        self.assertTrue(all(r['inputUnchanged'] for r in self.controls.values()))

if __name__=='__main__':unittest.main()
