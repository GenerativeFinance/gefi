"""payment-router-fee-tiers-1.0.0 against the preregistered synthetic fixture payment-fee-tiers-v1.

The fixture was derived by hand (pure Fraction arithmetic, no GeFi import) and committed before this producer.
Its bytes are pinned here, so a changed expectation fails before any comparison is made.
"""
import copy
import hashlib
import json
import unittest
from fractions import Fraction as F
from pathlib import Path

from gefi_quant import payment_router
from gefi_quant.cash import NumericalError
from gefi_quant.payment_router_tiers import VERSION, recommend_route

FIXTURE = Path(__file__).parent / 'fixtures' / 'payment-fee-tiers-v1.json'
FIXTURE_SHA256 = 'dbece333c6902024d9cd7fa046048057d518e1d4c2ca5bcd2b68870e23cda7ad'

# Recorded at the first run and kept visible instead of editing the committed fixture: the fixture's own hop
# default cutoffTime 23:59 precedes its 23:59:59 request, so the unchanged payment-router-1.0.0 cutoff rule adds
# missed_cutoff beside the preregistered reason. The schedule-window rule itself is still isolated by
# schedule-effective-from-edge and schedule-expired-at-edge.
FIRST_RUN_DEVIATIONS = {'schedule-not-yet-effective': {('H1', 'missed_cutoff')}}


def load():
    raw = FIXTURE.read_bytes()
    if hashlib.sha256(raw).hexdigest() != FIXTURE_SHA256:
        raise AssertionError('preregistered fixture bytes changed')
    return json.loads(raw)


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def hop(hop_id, frm, to, fc, tc, schedule, quote, defaults):
    return {'hopId': hop_id, 'provider': 'synthetic-' + hop_id, 'fromNode': frm, 'toNode': to, 'fromCurrency': fc,
            'toCurrency': tc, 'feeSchedule': copy.deepcopy(schedule), 'fxQuote': copy.deepcopy(quote), **defaults}


def request(fx, case):
    base, mutation = fx['base'], case.get('mutation') or {}
    defaults = base['hopDefaults']
    quote = dict(base['quote'])
    if 'quoteQuotedAt' in mutation:
        quote['quotedAt'] = mutation['quoteQuotedAt']
    if 'quoteExpiresAt' in mutation:
        quote['expiresAt'] = mutation['quoteExpiresAt']
    s1, s2 = copy.deepcopy(base['schedules']['S1']), base['schedules']['S2']
    if mutation.get('boundedTop'):
        s1['tiers'] = s1['tiers'][:2]
    if case['shape'] == 'direct':
        h1 = hop('H1', 'US-BANK', 'EU-BANK', 'USD', 'EUR', s1, quote, defaults)
        if 'feeSchedule' in mutation:
            h1['feeSchedule'] = mutation['feeSchedule']
        if 'fxQuote' in mutation:
            h1['fxQuote'] = mutation['fxQuote']
        hops = [h1]
    else:
        hops = [hop('H2', 'US-BANK', 'HUB', 'USD', 'EUR', s1, quote, defaults),
                hop('H3', 'HUB', 'EU-BANK', 'EUR', 'EUR', s2, None, defaults)]
    return {'payment': {'paymentId': 'pay-' + case['id'], 'sourceNode': 'US-BANK', 'destinationNode': 'EU-BANK',
                        'sourceCurrency': 'USD', 'destinationCurrency': 'EUR', 'amountMinor': case['amountMinor'],
                        'referenceRate': base['referenceRate'], 'requestTime': mutation.get('requestTime', base['requestTime']),
                        'deadline': None},
            'currencies': dict(base['currencies']), 'hops': hops, 'search': {'maxHops': 3, 'maxPaths': 10},
            'objective': 'min_cost', 'requestedAssurance': 'none'}


class PaymentRouterTierTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fx = load()

    def test_fixture_was_declared_before_the_producer(self):
        self.assertTrue(self.fx['declaredBeforeImplementation'])
        self.assertEqual(self.fx['producerVersion'], VERSION)
        self.assertEqual(len(self.fx['cases']), 19)

    def test_every_preregistered_case(self):
        for case in self.fx['cases']:
            with self.subTest(case=case['id']):
                out = recommend_route(request(self.fx, case))
                exp = case['expected']
                self.assertEqual(out['result'], exp['result'])
                if exp['result'] == 'no_feasible_route':
                    self.assertIsNone(out['recommendedRoute'])
                    got = {(r['hopId'], r['reason']) for route in out['rejectedRoutes'] for r in route['rejectionReasons']}
                    expected = {tuple(x) for x in exp['rejectionReasons']}
                    self.assertEqual(got, expected | FIRST_RUN_DEVIATIONS.get(case['id'], set()))
                    legs = {leg['hopId']: leg for route in out['rejectedRoutes'] for leg in route['hops']}
                else:
                    route = out['recommendedRoute']
                    self.assertEqual(route['routeId'], exp['routeId'])
                    self.assertEqual(route['landedAmountMinor'], exp['landedAmountMinor'])
                    if 'totalCostDestinationMinor' in exp:
                        self.assertEqual(fr(route['totalCostDestinationMinor']), F(*exp['totalCostDestinationMinor']))
                    legs = {leg['hopId']: leg for leg in route['hops']}
                for want in exp.get('hops', []):
                    leg = legs[want['hopId']]
                    self.assertEqual(leg['feeTier']['tierIndex'], want['tierIndex'])
                    for key in ('feeMinor', 'netMinor', 'amountOutMinor'):
                        if key in want:
                            self.assertEqual(leg[key], want[key], key)
                    for key in ('percentageFeeExactMinor', 'fxRoundingResidualMinor'):
                        if key in want:
                            self.assertEqual(fr(leg[key] if key != 'percentageFeeExactMinor' else leg['feeTier'][key]),
                                             F(*want[key]), key)

    def test_fee_and_net_conserve_the_amount_on_every_priced_hop(self):
        for case in self.fx['cases']:
            out = recommend_route(request(self.fx, case))
            for route in out['feasibleRoutes'] + out['rejectedRoutes']:
                for leg in route['hops']:
                    if leg['feeMinor'] is not None:
                        self.assertEqual(int(leg['feeMinor']) + int(leg['netMinor']), int(leg['amountInMinor']))

    def test_tier_and_schedule_identity_are_reported(self):
        case = next(c for c in self.fx['cases'] if c['id'] == 'tier1-lower-edge')
        out = recommend_route(request(self.fx, case))
        tier = out['recommendedRoute']['hops'][0]['feeTier']
        self.assertEqual((tier['scheduleId'], tier['scheduleVersion'], tier['sourceId']),
                         ('synthetic-usd-eur-rail', 'v1', 'synthetic-preregistered-schedule'))
        self.assertEqual((tier['lowerMinor'], tier['upperMinor'], tier['fixedFeeMinor'], tier['percentageFee']),
                         ('100001', '1000000', '100', '0.0015'))
        self.assertEqual(out['modelVersion'], VERSION)
        self.assertEqual(out['baseProducerVersion'], payment_router.VERSION)
        self.assertEqual(out['feeModel'], 'versioned_tier_schedule_half_even')
        self.assertEqual(out['paymentInitiation'], 'not_supported_recommendation_only')

    def test_a_recommendation_is_fixed_by_its_request_time_and_stays_historical(self):
        case = next(c for c in self.fx['cases'] if c['id'] == 'tier1-lower-edge')
        req = request(self.fx, case)
        first = recommend_route(req)
        frozen = copy.deepcopy(first)
        # No wall clock is read: the same request recomputed later is the same recommendation.
        self.assertEqual(recommend_route(copy.deepcopy(req)), frozen)
        self.assertEqual(first['result'], 'route_recommended')
        expiry = first['recommendedRoute']['earliestQuoteExpiry']
        self.assertGreater(expiry, first['requestTime'])
        # Requested at the reported expiry, the same payment is a new request: the quote is expired and nothing is
        # recommended. The earlier recommendation is neither revised nor relabelled.
        later = copy.deepcopy(req)
        later['payment']['requestTime'] = expiry
        stale = recommend_route(later)
        self.assertEqual((stale['result'], stale['recommendedRoute'], stale['requestTime']), ('no_feasible_route', None, expiry))
        self.assertIn({'hopId': 'H1', 'reason': 'expired_quote'}, stale['rejectedRoutes'][0]['rejectionReasons'])
        self.assertNotEqual(stale['configurationSha256'], first['configurationSha256'])
        self.assertEqual(first, frozen)
        self.assertEqual(first['paymentInitiation'], 'not_supported_recommendation_only')

    def test_one_tier_schedule_reconciles_with_payment_router_1_0_0(self):
        """Same rate basis as the declared base producer (#1076); only the percentage-fee rounding differs.

        payment-router-1.0.0 rounds the percentage fee up (ceil, against the payer). This producer rounds it
        half-even. With a whole percentage fee both give the same route; otherwise the fee differs by the rounding
        alone and the landed amount follows net x rate in both. The choice between them stays with the #127 owner.
        """
        case = next(c for c in self.fx['cases'] if c['id'] == 'tier0-upper-edge')
        tier = {'lowerMinor': '1', 'upperMinor': None, 'fixedFeeMinor': '50', 'percentageFee': '0.001'}
        # amount -> exact pct fee: whole, below half, exact half (ties to even 2), above half
        for amount, ceil_fee, even_fee in (('2000', 52, 52), ('1200', 52, 51), ('2500', 53, 52), ('1700', 52, 52)):
            with self.subTest(amount=amount):
                tiered = request(self.fx, dict(case, amountMinor=amount))
                tiered['hops'][0]['feeSchedule']['tiers'] = [dict(tier)]
                plain = copy.deepcopy(tiered)
                plain['hops'][0].pop('feeSchedule')
                plain['hops'][0].update(fixedFeeMinor=tier['fixedFeeMinor'], percentageFee=tier['percentageFee'])
                ours, base = (r['recommendedRoute']['hops'][0] for r in (recommend_route(tiered), payment_router.recommend_route(plain)))
                self.assertEqual((int(base['feeMinor']), int(ours['feeMinor'])), (ceil_fee, even_fee))
                self.assertEqual(ours['quote']['effectiveRate'], base['quote']['effectiveRate'])
                for leg in (ours, base):
                    net = int(amount) - int(leg['feeMinor'])
                    self.assertEqual(int(leg['netMinor']), net)
                    exact = F(net) * F(9, 10)
                    self.assertEqual(F(int(leg['amountOutMinor'])) + fr(leg['fxRoundingResidualMinor']), exact)
                if ceil_fee == even_fee:
                    self.assertEqual({k: ours[k] for k in base}, base)

    def test_invalid_schedules_raise_specific_codes(self):
        case = next(c for c in self.fx['cases'] if c['id'] == 'tier0-upper-edge')
        edits = [
            (lambda s: s['tiers'][1].update(lowerMinor='100002'), 'TIER_CONTIGUITY'),
            (lambda s: s['tiers'][0].update(lowerMinor='0'), 'TIER_CONTIGUITY'),
            (lambda s: s['tiers'][0].update(upperMinor=None), 'TIER_CONTIGUITY'),
            (lambda s: s['tiers'][1].update(upperMinor='100000'), 'TIER_BOUNDS'),
            (lambda s: s['tiers'][0].update(percentageFee='1'), 'FEE_RANGE'),
            (lambda s: s.update(tiers=[]), 'TIER_COUNT'),
            (lambda s: s.update(effectiveTo=s['effectiveFrom']), 'SCHEDULE_WINDOW'),
        ]
        for edit, code in edits:
            with self.subTest(code=code):
                c = request(self.fx, case)
                edit(c['hops'][0]['feeSchedule'])
                with self.assertRaises(NumericalError) as raised:
                    recommend_route(c)
                self.assertEqual(raised.exception.code, code)

    def test_proof_required_is_blocked(self):
        c = request(self.fx, self.fx['cases'][0])
        c['requestedAssurance'] = 'proof_required'
        out = recommend_route(c)
        self.assertEqual(out['computationStatus'], 'blocked')
        self.assertNotIn('recommendedRoute', out)
        self.assertEqual(out['modelVersion'], VERSION)

    def test_flat_fee_producer_is_unchanged(self):
        self.assertEqual(payment_router.VERSION, 'payment-router-1.0.0')


if __name__ == '__main__':
    unittest.main()
