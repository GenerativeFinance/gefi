"""payment-router-1.1.0 (#127) gives the answer of 1.0.0, also where 1.0.0 never answers."""
import copy
import json
from pathlib import Path
import random
import unittest

from gefi_quant import payment_router as first
from gefi_quant import payment_router_110 as engine
from gefi_quant.cash import NumericalError

CASES = json.loads((Path(__file__).parent / 'reference_studies/payment-router-hand-2026-12-28-inputs.json').read_text())['cases']
BASE = CASES[0]['input']


def leg(name, start, end, paid='USD', received='USD'):
    return {**copy.deepcopy(BASE['hops'][0]), 'hopId': name, 'fromNode': start, 'toNode': end, 'fromCurrency': paid, 'toCurrency': received, 'fxQuote': None}


def request(legs, most_legs=6, most_routes=10_000):
    data = copy.deepcopy(BASE)
    data['payment'].update(sourceNode='start', destinationNode='end', sourceCurrency='USD', destinationCurrency='USD', referenceRate='1', deadline=None)
    return {**data, 'hops': legs, 'search': {'maxHops': most_legs, 'maxPaths': most_routes}}


def answer(module, data):
    try:
        out = module.recommend_route(copy.deepcopy(data))
    except NumericalError as error:
        return error.code, error.field
    return {key: value for key, value in out.items() if key != 'modelVersion'}


class PaymentRouter110(unittest.TestCase):
    def test_every_frozen_case_of_the_first_version_has_the_same_answer(self):
        for case in CASES:
            self.assertEqual(answer(engine, case['input']), answer(first, case['input']), case['id'])
        self.assertEqual(engine.recommend_route(BASE)['modelVersion'], 'payment-router-1.1.0')

    def test_random_networks_have_the_same_answer(self):
        rng, routes, stopped, none = random.Random(127), 0, 0, 0
        for _ in range(1500):
            places = ['start', 'end', *'abcd'[:rng.randint(1, 4)]]
            data = request([leg(f'h{i:02d}', *rng.sample(places, 2), rng.choice(('USD', 'USD', 'JPY')), rng.choice(('USD', 'USD', 'JPY'))) for i in range(rng.randint(1, 26))],
                           rng.randint(1, 6), rng.choice((1, 2, 5, 50)))
            expected = answer(first, data)
            self.assertEqual(answer(engine, data), expected)
            routes += expected['search']['candidatesEvaluated']
            stopped += not expected['search']['searchExhaustive']
            none += not expected['search']['candidatesEvaluated']
        self.assertTrue(routes > 1000 and stopped > 100 and none > 100, (routes, stopped, none))

    def test_the_largest_request_with_a_dead_end_is_answered(self):
        # 1.0.0 follows 99 x 99 x 99 x 99 x 99 chains here. Only the direct leg arrives.
        names = ['start', *'abcde']
        legs = [leg(f'h{i}{k:02d}', names[i], names[i + 1]) for i in range(5) for k in range(99)]
        out = engine.recommend_route(request([*legs, leg('direct', 'start', 'end')]))
        self.assertEqual((out['search']['candidatesEvaluated'], out['search']['searchExhaustive'], out['recommendedRoute']['routeId']), (1, True, 'direct'))

    def test_a_way_back_over_a_visited_place_is_no_route(self):
        # Everything behind the hub leads back to it, and a route visits no place twice.
        names = [f'n{i:02d}' for i in range(22)]
        between = [(x, y) for x in names for y in names if x != y]
        legs = [leg('in', 'start', 'hub'), leg('out', 'hub', 'end'), *(leg(f'a{n}', 'hub', n) for n in names), *(leg(f'b{n}', n, 'hub') for n in names)]
        legs += [leg(f'c{i:03d}', *pair) for i, pair in enumerate(between[:500 - len(legs)])]
        out = engine.recommend_route(request(legs))
        self.assertEqual((len(legs), out['search']['candidatesEvaluated'], out['search']['searchExhaustive'], out['recommendedRoute']['routeId']), (500, 1, True, 'in>out'))


if __name__ == '__main__':
    unittest.main()
