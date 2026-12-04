import copy
import unittest
from fractions import Fraction as F
from gefi_quant.payment_router import recommend_route, evaluate_routes
from gefi_quant.cash import NumericalError


def quote(qid, base, quote_ccy, rate, quoted='2026-03-02T08:55:00Z', expires='2026-03-02T12:00:00Z'):
    return {'quoteId': qid, 'baseCurrency': base, 'quoteCurrency': quote_ccy, 'rate': rate, 'quotedAt': quoted, 'expiresAt': expires}


def hop(hid, frm, to, fc, tc, fixed='0', pct='0', fx=None, cutoff='16:00', minutes=60, max_amount=None, **flags):
    return {'hopId': hid, 'provider': 'prov-' + hid, 'fromNode': frm, 'toNode': to, 'fromCurrency': fc, 'toCurrency': tc,
            'fixedFeeMinor': fixed, 'percentageFee': pct, 'fxQuote': fx, 'cutoffTime': cutoff, 'settlementMinutes': minutes,
            'complianceEligible': flags.get('compliance', True), 'sanctionsCleared': flags.get('sanctions', True),
            'available': flags.get('available', True), 'maxAmountMinor': max_amount}


def hops():
    return [hop('H1', 'US-BANK', 'JP-BANK', 'USD', 'JPY', fixed='2500', pct='0.001', minutes=30,
                fx=quote('Q1', 'USD', 'JPY', '149.5', expires='2026-03-02T09:30:00Z')),
            hop('H2', 'US-BANK', 'HUB', 'USD', 'EUR', fixed='500', cutoff='17:00',
                fx=quote('Q2', 'EUR', 'USD', '1.25', expires='2026-03-02T10:00:00Z')),
            hop('H3', 'HUB', 'JP-BANK', 'EUR', 'JPY', pct='0.0005', cutoff='15:00', minutes=120,
                fx=quote('Q3', 'EUR', 'JPY', '187.5', quoted='2026-03-02T08:50:00Z')),
            hop('H4', 'US-BANK', 'HUB', 'USD', 'EUR', sanctions=False,
                fx=quote('Q4', 'USD', 'EUR', '0.81', expires='2026-03-02T09:00:00Z')),
            hop('H5', 'HUB', 'US-BANK', 'EUR', 'USD', fx=quote('Q5', 'EUR', 'USD', '1.2'))]


def config(objective='min_cost', graph=None, deadline=None, max_hops=3, max_paths=50):
    return {'payment': {'paymentId': 'pay-1', 'sourceNode': 'US-BANK', 'destinationNode': 'JP-BANK', 'sourceCurrency': 'USD',
                        'destinationCurrency': 'JPY', 'amountMinor': '1000000', 'referenceRate': '150',
                        'requestTime': '2026-03-02T09:00:00Z', 'deadline': deadline},
            'currencies': {'USD': 2, 'EUR': 2, 'JPY': 0}, 'hops': graph if graph is not None else hops(),
            'search': {'maxHops': max_hops, 'maxPaths': max_paths}, 'objective': objective, 'requestedAssurance': 'none'}


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def edit(c, hop_id, **changes):
    h = next(h for h in c['hops'] if h['hopId'] == hop_id)
    for k, v in changes.items():
        if k.startswith('q_'):
            h['fxQuote'][k[2:]] = v
        else:
            h[k] = v
    return c


