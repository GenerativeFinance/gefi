"""GF-M50: the registered outcome, one payment date by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
from fractions import Fraction as F
import json
from pathlib import Path
import unittest

from gefi_quant import securitization as earlier
from gefi_quant.reference_common import NumericalError
from gefi_quant.securitization_120 import model_securitization
from gfm_measures import gf_m50 as m
from wrong_engine import WrongEngineCase, changed, kept_answer

ROOT = Path(__file__).parents[2]
STUDY = json.loads((ROOT / 'services/quant-engine/tests/reference_studies/securitization-120-2026-12-27-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}
GRID = json.loads((ROOT / 'evaluation/gfm_protocols/plans/GF-M50.json').read_text())['population']['perturbationGrid']


def answer_to(change):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if 'periods' not in out:
            return out
        other = deepcopy(data)
        change(other)
        try:
            return kept_answer(model_securitization, other)
        except NumericalError:
            return out
    return corrupt


def each_date(edit):
    return changed(lambda data, out: [edit(period) for period in out.get('periods', [])])


def each_line(edit):
    return each_date(lambda period: [edit(row) for row in period['tranches']])


def each_total(edit):
    return changed(lambda data, out: [edit(row) for row in out.get('tranches', []) if 'openingBalanceMinor' in row])


def add(row, key, amount=1):
    row[key] = str(int(row[key]) + amount)


class GfM50Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M50'

    def test_registered_outcome(self):
        self.passes(405, reference_check_agreement=104, computed_executions=131, failed_test_count=328, diverted_date_count=200, written_down_note_count=100, yield_count=68, default_forecast_error=None)

    def test_the_kept_first_attempt_failed_under_the_same_plan(self):
        first = json.loads((ROOT / 'evaluation/results/gfm50-securitization-120/first-result.json').read_text())
        inventory = json.loads((ROOT / 'evaluation/gfm-expected-inventory.v1.json').read_text())['experiments']['GF-M50']
        self.assertEqual((first['status'], first['protocolSha256']), ('failed', inventory['protocolSha256']))
        self.assertEqual({k for k, v in first['criterionOutcomes'].items() if v != 'passed'}, {'yield-mismatch-count', 'list-order-mismatch-count'})

    def test_one_date_by_hand(self):
        one = m.replay(CASES['a_loss_fails_the_test'])['dates'][0]
        self.assertEqual((one['tests'][0][1:4], one['cause'], one['moved'], one['left']), ((80000, 85000, 'failed'), 'cover', 3000, 0))
        self.assertEqual((one['owed'], one['line']['junior']['loss']), ({'senior': 67000, 'junior': 13000}, 2000))
        self.assertEqual(one['support'], {'senior': F(13, 80), 'junior': 0})

    def test_shares_and_halves_by_hand(self):
        # 5 for three equal balances: 1 2/3 each. The two cents go to the first names.
        self.assertEqual(m.shared(5, {'c': 10, 'a': 10, 'b': 10}), {'a': 2, 'b': 2, 'c': 1})
        self.assertEqual([m.cents(F(n, 2)) for n in (1, 3, 5)], [0, 2, 2])

    def test_the_collateral_test_of_the_earlier_version(self):
        def corrupt(data, out):
            return {**earlier.model_securitization(data), 'modelVersion': out['modelVersion']} if 'periods' in out else out
        self.fails(corrupt, 'test-mismatch-count', 'payment-mismatch-count', 'yield-mismatch-count')

    def test_a_grid_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if len(data['tranches']) == 4 else out, 'status-mismatch-count')

    def test_another_currency(self):
        self.fails(changed(lambda _, out: out.update(currency='EUR')), 'status-mismatch-count')

    def test_recoveries_that_come_a_period_early(self):
        def early(data):
            if 'recoveryLagPeriods' in data['pool']:
                data['pool']['recoveryLagPeriods'] -= 1
        self.fails(answer_to(early), 'pool-mismatch-count')

    def test_a_limit_that_fails_when_it_is_met_exactly(self):
        def edit(test):
            if test['ratio'] and F(int(test['numeratorMinor']), int(test['denominatorMinor'])) * m.MILLION == int(test['thresholdPpm']):
                test['state'] = 'failed'
        self.fails(each_date(lambda period: [edit(test) for test in period['triggerTests']]), 'test-mismatch-count')

    def test_a_failed_test_that_is_not_named(self):
        self.fails(each_date(lambda period: period.update(diversion=None)), 'test-mismatch-count')

    def test_the_other_order_of_payment(self):
        def other(data):
            data['waterfallVersion'] = next(v for v in GRID['waterfallVersions'] if v != data['waterfallVersion'])
        self.fails(answer_to(other), 'payment-mismatch-count', 'balance-mismatch-count')

    def test_a_reserve_that_is_not_filled(self):
        self.fails(answer_to(lambda data: data['reserve'].update(targetMinor=data['reserve']['openingMinor'])), 'payment-mismatch-count')

    def test_fees_that_are_forgotten(self):
        self.fails(answer_to(lambda data: data['fees'].update(trusteeFeeMinorPerPeriod='0')), 'payment-mismatch-count')

    def test_one_cent_that_goes_to_another_note(self):
        def edit(period):
            first, last = period['tranches'][0], period['tranches'][-1]
            if first['principalPaidMinor'] != '0':
                add(first, 'principalPaidMinor', -1)
                add(last, 'principalPaidMinor')
        self.fails(each_date(edit), 'payment-mismatch-count')

    def test_a_loss_that_is_not_written_down(self):
        self.fails(each_line(lambda row: row.update(closingBalanceMinor=str(int(row['closingBalanceMinor']) + int(row['writedownMinor'])), writedownMinor='0')), 'balance-mismatch-count')

    def test_support_that_forgets_the_reserve(self):
        def edit(period):
            pool, senior = int(period['pool']['endingBalanceMinor']), 0
            for row in period['tranches']:
                senior += int(row['closingBalanceMinor'])
                if pool:
                    value = F(pool - senior, pool)
                    row['creditEnhancement'] = {'numerator': str(value.numerator), 'denominator': str(value.denominator)}
        self.fails(each_date(edit), 'balance-mismatch-count')

    def test_a_life_of_the_promised_and_not_the_paid_principal(self):
        def edit(row):
            life, paid = row['weightedAverageLifeYears'], int(row['principalPaidMinor']) + int(row['writedownReimbursedMinor'])
            if life and row['principalShortfallMinor'] != '0':
                value = F(int(life['numerator']), int(life['denominator'])) * paid / int(row['openingBalanceMinor'])
                row['weightedAverageLifeYears'] = {'numerator': str(value.numerator), 'denominator': str(value.denominator)}
        self.fails(each_total(edit), 'summary-mismatch-count')

    def test_a_total_without_the_interest_that_was_paid_late(self):
        self.fails(each_total(lambda row: int(row['interestPaidMinor']) and add(row, 'interestPaidMinor', -1)), 'summary-mismatch-count')

    def test_a_yield_that_is_the_promised_coupon(self):
        def edit(row):
            if row['realisedYield']['status'] == 'unique':
                row['realisedYield']['annualRate'] = int(row['promisedCouponPpmAnnual']) / m.MILLION
        self.fails(each_total(edit), 'yield-mismatch-count')

    def test_a_yield_of_notes_that_are_not_repaid(self):
        self.fails(each_total(lambda row: row['realisedYield'].get('reason') == 'OUTSTANDING_CLAIM_AT_HORIZON' and row['realisedYield'].update(status='unique', annualRate=0.05)), 'yield-mismatch-count')

    def test_reasons_that_hide_a_yield(self):
        for reason in ('root_outside_declared_log_rate_bounds', 'rate_too_close_to_total_loss'):
            with self.subTest(reason=reason):
                self.fails(each_total(lambda row: row['realisedYield']['status'] == 'unique' and row['realisedYield'].update(status='inconclusive', reason=reason, annualRate=None)), 'yield-mismatch-count')

    def test_a_cent_that_vanishes(self):
        self.fails(each_date(lambda period: int(period['residualMinor']) and add(period, 'residualMinor', -1)), 'cash-mismatch-count')

    def test_a_date_that_knows_how_long_the_deal_lasts(self):
        def edit(data, out):
            if 'periods' in out:
                add(out['periods'][0], 'residualMinor', len(out['periods']))
        self.fails(changed(edit), 'shorter-pool-mismatch-count')

    def test_a_cause_that_depends_on_the_order_of_the_tests(self):
        def edit(data, out):
            rank = [t['trancheId'] for t in out.get('tranches', [])]
            for period in out.get('periods', []):
                failed = [t for t in period['triggerTests'] if t['state'] == 'failed']
                if failed:
                    period['diversion']['cause'] = min(failed, key=lambda t: rank.index(t['trancheId']))['id']
        self.fails(changed(edit), 'list-order-mismatch-count')

    def test_every_refusal_is_checked(self):
        other = self.fails(lambda _, out: {'errorCode': 'OTHER', 'field': 'x'} if 'errorCode' in out else out, 'controlled-refusal-mismatch-count')
        self.assertEqual(other['controlled-refusal-mismatch-count'], len(GRID['refusals']))


if __name__ == '__main__':
    unittest.main()
