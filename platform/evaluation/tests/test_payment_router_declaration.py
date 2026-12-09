"""payment-router-1.0.0 (GF-M14, #127): the declaration pins the measured producer, its example is hand-derived, and
missing quotes and invalid input are handled as declared. Recommendation only; the retained GF-M14 attempts are cited unchanged."""
import ast
import copy
from datetime import datetime, timedelta
from fractions import Fraction as F
import hashlib
import json
import math
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
Q = ROOT / 'services/quant-engine'
sys.path.insert(0, str(Q))
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.payment_router import VERSION, evaluate_routes, recommend_route  # noqa: E402

D = json.loads((Q / 'declarations' / f'{VERSION}.json').read_bytes())
E = json.loads((Q / 'declarations' / f'{VERSION}-example.json').read_bytes())


def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def frac(r):
    return F(int(r['numerator']), int(r['denominator']))


class PaymentRouterDeclaration(unittest.TestCase):
    def test_schemas_example_and_blocked_output(self):
        for key in ('inputSchema', 'outputSchema', 'evaluationInputSchema'):
            Draft202012Validator.check_schema(D[key])
        Draft202012Validator(D['inputSchema']).validate(E['input'])
        out = recommend_route(copy.deepcopy(E['input']))
        self.assertEqual(out, E['output'])
        Draft202012Validator(D['outputSchema']).validate(out)
        blocked = recommend_route({**copy.deepcopy(E['input']), 'requestedAssurance': 'proof_required'})
        Draft202012Validator(D['outputSchema']).validate(blocked)
        self.assertEqual((blocked['computationStatus'], blocked['code'], 'recommendedRoute' in blocked), ('blocked', 'UNSUPPORTED_CAPABILITY', False))
        self.assertEqual((D['producer']['version'], D['producer']['modelVersionId'], D['experimentId']), (VERSION, 'payment-router-1_0_0', 'GF-M14'))
        # Recommendation only, in the declaration and in every computed output.
        self.assertEqual((D['paymentInitiation'], out['paymentInitiation']), ('not_supported_recommendation_only',) * 2)
        self.assertEqual(list(D['entries']), ['recommend_route', 'evaluate_routes'])

    def test_hand_derivation_from_the_inputs(self):
        # Re-derived from the input only, with the declared fee, conversion and cost rules; the producer is not called here.
        c = E['input']
        hops = {h['hopId']: h for h in c['hops']}
        digits = c['currencies']
        amount = int(c['payment']['amountMinor'])
        start = datetime.strptime(c['payment']['requestTime'], '%Y-%m-%dT%H:%M:%SZ')

        def leg(h, a):
            fee = int(h['fixedFeeMinor']) + math.ceil(F(h['percentageFee']) * a)
            q = h['fxQuote']
            rate = F(q['rate']) if q['baseCurrency'] == h['fromCurrency'] else 1 / F(q['rate'])
            exact = (a - fee) * rate * F(10) ** (digits[h['toCurrency']] - digits[h['fromCurrency']])
            return fee, math.floor(exact), exact - math.floor(exact)

        f1, out1, r1 = leg(hops['H1'], amount)
        self.assertEqual((f1, out1, r1), (600, 90363, F(7, 11)))  # 99400 x 10/11
        f2, out2, r2 = leg(hops['H2'], amount)
        f3, out3, r3 = leg(hops['H3'], out2)
        self.assertEqual((f2, out2, r2, f3, out3, r3), (200, 78842, F(0), 140, 92081, F(17, 50)))
        reference = amount * F(c['payment']['referenceRate'])  # both currencies have 2 minor digits
        self.assertEqual((reference, reference - out1, reference - out3), (92000, 1637, -81))
        arrive = {'H1': start + timedelta(minutes=120), 'H2>H3': start + timedelta(minutes=30 + 60)}
        out = E['output']
        self.assertEqual([(r['rank'], r['routeId']) for r in out['feasibleRoutes']], [(1, 'H2>H3'), (2, 'H1')])  # min_cost: -81 < 1637
        rows = {r['routeId']: r for r in out['feasibleRoutes']}
        for rid, landed, cost in (('H1', out1, reference - out1), ('H2>H3', out3, reference - out3)):
            r = rows[rid]
            self.assertEqual((int(r['landedAmountMinor']), frac(r['totalCostDestinationMinor']), frac(r['referenceLandedMinor'])), (landed, cost, reference))
            self.assertEqual(r['arrivalTime'], arrive[rid].strftime('%Y-%m-%dT%H:%M:%SZ'))
        self.assertEqual([frac(x['fxRoundingResidualMinor']) for x in rows['H2>H3']['hops']], [r2, r3])
        self.assertEqual(rows['H2>H3']['feesByCurrency'], {'GBP': '140', 'USD': '200'})
        self.assertEqual(out['recommendedRoute'], rows['H2>H3'])
        # q4 quoted at 09:05 > request 09:00 (withheld); H5 no quote and not sanctions-cleared; H6 after its 08:00 cut-off, quote expired at start.
        self.assertEqual(out['withheldQuotes'], {'count': 1, 'quoteIds': ['q4']})
        self.assertEqual({r['routeId']: [x['reason'] for x in r['rejectionReasons']] for r in out['rejectedRoutes']},
                         {'H4': ['quote_withheld_after_request'], 'H5': ['ineligible_sanctions', 'no_quote'], 'H6>H3': ['missed_cutoff', 'expired_quote']})
        self.assertEqual((out['search']['candidatesEvaluated'], out['search']['searchExhaustive']), (5, True))

    def test_missing_quotes_are_never_imputed(self):
        c = copy.deepcopy(E['input'])
        for h in c['hops']:
            if h['hopId'] == 'H2':
                h['fxQuote'] = None
        out = recommend_route(c)
        Draft202012Validator(D['outputSchema']).validate(out)
        via = next(r for r in out['rejectedRoutes'] if r['routeId'] == 'H2>H3')
        self.assertEqual(via['rejectionReasons'], [{'hopId': 'H2', 'reason': 'no_quote'}])
        # No rate is borrowed from the reference rate or another quote: the converted and downstream amounts stay null.
        self.assertEqual((via['hops'][0]['amountOutMinor'], via['hops'][1]['amountInMinor']), (None, None))
        self.assertEqual(out['recommendedRoute']['routeId'], 'H1')
        for h in c['hops']:
            if h['hopId'] == 'H1':
                h['fxQuote'] = None
        none = recommend_route(c)
        Draft202012Validator(D['outputSchema']).validate(none)
        self.assertEqual((none['result'], none['recommendedRoute'], none['feasibleRoutes'], len(none['rejectedRoutes'])), ('no_feasible_route', None, [], 5))

    def test_typed_refusals(self):
        def refused(mutate):
            c = copy.deepcopy(E['input'])
            mutate(c)
            with self.assertRaises(NumericalError) as ctx:
                recommend_route(c)
            return ctx.exception.code, ctx.exception.field
        self.assertEqual(refused(lambda c: c['hops'][0]['fxQuote'].update(baseCurrency='GBP')), ('QUOTE_CURRENCY_MISMATCH', 'hops[0].fxQuote'))
        self.assertEqual(refused(lambda c: c['hops'][0]['fxQuote'].update(expiresAt='2026-06-30T08:55:00Z')), ('QUOTE_WINDOW', 'hops[0].fxQuote'))
        self.assertEqual(refused(lambda c: c['payment'].update(deadline='2026-06-30T08:00:00Z')), ('DEADLINE_BEFORE_REQUEST', 'payment.deadline'))
        self.assertEqual(refused(lambda c: c['payment'].update(referenceRate='0')), ('REFERENCE_RATE_POLICY', 'payment.referenceRate'))
        self.assertEqual(refused(lambda c: c['hops'][1].update(percentageFee='1')), ('FEE_RANGE', 'hops[1].percentageFee'))

    def test_research_entry_schema(self):
        ev = {'cases': [{'caseId': 'x', 'router': copy.deepcopy(E['input']), 'observed': {'routeId': 'H2>H3', 'landedAmountMinor': '92000', 'arrivedAt': '2026-06-30T10:45:00Z'}}],
              'baseline': 'cheapest_direct', 'requestedAssurance': 'none'}
        Draft202012Validator(D['evaluationInputSchema']).validate(ev)
        r = evaluate_routes(ev)
        row = r['cases'][0]
        self.assertEqual((row['chosenRouteId'], row['baselineRouteId'], row['savingsDestinationMinor'], row['arrivalAdvanceMinutes']), ('H2>H3', 'H1', '1718', 30))
        self.assertEqual((row['landedErrorMinor'], row['settlementErrorMinutes'], r['paymentInitiation']), ('81', 15, 'not_supported_recommendation_only'))

    def test_pins_cover_the_import_closure_and_retained_evidence(self):
        pins = {p['path']: p['sha256'] for p in [D['producer'], *D['producer']['dependencies']]}
        visited = set()

        def walk(name):
            path = f'services/quant-engine/gefi_quant/{name}.py'
            if path in visited:
                return
            visited.add(path)
            source = (ROOT / path).read_bytes()
            self.assertEqual(hashlib.sha256(source).hexdigest(), pins[path], path)
            for node in ast.walk(ast.parse(source)):
                if isinstance(node, ast.ImportFrom) and node.level == 1:
                    if node.module:
                        walk(node.module.split('.')[0])
                    else:
                        for alias in node.names:
                            walk(alias.name)
        walk('payment_router')
        walk('__init__')
        self.assertEqual(set(pins), visited)
        study = D['evidence']['paymentRoutingStudy']
        self.assertEqual(sha(study['protocol']), study['protocolSha256'])
        self.assertEqual(study['measuredProducerSha256'], D['producer']['sha256'])
        for key in ('developmentAttempt', 'finalAttempt'):
            attempt = study[key]
            self.assertEqual(sha(attempt['path']), attempt['sha256'])
            report = json.loads((ROOT / attempt['path']).read_bytes())
            self.assertEqual(report['contract']['states']['computation'], attempt['recordedStatus'])
            self.assertEqual(report['producerSha256']['gefi_quant.payment_router'], D['producer']['sha256'])
        self.assertEqual(D['evidence']['productAvailability'], 'planned')


if __name__ == '__main__':
    unittest.main()
