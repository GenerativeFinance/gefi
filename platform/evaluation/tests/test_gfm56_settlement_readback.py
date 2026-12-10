"""Independent settlement references; no crisis/holdout rescoring."""
from copy import deepcopy
from fractions import Fraction as F
import json
import unittest
from gfm56_settlement_readback import FIXTURE, canonical, metrics, post, projection, run
from gefi_quant.carry_trade import carry_trade

class CarrySettlementReadbackTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cases = {c['id']: c for c in json.loads(FIXTURE.read_bytes())['cases']}

    def row(self, id='positive'):
        c = deepcopy(self.cases[id])
        return c['input'], c['settlement']

    def test_frozen_cash_references_against_real_producer(self):
        result = run()
        self.assertEqual(len(result['result']['cases']), 10)
        self.assertEqual([c['status'] for c in result['result']['cases']].count('passed'), 7)
        self.assertGreater(result['execution']['checks'], 100)

    def test_positive_negative_zero_differentials_keep_funding_and_fees(self):
        for id, interest, net in [('positive', '24000', '1100000'), ('negative', '6000', '-700000'), ('zero', '12000', '-100000')]:
            c, s = self.row(id)
            p = projection(c, s)
            self.assertEqual((p['depositInterestBase'], p['fundingQuote'], p['netQuote']), (interest, '1200000', net))
            self.assertEqual(F(p['convertedDepositQuote'])-F(p['loanRepaymentQuote'])-F(p['entryCostQuote'])-F(p['exitCostQuote']), F(net))

    def test_negative_rates_are_signed_accrual_and_funding_credit(self):
        c, s = self.row('negative-rates'); p = projection(c, s)
        self.assertEqual(p['fundingQuote'], '-1200000')
        self.assertEqual(p['loanRepaymentQuote'], '98800000')
        self.assertEqual(p['netQuote'], '500000')

    def test_maturity_conversion_reconciles_mark_time_interest_fx(self):
        c, s = self.row('appreciated'); p = projection(c, s)
        self.assertEqual(p['interestAtSettlementQuote'], '2520000')
        self.assertEqual(p['principalFxQuote'], '5000000')
        self.assertEqual(F(p['carryAtMarkQuote'])+F(p['interestFxQuote']), F(2520000))
        self.assertEqual(p['cashBridgeResidual'], p['convertedInterestResidual'])
        self.assertEqual(p['netQuote'], '6217500')

    def test_reporting_currency_is_not_a_currency_label_change(self):
        c, s = self.row('usd-reporting'); p = projection(c, s)
        self.assertEqual(p['reporting']['net'], '11000')
        self.assertEqual(p['reporting']['loanRepayment'], '1012000')
        self.assertEqual(p['reporting']['funding'], '12000')
        self.assertEqual(p['netReportingMinor'], '1100000')
        self.assertEqual(p['reportingCurrency'], 'USD')

    def test_missing_fixings_and_truncated_accrual_are_unavailable_not_zero(self):
        for id, state in [('missing-settlement-fixing', 'unavailable_missing_settlement_fixing'),
                          ('missing-reporting-fixing', 'unavailable_missing_reporting_fixing'),
                          ('truncated', 'unavailable_incomplete_maturity')]:
            c, s = self.row(id); p = projection(c, s)
            self.assertEqual(p['availability'], state)
            for key in ['netQuote', 'netReportingMinor', 'convertedDepositQuote', 'reporting']:
                self.assertIsNone(p[key])
            self.assertIsNone(metrics(p)[0]['value'])
        c, s = self.row('truncated'); p = projection(c, s)
        self.assertEqual(p['observedThrough'], '2028-09-27')
        self.assertEqual((p['depositInterestBase'],p['fundingQuote']), ('18000','900000'))

    def test_fixing_date_direction_value_and_reporting_precision_refused(self):
        for key, value in [('date', '2028-12-25'), ('fromCurrency', 'JPY'), ('toCurrency', 'USD'), ('rate', '0'), ('rate', '-100'), ('rate', '101'), ('sourceVersion', '')]:
            c, s = self.row(); s['settlementFixing'][key] = value
            with self.assertRaises(ValueError): projection(c, s)
        for key, value in [('settlementOn', '2028-12-25'), ('reportingMinorDigits', 2), ('reportingCurrency', 'usd')]:
            c, s = self.row(); s[key] = value
            with self.assertRaises(ValueError): projection(c, s)

    def test_final_mark_rates_are_not_applied_backwards(self):
        c, s = self.row(); expected = projection(c, s)
        c['marks'][-1].update(baseRate='0.9', quoteRate='0.8')
        self.assertEqual(projection(c, s), expected)
        self.assertEqual(carry_trade(c)['realised']['totalNetPnlMinor'], '1100000')

    def test_wide_minor_amount_survives_json_without_binary_float(self):
        c, s = self.row('wide'); p = json.loads(json.dumps(projection(c, s)))
        self.assertEqual(p['quotePrincipal'], '10000000000000001')
        self.assertEqual(p['netQuote'], '110000000000000011/1000')
        self.assertEqual(p['netReportingMinor'], '11000000000000001')
        self.assertGreater(int(p['netReportingMinor']), 2**53)
        self.assertNotEqual(int(float(p['netReportingMinor'])), int(p['netReportingMinor']))

    def test_half_even_signed_and_exact_day_count_boundaries(self):
        for value, expected in [('5/2','2'), ('7/2','4'), ('-5/2','-2'), ('-7/2','-4'), ('0','0')]:
            self.assertEqual(post(F(value)), expected)
        c, s = self.row(); c['dayCounts']['base'] = 'ACT/365F'
        self.assertEqual(projection(c, s)['depositInterestBase'], '1728000/73')  # 1m*.024*360/365

    def test_hedged_illustration_is_not_promoted_to_realized_settlement(self):
        c, s = self.row(); c['position']['hedged'] = True
        p = projection(c, s)
        self.assertEqual(p['availability'], 'unavailable_hedged_settlement_policy')
        self.assertIsNone(p['netQuote'])

    def test_immutability_and_chronological_marks(self):
        c, s = self.row(); before = canonical([c,s]); projection(c,s); carry_trade(c)
        self.assertEqual(canonical([c,s]), before)
        for changed in [deepcopy(c['marks'][0]), dict(c['marks'][-1],date='2028-12-27')]:
            bad = deepcopy(c); bad['marks'].append(changed)
            with self.assertRaises(ValueError): projection(bad,s)

if __name__ == '__main__':
    unittest.main()
