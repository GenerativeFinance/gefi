"""GF-M39 fund-cash checks 1.1.0: plans that 1.0.0 scored or passed wrongly (#151)."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.fund_cash import fund_cash_flow
from gefi_quant.fund_cash_checks import fund_cash_forecast_error_110, fund_cash_reconciliation_110
from gefi_quant.fund_cash_scenarios import fund_cash_forecast_error
from gefi_quant.fund_cash_stress import fund_cash_reconciliation

DECLARATIONS = Path(__file__).resolve().parents[1] / 'declarations'


def stored(name):
    return json.loads((DECLARATIONS / f'{name}-example.json').read_text())['input']


def without(out, *keys):
    return {k: v for k, v in out.items() if k not in ('modelVersion', *keys)}


class ForecastErrorTests(unittest.TestCase):
    def setUp(self):
        self.config = stored('fund-cash-scenarios-forecast-error-1.0.0')
        plan = fund_cash_flow(self.config['forecast']['value'])
        self.supplied = {**deepcopy(self.config), 'forecast': {'kind': 'plan_output', 'value': plan}}

    def test_valid_plans_give_the_1_0_0_errors(self):
        for case in (self.config, self.supplied):
            new = fund_cash_forecast_error_110(deepcopy(case))
            self.assertEqual(new['modelVersion'], 'fund-cash-forecast-error-1.1.0')
            self.assertEqual(without(new), without(fund_cash_forecast_error(deepcopy(case))))

    def refused(self, edit):
        case = deepcopy(self.supplied)
        edit(case['forecast']['value']['periods'])
        fund_cash_forecast_error(deepcopy(case))  # 1.0.0 scores it
        with self.assertRaises(NumericalError) as caught:
            fund_cash_forecast_error_110(case)
        self.assertEqual(caught.exception.code, 'PERIOD_BOUNDARY')

    def test_a_repeated_period_is_refused(self):
        self.refused(lambda rows: rows.insert(1, deepcopy(rows[0])))

    def test_a_gap_an_overlap_and_an_empty_period_are_refused(self):
        # The stored plan starts with 1 January to 1 April, then 1 April to 1 July.
        self.refused(lambda rows: rows[0].update(endExclusive='2026-03-31'))
        self.refused(lambda rows: rows[0].update(startDate='2026-04-01'))
        self.refused(lambda rows: rows[0].update(endExclusive='2026-04-02'))

    def test_one_period_alone_is_enough(self):
        case = deepcopy(self.supplied)
        del case['forecast']['value']['periods'][1:], case['observations'][1:]
        self.assertEqual(fund_cash_forecast_error_110(case)['matchedPeriodCount'], 1)

    def test_a_proof_request_is_still_blocked(self):
        out = fund_cash_forecast_error_110({**self.supplied, 'requestedAssurance': 'proof_required'})
        self.assertEqual((out['computationStatus'], out['modelVersion']), ('blocked', 'fund-cash-forecast-error-1.1.0'))


class ReconciliationTests(unittest.TestCase):
    def setUp(self):
        config = stored('fund-cash-stress-reconciliation-1.0.0')['config']
        for lp in config['lps']:
            lp['callFulfillmentPpm'] = 1000000
        self.case = {'requestedAssurance': 'none', 'config': config, 'plan': fund_cash_flow(deepcopy(config))}

    def run_with(self, edit):
        case = deepcopy(self.case)
        edit(case['plan'])
        return fund_cash_reconciliation(deepcopy(case)), fund_cash_reconciliation_110(case)

    def test_the_computed_plan_passes_and_keeps_the_1_0_0_checks(self):
        old, new = self.run_with(lambda plan: None)
        self.assertEqual(new['reconciliationStatus'], 'passed')
        self.assertEqual(new['planComparison'], {'method': 'every plan field compared with the plan recomputed from config',
                                                 'differenceCount': 0, 'differences': [], 'omittedDifferenceCount': 0})
        self.assertEqual(without(new, 'planComparison'), without(old))

    def test_fields_that_1_0_0_never_read(self):
        for field, value in (('currency', 'EUR'), ('minorDigits', 3), ('computationStatus', 'unfunded_plan'),
                             ('endingUnfundedOriginalCommitmentMinor', '7')):
            old, new = self.run_with(lambda plan: plan.update({field: value}))
            self.assertEqual((old['reconciliationStatus'], new['reconciliationStatus']), ('passed', 'failed'), field)
            self.assertEqual(new['planComparison']['differences'], [{'field': field, 'difference': 'changed'}])
        for field, value in (('endExclusive', '2026-03-01'), ('fundingGapMinor', '999')):
            old, new = self.run_with(lambda plan: plan['periods'][0].update({field: value}))
            self.assertEqual((old['reconciliationStatus'], new['reconciliationStatus']), ('passed', 'failed'), field)
            self.assertEqual(new['planComparison']['differences'], [{'field': f'periods[0].{field}', 'difference': 'changed'}])

    def test_ten_moved_from_one_lp_to_the_other(self):
        def move(plan):
            first = next(i for i, p in enumerate(plan['periods']) if all(int(r['ordinaryCallMinor']) >= 10 for r in p['lps']))
            for i, period in enumerate(plan['periods']):
                for row, sign in zip(period['lps'], (-1, 1)):
                    if i == first:
                        for key in ('ordinaryCallMinor', 'actualContributionMinor'):
                            row[key] = str(int(row[key]) + 10 * sign)
                    if i >= first:
                        for key in ('uncalledOriginalCommitmentMinor', 'unfundedOriginalCommitmentMinor'):
                            row[key] = str(int(row[key]) - 10 * sign)
        old, new = self.run_with(move)
        self.assertEqual((old['reconciliationStatus'], new['reconciliationStatus']), ('passed', 'failed'))
        self.assertIn({'field': 'periods[0].lps[0].ordinaryCallMinor', 'difference': 'changed'}, new['planComparison']['differences'])

    def test_missing_unexpected_and_wrongly_typed_fields(self):
        _, new = self.run_with(lambda plan: (plan.pop('currency'), plan.update(note='x', minorDigits=str(plan['minorDigits']))))
        self.assertEqual(new['planComparison']['differences'], [
            {'field': 'currency', 'difference': 'missing'}, {'field': 'minorDigits', 'difference': 'changed'},
            {'field': 'note', 'difference': 'unexpected'}])

    def test_a_number_of_another_type_is_a_change(self):
        old, new = self.run_with(lambda plan: plan.update(minorDigits=float(plan['minorDigits'])))
        self.assertEqual((old['reconciliationStatus'], new['reconciliationStatus']), ('passed', 'failed'))

    def test_a_1_0_0_failure_still_fails(self):
        old, new = self.run_with(lambda plan: plan['periods'][0].update(closingCashMinor='1'))
        self.assertEqual((old['reconciliationStatus'], new['reconciliationStatus']), ('failed', 'failed'))
        self.assertEqual(new['planComparison']['differenceCount'], 1)

    def test_only_100_differences_are_listed_and_the_rest_are_counted(self):
        _, new = self.run_with(lambda plan: plan.update({f'x{i}': 0 for i in range(103)}))
        found = new['planComparison']
        self.assertEqual((found['differenceCount'], len(found['differences']), found['omittedDifferenceCount']), (103, 100, 3))

    def test_a_proof_request_is_still_blocked(self):
        out = fund_cash_reconciliation_110({**self.case, 'requestedAssurance': 'proof_required'})
        self.assertEqual((out['computationStatus'], out['modelVersion']), ('blocked', 'fund-cash-reconciliation-1.1.0'))
        self.assertNotIn('planComparison', out)


if __name__ == '__main__':
    unittest.main()
