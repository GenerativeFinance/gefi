"""GF-M14 payment routes 1.1.0: the answer of 1.0.0, without following legs that lead nowhere (#127).

1.0.0 follows every chain of legs, also those that can never reach the destination. With 500 legs, the most that a request
may hold, it can look at 100^5 chains and then never answers. Here a leg is followed only if the legs behind it can still
reach the destination in time, and a dead end is remembered, so it is looked at once.

The routes, their order, the point where the search stops and every amount are those of 1.0.0.
"""
from .payment_router import LIMITATIONS, MODEL, RULES, UNITS, _clean, _config, _evaluate, _key, _text
from .reference_common import blocked, fields, metadata

VERSION = 'payment-router-1.1.0'


def _fewest_legs(hops, pay):
    """{(node, currency): fewest legs to the destination}, without regard to nodes that a route has visited already."""
    into = {}
    for h in hops:
        into.setdefault((h['to'], h['toCurrency']), set()).add((h['from'], h['fromCurrency']))
    layer, fewest = {(pay['destination'], pay['destinationCurrency'])}, {}
    for legs in range(1, len(hops) + 1):
        # A route ends where it reaches the destination, so nothing leads through it.
        layer = {before for state in layer for before in into.get(state, ()) if before not in fewest and before[0] != pay['destination']}
        fewest.update(dict.fromkeys(layer, legs))
    return fewest


def _paths(cfg):
    """(candidates, whether there are no more), in the order of the ids of their legs"""
    pay, limit = cfg['payment'], cfg['search']['maxPaths']
    fewest, leaving, found, dead = _fewest_legs(cfg['hops'], pay), {}, [], set()
    for h in cfg['hops']:
        leaving.setdefault((h['from'], h['fromCurrency']), []).append(h)

    def walk(node, currency, path, seen, left):
        """Whether a route was found from here. It stops with one candidate more than allowed."""
        before = len(found)
        for h in leaving.get((node, currency), ()):
            if h['to'] in seen:
                continue
            if h['to'] == pay['destination']:
                if h['toCurrency'] == pay['destinationCurrency']:
                    found.append([*path, h])
            elif fewest.get((h['to'], h['toCurrency']), left) < left:
                visited = seen | {h['to']}
                state = (h['to'], h['toCurrency'], visited, left - 1)
                if state not in dead and not walk(h['to'], h['toCurrency'], [*path, h], visited, left - 1):
                    dead.add(state)
            if len(found) > limit:
                return True
        return len(found) > before

    walk(pay['source'], pay['sourceCurrency'], [], frozenset({pay['source']}), cfg['search']['maxHops'])
    return found[:limit], len(found) <= limit


def recommend_route(c):
    """List the routes up to the limits, give the reasons against each one that is not possible, and rank the others."""
    fields(c, 'payment currencies hops search objective requestedAssurance', 'paymentRouter')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    cfg = _config(c)
    pay, (candidates, complete) = cfg['payment'], _paths(cfg)
    possible, rejected = [], []
    for path in candidates:
        route, ok = _evaluate(cfg, path)
        (possible if ok else rejected).append(route)
    possible.sort(key=_key(cfg['objective']))
    for place, route in enumerate(possible, 1):
        route['rank'] = place
    rejected.sort(key=lambda route: route['routeId'])
    withheld = sorted(h['quote']['quoteId'] for h in cfg['hops'] if h['withheld'])
    return {**meta, 'computationStatus': 'computed_provisional', 'paymentInitiation': 'not_supported_recommendation_only',
            'units': dict(UNITS), 'rules': dict(RULES), 'paymentId': pay['paymentId'], 'objective': cfg['objective'],
            'sourceCurrency': pay['sourceCurrency'], 'destinationCurrency': pay['destinationCurrency'],
            'amountMinor': str(pay['amount']), 'requestTime': _text(pay['request']),
            'deadline': _text(pay['deadline']) if pay['deadline'] else None,
            'search': {**cfg['search'], 'candidatesEvaluated': len(candidates), 'searchExhaustive': complete},
            'withheldQuotes': {'count': len(withheld), 'quoteIds': withheld},
            'result': 'route_recommended' if possible else 'no_feasible_route',
            'recommendedRoute': _clean(possible[0]) if possible else None,
            'feasibleRoutes': [_clean(route) for route in possible], 'rejectedRoutes': [_clean(route) for route in rejected],
            'limitations': list(LIMITATIONS)}
