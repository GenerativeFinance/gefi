"""GF-M14 (#127): payment routes, built from every order of places and every choice of steps.

Times are whole minutes since the request, amounts are whole minor units and rates are pairs of whole numbers. The place
of a route is one more than the number of better ones. No engine module is imported.
"""
import copy
from datetime import datetime, timedelta
from fractions import Fraction as F
from itertools import permutations, product

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('status', 'route', 'amount', 'time', 'reason', 'cost', 'order')
CLOCK = '%Y-%m-%dT%H:%M:%SZ'


def pair(text):
    """a decimal text as two whole numbers"""
    whole, _, part = text.partition('.')
    return int(whole + part), 10 ** len(part)


def text(value):
    value = F(value)
    return {'numerator': str(value.numerator), 'denominator': str(value.denominator)}


def all_routes(data):
    """every route within the allowed number of steps, by the names of its steps"""
    pay, steps = data['payment'], data['hops']
    start, end = pay['sourceNode'], pay['destinationNode']
    places = {s['fromNode'] for s in steps} | {s['toNode'] for s in steps}
    between = {}
    for step in steps:
        between.setdefault((step['fromNode'], step['toNode']), []).append(step)
    found = []
    for count in range(data['search']['maxHops']):
        for middle in permutations(places - {start, end}, count):
            stops = (start, *middle, end)
            for route in product(*(between.get(link, ()) for link in zip(stops, stops[1:]))):
                money = [pay['sourceCurrency'], *(s['toCurrency'] for s in route)]
                if money[-1] == pay['destinationCurrency'] and all(s['fromCurrency'] == m for s, m in zip(route, money)):
                    found.append(route)
    return sorted(found, key=lambda route: [s['hopId'] for s in route])


def follow(data, route):
    """one route, step by step"""
    pay, digits = data['payment'], data['currencies']
    began = datetime.strptime(pay['requestTime'], CLOCK)
    after = lambda moment: (datetime.strptime(moment, CLOCK) - began).total_seconds() / 60
    clock = lambda minutes: (began + timedelta(minutes=minutes)).strftime(CLOCK)
    minute, held, legs, against, fees, ends = 0, int(pay['amountMinor']), [], [], {}, []
    for step in route:
        why, quote, now = [], step['fxQuote'], began + timedelta(minutes=minute)
        for key, reason in (('available', 'hop_unavailable'), ('complianceEligible', 'ineligible_compliance'), ('sanctionsCleared', 'ineligible_sanctions')):
            if not step[key]:
                why.append(reason)
        hours, minutes = map(int, step['cutoffTime'].split(':'))
        if 3600 * now.hour + 60 * now.minute + now.second > 3600 * hours + 60 * minutes:
            why.append('missed_cutoff')
        up, down = digits[step['toCurrency']], digits[step['fromCurrency']]
        many, per = (1, 1)
        change = step['fromCurrency'] != step['toCurrency']
        if quote:
            many, per = pair(quote['rate'])
            if quote['baseCurrency'] == step['toCurrency']:
                many, per = per, many
        usable = True
        if change:
            wrong = 'no_quote' if not quote else 'quote_withheld_after_request' if after(quote['quotedAt']) > 0 else 'expired_quote' if after(quote['expiresAt']) <= minute else None
            usable = wrong is None
            why += [] if usable else [wrong]
        leg = {'amountInMinor': None, 'feeMinor': None, 'netMinor': None, 'amountOutMinor': None, 'fxRoundingResidualMinor': None}
        if held is not None:
            if step['maxAmountMinor'] is not None and held > int(step['maxAmountMinor']):
                why.append('insufficient_liquidity')
            share, parts = pair(step['percentageFee'])
            fee = int(step['fixedFeeMinor']) + (held * share + parts - 1) // parts
            left = held - fee
            leg.update(amountInMinor=str(held), feeMinor=str(fee), netMinor=str(left))
            if left <= 0:
                why.append('fees_exceed_amount')
            held = None
            if left > 0 and usable:
                top, bottom = left * many * 10 ** up, per * 10 ** down
                held, rest = divmod(top, bottom)
                leg.update(amountOutMinor=str(held), fxRoundingResidualMinor=text(F(rest, bottom)))
                fees[step['fromCurrency']] = fees.get(step['fromCurrency'], 0) + fee
        if quote:
            ends.append((quote['expiresAt'], step['hopId'], quote['quoteId']))
        legs.append({**leg, 'hop': [step[k] for k in ('hopId', 'provider', 'fromNode', 'toNode', 'fromCurrency', 'toCurrency', 'cutoffTime')], 'startTime': clock(minute), 'arrivalTime': clock(minute + step['settlementMinutes']), 'rejectionReasons': why,
                     'quote': quote and {**quote, 'effectiveRate': text(F(many, per))}})
        against += [{'hopId': step['hopId'], 'reason': reason} for reason in why]
        minute += step['settlementMinutes']
    if pay['deadline'] is not None and after(pay['deadline']) < minute:
        against.append({'hopId': None, 'reason': 'misses_deadline'})
    aim, parts = pair(pay['referenceRate'])
    wanted = F(int(pay['amountMinor']) * aim * 10 ** digits[pay['destinationCurrency']], parts * 10 ** digits[pay['sourceCurrency']])
    return {'id': '>'.join(s['hopId'] for s in route), 'legs': legs, 'minutes': minute, 'arrival': clock(minute), 'against': against,
            **({} if against else {'landed': held, 'wanted': wanted, 'cost': wanted - held, 'fees': {k: str(v) for k, v in fees.items()}, 'ends': [{'hopId': b, 'quoteId': c, 'expiresAt': a} for a, b, c in sorted(ends)]})}


