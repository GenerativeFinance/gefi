"""GF-M73: the registered outcome, small orders by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
from fractions import Fraction as F
import json
from pathlib import Path
import unittest

from gefi_quant.paper_book_execution import replay_paper_execution
from gefi_quant.reference_common import NumericalError
from gfm_measures import gf_m73 as m
from wrong_engine import WrongEngineCase, changed, fraction, refused_as_other

STUDY = json.loads((Path(__file__).parents[2] / 'services/quant-engine/tests/reference_studies/paper-book-execution-2026-12-27-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}


def each_plan(edit):
    """a fault in every replayed plan: `edit(input, plan, delay)`"""
    return changed(lambda data, out: [edit(data, plan, one['latencyBuckets']) for one in out.get('runs', []) for plan in one['schedules'].values()])


def answer_to(change):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if 'runs' not in out:
            return out
        other = deepcopy(data)
        change(other)
        try:
            return replay_paper_execution(other)
        except NumericalError:
            return out
    return corrupt


def add(row, key, amount):
    row[key] = fraction(m.exact(row[key]) + amount)


class GfM73Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M73'

    def test_registered_outcome(self):
        self.passes(695, reference_check_agreement=77, computed_executions=84, compared_plan_count=687, incomplete_plan_count=635, late_share_count=6348,
                    live_shortfall_forecast_error=None, trained_policy_saving=None)

    def test_a_replay_by_hand(self):
        data = CASES['buy_in_a_rising_market_at_two_delays']
        self.assertEqual(m.plans(data), {'supplied': [5, 5, 0, 0], 'twap': [3, 3, 2, 2], 'vwap': [2, 2, 2, 4]})
        own = m.replay(data, [5, 5, 0, 0], 1)
        # 5 shares at 102 and 5 at 103, plus 1%, against 1000 at arrival.
        self.assertEqual((own['cash'], own['shortfall'], own['late'], own['missing']), (F('-1035.25'), F('35.25'), 0, 0))
        late = m.replay(data, [5, 5, 0, 0], 4)
        self.assertEqual((late['cash'], late['shortfall'], late['charge'], late['late']), (0, 40, 50, 10))
        # A sale at the bid, with a fee that lowers the proceeds.
        self.assertEqual(m.replay(CASES['sell_in_a_rising_market'], [5, 5, 0, 0], 0)['cash'], F('985.05'))
        self.assertEqual(m.plans(CASES['equal_remainders_take_the_earliest'])['vwap'], [1, 1, 1, 0])

    def test_a_mirror_by_hand(self):
        data = m.mirrored(CASES['buy_in_a_rising_market_at_two_delays'])
        self.assertEqual((data['order']['side'], data['book'][1]['quote']['bidMinor'], data['book'][1]['quote']['askMinor'], data['terminalReferenceMinor']), ('sell', '98', '100', '96'))

    def test_a_grid_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if data['order']['quantity'] == 47 else out, 'status-mismatch-count')

    def test_an_unfinished_order_that_is_called_complete(self):
        self.fails(each_plan(lambda _, plan, __: plan.update(executionStatus='complete')), 'status-mismatch-count')

    def test_delays_in_another_unit_of_time(self):
        self.fails(changed(lambda _, out: [one.update(latencyMs=one['latencyMs'] // 1000) for one in out.get('runs', [])]), 'status-mismatch-count')

    def test_an_even_plan_that_puts_the_rest_at_the_end(self):
        self.fails(changed(lambda _, out: [one['schedules']['twap']['schedule'].reverse() for one in out.get('runs', [])]), 'plan-mismatch-count')

    def test_a_delay_that_is_not_applied(self):
        self.fails(answer_to(lambda data: data.update(latencyBuckets=[0] * len(data['latencyBuckets'])) if len(data['latencyBuckets']) == 1 else None), 'delay-shift-mismatch-count', 'single-delay-mismatch-count')

    def test_shares_of_the_next_bucket_that_are_seen_too_early(self):
        def early(data):
            data['book'] = data['book'][1:] + data['book'][-1:]
        self.fails(answer_to(early), 'fill-mismatch-count', 'cash-mismatch-count', 'shortfall-mismatch-count')

    def test_a_limit_that_is_not_applied(self):
        def much(data):
            for state in data['book']:
                if state['quote']:
                    state['quote'].update(bidShares=10 ** 6, askShares=10 ** 6)
        for name, change in {'size on offer': much, 'share of volume': lambda d: d.update(participationCap='1'), 'position': lambda d: d['position'].update(minimumShares=-10 ** 6, maximumShares=10 ** 6)}.items():
            with self.subTest(limit=name):
                self.fails(answer_to(change), 'limit-mismatch-count', 'fill-mismatch-count')

    def test_a_share_of_volume_that_is_rounded_up(self):
        def edit(data, plan, _):
            for row, state in zip(plan['buckets'], data['book']):
                cap = F(data['participationCap']) * (state['marketVolume'] or 0)
                if row['bindingLimits'] == ['participation'] and cap.denominator > 1:
                    row['filledShares'] += 1
        self.fails(each_plan(edit), 'limit-mismatch-count', 'fill-mismatch-count')

    def test_a_missing_quote_that_gives_no_reason(self):
        self.fails(each_plan(lambda _, plan, __: [row.update(bindingLimits=[why for why in row['bindingLimits'] if why != 'missing_quote']) for row in plan['buckets']]), 'limit-mismatch-count')

    def test_cancelled_shares_that_are_not_shown(self):
        self.fails(each_plan(lambda _, plan, __: [row.update(cancelledIocShares=0) for row in plan['buckets']]), 'fill-mismatch-count')

    def test_late_shares_that_are_not_shown(self):
        self.fails(each_plan(lambda _, plan, __: plan.update(expiredInTransitShares=0)), 'fill-mismatch-count')

    def test_fills_at_the_middle_price(self):
        self.fails(each_plan(lambda _, plan, __: add(plan, 'netCashMinor', m.exact(plan['quotedSpreadCostMinor']))), 'cash-mismatch-count')

    def test_a_fee_that_is_rounded_to_a_whole_unit(self):
        self.fails(each_plan(lambda _, plan, __: plan.update(feesMinor=fraction(round(m.exact(plan['feesMinor']))))), 'cash-mismatch-count', 'shortfall-mismatch-count')

    def test_missing_shares_that_cost_nothing(self):
        def edit(_, plan, __):
            plan.update(opportunityCostMinor=fraction(0), totalShortfallMinor=plan['executionShortfallMinor'])
        self.fails(each_plan(edit), 'shortfall-mismatch-count')

    def test_a_charge_that_is_hidden_in_the_shortfall(self):
        self.fails(each_plan(lambda _, plan, __: add(plan, 'totalShortfallMinor', m.exact(plan['completionPenaltyMinor']))), 'shortfall-mismatch-count')

    def test_a_reward_per_filled_share(self):
        def edit(data, plan, _):
            if plan['filledShares']:
                plan['rewardBps'] = fraction(m.exact(plan['rewardBps']) * data['order']['quantity'] / plan['filledShares'])
        self.fails(each_plan(edit), 'shortfall-mismatch-count')

    def test_a_sale_with_the_sign_of_a_purchase(self):
        def edit(data, plan, _):
            if data['order']['side'] == 'sell':
                plan['marketMovementMinor'] = fraction(-m.exact(plan['marketMovementMinor']))
        self.fails(each_plan(edit), 'shortfall-mismatch-count', 'mirror-mismatch-count')

    def test_a_fixed_fee_in_one_currency(self):
        self.fails(each_plan(lambda _, plan, __: add(plan, 'feesMinor', 25)), 'currency-scale-mismatch-count', 'cash-mismatch-count')

    def test_a_delay_that_disturbs_the_next_one(self):
        def edit(_, out):
            if len(out.get('runs', [])) > 1:
                add(out['runs'][1]['schedules']['supplied'], 'feesMinor', 1)
        self.fails(changed(edit), 'single-delay-mismatch-count')

    def test_more_room_that_fills_less(self):
        def edit(data, plan, _):
            if data['book'][0]['marketVolume'] in (190, 128, 42, 600):
                plan['buckets'][-1]['cumulativeFilledShares'] = 0
        self.fails(each_plan(edit), 'more-room-loss-count')

    def test_a_refusal_with_another_reason(self):
        self.fails(refused_as_other('CROSSED_BOOK'), 'controlled-refusal-mismatch-count')


if __name__ == '__main__':
    unittest.main()
