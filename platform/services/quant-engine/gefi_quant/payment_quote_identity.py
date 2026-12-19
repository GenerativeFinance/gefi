"""GF-M14 quote identity and stale-quote reuse check (payment-quote-identity-1.0.0), synthetic research only.

A new producer beside `payment_router` (payment-router-1.0.0, unchanged and reused as is). payment-router-1.0.0
accepts one quoteId on two hops with different terms, and its readback names quotes by id only, so a later
reader cannot tell which terms a recommended route used. This module:

- refuses a quoteId bound to more than one set of exact terms (QUOTE_ID_CONFLICT);
- binds each quote on the recommended route to a digest of its exact terms and to the hop's exact integer fee and
  amounts in minor units, as payment-router-1.0.0 computed them;
- re-evaluates a bound recommendation at a later reuse instant with the same router, and refuses reuse when a bound
  quote has expired at its re-planned hop start (stale quote) or the bound route is otherwise infeasible.

Only `dataClass: synthetic` inputs are accepted. Nothing is authorised, initiated or transmitted; quote authenticity
is not assessed; a reuse check that passes grants no approval.
"""
from copy import deepcopy
from hashlib import sha256
import json

from . import payment_router as router
from .reference_common import NumericalError, blocked, decimal, fields, metadata, ratio

VERSION = 'payment-quote-identity-1.0.0'
MODEL = router.MODEL
DATA_CLASS = 'synthetic'
RULES = {
    'quoteIdentity': 'every fxQuote with one quoteId must carry identical terms (baseCurrency, quoteCurrency, exact '
                     'rate value, quotedAt, expiresAt); otherwise QUOTE_ID_CONFLICT. Equal exact rates written '
                     'differently ("1.1", "1.10") are the same terms',
    'termsSha256': 'sha256 of the sorted-key compact JSON of {quoteId, baseCurrency, quoteCurrency, rate as an exact '
                   'ratio, quotedAt, expiresAt}',
    'binding': "one entry per hop of payment-router-1.0.0's recommended route, with the router's exact integer "
               'amounts and fee in minor units and the quote terms digest; amounts are not recomputed here',
    'reuse': "the router is re-run with payment.requestTime = reuseAt and the other inputs unchanged; the bound route's "
             "hops are re-planned from reuseAt. expired_quote on any hop -> refused_stale_quote; any other rejection "
             '-> refused_route_infeasible; a bound term or amount that differs -> QUOTE_BINDING_MISMATCH; otherwise '
             'within_declared_quote_window, which is not an authorisation. earliestQuoteExpiry alone does not decide '
             'reuse: a later hop re-planned from reuseAt can start after its own quote expires',
    'dataClass': "only 'synthetic' is accepted (SYNTHETIC_ONLY)"}
LIMITATIONS = [*router.LIMITATIONS,
               'Synthetic research inputs only; quote identity is a declared id plus a digest of declared terms, not an '
               'authenticated provider quote.',
               'A reuse check that passes is not an approval, a reservation of funds or a firm price.']


def _terms(q):
    return {'quoteId': q['quoteId'], 'baseCurrency': q['baseCurrency'], 'quoteCurrency': q['quoteCurrency'],
            'rate': ratio(decimal(q['rate'], 'fxQuote.rate')), 'quotedAt': q['quotedAt'], 'expiresAt': q['expiresAt']}


