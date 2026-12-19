"""payment-quote-identity-1.0.0: quote identity, exact bound fees, stale-quote reuse refusal, synthetic-only.

Inputs are the payment-router-1.0.0 declared example (synthetic). Expected amounts below are derived by hand:
H2: fee = 200 + ceil(0 * 100000) = 200; net 99800; 99800 * 79/100 = 78842 exactly.
H3: fee = 100 + ceil(5/10000 * 78842) = 100 + ceil(39.421) = 140; net 78702; 78702 * 117/100 = 92081 + 34/100.
"""
import copy
import hashlib
import json
import unittest
from pathlib import Path

from gefi_quant import payment_router
from gefi_quant.cash import NumericalError
from gefi_quant.payment_quote_identity import VERSION, bind_route_quotes, check_quote_reuse

EXAMPLE = Path(__file__).resolve().parents[1] / 'declarations' / 'payment-router-1.0.0-example.json'


def config(**changes):
    c = {'router': json.loads(EXAMPLE.read_text())['input'], 'dataClass': 'synthetic', 'requestedAssurance': 'none'}
    c.update(changes)
    return c


def reuse(c, at):
    return check_quote_reuse(c, bind_route_quotes(c), at)


class QuoteIdentityTests(unittest.TestCase):
    def test_binds_recommended_hops_to_exact_hand_derived_fees_and_quote_terms(self):
        b = bind_route_quotes(config())
        self.assertEqual((b['modelVersion'], b['routerVersion'], b['recommendedRouteId']),
                         (VERSION, 'payment-router-1.0.0', 'H2>H3'))
        rows = [(x['hopId'], x['amountInMinor'], x['feeMinor'], x['netMinor'], x['amountOutMinor'],
                 x['fxRoundingResidualMinor']) for x in b['quoteBindings']]
        self.assertEqual(rows, [('H2', '100000', '200', '99800', '78842', {'numerator': '0', 'denominator': '1'}),
                                ('H3', '78842', '140', '78702', '92081', {'numerator': '17', 'denominator': '50'})])
        self.assertEqual(b['landedAmountMinor'], '92081')
        q3 = b['quoteBindings'][1]['quote']
        terms = {'quoteId': 'q3', 'baseCurrency': 'GBP', 'quoteCurrency': 'EUR',
                 'rate': {'numerator': '117', 'denominator': '100'},
                 'quotedAt': '2026-06-30T08:50:00Z', 'expiresAt': '2026-06-30T10:00:00Z'}
        self.assertEqual({k: v for k, v in q3.items() if k != 'termsSha256'}, terms)
        self.assertEqual(q3['termsSha256'], hashlib.sha256(
            json.dumps(terms, sort_keys=True, separators=(',', ':')).encode()).hexdigest())
        self.assertEqual((b['authorisation'], b['paymentInitiation'], b['quoteAuthenticity'], b['experimentStatus']),
                         ('not_granted', 'not_supported_recommendation_only', 'not_assessed', 'not_run'))

    def test_one_quote_id_with_two_sets_of_terms_is_refused(self):
        c = config()
        h4 = c['router']['hops'][3]['fxQuote']
        h4.update(quoteId='q1', quotedAt='2026-06-30T08:55:00Z')
        # payment-router-1.0.0 (unchanged) accepts this and names the recommended H4 quote only as "q1",
        # the id H1 also uses at a different rate and expiry.
        base = payment_router.recommend_route(c['router'])
        self.assertEqual(base['recommendedRoute']['quoteExpiries'],
                         [{'hopId': 'H4', 'quoteId': 'q1', 'expiresAt': '2026-06-30T12:00:00Z'}])
        with self.assertRaises(NumericalError) as e:
            bind_route_quotes(c)
        self.assertEqual((e.exception.code, e.exception.field), ('QUOTE_ID_CONFLICT', 'hops.fxQuote.quoteId'))
        for change in ({'rate': '0.96'}, {'expiresAt': '2026-06-30T11:59:59Z'},
                       {'quotedAt': '2026-06-30T08:56:00Z'}):
            c = config()
            c['router']['hops'][3]['fxQuote'] = {**c['router']['hops'][0]['fxQuote'], **change,
                                                 'baseCurrency': 'EUR', 'quoteCurrency': 'USD'}
            with self.assertRaisesRegex(NumericalError, 'QUOTE_ID_CONFLICT'):
                bind_route_quotes(c)

    def test_same_quote_on_two_hops_with_equal_exact_terms_is_one_identity(self):
        c = config()
        c['router']['hops'][3]['fxQuote'] = {**c['router']['hops'][0]['fxQuote'], 'rate': '1.10'}
        b = bind_route_quotes(c)
        self.assertEqual(b['result'], 'route_recommended')

    def test_reuse_is_refused_once_a_replanned_hop_starts_at_or_after_its_quote_expiry(self):
        c = config()
        ok = reuse(c, '2026-06-30T09:29:59Z')
        self.assertEqual((ok['status'], ok['expiredQuoteIds'], ok['routeId']),
                         ('within_declared_quote_window', [], 'H2>H3'))
        self.assertEqual(ok['authorisation'], 'not_granted')
        # The route's earliest quote expiry is 10:00, yet reuse at 09:30 re-plans H3 to start at 10:00 (H2 settles
        # in 30 minutes), when q3 has expired. Reading earliestQuoteExpiry alone would accept this reuse.
        self.assertEqual(bind_route_quotes(c)['earliestQuoteExpiry'], '2026-06-30T10:00:00Z')
        stale = reuse(c, '2026-06-30T09:30:00Z')
        self.assertEqual((stale['status'], stale['expiredQuoteIds']), ('refused_stale_quote', ['q3']))
        self.assertEqual(stale['replannedHops'][1], {'hopId': 'H3', 'startTime': '2026-06-30T10:00:00Z',
                                                     'arrivalTime': '2026-06-30T11:00:00Z'})
        late = reuse(c, '2026-06-30T10:00:00Z')
        self.assertEqual((late['status'], late['expiredQuoteIds']), ('refused_stale_quote', ['q2', 'q3']))

    def test_other_infeasibility_at_reuse_is_refused_separately(self):
        c = config()
        c['router']['hops'][1]['fxQuote']['expiresAt'] = '2026-06-30T23:00:00Z'
        c['router']['hops'][2]['fxQuote']['expiresAt'] = '2026-06-30T23:00:00Z'
        c['router']['payment']['deadline'] = None
        r = reuse(c, '2026-06-30T15:30:00Z')
        self.assertEqual((r['status'], r['expiredQuoteIds']), ('refused_route_infeasible', []))
        self.assertEqual(r['rejectionReasons'], [{'hopId': 'H2', 'reason': 'missed_cutoff'}])

    def test_substituted_binding_or_terms_are_refused(self):
        c = config()
        b = bind_route_quotes(c)
        for mutate in (lambda x: x['quoteBindings'][1].update(feeMinor='139'),
                       lambda x: x['quoteBindings'][0]['quote'].update(rate={'numerator': '4', 'denominator': '5'}),
                       lambda x: x.update(recommendedRouteId='H4')):
            altered = copy.deepcopy(b)
            mutate(altered)
            with self.assertRaisesRegex(NumericalError, 'QUOTE_BINDING_MISMATCH'):
                check_quote_reuse(c, altered, '2026-06-30T09:10:00Z')
        changed = config()
        changed['router']['hops'][2]['fxQuote']['rate'] = '1.18'
        with self.assertRaisesRegex(NumericalError, 'QUOTE_BINDING_MISMATCH'):
            check_quote_reuse(changed, b, '2026-06-30T09:10:00Z')
        with self.assertRaisesRegex(NumericalError, 'REUSE_BEFORE_REQUEST'):
            check_quote_reuse(c, b, '2026-06-30T08:59:59Z')

    def test_synthetic_only_and_assurance_controls(self):
        for data_class in ('production', 'partner', None, 'SYNTHETIC'):
            with self.assertRaises(NumericalError) as e:
                bind_route_quotes(config(dataClass=data_class))
            self.assertEqual(e.exception.code, 'SYNTHETIC_ONLY')
        blocked = bind_route_quotes(config(requestedAssurance='proof_required'))
        self.assertEqual((blocked['computationStatus'], blocked['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        with self.assertRaisesRegex(NumericalError, 'NO_COMPUTED_BINDING'):
            check_quote_reuse(config(requestedAssurance='proof_required'), blocked, '2026-06-30T09:10:00Z')
        inner = config()
        inner['router']['requestedAssurance'] = 'proof_required'
        with self.assertRaisesRegex(NumericalError, 'ASSURANCE_POLICY'):
            bind_route_quotes(inner)
        with self.assertRaisesRegex(NumericalError, 'INPUT_FIELDS'):
            bind_route_quotes({**config(), 'approved': True})

    def test_no_route_has_no_binding_to_reuse(self):
        c = config()
        c['router']['payment']['deadline'] = '2026-06-30T09:05:00Z'
        b = bind_route_quotes(c)
        self.assertEqual((b['result'], b['recommendedRouteId'], b['quoteBindings']), ('no_feasible_route', None, []))
        with self.assertRaisesRegex(NumericalError, 'NO_RECOMMENDED_ROUTE'):
            check_quote_reuse(c, b, '2026-06-30T09:01:00Z')


if __name__ == '__main__':
    unittest.main()
