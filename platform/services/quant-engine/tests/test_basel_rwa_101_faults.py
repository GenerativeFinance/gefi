"""Rules of basel-rwa-1.0.1 that no quant-engine test checked before (#1236, #196). Amounts are worked out by hand."""
from copy import deepcopy
import json
import math
from pathlib import Path
import unittest

from gefi_quant.basel_rwa_101 import basel_rwa, irb_corporate_risk_weight
from gefi_quant.cash import NumericalError

BOOK = json.loads(Path(__file__).with_name('basel-rwa-fixtures.json').read_text())['cases'][0]['input']
CASH = {'type': 'cash', 'valueMinor': '100000', 'currencyMismatch': False}


def book(**loan):
    """One unrated corporate loan of 1,000,000, which the fixture rules weight at 100%."""
    c = deepcopy(BOOK)
    c['exposures'] = [{**c['exposures'][0], 'grade': 'unrated', **loan}]
    return c


def internal(**loan):
    return book(approach='irb_foundation', grade=None, **{'pd': '0.01', **loan})


class BaselRules(unittest.TestCase):
    def assets(self, config, expected):
        self.assertEqual(basel_rwa(config)['totalRwaMinor'], str(expected))

    def refused(self, config, code, field):
        with self.assertRaises(NumericalError) as raised:
            basel_rwa(config)
        self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

    def refused_rules(self, code, field, **rules):
        config = book()
        config['rulePack'].update(rules)
        self.refused(config, code, field)

    def test_a_guarantee_moves_only_the_covered_part_to_the_guarantor_weight(self):
        for covered, expected in (('300000', 700_000 + 60_000), ('2000000', 200_000)):  # a bank at 20%
            self.assets(book(guarantee={'guarantorClass': 'bank', 'guarantorGrade': 'AAA_AA', 'coveredMinor': covered}), expected)
        self.refused(book(guarantee={'guarantorClass': 'retail_regulatory', 'guarantorGrade': 'regulatory_retail', 'coveredMinor': '1'}),
                     'GUARANTOR_CLASS', 'corp-a')

    def test_collateral_adds_up_and_neither_it_nor_the_exposure_falls_below_zero(self):
        self.assets(book(collateral=[CASH, CASH]), 800_000)
        self.assets(book(collateral=[{**CASH, 'valueMinor': '2000000'}]), 0)
        c = book(collateral=[{**CASH, 'currencyMismatch': True}])
        c['rulePack']['collateralHaircuts']['cash'] = '1'  # with the currency haircut, 108%
        self.assets(c, 1_000_000)
        self.refused(book(collateral=[{**CASH, 'valueMinor': '-1'}]), 'COLLATERAL_TERMS', 'corp-a')
        self.refused(book(collateral=[{**CASH, 'currencyMismatch': 1}]), 'COLLATERAL_TERMS', 'corp-a')

    def test_undrawn_amounts_add_up(self):
        undrawn = {'type': 'commitment_other', 'amountMinor': '100000'}
        self.assets(book(onBalanceMinor='0', offBalance=[undrawn, undrawn]), 80_000)  # 40% each
        self.refused(book(offBalance=[{**undrawn, 'amountMinor': '-1'}]), 'NEGATIVE_DOMAIN', 'corp-a')

    def test_a_ratio_at_the_minimum_passes_and_no_assets_means_no_ratio(self):
        c = book()
        for cet1, passes in (('45000', True), ('44999', False)):  # the minimum is 4.5% of 1,000,000
            c['capital'] = {'cet1GrossMinor': cet1, 'at1Minor': '0', 'tier2Minor': '0', 'deductions': []}
            self.assertIs(basel_rwa(c)['capitalRatios']['cet1']['meetsMinimum'], passes)
        self.assertEqual(basel_rwa(book(onBalanceMinor='0'))['capitalRatios']['cet1'], {'status': 'unavailable', 'reason': 'zero_rwa'})

    def test_maturity_and_scaling_change_the_internal_weight(self):
        base = irb_corporate_risk_weight(0.01, 0.45, 2.5)
        slope = (0.11852 - 0.05478 * math.log(0.01)) ** 2  # the maturity adjustment b of BCBS CRE31
        self.assertAlmostEqual(irb_corporate_risk_weight(0.01, 0.45, 3.5) / base, 1 + slope, places=12)
        self.assertAlmostEqual(irb_corporate_risk_weight(0.01, 0.45, 2.5, 1.06) / base, 1.06, places=12)

    def test_the_internal_model_has_a_floor_and_a_narrow_scope(self):
        self.assertEqual(basel_rwa(internal(pd='0.0001'))['exposures'][0]['pdUsed'], {'numerator': '3', 'denominator': '10000'})
        self.refused(internal(pd='1'), 'PD_RANGE', 'corp-a')
        for change in ({'defaulted': True}, {'collateral': [CASH]},
                       {'guarantee': {'guarantorClass': 'bank', 'guarantorGrade': 'AAA_AA', 'coveredMinor': '1'}}):
            self.refused(internal(**change), 'IRB_SCOPE_UNSUPPORTED', 'corp-a')
        c = book()
        c['approvals'][0]['exposureClass'] = 'retail_regulatory'
        self.refused(c, 'APPROVAL_SCOPE_UNSUPPORTED', 'approvals')

    def test_loan_terms_outside_the_standard_approach_are_refused(self):
        for change, code in (({'pd': '0.01'}, 'SA_HAS_NO_PD'), ({'ltv': '0.5'}, 'LTV_NOT_APPLICABLE'),
                             ({'defaulted': 0}, 'EXPOSURE_TERMS'), ({'onBalanceMinor': '-1'}, 'NEGATIVE_DOMAIN')):
            self.refused(book(**change), code, 'corp-a')
        c = book()
        c['exposures'] *= 2
        self.refused(c, 'DUPLICATE_EXPOSURE', 'corp-a')
        self.refused({**book(), 'currency': 'eur'}, 'INVALID_CURRENCY', 'currency')

    def test_rules_apply_from_the_start_date_until_the_day_before_the_end_date(self):
        for date in ('2025-12-31', '2027-06-30'):
            c = {**book(), 'reportingDate': date}
            c['rulePack']['effectiveUntil'] = '2027-06-30'
            self.refused(c, 'RULE_PACK_NOT_EFFECTIVE', 'rulePack')
        for date in ('2026-01-01', '2027-06-29'):
            c['reportingDate'] = date
            self.assets(c, 1_000_000)

    def test_rule_values_outside_their_range_are_refused(self):
        self.refused_rules('PARAMETER_RANGE', 'defaultedRiskWeight', defaultedRiskWeight='-0.1')
        self.refused_rules('PARAMETER_RANGE', 'defaultedRiskWeight', defaultedRiskWeight='5.1')
        self.refused_rules('PARAMETER_RANGE', 'ccf.commitment_other', ccf={'commitment_other': '1.1'})
        self.refused_rules('PARAMETER_RANGE', 'haircut.cash', collateralHaircuts={'cash': '1.1'})
        self.refused_rules('REFERENCES', 'rulePack.references', references={'ltvBands': ''})
        self.refused_rules('SA_CLASSES', 'saRiskWeights', saRiskWeights={'equity': {'A': '1'}})
        self.refused_rules('SA_TABLE', 'corporate', saRiskWeights={'corporate': {}})


if __name__ == '__main__':
    unittest.main()
