"""GF-M14: the registered outcome, the routes by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.payment_router import recommend_route
from gefi_quant.reference_common import NumericalError
from gfm_measures import gf_m14 as m
from wrong_engine import WrongEngineCase, changed

ROOT = Path(__file__).parents[2]
STUDY = json.loads((ROOT / 'services/quant-engine/tests/reference_studies/payment-router-hand-2026-12-28-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}
GRID = json.loads((ROOT / 'evaluation/gfm_protocols/plans/GF-M14.json').read_text())['population']['perturbationGrid']


def each(edit, *kinds):
    """change every route of the given kinds"""
    return changed(lambda data, out: [edit(route) for kind in kinds or ('feasibleRoutes', 'rejectedRoutes') for route in out.get(kind, [])])


def answer_to(change):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if 'feasibleRoutes' not in out:
            return out
        other = deepcopy(data)
        change(other)
        try:
            return {**recommend_route(other), **{k: out[k] for k in ('configurationSha256', 'objective', 'deadline')}, 'search': {**out['search']}}
        except NumericalError:
            return out
    return corrupt


class GfM14Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M14'

    def test_registered_outcome(self):
        self.passes(186, reference_check_agreement=69, computed_executions=67, compared_route_count=437, possible_route_count=71, stopped_search_count=19, real_cost_saving=None)

    def test_a_route_by_hand(self):
        routes = m.all_routes(CASES['two_steps_beat_the_direct_route'])
        self.assertEqual([[s['hopId'] for s in route] for route in routes], [['direct'], ['first', 'second']])
        two = m.follow(CASES['two_steps_beat_the_direct_route'], routes[1])
        self.assertEqual((two['landed'], two['cost'], two['minutes'], two['fees']), (90568, -568, 90, {'USD': '200', 'GBP': '140'}))
        self.assertEqual([m.pair('0.0005'), m.pair('150.555'), m.pair('3')], [(5, 10000), (150555, 1000), (3, 1)])

    def test_the_study_and_the_grid_reach_every_reason(self):
        inputs = [CASES[name] for name in CASES if not name.endswith(('_rejected', '_blocked'))]
        inputs += [m.grid_input(inputs[0], GRID, network, amount, GRID['searches'][1], wish) for network in GRID['networks'] for amount in GRID['amounts'] for wish in GRID['wishes']]
        self.assertEqual({row['reason'] for data in inputs for route in m.all_routes(data) for row in m.follow(data, route)['against']},
                         {'hop_unavailable', 'ineligible_compliance', 'ineligible_sanctions', 'missed_cutoff', 'no_quote', 'quote_withheld_after_request', 'expired_quote', 'insufficient_liquidity', 'fees_exceed_amount', 'misses_deadline'})

    def test_a_grid_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if data['payment']['amountMinor'] == '777' else out, 'status-mismatch-count')

    def test_an_answer_for_another_payment(self):
        self.fails(changed(lambda _, out: 'paymentId' in out and out.update(paymentId='other')), 'status-mismatch-count')

    def test_a_search_with_one_step_less(self):
        self.fails(answer_to(lambda data: data['search'].update(maxHops=max(1, data['search']['maxHops'] - 1))), 'route-mismatch-count')

    def test_a_stopped_search_that_calls_itself_complete(self):
        self.fails(changed(lambda _, out: 'search' in out and out['search'].update(searchExhaustive=True)), 'route-mismatch-count')

    def test_a_fee_that_is_rounded_down(self):
        def edit(route):
            for leg in route['hops']:
                if leg['feeMinor'] is not None:
                    leg['feeMinor'] = str(int(leg['feeMinor']) - 1)
        self.fails(each(edit), 'amount-mismatch-count')

    def test_a_rate_that_is_used_the_wrong_way_round(self):
        def change(data):
            for step in data['hops']:
                quote = step['fxQuote']
                if quote:
                    quote['baseCurrency'], quote['quoteCurrency'] = quote['quoteCurrency'], quote['baseCurrency']
        self.fails(answer_to(change), 'amount-mismatch-count', 'cost-mismatch-count')

    def test_a_step_that_takes_no_time(self):
        self.fails(answer_to(lambda data: [step.update(settlementMinutes=0) for step in data['hops']]), 'time-mismatch-count')

    def test_a_reason_that_is_not_told(self):
        self.fails(each(lambda route: route.update(rejectionReasons=route['rejectionReasons'][:1]), 'rejectedRoutes'), 'reason-mismatch-count')

    def test_a_quote_that_is_used_after_its_end(self):
        def change(data):
            for step in data['hops']:
                if step['fxQuote']:
                    step['fxQuote']['expiresAt'] = '2030-01-01T00:00:00Z'
        self.fails(answer_to(change), 'reason-mismatch-count', 'route-mismatch-count')

    def test_a_cost_that_leaves_out_the_rate(self):
        self.fails(each(lambda route: route.update(totalCostDestinationMinor={'numerator': '0', 'denominator': '1'}), 'feasibleRoutes'), 'cost-mismatch-count')

    def test_the_other_objective(self):
        self.fails(answer_to(lambda data: data.update(objective='min_cost' if data['objective'] == 'earliest_arrival' else 'earliest_arrival')), 'order-mismatch-count')

    def test_a_recommended_route_that_is_not_the_first(self):
        self.fails(changed(lambda _, out: len(out.get('feasibleRoutes', [])) > 1 and out.update(recommendedRoute=out['feasibleRoutes'][-1])), 'order-mismatch-count')

    def test_an_answer_that_depends_on_the_order_of_the_file(self):
        self.fails(changed(lambda data, out: 'paymentId' in out and out.update(paymentInitiation=data['hops'][0]['hopId'])), 'list-order-mismatch-count')

    def test_a_closed_step_that_counts(self):
        def corrupt(data, out):
            return recommend_route({**data, 'hops': [{**step, 'available': True} if step['hopId'] == 'closed' else step for step in data['hops']]}) if any(s['hopId'] == 'closed' for s in data['hops'][-1:]) and 'feasibleRoutes' in out else out
        self.fails(corrupt, 'closed-step-mismatch-count')

    def test_every_refusal_is_checked(self):
        other = self.fails(lambda _, out: {'errorCode': 'OTHER', 'field': 'x'} if 'errorCode' in out else out, 'controlled-refusal-mismatch-count')
        self.assertEqual(other['controlled-refusal-mismatch-count'], len(GRID['refusals']))


if __name__ == '__main__':
    unittest.main()