def compare(data, out):
    checks = {name: [] for name in GROUPS}
    pay, routes = data['payment'], all_routes(data)
    limit = data['search']['maxPaths']
    own = {route['id']: route for route in (follow(data, steps) for steps in routes[:limit])}
    good, bad = [r for r in own.values() if not r['against']], [r for r in own.values() if r['against']]
    checks['status'].append((out['computationStatus'], out['paymentInitiation'], out['objective'], out['search']['maxHops'], out['search']['maxPaths'], *(out[k] for k in ('paymentId', 'sourceCurrency', 'destinationCurrency', 'amountMinor', 'requestTime', 'deadline'))) ==
                            ('computed_provisional', 'not_supported_recommendation_only', data['objective'], data['search']['maxHops'], limit, *(pay[k] for k in ('paymentId', 'sourceCurrency', 'destinationCurrency', 'amountMinor', 'requestTime', 'deadline'))))
    said_good, said_bad = out['feasibleRoutes'], out['rejectedRoutes']
    checks['route'] += [sorted(r['routeId'] for r in said_good) == sorted(r['id'] for r in good), [r['routeId'] for r in said_bad] == sorted(r['id'] for r in bad),
                        out['search']['candidatesEvaluated'] == len(own), out['search']['searchExhaustive'] is (len(routes) <= limit)]
    late = sorted(s['fxQuote']['quoteId'] for s in data['hops'] if s['fxQuote'] and s['fxQuote']['quotedAt'] > pay['requestTime'])
    checks['reason'].append(out['withheldQuotes'] == {'count': len(late), 'quoteIds': late})
    for said in [*said_good, *said_bad]:
        mine = own.get(said['routeId'])
        if mine is None:
            continue
        checks['route'] += [said['hopCount'] == len(mine['legs']), [[leg[k] for k in ('hopId', 'provider', 'fromNode', 'toNode', 'fromCurrency', 'toCurrency', 'cutoffTime')] for leg in said['hops']] == [leg['hop'] for leg in mine['legs']]]
        checks['time'] += [said['departureTime'] == pay['requestTime'], said['arrivalTime'] == mine['arrival'], said['elapsedMinutes'] == mine['minutes']]
        checks['reason'].append(said.get('rejectionReasons', []) == mine['against'])
        for a, b in zip(said['hops'], mine['legs']):
            checks['amount'] += [a[k] == b[k] for k in ('amountInMinor', 'feeMinor', 'netMinor', 'amountOutMinor', 'fxRoundingResidualMinor', 'quote')]
            checks['time'] += [a[k] == b[k] for k in ('startTime', 'arrivalTime')]
            checks['reason'].append(a['rejectionReasons'] == b['rejectionReasons'])
        if not mine['against'] and 'landedAmountMinor' in said:
            checks['cost'] += [said['landedAmountMinor'] == str(mine['landed']), said['referenceLandedMinor'] == text(mine['wanted']), said['totalCostDestinationMinor'] == text(mine['cost']), said['feesByCurrency'] == mine['fees'],
                               said['quoteExpiries'] == mine['ends'], said['earliestQuoteExpiry'] == (mine['ends'][0]['expiresAt'] if mine['ends'] else None)]
    first = (lambda r: (r['cost'], r['minutes'])) if data['objective'] == 'min_cost' else (lambda r: (r['minutes'], r['cost']))
    value = lambda r: (*first(r), len(r['legs']), r['id'])
    place = {r['id']: 1 + sum(value(other) < value(r) for other in good) for r in good}
    checks['order'] += [[(r['routeId'], r.get('rank')) for r in said_good] == sorted(place.items(), key=lambda item: item[1]), out['recommendedRoute'] == (said_good[0] if said_good else None),
                        out['result'] == ('route_recommended' if good else 'no_feasible_route')]
    return checks, len(own), len(good), len(routes) > limit


