"""GF-M08: the registered outcome, one loan by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
from decimal import Decimal as D, localcontext
import json
from pathlib import Path
import unittest

from gefi_quant.mortgage_dated_path import project_mortgage_path
from gefi_quant.reference_common import NumericalError
from gfm_measures import gf_m08 as m
from wrong_engine import WrongEngineCase, changed

ROOT = Path(__file__).parents[2]
STUDY = json.loads((ROOT / 'services/quant-engine/tests/reference_studies/mortgage-path-hand-2026-12-27-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}
GRID = json.loads((ROOT / 'evaluation/gfm_protocols/plans/GF-M08.json').read_text())['population']['perturbationGrid']


def answer_to(change):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if 'periods' not in out:
            return out
        other = deepcopy(data)
        change(other)
        try:
            return {**project_mortgage_path(other), 'configurationSha256': out['configurationSha256'], 'scenario': out['scenario']}
        except NumericalError:
            return out
    return corrupt


def each_month(edit):
    return changed(lambda data, out: [edit(row) for row in out.get('periods', [])])


def add(row, key, amount=1):
    row[key] = str(int(row[key]) + amount)


class GfM08Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M08'

    def test_registered_outcome(self):
        self.passes(306, reference_check_agreement=69, computed_executions=96, compared_month_count=2176, largest_loss_share=0.625, default_forecast_error=None)

    def test_the_ways_to_end_by_hand(self):
        # A third defaults and a third repays each month. The rest pays 27,000 a month.
        with localcontext() as context:
            context.prec = 60
            due, rows = m.recompute(CASES['a_third_defaults_a_third_repays'])
            self.assertLess(abs(rows[-1]['alive'] - D(1) / 27), D('1e-50'))
        self.assertEqual((due, [round(row['cash']['defaultedBalance'], 9) for row in rows], [round(row['left'], 9) for row in rows]), (27000, [27000, 6000, 1000], [18000, 3000, 0]))

    def test_the_plan_by_hand(self):
        self.assertEqual(m.instalments(90000, '12', 3), (30602, [(90000, 900, 29702), (60298, 603, 29999), (30299, 303, 30299)]))
        self.assertEqual(m.instalments(10, '0', 4), (2, [(10, 0, 2), (8, 0, 2), (6, 0, 2), (4, 0, 4)]))  # 2.5 goes to the even 2

    def test_a_grid_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if data['loan']['balanceMinor'] == '1' else out, 'status-mismatch-count')

    def test_an_answer_for_another_loan(self):
        self.fails(changed(lambda _, out: out.update(loanId='another-loan')), 'status-mismatch-count')

    def test_an_instalment_from_another_loan_rate(self):
        self.fails(answer_to(lambda data: data['loan'].update(noteRatePercent=str(D(data['loan']['noteRatePercent']) / 2))), 'plan-mismatch-count', 'cash-mismatch-count')

    def test_house_prices_that_come_a_month_late(self):
        def late(data):
            months = data['scenario']['months']
            for row, level in zip(months, [data['scenario']['baseHousePriceIndex'], *[row['housePriceIndex'] for row in months]]):
                row['housePriceIndex'] = level
        self.fails(answer_to(late), 'plan-mismatch-count', 'chance-mismatch-count')

    def test_default_and_repayment_that_do_not_compete(self):
        def alone(data):
            data['model']['prepay'] = {'intercept': '-50', 'age': '0', 'ltv': '0', 'incentive': '0'}

        def edit(data, out):
            if 'periods' in out:
                other = deepcopy(data)
                alone(other)
                for row, single in zip(out['periods'], project_mortgage_path(other)['periods']):
                    row['defaultHazard'] = single['defaultHazard']
        self.fails(changed(edit), 'chance-mismatch-count')

    def test_a_last_decimal_that_is_cut_off(self):
        def edit(row):
            row['survival'] = str(D(row['survival']) - D('0.000000000001'))
        self.fails(each_month(edit), 'chance-mismatch-count')

    def test_a_defaulting_loan_that_still_pays_interest(self):
        def edit(data, out):
            before = D(1)
            _, plan = m.instalments(int(data['loan']['balanceMinor']), data['loan']['noteRatePercent'], data['loan']['remainingTermMonths'])
            for k, row in enumerate(out.get('periods', [])):
                row['cashFlowsMinor']['interest'] = str(round(before * plan[k][1]))
                before = D(row['survival'])
        self.fails(changed(edit), 'cash-mismatch-count')

    def test_one_unit_that_goes_to_another_column(self):
        def edit(row):
            add(row['cashFlowsMinor'], 'recovery')
            add(row['cashFlowsMinor'], 'loss', -1)
        self.fails(each_month(edit), 'cash-mismatch-count')

    def test_investor_cash_without_the_recovery(self):
        self.fails(each_month(lambda row: add(row, 'investorCashMinor', -int(row['cashFlowsMinor']['recovery']))), 'cash-mismatch-count')

    def test_totals_of_rounded_months(self):
        def edit(_, out):
            if 'periods' in out:
                out['totalsMinor'] = {name: str(sum(int(row['cashFlowsMinor'][name]) for row in out['periods'])) for name in m.FLOWS}
        self.fails(changed(edit), 'total-mismatch-count')

    def test_a_month_that_knows_how_long_the_path_is(self):
        self.fails(changed(lambda _, out: 'periods' in out and out['periods'][0].update(propertyValueMinor=str(len(out['periods'])))), 'shorter-path-mismatch-count')

    def test_a_level_of_prices_that_counts(self):
        self.fails(changed(lambda data, out: 'periods' in out and out.update(scheduledPaymentMinor=data['scenario']['baseHousePriceIndex'])), 'price-unit-mismatch-count')

    def test_every_refusal_is_checked(self):
        other = self.fails(lambda _, out: {'errorCode': 'OTHER', 'field': 'x'} if 'errorCode' in out else out, 'controlled-refusal-mismatch-count')
        self.assertEqual(other['controlled-refusal-mismatch-count'], len(GRID['refusals']))


if __name__ == '__main__':
    unittest.main()
