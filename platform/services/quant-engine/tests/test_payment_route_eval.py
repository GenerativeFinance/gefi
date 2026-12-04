import copy
import unittest
from fractions import Fraction as F
from gefi_quant.payment_route_eval import (evaluate_route_availability, evaluate_settlement_calibration,
                                           measure_selection_latency)
from gefi_quant.cash import NumericalError

# Router fixture (same shape as tests/test_payment_router.py). Request 09:00Z. Feasible routes, min_cost order:
# H2>H3 (H2 leg 09:00-10:00, H3 leg 10:00-12:00) then H1 (leg 09:00-09:30). H4>H3 is sanctions-ineligible.


def quote(qid, base, quote_ccy, rate, quoted='2026-03-02T08:55:00Z', expires='2026-03-02T12:00:00Z'):
    return {'quoteId': qid, 'baseCurrency': base, 'quoteCurrency': quote_ccy, 'rate': rate, 'quotedAt': quoted,
            'expiresAt': expires}


def hop(hid, frm, to, fc, tc, fixed='0', pct='0', fx=None, cutoff='16:00', minutes=60, available=True, sanctions=True):
    return {'hopId': hid, 'provider': 'prov-' + hid, 'fromNode': frm, 'toNode': to, 'fromCurrency': fc, 'toCurrency': tc,
            'fixedFeeMinor': fixed, 'percentageFee': pct, 'fxQuote': fx, 'cutoffTime': cutoff, 'settlementMinutes': minutes,
            'complianceEligible': True, 'sanctionsCleared': sanctions, 'available': available, 'maxAmountMinor': None}


def router(h1_available=True, max_paths=50, payment_id='pay-1'):
    hops = [hop('H1', 'US-BANK', 'JP-BANK', 'USD', 'JPY', fixed='2500', pct='0.001', minutes=30, available=h1_available,
                fx=quote('Q1', 'USD', 'JPY', '149.5', expires='2026-03-02T09:30:00Z')),
            hop('H2', 'US-BANK', 'HUB', 'USD', 'EUR', fixed='500', cutoff='17:00',
                fx=quote('Q2', 'EUR', 'USD', '1.25', expires='2026-03-02T10:00:00Z')),
            hop('H3', 'HUB', 'JP-BANK', 'EUR', 'JPY', pct='0.0005', cutoff='15:00', minutes=120,
                fx=quote('Q3', 'EUR', 'JPY', '187.5', quoted='2026-03-02T08:50:00Z')),
            hop('H4', 'US-BANK', 'HUB', 'USD', 'EUR', sanctions=False,
                fx=quote('Q4', 'USD', 'EUR', '0.81', expires='2026-03-02T09:00:00Z'))]
    return {'payment': {'paymentId': payment_id, 'sourceNode': 'US-BANK', 'destinationNode': 'JP-BANK',
                        'sourceCurrency': 'USD', 'destinationCurrency': 'JPY', 'amountMinor': '1000000',
                        'referenceRate': '150', 'requestTime': '2026-03-02T09:00:00Z', 'deadline': None},
            'currencies': {'USD': 2, 'EUR': 2, 'JPY': 0}, 'hops': hops,
            'search': {'maxHops': 3, 'maxPaths': max_paths}, 'objective': 'min_cost', 'requestedAssurance': 'none'}


def outage(oid, kind, target, start, end):
    return {'outageId': oid, 'targetKind': kind, 'target': target, 'startsAt': start, 'endsAt': end}


def availability_config():
    return {'cases': [{'caseId': 'A', 'corridorId': 'US-JP', 'router': router()},
                      {'caseId': 'B', 'corridorId': 'US-JP', 'router': router(h1_available=False)},
                      {'caseId': 'D', 'corridorId': 'US-JP-X', 'router': router(h1_available=False, max_paths=1)}],
            'outages': [outage('O1', 'provider', 'prov-H2', '2026-03-02T09:30:00Z', '2026-03-02T09:45:00Z')],
            'requestedAssurance': 'none'}


def interval(pid, cid, earliest, latest, declared='2026-03-02T09:00:00Z'):
    return {'paymentId': pid, 'corridorId': cid, 'requestTime': '2026-03-02T09:00:00Z', 'declaredAt': declared,
            'earliestSettlement': earliest, 'latestSettlement': latest}


def settled(pid, t):
    return {'paymentId': pid, 'settledAt': t}


T = '2026-03-02T'


