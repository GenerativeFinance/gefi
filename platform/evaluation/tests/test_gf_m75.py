"""GF-M75: the registered outcome, small portfolios by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
from fractions import Fraction as F
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from gefi_quant.cash import NumericalError
from gefi_quant.strategy_joint_lots import construct_joint_lots
from gfm_measures import gf_m75 as m
import wrong_engine
from wrong_engine import WrongEngineCase, fraction, refused_as_other

STUDY = json.loads((Path(__file__).parents[2] / 'services/quant-engine/tests/reference_studies/strategy-joint-lots-2026-12-27-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}


LISTED, ANSWERED, listing = {}, {}, m.listing


def once(kept, function, data):
    key = json.dumps(data, sort_keys=True)
    if key not in kept:
        kept[key] = function(deepcopy(data))
    return kept[key]


def answer(data):
    try:
        return construct_joint_lots(data)
    except NumericalError as error:
        return {'errorCode': error.code, 'field': error.field}


def positions(edit):
    """a fault in answers that propose positions"""
    return wrong_engine.changed(lambda data, out: edit(data, out) if out.get('targets') else None)


def answer_to(change):
    """the engine answers another question than the one it was asked, for portfolios of one or two assets to save time"""
    def corrupt(data, out):
        if out.get('computationStatus') not in ('computed', 'infeasible') or len(data['construction']['portfolio']['positions']) > 2:
            return out
        other = deepcopy(data)
        change(other)
        return deepcopy(once(ANSWERED, answer, other))
    return corrupt


def add(row, key, amount):
    row[key] = fraction(m.exact(row[key]) + amount)


class GfM75Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M75'

    def setUp(self):
        # The right listing is the same for every fault, so it is calculated once.
        keep = patch.object(m, 'listing', lambda data: once(LISTED, listing, data))
        keep.start()
        self.addCleanup(keep.stop)

    def test_registered_outcome(self):
        self.passes(993, reference_check_agreement=63, computed_executions=182, infeasible_executions=8, listed_set_count=56972, frozen_position_count=99, realised_net_return=None, signal_forecast_error=None)

    def test_costs_by_hand(self):
        model = {'tiers': [{'upToParticipation': '0.1', 'marginalRate': '0.001'}, {'upToParticipation': None, 'marginalRate': '0.01'}], 'impactCoefficient': '0.02'}
        # 10 shares at 0.1% and 30 at 1% of 10,000 each, then 0.02 * 10,000 * 40 * 40 / 100.
        self.assertEqual(m.cost(40, 10000, 100, model), (3100, 3200))
        self.assertEqual(m.cost(0, 10000, 100, model), (0, 0))

    def test_a_listing_by_hand(self):
        own = m.listing(CASES['two_assets_and_a_gross_limit'])
        self.assertEqual((own['count'], own['allowed'], own['rejected']['gross']), (25, 22, 3))
        self.assertEqual([c[0] for c in own['best']['chosen']], [40, 40])
        self.assertEqual((own['best']['objective']['net'], own['best']['fees']), (F(36, 1000), 6000))
        # Equal results: the first list of shares in order. No reason to trade: the holding.
        self.assertEqual([c[0] for c in m.listing(CASES['equal_assets_take_the_first_in_order'])['best']['chosen']], [0, 10])
        self.assertEqual([c[0] for c in m.listing(CASES['no_reason_to_trade_keeps_the_holding'])['best']['chosen']], [20, 10])

    def test_a_grid_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if data['construction']['portfolio']['navMinor'] == '777770' else out, 'status-mismatch-count')

    def test_an_infeasible_portfolio_that_is_called_unavailable(self):
        self.fails(wrong_engine.changed(lambda _, out: out.update(computationStatus='unavailable') if out['computationStatus'] == 'infeasible' else None), 'status-mismatch-count')

    def test_an_old_signal_that_is_used(self):
        self.fails(answer_to(lambda data: data['construction']['signalPolicy'].update(maxSignalAgeDays=30)), 'eligibility-mismatch-count', 'target-mismatch-count')

    def test_a_signal_for_another_period_that_is_used(self):
        self.fails(answer_to(lambda data: [row.update(horizonDays=30) for row in data['construction']['signals']]), 'eligibility-mismatch-count')

    def test_risk_that_ignores_how_assets_move_together(self):
        def alone(data):
            table = data['covarianceModel']['covariance']
            data['covarianceModel']['covariance'] = [[v if i == j else '0' for j, v in enumerate(row)] for i, row in enumerate(table)]
        self.fails(answer_to(alone), 'target-mismatch-count', 'objective-mismatch-count')

    def test_a_search_that_does_not_know_the_cost(self):
        def free(data):
            data['convexCostModel'].update(tiers=[{'upToParticipation': None, 'marginalRate': '0'}], impactCoefficient='0')
        self.fails(answer_to(free), 'target-mismatch-count', 'cost-mismatch-count')

    def test_an_odd_holding_that_may_not_stay(self):
        self.fails(answer_to(lambda data: [row.update(currentShares='0') for row in data['construction']['portfolio']['positions'] if int(row['currentShares']) % row['lotSize']]),
                   'search-count-mismatch-count', 'target-mismatch-count')

    def test_equal_results_that_take_the_last_in_order(self):
        def swap(_, out):
            first, last = out['targets'][0], out['targets'][-1]
            if first['assetId'] == 'twin-a':
                for key in ('targetShares', 'tradeShares'):
                    first[key], last[key] = last[key], first[key]
        self.fails(positions(swap), 'target-mismatch-count')

    def test_a_cost_that_is_charged_twice(self):
        self.fails(positions(lambda _, out: out['constraints'].update(costChargedMinor=out['costs']['costChargedMinor'])), 'cost-mismatch-count')

    def test_cash_before_costs_that_is_shown_as_after(self):
        self.fails(positions(lambda _, out: out['objective'].update(postCostCashMinor=out['objective']['preCostCashMinor'])), 'objective-mismatch-count')

    def test_turnover_that_counts_both_sides(self):
        self.fails(positions(lambda _, out: out['objective'].update(oneWayTurnover=fraction(2 * m.exact(out['objective']['oneWayTurnover'])))), 'objective-mismatch-count')

    def test_a_limit_that_is_not_applied(self):
        for name, change in {'gross': lambda d: (d['construction'].update(targetGross='4'), d['construction']['constraints'].update(maxGross='4')),
                             'net': lambda d: d['construction']['constraints'].update(minNet='-4', maxNet='4'),
                             'turnover': lambda d: d['jointPolicy'].update(maxOneWayTurnover='4'), 'cash': lambda d: d['jointPolicy'].update(minPostCostCashMinor='-1000000000'),
                             'trade': lambda d: d['jointPolicy'].update(maxTradeShares={k: str(int(v) + 10) for k, v in d['jointPolicy']['maxTradeShares'].items()})}.items():
            with self.subTest(limit=name):
                self.fails(answer_to(change), 'residual-mismatch-count', 'search-count-mismatch-count')

    def test_room_that_is_rounded(self):
        self.fails(positions(lambda _, out: out['constraints']['residuals'].update(turnoverSlack=fraction(round(m.exact(out['constraints']['residuals']['turnoverSlack']), 6)))), 'residual-mismatch-count')

    def test_a_rejected_set_that_is_not_counted(self):
        self.fails(wrong_engine.changed(lambda _, out: out['search']['rejections'].update(net=max(0, out['search']['rejections']['net'] - 1)) if 'search' in out else None), 'search-count-mismatch-count')

    def test_a_fixed_fee_in_one_currency(self):
        self.fails(positions(lambda _, out: add(out['costs'], 'costChargedMinor', 25)), 'cost-mismatch-count', 'currency-scale-mismatch-count')

    def test_a_fee_for_every_share(self):
        self.fails(positions(lambda _, out: add(out['costs'], 'costChargedMinor', sum(abs(row['tradeShares']) for row in out['targets']))), 'share-split-mismatch-count')

    def test_a_result_that_depends_on_the_first_asset(self):
        def edit(data, out):
            add(out['objective'], 'net', F(data['construction']['portfolio']['positions'][0]['lotSize'], 10 ** 6))
        self.fails(positions(edit), 'asset-order-dependence-count')

    def test_wider_limits_that_lose_a_better_set(self):
        def edit(data, out):
            if data['construction']['targetGross'] == '4':
                add(out['objective'], 'net', F(-1, 10))
        self.fails(positions(edit), 'wider-limit-loss-count')

    def test_a_refusal_with_another_reason(self):
        self.fails(refused_as_other('COVARIANCE_NOT_PSD'), 'controlled-refusal-mismatch-count')


if __name__ == '__main__':
    unittest.main()