class PaymentRouterTests(unittest.TestCase):
    def test_min_cost_ranking_hand_computed(self):
        r = recommend_route(config())
        self.assertEqual(r['result'], 'route_recommended')
        self.assertEqual(r['paymentInitiation'], 'not_supported_recommendation_only')
        self.assertEqual(r['modelVersion'], 'payment-router-1.0.0')
        self.assertEqual(r['experimentStatus'], 'not_run')
        self.assertEqual([x['routeId'] for x in r['feasibleRoutes']], ['H2>H3', 'H1'])
        best, direct = r['feasibleRoutes']
        # H2: fee 500 -> net 999,500 USD minor; inverted EUR/USD 1.25 -> 0.8 EUR per USD -> 799,600 EUR minor.
        # H3: fee ceil(0.0005*799,600 = 399.8) = 400 -> net 799,200; *187.5 JPY/EUR * 10^(0-2) = 1,498,500 JPY.
        self.assertEqual([(h['feeMinor'], h['netMinor'], h['amountOutMinor']) for h in best['hops']],
                         [('500', '999500', '799600'), ('400', '799200', '1498500')])
        # Reference 1,000,000 * 150 / 100 = 1,500,000 JPY -> cost 1,500.
        self.assertEqual(fr(best['totalCostDestinationMinor']), 1500)
        self.assertEqual(best['feesByCurrency'], {'EUR': '400', 'USD': '500'})
        self.assertEqual((best['arrivalTime'], best['elapsedMinutes']), ('2026-03-02T12:00:00Z', 180))
        self.assertEqual(best['earliestQuoteExpiry'], '2026-03-02T10:00:00Z')
        # H1: fee 2,500 + ceil(0.001*1,000,000) = 3,500 -> net 996,500 * 149.5 / 100 = 1,489,767.5
        # -> floor 1,489,767, residual 1/2; cost 1,500,000 - 1,489,767 = 10,233.
        self.assertEqual(direct['landedAmountMinor'], '1489767')
        self.assertEqual(fr(direct['hops'][0]['fxRoundingResidualMinor']), F(1, 2))
        self.assertEqual(fr(direct['totalCostDestinationMinor']), 10233)
        self.assertEqual(r['recommendedRoute']['routeId'], 'H2>H3')
        # H4 is sanctions-ineligible and its quote expired at the request instant; H5 would revisit US-BANK.
        self.assertEqual([x['routeId'] for x in r['rejectedRoutes']], ['H4>H3'])
        self.assertEqual(r['rejectedRoutes'][0]['rejectionReasons'],
                         [{'hopId': 'H4', 'reason': 'ineligible_sanctions'}, {'hopId': 'H4', 'reason': 'expired_quote'}])
        self.assertEqual(r['search']['candidatesEvaluated'], 3)
        self.assertTrue(r['search']['searchExhaustive'])

    def test_earliest_arrival_objective_and_deadline(self):
        r = recommend_route(config(objective='earliest_arrival'))
        # H1 lands at 09:30 versus 12:00 for H2>H3.
        self.assertEqual([x['routeId'] for x in r['feasibleRoutes']], ['H1', 'H2>H3'])
        r = recommend_route(config(deadline='2026-03-02T11:00:00Z'))
        self.assertEqual(r['recommendedRoute']['routeId'], 'H1')
        rej = {x['routeId']: x['rejectionReasons'] for x in r['rejectedRoutes']}
        self.assertEqual(rej['H2>H3'], [{'hopId': None, 'reason': 'misses_deadline'}])

    def test_conversion_direction(self):
        # Inverted quote (EUR base, USD quote) must divide: 999,500 / 1.25 = 799,600, never 999,500 * 1.25.
        leg = recommend_route(config())['feasibleRoutes'][0]['hops'][0]
        self.assertEqual(fr(leg['quote']['effectiveRate']), F(4, 5))
        self.assertEqual(leg['amountOutMinor'], '799600')
        # Stating the same quote in the forward direction (USD base, EUR quote 0.8) gives the identical result.
        c = edit(config(), 'H2', q_baseCurrency='USD', q_quoteCurrency='EUR', q_rate='0.8')
        self.assertEqual(recommend_route(c)['feasibleRoutes'][0]['hops'][0]['amountOutMinor'], '799600')
        c = edit(config(), 'H2', q_baseCurrency='USD', q_quoteCurrency='JPY')
        with self.assertRaises(NumericalError) as e:
            recommend_route(c)
        self.assertEqual(e.exception.code, 'QUOTE_CURRENCY_MISMATCH')

    def test_expired_quote_and_missed_cutoff_rejected(self):
        # H3 starts at 10:00; expiry exactly 10:00 is expired (start >= expiresAt).
        r = recommend_route(edit(config(), 'H3', q_expiresAt='2026-03-02T10:00:00Z'))
        rej = {x['routeId']: x['rejectionReasons'] for x in r['rejectedRoutes']}
        self.assertEqual(rej['H2>H3'], [{'hopId': 'H3', 'reason': 'expired_quote'}])
        self.assertEqual(r['recommendedRoute']['routeId'], 'H1')
        r = recommend_route(edit(config(), 'H3', cutoffTime='09:59'))
        rej = {x['routeId']: x['rejectionReasons'] for x in r['rejectedRoutes']}
        self.assertEqual(rej['H2>H3'], [{'hopId': 'H3', 'reason': 'missed_cutoff'}])
        # Exactly at the cut-off is accepted.
        r = recommend_route(edit(config(), 'H3', cutoffTime='10:00'))
        self.assertEqual(r['recommendedRoute']['routeId'], 'H2>H3')

    def test_future_quote_withheld_and_liquidity_outage(self):
        c = edit(config(), 'H1', q_quotedAt='2026-03-02T09:05:00Z')
        c = edit(c, 'H2', maxAmountMinor='500000')
        r = recommend_route(c)
        self.assertEqual(r['withheldQuotes'], {'count': 1, 'quoteIds': ['Q1']})
        rej = {x['routeId']: [y['reason'] for y in x['rejectionReasons']] for x in r['rejectedRoutes']}
        self.assertEqual(rej['H1'], ['quote_withheld_after_request'])
        self.assertEqual(rej['H2>H3'], ['insufficient_liquidity'])
        self.assertEqual(r['result'], 'no_feasible_route')
        self.assertIsNone(r['recommendedRoute'])
        self.assertEqual(r['feasibleRoutes'], [])
        c = edit(config(), 'H1', available=False, complianceEligible=False)
        rej = {x['routeId']: [y['reason'] for y in x['rejectionReasons']] for x in recommend_route(c)['rejectedRoutes']}
        self.assertEqual(rej['H1'], ['hop_unavailable', 'ineligible_compliance'])

    def test_explicit_no_feasible_route_and_fees_exceed(self):
        c = edit(config(), 'H1', fixedFeeMinor='1000000')
        c = edit(c, 'H2', available=False)
        r = recommend_route(c)
        self.assertEqual(r['result'], 'no_feasible_route')
        rej = {x['routeId']: [y['reason'] for y in x['rejectionReasons']] for x in r['rejectedRoutes']}
        self.assertEqual(rej['H1'], ['fees_exceed_amount'])
        # No structural path at all is also an explicit result.
        r = recommend_route(config(graph=[hop('X', 'US-BANK', 'HUB', 'USD', 'USD')]))
        self.assertEqual((r['result'], r['search']['candidatesEvaluated']), ('no_feasible_route', 0))

    def test_bounded_search(self):
        r = recommend_route(config(max_hops=1))
        self.assertEqual((r['search']['candidatesEvaluated'], r['search']['searchExhaustive']), (1, True))
        r = recommend_route(config(max_paths=1))
        self.assertEqual((r['search']['candidatesEvaluated'], r['search']['searchExhaustive']), (1, False))
        self.assertEqual(r['feasibleRoutes'][0]['routeId'], 'H1')
        r = recommend_route(config(max_paths=3))
        self.assertTrue(r['search']['searchExhaustive'])

    def test_amount_conservation_across_amounts(self):
        for amount in (1, 999, 12345, 1000000, 987654321, 10 ** 12 + 7):
            c = config()
            c['payment']['amountMinor'] = str(amount)
            for route in recommend_route(c)['feasibleRoutes']:
                legs = route['hops']
                self.assertEqual(legs[0]['amountInMinor'], str(amount))
                for a, b in zip(legs, legs[1:]):
                    self.assertEqual(a['amountOutMinor'], b['amountInMinor'])
                for leg in legs:
                    self.assertEqual(int(leg['amountInMinor']), int(leg['feeMinor']) + int(leg['netMinor']))
                    rate = fr(leg['quote']['effectiveRate']) if leg['quote'] else 1
                    scale = {('USD', 'EUR'): 1, ('EUR', 'JPY'): F(1, 100), ('USD', 'JPY'): F(1, 100)}[leg['fromCurrency'], leg['toCurrency']]
                    exact = int(leg['netMinor']) * rate * scale
                    self.assertEqual(int(leg['amountOutMinor']) + fr(leg['fxRoundingResidualMinor']), exact)
                    self.assertTrue(0 <= fr(leg['fxRoundingResidualMinor']) < 1)
                self.assertEqual(route['landedAmountMinor'], legs[-1]['amountOutMinor'])

    def test_evaluation_against_cheapest_direct_baseline(self):
        good = config()
        outage = edit(config(), 'H1', available=False)
        broken = edit(edit(config(), 'H1', available=False), 'H3', cutoffTime='08:00')
        domestic = {'payment': {'paymentId': 'pay-d', 'sourceNode': 'US-BANK', 'destinationNode': 'US-B2', 'sourceCurrency': 'USD',
                                'destinationCurrency': 'USD', 'amountMinor': '1000000', 'referenceRate': '1',
                                'requestTime': '2026-03-02T09:00:00Z', 'deadline': None},
                    'currencies': {'USD': 2}, 'hops': [hop('D1', 'US-BANK', 'US-B2', 'USD', 'USD', fixed='100')],
                    'search': {'maxHops': 2, 'maxPaths': 10}, 'objective': 'min_cost', 'requestedAssurance': 'none'}
        c = {'cases': [{'caseId': 'good', 'router': good,
                        'observed': {'routeId': 'H2>H3', 'landedAmountMinor': '1498000', 'arrivedAt': '2026-03-02T12:30:00Z'}},
                       {'caseId': 'outage', 'router': outage,
                        'observed': {'routeId': 'H1', 'landedAmountMinor': '1', 'arrivedAt': '2026-03-02T12:30:00Z'}},
                       {'caseId': 'broken', 'router': broken, 'observed': None},
                       {'caseId': 'domestic', 'router': domestic, 'observed': None}],
             'baseline': 'cheapest_direct', 'requestedAssurance': 'none'}
        before = copy.deepcopy(c)
        r = evaluate_routes(c)
        self.assertEqual(c, before)
        rows = {x['caseId']: x for x in r['cases']}
        # Chosen H2>H3 lands 1,498,500 vs direct H1 1,489,767 -> savings 8,733 JPY; H1 arrives 150 minutes earlier.
        self.assertEqual((rows['good']['savingsDestinationMinor'], rows['good']['arrivalAdvanceMinutes']), ('8733', -150))
        # Observed 1,498,000 at 12:30: landed error 500, 30 minutes late.
        self.assertEqual((rows['good']['landedErrorMinor'], rows['good']['settlementErrorMinutes']), ('500', 30))
        self.assertEqual(rows['outage']['observation'], 'observation_route_mismatch_excluded')
        self.assertIsNone(rows['outage']['baselineRouteId'])
        self.assertIsNone(rows['broken']['chosenRouteId'])
        jpy, usd = r['byDestinationCurrency']['JPY'], r['byDestinationCurrency']['USD']
        self.assertEqual((fr(jpy['routeAvailability']), fr(jpy['baselineAvailability'])), (F(2, 3), F(1, 3)))
        self.assertEqual((fr(jpy['meanSavingsDestinationMinor']), jpy['casesChosenBetter']), (8733, 1))
        self.assertEqual((fr(jpy['meanAbsoluteLandedErrorMinor']), fr(jpy['settlementOnOrBeforePredictedRate'])), (500, 0))
        self.assertEqual(fr(jpy['meanLatenessMinutes']), 30)
        # Domestic: chosen is the direct route itself -> savings 0.
        self.assertEqual((usd['casesEqual'], fr(usd['meanSavingsDestinationMinor'])), (1, 0))
        self.assertEqual(r['selectionLatency'], 'not_measured')

    def test_invalid_inputs_raise_specific_codes(self):
        cases = [(lambda c: c.update(extra=1), 'INPUT_FIELDS'),
                 (lambda c: edit(c, 'H5', toCurrency='EUR'), 'FX_QUOTE_NOT_ALLOWED'),
                 (lambda c: edit(c, 'H1', q_quotedAt='2026-03-02 08:55'), 'INVALID_TIMESTAMP'),
                 (lambda c: edit(c, 'H1', q_expiresAt='2026-03-02T08:00:00Z'), 'QUOTE_WINDOW'),
                 (lambda c: edit(c, 'H1', q_rate='0'), 'NONPOSITIVE_RATE'),
                 (lambda c: edit(c, 'H1', percentageFee='1'), 'FEE_RANGE'),
                 (lambda c: edit(c, 'H1', cutoffTime='24:00'), 'INVALID_TIME'),
                 (lambda c: edit(c, 'H1', available='yes'), 'INVALID_FLAG'),
                 (lambda c: edit(c, 'H2', hopId='H1'), 'DUPLICATE_HOP_ID'),
                 (lambda c: edit(c, 'H1', fromCurrency='GBP'), 'UNDECLARED_CURRENCY'),
                 (lambda c: edit(c, 'H1', fixedFeeMinor='-1'), 'NEGATIVE_DOMAIN'),
                 (lambda c: c['payment'].update(amountMinor='0'), 'NONPOSITIVE_AMOUNT'),
                 (lambda c: c['payment'].update(destinationNode='US-BANK'), 'SAME_ENDPOINT'),
                 (lambda c: c['payment'].update(deadline='2026-03-01T00:00:00Z'), 'DEADLINE_BEFORE_REQUEST'),
                 (lambda c: c.update(objective='cheapest'), 'INVALID_OBJECTIVE'),
                 (lambda c: c['search'].update(maxHops=7), 'INVALID_INTEGER'),
                 (lambda c: c.update(requestedAssurance='maybe'), 'ASSURANCE_POLICY')]
        for mutate, code in cases:
            c = config()
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                recommend_route(c)
            self.assertEqual(e.exception.code, code)
        c = config()
        c['payment'].update(destinationCurrency='USD', referenceRate='1.1')
        with self.assertRaises(NumericalError) as e:
            recommend_route(c)
        self.assertEqual(e.exception.code, 'REFERENCE_RATE_POLICY')
        with self.assertRaises(NumericalError) as e:
            evaluate_routes({'cases': [{'caseId': 'a', 'router': config(), 'observed': None}], 'baseline': 'oracle',
                             'requestedAssurance': 'none'})
        self.assertEqual(e.exception.code, 'BASELINE_POLICY')

    def test_proof_required_blocked(self):
        c = config()
        c['requestedAssurance'] = 'proof_required'
        r = recommend_route(c)
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        self.assertEqual(r['assurance'], 'unsupported_complete_workload')
        e = evaluate_routes({'cases': [], 'baseline': 'cheapest_direct', 'requestedAssurance': 'proof_required'})
        self.assertEqual(e['code'], 'UNSUPPORTED_CAPABILITY')

    def test_inputs_not_mutated_and_hop_order_independent(self):
        c = config()
        before = copy.deepcopy(c)
        r1 = recommend_route(c)
        self.assertEqual(c, before)
        shuffled = copy.deepcopy(c)
        shuffled['hops'].reverse()
        r2 = recommend_route(shuffled)
        r1.pop('configurationSha256'), r2.pop('configurationSha256')
        self.assertEqual(r1, r2)


if __name__ == '__main__':
    unittest.main()