def settlement_config():
    return {'intervals': [interval('P1', 'C1', T + '10:00:00Z', T + '12:00:00Z'),
                          interval('P2', 'C1', T + '10:00:00Z', T + '12:00:00Z'),
                          interval('P3', 'C1', T + '10:00:00Z', T + '12:00:00Z'),
                          interval('P4', 'C1', T + '10:00:00Z', T + '12:00:00Z'),
                          interval('P5', 'C1', T + '10:00:00Z', T + '12:00:00Z', declared=T + '09:00:01Z'),
                          interval('P6', 'C1', T + '10:00:00Z', T + '12:00:00Z'),
                          interval('Q1', 'C2', T + '10:00:00Z', T + '10:00:00Z'),
                          interval('Q2', 'C2', T + '10:00:00Z', T + '11:00:00Z')],
            'observations': [settled('P1', T + '11:00:00Z'), settled('P2', T + '12:00:00Z'),
                             settled('P3', T + '12:30:00Z'), settled('P4', T + '09:50:00Z'),
                             settled('P5', T + '11:00:00Z'), settled('Q1', T + '10:00:00Z'),
                             settled('Q2', T + '13:00:00Z')],
            'nominalCoverage': '0.9', 'baseline': 'upper_bound_only', 'requestedAssurance': 'none'}


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


