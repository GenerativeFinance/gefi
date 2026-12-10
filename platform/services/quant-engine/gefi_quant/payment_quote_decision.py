"""Compose accepted quote routing and outage availability; recommendation only."""
from copy import deepcopy

from .reference_common import fields, metadata, NumericalError
from .payment_router import recommend_route, VERSION as ROUTER_VERSION
from .payment_route_eval import evaluate_route_availability, VERSION as AVAILABILITY_VERSION

VERSION = 'payment-quote-decision-1.0.0'


def recommend_payment_quote(c):
    """Select the first route surviving the existing declared-outage evaluator.

    Reuse actual router route bodies, never reconstruct financial amounts from
    a route id. This local adapter does not authenticate quotes, monitor rails,
    execute payments or choose provider fee tiers.
    """
    fields(c, 'router outages requestedAssurance', 'paymentQuoteDecision')
    if c['requestedAssurance'] != 'none' or not isinstance(c['router'], dict) or c['router'].get('requestedAssurance') != 'none':
        raise NumericalError('ASSURANCE_POLICY', 'requestedAssurance')
    base = recommend_route(c['router'])
    availability = evaluate_route_availability({'cases': [{'caseId': 'decision', 'corridorId': 'declared-corridor',
                                                           'router': c['router']}],
                                               'outages': c['outages'], 'requestedAssurance': 'none'})
    case = availability['cases'][0]
    removed = {r['routeId']: r for r in case['routesRemovedByOutages']}
    kept, rejected = [], deepcopy(base['rejectedRoutes'])
    for original in base['feasibleRoutes']:
        route = deepcopy(original)
        if route['routeId'] in removed:
            route.pop('rank', None)
            route['rejectionReasons'] = [{'hopId': h['hopId'], 'reason': 'declared_outage', 'outageId': h['outageId']}
                                         for h in removed[route['routeId']]['affectedHops']]
            rejected.append(route)
        else:
            route['rank'] = len(kept) + 1
            kept.append(route)
    chosen = kept[0] if kept else None
    if (None if chosen is None else chosen['routeId']) != case['chosenRouteUnderOutages']:
        raise NumericalError('DECISION_COMPOSITION', 'recommendedRoute')
    status = ('route_recommended' if chosen else 'undetermined_search_truncated'
              if case['statusUnderOutages'] == 'undetermined_search_truncated' else 'no_feasible_route')
    return {**deepcopy(base), **metadata(c, 'GF-M14', VERSION), 'result': status,
            'recommendedRoute': chosen, 'feasibleRoutes': kept,
            'rejectedRoutes': sorted(rejected, key=lambda r: r['routeId']),
            'routerVersion': ROUTER_VERSION, 'availabilityVersion': AVAILABILITY_VERSION,
            'baseRouterConfigurationSha256': base['configurationSha256'],
            'availabilityConfigurationSha256': availability['configurationSha256'],
            'decisionAt': c['router']['payment']['requestTime'],
            'recommendationWithoutOutages': case['chosenRouteWithoutOutages'],
            'outageAssessment': deepcopy(case), 'declaredOutages': deepcopy(c['outages']),
            'declaredQuoteTerms': deepcopy(c['router']['hops']),
            'feeTierSelection': 'caller_selected_flat_quote_terms_only',
            'quoteAuthenticity': 'not_assessed', 'executionStatus': 'not_requested',
            'fxStalenessPolicy': 'quoted_at_and_expires_at_only',
            'selectionOptimality': 'exhaustive_declared_graph' if base['search']['searchExhaustive'] else 'bounded_candidates_only',
            'limitations': [*base['limitations'],
                           'Outages are declared scenario inputs, not authenticated monitoring observations.',
                           'No provider fee-tier table or amount-specific offer validity is implemented.',
                           'Decision validity is evaluated at the supplied request and planned hop-start times.',
                           'No payment authorization/transmission, provider credentials or real settlement observation.']}


def validate_payment_quote(c, result):
    """Reject substituted or stale research readbacks against the selected quote set."""
    if result != recommend_payment_quote(c):
        raise ValueError('payment decision does not match selected input, quotes and outage assessment')
