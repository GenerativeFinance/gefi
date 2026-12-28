"""Rules of ecl-1.0.0 that no quant-engine test checked before (#1236, #193). Amounts are worked out by hand."""
from copy import deepcopy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.ecl import ecl
from test_ecl import CECL, IFRS9


def loan(pd, lgd, ead, **changes):
    return {**deepcopy(IFRS9['exposures'][0]), 'marginalPd': {'base': pd}, 'lgd': {'base': lgd}, 'eadMinor': ead, **changes}


def ifrs9(*loans, **changes):
    return {**deepcopy(IFRS9), 'scenarios': [{'id': 'base', 'weight': '1'}], 'exposures': list(loans), 'priorAllowances': [], **changes}


class EclRules(unittest.TestCase):
    def refused(self, config, code, field):
        with self.assertRaises(NumericalError) as raised:
            ecl(config)
        self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

    def changed(self, base, change):
        c = deepcopy(base)
        change(c)
        return c

    def test_a_yearly_rate_is_split_over_the_periods_and_the_horizon_stops_with_the_loan(self):
        # 8% a year is 2% a quarter: 102,000 x 10% x 50% / 1.02
        row = ecl(ifrs9(loan(['0.1'], ['0.5'], ['102000'], eirPpm=80000, originationLifetimePd='0.1'), periodsPerYear=4))['exposures'][0]
        self.assertEqual((row['allowanceMinor'], row['stage'], row['horizonPeriods']), ('5000', 1, 1))

    def test_the_return_to_history_starts_from_the_last_forecast_period(self):
        c = deepcopy(CECL)
        c['policy'].update(forecastPeriods=2, reversionPeriods=1)
        c['exposures'][0].update(eadMinor=['10000'] * 4, marginalPd={'base': ['0.02', '0.04', '0.08', '0.08']}, lgd={'base': ['1'] * 4})
        # 2% and 4% forecast, then halfway from 4% to 1%, then 1%
        self.assertEqual(ecl(c)['allowanceMinor'], str(200 + 400 + 250 + 100))

    def test_a_stage_changes_exactly_at_each_limit(self):
        for changes, stage, reasons in (
                ({'originationLifetimePd': '0.04'}, 2, ['lifetime_pd_ratio']),
                ({'originationLifetimePd': '0.041'}, 1, ['no_significant_increase']),
                ({'originationLifetimePd': '0'}, 2, ['lifetime_pd_ratio']),
                ({'originationLifetimePd': '0.08', 'daysPastDue': 30}, 2, ['days_past_due_backstop']),
                ({'originationLifetimePd': '0.08', 'daysPastDue': 29}, 1, ['no_significant_increase'])):
            row = ecl(ifrs9(loan(['0.04', '0.04'], ['0.5', '0.5'], ['1000', '1000'], **changes)))['exposures'][0]
            self.assertEqual((row['stage'], row['stageReasons']), (stage, reasons), changes)

    def test_stage_inputs_must_agree(self):
        supplied = deepcopy(IFRS9)
        supplied['policy']['stageAssignment'] = 'supplied'
        for e, s in zip(supplied['exposures'], (1, 1, 3)):
            e.update(stage=s, originationLifetimePd=None)
        self.refused(self.changed(supplied, lambda c: c['exposures'][0].update(stage=3)), 'STAGE_CREDIT_IMPAIRED_CONFLICT', 'loan-a')
        self.refused(self.changed(supplied, lambda c: c['exposures'][0].update(originationLifetimePd='0.04')), 'STAGE_INPUTS', 'loan-a')
        self.refused(self.changed(IFRS9, lambda c: c['exposures'][0].update(stage=1)), 'STAGE_INPUTS', 'loan-a')
        self.refused(self.changed(IFRS9, lambda c: c['exposures'][0].update(creditImpaired=0)), 'CREDIT_IMPAIRED', 'loan-a')

    def test_policies_and_settings_outside_their_range_are_refused(self):
        for base, change, code, field in (
                (CECL, lambda c: c.update(framework='basel'), 'FRAMEWORK', 'framework'),
                (CECL, lambda c: c.update(currency='usd'), 'INVALID_CURRENCY', 'currency'),
                (CECL, lambda c: c.update(reportingDate='2026-02-30'), 'INVALID_DATE', 'reportingDate'),
                (CECL, lambda c: c.update(periodsPerYear=2), 'PERIODS_PER_YEAR', 'periodsPerYear'),
                (IFRS9, lambda c: c['policy'].update(stageAssignment='other'), 'STAGE_POLICY', 'stageAssignment'),
                (IFRS9, lambda c: c['policy'].update(dpdBackstop=0), 'INVALID_INTEGER', 'dpdBackstop'),
                (CECL, lambda c: c['policy'].update(reversionPeriods=0), 'REVERSION_POLICY', 'reversion'),
                (CECL, lambda c: c['policy'].update(reversion='other'), 'REVERSION_POLICY', 'reversion'),
                (CECL, lambda c: c['policy'].update(historicalLossRate='1.01'), 'PROBABILITY_RANGE', 'historicalLossRate'),
                (CECL, lambda c: c['policy'].update(historicalLossRate='-0.01'), 'PROBABILITY_RANGE', 'historicalLossRate'),
                (CECL, lambda c: c['policy'].update(discounting='other'), 'DISCOUNT_POLICY', 'discounting')):
            with self.subTest(code=code, field=field):
                self.refused(self.changed(base, change), code, field)

    def test_scenarios_are_unique_and_their_weights_add_up_to_one(self):
        self.refused(self.changed(CECL, lambda c: c['scenarios'][0].update(weight='0.9')), 'SCENARIO_WEIGHTS_SUM', 'scenarios')
        self.refused(self.changed(CECL, lambda c: c['scenarios'].append(dict(c['scenarios'][0]))), 'DUPLICATE_SCENARIO', 'base')
        self.refused(self.changed(CECL, lambda c: c['exposures'][0]['lgd'].update(other=['0.5'] * 4)), 'SCENARIO_CURVES', 'loan-a.lgd')
        self.refused(self.changed(CECL, lambda c: c.update(scenarios=[{'id': f's{i}', 'weight': '0'} for i in range(17)])),
                     'SCENARIO_LIMIT', 'scenarios')

    def test_loans_and_earlier_allowances_are_unique_not_negative_and_limited(self):
        prior = {'id': 'loan-a', 'allowanceMinor': '1', 'stage': None}
        for change, code, field in (
                (lambda c: c['exposures'].append(deepcopy(c['exposures'][0])), 'DUPLICATE_EXPOSURE', 'loan-a'),
                (lambda c: c['exposures'][0].update(eadMinor=['1000000', '-1', '0', '0']), 'NEGATIVE_DOMAIN', 'loan-a.eadMinor'),
                (lambda c: c['exposures'][0].update(eirPpm=-1), 'INVALID_INTEGER', 'loan-a.eirPpm'),
                (lambda c: c.update(exposures=c['exposures'] * 2001), 'EXPOSURE_LIMIT', 'exposures'),
                (lambda c: c.update(priorAllowances=[prior, prior]), 'DUPLICATE_PRIOR', 'loan-a'),
                (lambda c: c.update(priorAllowances=[{**prior, 'allowanceMinor': '-1'}]), 'NEGATIVE_DOMAIN', 'loan-a'),
                (lambda c: c.update(priorAllowances=[{**prior, 'id': f'p{i}'} for i in range(2001)]), 'PRIOR_LIMIT', 'priorAllowances')):
            with self.subTest(code=code, field=field):
                self.refused(self.changed(CECL, change), code, field)


if __name__ == '__main__':
    unittest.main()