class PaymentRouteEvalTests(unittest.TestCase):
    def test_availability_under_partial_outage_by_corridor_hand_computed(self):
        r = evaluate_route_availability(availability_config())
        self.assertEqual(r['modelVersion'], 'payment-route-eval-1.0.0')
        self.assertEqual((r['experimentStatus'], r['routerVersion']), ('not_run', 'payment-router-1.0.0'))
        self.assertEqual(r['paymentInitiation'], 'not_supported_recommendation_only')
        cases = {x['caseId']: x for x in r['cases']}
        # A: O1 (prov-H2, 09:30-09:45) meets the H2 leg [09:00, 10:00] -> H2>H3 removed; H1 remains -> rerouted.
        a = cases['A']
        self.assertEqual((a['feasibleWithoutOutages'], a['feasibleUnderOutages']), (2, 1))
        self.assertEqual((a['chosenRouteWithoutOutages'], a['chosenRouteUnderOutages'], a['rerouted']),
                         ('H2>H3', 'H1', True))
        self.assertEqual(a['routesRemovedByOutages'], [{'routeId': 'H2>H3', 'rejectionReason': 'declared_outage',
                                                        'affectedHops': [{'hopId': 'H2', 'outageId': 'O1'}]}])
        # B: H1 unavailable, so the outage removes the only feasible route.
        self.assertEqual((cases['B']['statusWithoutOutages'], cases['B']['statusUnderOutages']),
                         ('available', 'unavailable'))
        # US-JP: under outages 1/2 available, baseline 2/2 -> difference -1/2.
        us = r['byCorridor']['US-JP']
        self.assertEqual(fr(us['underOutages']['availabilityShare']), F(1, 2))
        self.assertEqual(fr(us['noOutageBaseline']['availabilityShare']), 1)
        self.assertEqual(fr(us['modelMinusBaselineShare']), F(-1, 2))
        self.assertEqual((us['casesLosingAllRoutes'], us['casesRerouted'], us['routesRemovedByOutages']), (1, 1, 2))
        # Pooled: 1 of 3 available under outages vs 2 of 3 without.
        self.assertEqual(fr(r['pooled']['underOutages']['availabilityShare']), F(1, 3))
        self.assertEqual(fr(r['pooled']['noOutageBaseline']['availabilityShare']), F(2, 3))

    def test_truncated_search_is_undetermined_never_available(self):
        r = evaluate_route_availability(availability_config())
        d = {x['caseId']: x for x in r['cases']}['D']
        # maxPaths 1 finds only H1 (unavailable) before truncation: no feasible route, search not exhaustive.
        self.assertEqual((d['candidatesEvaluated'], d['searchExhaustive']), (1, False))
        self.assertEqual(d['statusUnderOutages'], 'undetermined_search_truncated')
        x = r['byCorridor']['US-JP-X']['underOutages']
        self.assertEqual((x['available'], x['unavailable'], x['undetermined']), (0, 0, 1))
        self.assertEqual(fr(x['availabilityShare']), 0)

    def test_outage_window_boundaries_inclusive_arrival_exclusive_end(self):
        c = {'cases': [{'caseId': 'A', 'corridorId': 'US-JP', 'router': router()}],
             'outages': [outage('E1', 'hop', 'H1', T + '09:30:00Z', T + '10:00:00Z'),
                         outage('E2', 'hop', 'H3', T + '08:00:00Z', T + '10:00:00Z')],
             'requestedAssurance': 'none'}
        a = evaluate_route_availability(c)['cases'][0]
        # E1 starts exactly at H1 arrival 09:30 -> hit. E2 ends exactly at H3 start 10:00 -> no hit (end exclusive).
        self.assertEqual([x['routeId'] for x in a['routesRemovedByOutages']], ['H1'])
        self.assertEqual((a['chosenRouteUnderOutages'], a['rerouted']), ('H2>H3', False))

    def test_availability_errors(self):
        for change, code in ((lambda c: c['outages'].append(outage('O9', 'provider', 'prov-ZZ', T + '09:00:00Z',
                                                                    T + '10:00:00Z')), 'OUTAGE_UNKNOWN_TARGET'),
                             (lambda c: c['outages'].append(outage('O1', 'hop', 'H1', T + '09:00:00Z', T + '10:00:00Z')),
                              'DUPLICATE_OUTAGE_ID'),
                             (lambda c: c['outages'][0].update(endsAt=T + '09:30:00Z'), 'OUTAGE_WINDOW'),
                             (lambda c: c['outages'][0].update(targetKind='rail'), 'OUTAGE_TARGET_KIND'),
                             (lambda c: c['cases'][1].update(caseId='A'), 'DUPLICATE_CASE_ID'),
                             (lambda c: c['cases'][0]['router'].update(requestedAssurance='proof_required'),
                              'ASSURANCE_POLICY'),
                             (lambda c: c['cases'][0]['router'].update(objective='fastest'), 'INVALID_OBJECTIVE'),
                             (lambda c: c.update(cases=[]), 'CASE_COUNT'),
                             (lambda c: c.update(extra=1), 'INPUT_FIELDS')):
            c = availability_config()
            change(c)
            with self.assertRaises(NumericalError) as e:
                evaluate_route_availability(c)
            self.assertEqual(e.exception.code, code)

    def test_settlement_calibration_by_corridor_hand_computed(self):
        r = evaluate_settlement_calibration(settlement_config())
        c1 = r['byCorridor']['C1']
        # C1 scored: P1 inside, P2 inside (12:00 = latest, inclusive), P3 late 30 min, P4 early 10 min.
        self.assertEqual((c1['intervals'], c1['withheld'], c1['unobserved'], c1['scored']), (6, 1, 1, 4))
        self.assertEqual((c1['inside'], c1['early'], c1['late']), (2, 1, 1))
        self.assertEqual(fr(c1['coverageRate']), F(1, 2))
        self.assertEqual(c1['latenessBeyondIntervalSeconds'], [1800])
        self.assertEqual(fr(c1['meanLatenessGivenLateSeconds']), 1800)
        self.assertEqual(fr(c1['meanLatenessAllScoredSeconds']), 450)  # 1800 / 4
        self.assertEqual(c1['earlinessBeforeIntervalSeconds'], [600])
        self.assertEqual(fr(c1['meanIntervalWidthSeconds']), 7200)
        # Baseline (upper bound only) covers P1, P2, P4 -> 3/4; model minus baseline -1/4; 1/2 - 9/10 = -2/5.
        self.assertEqual(fr(c1['baseline']['coverageRate']), F(3, 4))
        self.assertEqual(fr(c1['modelMinusBaselineCoverage']), F(-1, 4))
        self.assertEqual(fr(c1['coverageMinusNominal']), F(-2, 5))
        # C2: zero-width interval hit exactly (inside); Q2 settles 2 h after 11:00 -> late 7200.
        c2 = r['byCorridor']['C2']
        self.assertEqual((fr(c2['coverageRate']), c2['latenessBeyondIntervalSeconds']), (F(1, 2), [7200]))
        self.assertEqual(fr(c2['meanIntervalWidthSeconds']), 1800)  # (0 + 3600) / 2
        # Pooled: 3 of 6 inside; late [1800, 7200], mean 4500; mean over scored 9000 / 6 = 1500; baseline 4/6.
        p = r['pooled']
        self.assertEqual(fr(p['coverageRate']), F(1, 2))
        self.assertEqual(p['latenessBeyondIntervalSeconds'], [1800, 7200])
        self.assertEqual(fr(p['meanLatenessGivenLateSeconds']), 4500)
        self.assertEqual(fr(p['meanLatenessAllScoredSeconds']), 1500)
        self.assertEqual(p['maxLatenessSeconds'], 7200)
        self.assertEqual(fr(p['baseline']['coverageRate']), F(2, 3))
        self.assertEqual(fr(p['modelMinusBaselineCoverage']), F(-1, 6))

    def test_interval_declared_after_request_is_withheld_not_scored(self):
        r = evaluate_settlement_calibration(settlement_config())
        p5 = {x['paymentId']: x for x in r['payments']}['P5']
        # Declared 1 s after the request: hindsight interval, withheld even though its observation would be inside.
        self.assertEqual((p5['status'], p5['position']), ('withheld_declared_after_request', None))
        self.assertEqual({x['paymentId']: x['status'] for x in r['payments']}['P6'], 'unobserved')

    def test_settlement_errors(self):
        for change, code in ((lambda c: c['intervals'][0].update(latestSettlement=T + '09:59:59Z'), 'INTERVAL_ORDER'),
                             (lambda c: c['intervals'][0].update(earliestSettlement=T + '08:59:59Z'),
                              'INTERVAL_BEFORE_REQUEST'),
                             (lambda c: c['observations'].append(settled('ZZ', T + '10:00:00Z')),
                              'OBSERVATION_UNKNOWN_PAYMENT'),
                             (lambda c: c['observations'].append(settled('P1', T + '10:00:00Z')),
                              'DUPLICATE_OBSERVATION'),
                             (lambda c: c['observations'][0].update(settledAt=T + '08:00:00Z'),
                              'SETTLEMENT_BEFORE_REQUEST'),
                             (lambda c: c['intervals'][1].update(paymentId='P1'), 'DUPLICATE_PAYMENT_ID'),
                             (lambda c: c.update(nominalCoverage='1.5'), 'NOMINAL_COVERAGE_RANGE'),
                             (lambda c: c.update(baseline='point'), 'BASELINE_POLICY'),
                             (lambda c: c['intervals'][0].update(declaredAt='2026-03-02 09:00'), 'INVALID_TIMESTAMP')):
            c = settlement_config()
            change(c)
            with self.assertRaises(NumericalError) as e:
                evaluate_settlement_calibration(c)
            self.assertEqual(e.exception.code, code)

    def test_selection_latency_structure_via_shared_probe_without_timing_assertions(self):
        c = {'routers': [router(), router(payment_id='pay-2', h1_available=False)], 'repetitions': 3, 'warmupPasses': 1,
             'requestedAssurance': 'none'}
        r = measure_selection_latency(c)
        m = r['selectionLatency']
        self.assertEqual(r['reportedAs'], 'environment_dependent')
        self.assertEqual((m['probeVersion'], m['measurementKind']), ('latency-probe-1.0.0', 'environment_dependent_wall_clock'))
        self.assertEqual((m['samples'], m['inputsPerRepetition'], m['truncatedAtComputeBound']), (6, 2, False))
        self.assertLessEqual(m['minNs'], m['p50Ns'])
        self.assertLessEqual(m['p50Ns'], m['p95Ns'])
        self.assertLessEqual(m['p95Ns'], m['p99Ns'])
        self.assertLessEqual(m['p99Ns'], m['maxNs'])
        self.assertIn('python', m['environment'])
        self.assertEqual([x['feasibleRoutes'] for x in r['inputs']], [2, 1])

    def test_selection_latency_validates_before_timing(self):
        for change, code in ((lambda c: c.update(routers=[]), 'ROUTER_COUNT'),
                             (lambda c: c.update(repetitions=1001), 'INVALID_INTEGER'),
                             (lambda c: c.update(warmupPasses=11), 'INVALID_INTEGER'),
                             (lambda c: c['routers'][0].update(objective='fastest'), 'INVALID_OBJECTIVE'),
                             (lambda c: c['routers'][0].update(requestedAssurance='proof_required'), 'ASSURANCE_POLICY')):
            c = {'routers': [router()], 'repetitions': 1, 'warmupPasses': 0, 'requestedAssurance': 'none'}
            change(c)
            with self.assertRaises(NumericalError) as e:
                measure_selection_latency(c)
            self.assertEqual(e.exception.code, code)

    def test_proof_required_blocked_for_every_entry_point(self):
        configs = ((evaluate_route_availability, availability_config()),
                   (evaluate_settlement_calibration, settlement_config()),
                   (measure_selection_latency, {'routers': [router()], 'repetitions': 1, 'warmupPasses': 0}))
        for fn, c in configs:
            c['requestedAssurance'] = 'proof_required'
            r = fn(c)
            self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
            self.assertEqual(r['assurance'], 'unsupported_complete_workload')

    def test_inputs_not_mutated_and_order_independent(self):
        a, s = availability_config(), settlement_config()
        a0, s0 = copy.deepcopy(a), copy.deepcopy(s)
        ra, rs = evaluate_route_availability(a), evaluate_settlement_calibration(s)
        self.assertEqual((a, s), (a0, s0))
        a2, s2 = copy.deepcopy(a), copy.deepcopy(s)
        a2['cases'].reverse()
        s2['intervals'].reverse()
        s2['observations'].reverse()
        drop = ('configurationSha256',)
        self.assertEqual({k: v for k, v in evaluate_route_availability(a2).items() if k not in drop},
                         {k: v for k, v in ra.items() if k not in drop})
        self.assertEqual({k: v for k, v in evaluate_settlement_calibration(s2).items() if k not in drop},
                         {k: v for k, v in rs.items() if k not in drop})
        self.assertIn('limitations', ra)
        self.assertEqual(ra['thresholds'], 'none_declared: metrics are descriptive only')


if __name__ == '__main__':
    unittest.main()
