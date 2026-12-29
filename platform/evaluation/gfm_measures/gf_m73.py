"""GF-M73 (#185): every share of every plan offered alone to the made-up quotes.

The engine takes the smallest of several limits for a bucket. This measure offers one share after another and asks each
limit whether it has room for one more. The shortfall is the gain of a paper order that is filled at arrival, less the
gain of the cash and shares that are really held. Every comparison is exact. No engine module is imported.
"""
import copy
from decimal import Decimal
from fractions import Fraction as F
from itertools import product

from gfm_experiments import cases_of, metric, unavailable

PLANS = ('supplied', 'twap', 'vwap')
GROUPS = ('status', 'plan', 'fill', 'limit', 'cash', 'shortfall')


def exact(ratio):
    return None if ratio is None else F(int(ratio['numerator']), int(ratio['denominator']))


def plans(data):
    """the plan as supplied, one that deals the shares out in turn, and one by parts of the forecast"""
    quantity, forecast = data['order']['quantity'], data['forecastVolumes']
    even = [0] * len(forecast)
    for share in range(quantity):
        even[share % len(even)] += 1
    parts, whole = [quantity * volume for volume in forecast], sum(forecast)
    weighted = [part // whole for part in parts]
    # The shares lost by rounding down go to the largest remainders. Sorting keeps the earlier bucket first.
    for i in sorted(range(len(parts)), key=lambda i: -(parts[i] % whole))[:quantity - sum(weighted)]:
        weighted[i] += 1
    return dict(zip(PLANS, (list(data['schedule']), even, weighted)))


def replay(data, plan, delay):
    """one plan, share by share"""
    order, limits = data['order'], data['position']
    sign = 1 if order['side'] == 'buy' else -1
    price_key, size_key = ('askMinor', 'askShares') if sign > 0 else ('bidMinor', 'bidShares')
    arrival, closing = F(order['arrivalPriceMinor']), F(data['terminalReferenceMinor'])
    share_of_volume, fee_rate = F(data['participationCap']), F(data['feeBps']) / 10000
    held, got, cash, fees, drift, spread, buckets = limits['openingShares'], 0, F(0), F(0), F(0), F(0), []
    for now, state in enumerate(data['book']):
        quote, volume, asked = state['quote'], state['marketVolume'], plan[now - delay] if now >= delay else 0
        taken, before, stop = 0, cash, []
        for _ in range(asked):
            room = {'displayed_depth': quote is None or taken + 1 <= quote[size_key],
                    'participation': volume is None or taken + 1 <= share_of_volume * volume,
                    'remaining_order': got + 1 <= order['quantity'],
                    'position': limits['minimumShares'] <= held + sign <= limits['maximumShares']}
            stop = [name for name, free in room.items() if not free]
            stop += [reason for reason, value in (('missing_quote', quote), ('missing_market_volume', volume)) if value is None]
            if stop:
                break
            price, middle = F(quote[price_key]), (F(quote['bidMinor']) + F(quote['askMinor'])) / 2
            taken, got, held = taken + 1, got + 1, held + sign
            cash -= sign * price + price * fee_rate
            fees += price * fee_rate
            drift += sign * (middle - arrival)
            spread += sign * (price - middle)
        buckets.append({'requested': asked, 'filled': taken, 'held': held, 'got': got, 'why': stop, 'cash': cash - before,
                        'price': F(quote[price_key]) if taken else None, 'participation': F(taken, volume) if volume else None})
    paper = sign * order['quantity'] * (closing - arrival)
    real = cash + (held - limits['openingShares']) * closing
    missing = order['quantity'] - got
    return {'plan': plan, 'buckets': buckets, 'filled': got, 'missing': missing, 'held': held, 'late': sum(shares for made, shares in enumerate(plan) if made + delay >= len(data['book'])),
            'cash': cash, 'fees': fees, 'drift': drift, 'spread': spread, 'shortfall': paper - real, 'charge': missing * arrival * F(data['completionPenaltyBps']) / 10000,
            'value': order['quantity'] * arrival}


def described(data):
    """what the answer has to repeat from the question"""
    order = data['order']
    return {'computationStatus': 'computed_provisional', 'routing': 'not_supported_simulation_only', 'currency': order['currency'], 'minorDigits': order['minorDigits'], 'side': order['side'],
            'orderQuantity': order['quantity'], 'horizonBuckets': len(data['book']), 'bucketDurationMs': data['bucketDurationMs'], 'arrivalPriceMinor': F(order['arrivalPriceMinor']),
            'terminalReferenceMinor': F(data['terminalReferenceMinor']), 'participationCap': F(data['participationCap']), 'positionLimits': data['position'], 'feeBps': F(data['feeBps']),
            'completionPenaltyBps': F(data['completionPenaltyBps'])}


def rescaled(value, money=1, name=''):
    """a result with its amounts of money multiplied, and without its input digest"""
    if isinstance(value, dict):
        if set(value) == {'numerator', 'denominator'}:
            return exact(value) * (money if name.endswith('Minor') else 1)
        return {k: rescaled(v, money, k) for k, v in value.items() if k != 'configurationSha256'}
    if isinstance(value, list):
        return [rescaled(v, money, name) for v in value]
    return value


def unequal(pairs):
    pairs = list(pairs)
    return sum(a != b for a, b in pairs), len(pairs)


def plan_faults(data, out, own):
    """the differences between one replayed plan and the share-by-share replay, by group"""
    sign = 1 if data['order']['side'] == 'buy' else -1
    size, quantity, limits, rows = 'askShares' if sign > 0 else 'bidShares', data['order']['quantity'], data['position'], list(zip(out['buckets'], own['buckets'], data['book']))
    plan = [*zip(out['schedule'], own['plan']), (len(out['schedule']), len(own['plan'])), (sum(out['schedule']) <= quantity, True)]
    fill = [(out['filledShares'], own['filled']), (out['unfilledShares'], own['missing']), (out['expiredInTransitShares'], own['late']), (out['closingPositionShares'], own['held']),
            (exact(out['completion']), F(own['filled'], quantity)), (len(out['buckets']), len(data['book']))]
    limit, cash = [], [(exact(out['netCashMinor']), own['cash']), (exact(out['feesMinor']), own['fees']), (exact(out['grossNotionalMinor']), -sign * (own['cash'] + own['fees'])),
                       (exact(out['averageFillPriceMinor']), -sign * (own['cash'] + own['fees']) / own['filled'] if own['filled'] else None)]
    for row, mine, state in rows:
        fill += [(row['requestedShares'], mine['requested']), (row['filledShares'], mine['filled']), (row['cancelledIocShares'], mine['requested'] - mine['filled']), (row['positionShares'], mine['held']), (row['cumulativeFilledShares'], mine['got'])]
        filled, quote, volume = row['filledShares'], state['quote'], state['marketVolume']
        within = 0 <= filled <= (quote[size] if quote and volume is not None else 0) and filled <= F(data['participationCap']) * (volume or 0) and row['cumulativeFilledShares'] <= quantity
        limit += [(row['bindingLimits'], mine['why']), (within and limits['minimumShares'] <= row['positionShares'] <= limits['maximumShares'], True), (exact(row['participation']), mine['participation'])]
        cash += [(exact(row['fillPriceMinor']), mine['price']), (exact(row['netCashMinor']), mine['cash'])]
    total, charge, each = own['shortfall'], own['charge'], 10000 / own['value']
    parts = {k: exact(out[k]) for k in ('marketMovementMinor', 'quotedSpreadCostMinor', 'feesMinor', 'executionShortfallMinor', 'opportunityCostMinor', 'totalShortfallMinor')}
    shortfall = [(parts['totalShortfallMinor'], total), (parts['marketMovementMinor'], own['drift']), (parts['quotedSpreadCostMinor'], own['spread']), (exact(out['completionPenaltyMinor']), charge),
                 (sum(exact(row['executionCostMinor']) for row in out['buckets']), parts['executionShortfallMinor']), (parts['marketMovementMinor'] + parts['quotedSpreadCostMinor'] + parts['feesMinor'], parts['executionShortfallMinor']),
                 (parts['executionShortfallMinor'] + parts['opportunityCostMinor'], total), (exact(out['totalShortfallBps']), total * each), (exact(out['penalizedCostBps']), (total + charge) * each), (exact(out['rewardBps']), -(total + charge) * each)]
    return {'plan': plan, 'fill': fill, 'limit': limit, 'cash': cash, 'shortfall': shortfall}


def grid_input(base, grid, market, order, limits, costs):
    data = copy.deepcopy(base)
    data['order'].update({k: order[k] for k in ('side', 'quantity')}, arrivalPriceMinor=market['arrivalPriceMinor'], currency='EUR')
    data.update({k: copy.deepcopy(market[k]) for k in ('book', 'forecastVolumes', 'terminalReferenceMinor')}, schedule=list(order['schedule']), latencyBuckets=list(grid['delays']),
                participationCap=limits['participationCap'], position={k: limits[k] for k in ('openingShares', 'minimumShares', 'maximumShares')}, **{k: costs[k] for k in ('feeBps', 'completionPenaltyBps')})
    return data


def repriced(data, change):
    data = copy.deepcopy(data)
    for row, key in [(data['order'], 'arrivalPriceMinor'), (data, 'terminalReferenceMinor'), *((state['quote'], key) for state in data['book'] if state['quote'] for key in ('bidMinor', 'askMinor'))]:
        row[key] = format(change(Decimal(row[key])), 'f')
    return data


def later(data, delay):
    """the plan written `delay` buckets later, to be sent without delay"""
    plan = data['schedule']
    return {**data, 'schedule': ([0] * delay + plan)[:len(plan)], 'latencyBuckets': [0]}


def replayed_all(*answers):
    return all('runs' in out for out in answers)


def moved(out):
    """the supplied plan of a single delay, without what only names the delay"""
    plan = rescaled(out['runs'][0]['schedules']['supplied'])
    return {k: [{a: b for a, b in row.items() if a != 'arrivingDecisionBucket'} for row in v] if k == 'buckets' else v for k, v in plan.items() if k not in ('schedule', 'expiredInTransitShares')}


def mirrored(data):
    """the opposite order where every price lies as far on the other side of the arrival price"""
    twice = 2 * Decimal(data['order']['arrivalPriceMinor'])
    data = repriced(data, lambda price: twice - price)
    data['order']['side'] = 'sell' if data['order']['side'] == 'buy' else 'buy'
    for state in data['book']:
        if state['quote']:
            quote = state['quote']
            state['quote'] = {'bidMinor': quote['askMinor'], 'askMinor': quote['bidMinor'], 'bidShares': quote['askShares'], 'askShares': quote['bidShares']}
    limits = data['position']
    data['position'] = {'openingShares': -limits['openingShares'], 'minimumShares': -limits['maximumShares'], 'maximumShares': -limits['minimumShares']}
    return data


def unsigned(out, sign):
    """what an order and its mirror image share"""
    return [[(name, plan['schedule'], plan['closingPositionShares'] * sign, *(exact(plan[k]) for k in ('marketMovementMinor', 'quotedSpreadCostMinor', 'opportunityCostMinor', 'completionPenaltyMinor')),
              [(row['filledShares'], row['bindingLimits'], row['positionShares'] * sign) for row in plan['buckets']]) for name, plan in one['schedules'].items()] for one in out['runs']]


def roomier(data, factor):
    data = copy.deepcopy(data)
    for state in data['book']:
        state['marketVolume'] = None if state['marketVolume'] is None else state['marketVolume'] * factor
        if state['quote']:
            state['quote'].update({k: state['quote'][k] * factor for k in ('bidShares', 'askShares')})
    return data


def filled_so_far(out):
    return [row['cumulativeFilledShares'] for one in out['runs'] for name in PLANS for row in one['schedules'][name]['buckets']]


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
    scale = shift = single = mirror = loss = points = 0
    money, delay, room = grid['currencyFactor'], grid['shiftedDelay'], grid['roomFactor']
    for parts in product(grid['markets'], grid['orders'], grid['limits'], grid['costs']):
        data = grid_input(base, grid, *parts)
        out = run(data)
        executions.append((data, out))
        points += 1
        dearer, single_delay, shifted, opposite, wider = (run(other) for other in (
            repriced(data, lambda price: price * money), {**data, 'latencyBuckets': [delay]}, later(data, delay), mirrored(data), roomier(data, room)))
        alone = [run({**data, 'latencyBuckets': [one]}) for one in sorted(grid['delays'])]
        # An answer without a replay is never right here.
        scale += not replayed_all(out, dearer) or rescaled(out, money) != rescaled(dearer)
        shift += not replayed_all(single_delay, shifted) or moved(single_delay) != moved(shifted)
        single += not replayed_all(out, *alone) or [one['runs'][0] for one in alone] != out['runs']
        mirror += not replayed_all(out, opposite) or unsigned(out, 1) != unsigned(opposite, -1)
        loss += not replayed_all(out, wider) or any(more < now for now, more in zip(filled_so_far(out), filled_so_far(wider)))
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0)
    computed = replayed = incomplete = late = 0
    for data, out in executions:
        compared['status'] += 1
        if 'runs' not in out:
            wrong['status'] += 1
            continue
        computed += 1
        delays, supplied = sorted(data['latencyBuckets']), plans(data)
        said = {k: exact(out[k]) if isinstance(out[k], dict) and 'numerator' in out[k] else out[k] for k in described(data)}
        same = said == described(data) and [(one['latencyBuckets'], one['latencyMs'], set(one['schedules'])) for one in out['runs']] == [(d, d * data['bucketDurationMs'], set(PLANS)) for d in delays]
        for wait, one in zip(delays, out['runs']):
            for name in PLANS:
                own = replay(data, supplied[name], wait)
                same &= one['schedules'][name]['executionStatus'] == ('incomplete_unfilled' if own['missing'] else 'complete')
                for group, pairs in plan_faults(data, one['schedules'][name], own).items():
                    bad, count = unequal(pairs)
                    wrong[group] += bad
                    compared[group] += count
                replayed += 1
                incomplete += own['missing'] > 0
                late += own['late']
        wrong['status'] += not same
    return [
        metric('status-mismatch-count', wrong['status'], 'executions', compared['status']),
        *[metric(f'{group}-mismatch-count', wrong[group], 'fields', compared[group]) for group in GROUPS[1:]],
        metric('currency-scale-mismatch-count', scale, 'executions', points),
        metric('delay-shift-mismatch-count', shift, 'executions', points),
        metric('single-delay-mismatch-count', single, 'executions', points),
        metric('mirror-mismatch-count', mirror, 'executions', points),
        metric('more-room-loss-count', loss, 'executions', points),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('compared-plan-count', replayed, 'plans'),
        metric('incomplete-plan-count', incomplete, 'plans'),
        metric('late-share-count', late, 'shares'),
        unavailable('live-shortfall-forecast-error', 'ratio'),
        unavailable('trained-policy-saving', 'ratio'),
    ]