def grid_step(grid, name, row):
    a, b, x, y, fixed, share, rate, direct, quoted, ends, closes, minutes, (allowed, cleared, opened), limit = row
    began = datetime.strptime(grid['requestTime'], CLOCK)
    clock = lambda minute: (began + timedelta(minutes=minute)).strftime(CLOCK)
    quote = None if rate is None else {'quoteId': f'q-{name}', 'baseCurrency': x if direct else y, 'quoteCurrency': y if direct else x, 'rate': rate, 'quotedAt': clock(quoted), 'expiresAt': clock(ends)}
    return {'hopId': name, 'provider': f'p-{name}', 'fromNode': grid['places'][a], 'toNode': grid['places'][b], 'fromCurrency': x, 'toCurrency': y, 'fixedFeeMinor': fixed, 'percentageFee': share, 'fxQuote': quote,
            'cutoffTime': f'{closes // 60:02d}:{closes % 60:02d}', 'settlementMinutes': minutes, 'complianceEligible': allowed, 'sanctionsCleared': cleared, 'available': opened, 'maxAmountMinor': limit}


def grid_input(base, grid, network, amount, search, wish):
    began = datetime.strptime(grid['requestTime'], CLOCK)
    latest = None if wish['minutesAllowed'] is None else (began + timedelta(minutes=wish['minutesAllowed'])).strftime(CLOCK)
    return {**copy.deepcopy(base), 'payment': {'paymentId': network['id'], 'sourceNode': grid['places'][0], 'destinationNode': grid['places'][-1], 'sourceCurrency': 'USD', 'destinationCurrency': 'USD', 'amountMinor': amount,
                                               'referenceRate': '1', 'requestTime': grid['requestTime'], 'deadline': latest},
            'currencies': dict(grid['currencies']), 'hops': [grid_step(grid, f's{k:02d}', row) for k, row in enumerate(network['steps'])], 'search': dict(search), 'objective': wish['objective']}


def refusal_input(base, row):
    data = copy.deepcopy(base)

    def parent(path):
        at = data
        for step in path[:-1]:
            at = at[step]
        return at
    for path, value in row['set']:
        parent(path)[path[-1]] = value
    for path in row['remove']:
        del parent(path)[path[-1]]
    return data


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    refused = {case['id'] for case in spec['cases'] if any(check['path'] in ('errorCode', 'code') for check in case['checks'])}
    executions = [(case['input'], observed[case['id']]) for case in spec['cases'] if case['id'] not in refused]
    answer = lambda out: {k: v for k, v in out.items() if k != 'configurationSha256'}
    order = closed = complete = points = 0
    for parts in product(grid['networks'], grid['amounts'], grid['searches'], grid['wishes']):
        data = grid_input(base, grid, *parts)
        out = run(data)
        executions.append((data, out))
        points += 1
        # An answer without routes is never right here.
        fine = 'feasibleRoutes' in out
        order += not fine or answer(run({**data, 'hops': data['hops'][::-1]})) != answer(out)
        if len(all_routes(data)) < data['search']['maxPaths']:
            complete += 1
            more = run({**data, 'hops': [*data['hops'], grid_step(grid, 'closed', grid['closedStep'])]})
            closed += not fine or more.get('feasibleRoutes') != out['feasibleRoutes']
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared, computed, routes, possible, stopped = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0), 0, 0, 0, 0
    for data, out in executions:
        if 'feasibleRoutes' not in out:
            wrong['status'] += 1
            compared['status'] += 1
            continue
        computed += 1
        groups, count, good, early = compare(data, out)
        routes, possible, stopped = routes + count, possible + good, stopped + early
        for name, agreements in groups.items():
            wrong[name] += agreements.count(False)
            compared[name] += len(agreements)
    return [
        metric('status-mismatch-count', wrong['status'], 'executions', compared['status']),
        *[metric(f'{group}-mismatch-count', wrong[group], 'fields', compared[group]) for group in GROUPS[1:]],
        metric('list-order-mismatch-count', order, 'executions', points),
        metric('closed-step-mismatch-count', closed, 'executions', complete),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('compared-route-count', routes, 'routes'),
        metric('possible-route-count', possible, 'routes'),
        metric('stopped-search-count', stopped, 'executions'),
        unavailable('real-cost-saving', 'ratio'),
    ]