def _digest(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def _check(c):
    fields(c, 'router dataClass requestedAssurance', 'paymentQuoteIdentity')
    meta = metadata(c, MODEL, VERSION)
    if c['dataClass'] != DATA_CLASS:
        raise NumericalError('SYNTHETIC_ONLY', 'dataClass')
    if not isinstance(c['router'], dict) or c['router'].get('requestedAssurance') != 'none':
        raise NumericalError('ASSURANCE_POLICY', 'router.requestedAssurance')
    return meta


def bind_route_quotes(c):
    """Recommend with payment-router-1.0.0 and bind each recommended hop to its exact quote terms and amounts."""
    meta = _check(c)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    base = router.recommend_route(c['router'])
    terms = {}
    for h in c['router']['hops']:
        if h['fxQuote'] is not None:
            t = _terms(h['fxQuote'])
            if terms.setdefault(t['quoteId'], t) != t:
                raise NumericalError('QUOTE_ID_CONFLICT', 'hops.fxQuote.quoteId')
    route = base['recommendedRoute']
    bindings = [] if route is None else [
        {'hopId': leg['hopId'], 'provider': leg['provider'], 'fromCurrency': leg['fromCurrency'],
         'toCurrency': leg['toCurrency'], 'amountInMinor': leg['amountInMinor'], 'feeMinor': leg['feeMinor'],
         'netMinor': leg['netMinor'], 'amountOutMinor': leg['amountOutMinor'],
         'fxRoundingResidualMinor': leg['fxRoundingResidualMinor'],
         'quote': None if leg['quote'] is None else {**terms[leg['quote']['quoteId']],
                                                     'termsSha256': _digest(terms[leg['quote']['quoteId']])}}
        for leg in route['hops']]
    return {**meta, 'computationStatus': 'computed_provisional', 'dataClass': DATA_CLASS,
            'routerVersion': router.VERSION, 'routerConfigurationSha256': base['configurationSha256'],
            'paymentId': base['paymentId'], 'requestTime': base['requestTime'], 'result': base['result'],
            'recommendedRouteId': None if route is None else route['routeId'],
            'landedAmountMinor': None if route is None else route['landedAmountMinor'],
            'quoteBindings': bindings,
            'earliestQuoteExpiry': None if route is None else route['earliestQuoteExpiry'],
            'quoteAuthenticity': 'not_assessed', 'paymentInitiation': 'not_supported_recommendation_only',
            'authorisation': 'not_granted', 'rules': dict(RULES), 'limitations': list(LIMITATIONS)}


def check_quote_reuse(c, binding, reuse_at):
    """Decide whether a bound recommendation may still be read as within its declared quote window at reuse_at."""
    rebuilt = bind_route_quotes(c)
    if binding != rebuilt:
        raise NumericalError('QUOTE_BINDING_MISMATCH', 'binding')
    if rebuilt['computationStatus'] != 'computed_provisional':
        raise NumericalError('NO_COMPUTED_BINDING', 'binding')
    if rebuilt['recommendedRouteId'] is None:
        raise NumericalError('NO_RECOMMENDED_ROUTE', 'binding')
    if router.instant(reuse_at, 'reuseAt') < router.instant(rebuilt['requestTime'], 'requestTime'):
        raise NumericalError('REUSE_BEFORE_REQUEST', 'reuseAt')
    later = deepcopy(c['router'])
    later['payment']['requestTime'] = reuse_at
    now = router.recommend_route(later)
    routes = {r['routeId']: r for r in now['feasibleRoutes'] + now['rejectedRoutes']}
    route = routes[rebuilt['recommendedRouteId']]
    for leg, bound in zip(route['hops'], rebuilt['quoteBindings']):
        # A hop after a rejected hop carries no amount; amounts that are present must equal the bound ones.
        same = leg['hopId'] == bound['hopId'] and all(
            leg[k] is None or leg[k] == bound[k] for k in ('amountInMinor', 'feeMinor', 'netMinor')) and (
            (leg['quote'] is None) == (bound['quote'] is None)) and (
            leg['quote'] is None or leg['quote']['quoteId'] == bound['quote']['quoteId'])
        if not same:
            raise NumericalError('QUOTE_BINDING_MISMATCH', 'quoteBindings')
    reasons = route.get('rejectionReasons', [])
    expired = sorted({leg['quote']['quoteId'] for leg in route['hops']
                      if leg['quote'] is not None and 'expired_quote' in leg['rejectionReasons']})
    status = ('refused_stale_quote' if expired else 'refused_route_infeasible' if reasons
              else 'within_declared_quote_window')
    return {'model': MODEL, 'modelVersion': VERSION, 'bindingConfigurationSha256': rebuilt['configurationSha256'],
            'routeId': rebuilt['recommendedRouteId'], 'requestTime': rebuilt['requestTime'], 'reuseAt': reuse_at,
            'status': status, 'expiredQuoteIds': expired, 'rejectionReasons': deepcopy(reasons),
            'replannedHops': [{'hopId': leg['hopId'], 'startTime': leg['startTime'], 'arrivalTime': leg['arrivalTime']}
                              for leg in route['hops']],
            'recommendedRouteIdAtReuse': None if now['recommendedRoute'] is None else now['recommendedRoute']['routeId'],
            'authorisation': 'not_granted', 'paymentInitiation': 'not_supported_recommendation_only',
            'quoteAuthenticity': 'not_assessed'}
