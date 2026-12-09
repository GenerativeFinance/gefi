"""GF-M65 Avellaneda-Stoikov market-making replay measures (protocol gfm_protocols/GF-M65.json).

Each variant is replayed here from the input tape and the declared conventions of avellaneda-stoikov-replay-1.0.0:
requote times, optimal quotes, tick rounding, cancellation, suppression, self-cross rejection, fill matching and exact
accounting are recomputed and the engine's records, fills and P&L are compared against them, never trusted. The
population is a hand-built synthetic tape: nothing here measures a market, a venue or a realised fill.
"""
import copy
import math
from fractions import Fraction

from gfm_experiments import metric, unavailable, cases_of

STATES = ('filled', 'cancelled', 'unfilled_at_end', 'suppressed_inventory_limit', 'rejected_invalid_price', 'rejected_self_cross')


def exact(value):
    """An engine number {'exact': {'numerator', 'denominator'}} as a Fraction."""
    return Fraction(int(value['exact']['numerator']), int(value['exact']['denominator']))


def maybe(value):
    return None if value is None else exact(value)


def close(actual, expected, relative=1e-12):
    return type(actual) in (int, float) and math.isfinite(actual) and abs(actual - expected) <= relative * max(1.0, abs(expected))


def computed(out):
    return out.get('computationStatus') == 'computed_provisional'


def replay(data, variant, records):
    """Independent replay of one variant; returns the expected lifecycle, fills, accounting and per-event violations."""
    tick, size, limit = Fraction(data['tickSize']), int(data['quoteSize']), int(data['inventoryLimit'])
    gamma, sigma, k = (float(Fraction(data[key])) for key in ('riskAversion', 'volatility', 'liquidityK'))
    horizon, markout = Fraction(data['horizonSeconds']), Fraction(data['markoutSeconds'])
    cash0, inventory0 = Fraction(data['initialCash']), int(data['initialInventory'])
    latency, policy = Fraction(variant['cancelLatencySeconds']), variant['fillPolicy']
    by_id = {r['id']: r for r in records}
    state = {'cash': cash0, 'inventory': inventory0, 'mid': None, 'next': 0}
    live, ended, fills, marks = [], {}, [], []
    counts = {'formula': 0, 'limit': 0, 'cross': 0}

    def expire(now):
        for q in live[:]:
            if q['cancelAt'] is not None and q['cancelAt'] <= now:
                live.remove(q)
                ended[q['id']] = ('cancelled', q['cancelAt'], q['remaining'])

    def requote(now):
        for q in live:
            if q['cancelAt'] is None:
                q['cancelAt'] = now + latency
        expire(now)
        tau = max(float(horizon - now), 0.0)
        reservation = float(state['mid']) - state['inventory'] * gamma * sigma * sigma * tau
        spread = gamma * sigma * sigma * tau + (2 / gamma) * math.log1p(gamma / k)
        live_bids = sum(q['remaining'] for q in live if q['side'] == 'bid')
        live_asks = sum(q['remaining'] for q in live if q['side'] == 'ask')
        for side in ('bid', 'ask'):
            state['next'] += 1
            quote_id = f"{variant['id']}-q{state['next']}"
            record = by_id.get(quote_id)
            if record is None or record['side'] != side or record['size'] != size or exact(record['postedAt']) != now:
                counts['formula'] += 1
                ended[quote_id] = ('missing', None, None)
                continue
            counts['formula'] += not close(record['reservationPrice'], reservation) or not close(record['optimalSpread'], spread)
            r, s = record['reservationPrice'], record['optimalSpread']
            bid = math.floor(Fraction(r - s / 2) / tick) * tick
            ask = math.ceil(Fraction(r + s / 2) / tick) * tick
            ask = max(ask, bid + tick)
            price = bid if side == 'bid' else ask
            counts['formula'] += exact(record['price']) != price
            opposite = [q['price'] for q in live if q['side'] != side]
            if (side == 'bid' and state['inventory'] + live_bids + size > limit) or \
                    (side == 'ask' and state['inventory'] - live_asks - size < -limit):
                ended[quote_id] = ('suppressed_inventory_limit', now, size)
            elif price <= 0:
                ended[quote_id] = ('rejected_invalid_price', now, size)
            elif any(price >= o for o in opposite) if side == 'bid' else any(price <= o for o in opposite):
                ended[quote_id] = ('rejected_self_cross', now, size)
            else:
                live.append({'id': quote_id, 'side': side, 'price': price, 'remaining': size, 'postedAt': now, 'cancelAt': None})

    start_mid = None
    max_abs, peak, drawdown = abs(inventory0), None, Fraction(0)
    for event in data['events']:
        now, price = Fraction(event['time']), Fraction(event['price'])
        expire(now)
        changed = False
        if event['type'] == 'mid':
            state['mid'] = price
            start_mid = price if start_mid is None else start_mid
            changed = True
        else:
            remaining, ours = int(event['quantity']), 'ask' if event['side'] == 'buy' else 'bid'
            if policy == 'touch':
                hit = (lambda q: q['price'] <= price) if ours == 'ask' else (lambda q: q['price'] >= price)
            else:
                hit = (lambda q: q['price'] < price) if ours == 'ask' else (lambda q: q['price'] > price)
            eligible = sorted((q for q in live if q['side'] == ours and hit(q)),
                              key=lambda q: (q['price'] if ours == 'ask' else -q['price'], q['postedAt']))
            for q in eligible:
                if remaining == 0:
                    break
                quantity = min(remaining, q['remaining'])
                signed = quantity if ours == 'bid' else -quantity
                state['inventory'] += signed
                state['cash'] -= signed * q['price']
                q['remaining'] -= quantity
                remaining -= quantity
                fills.append((q['id'], event['seq'], now, ours, q['price'], quantity, state['mid']))
                if q['remaining'] == 0:
                    live.remove(q)
                    ended[q['id']] = ('filled', now, 0)
                changed = True
        counts['limit'] += abs(state['inventory']) > limit
        max_abs = max(max_abs, abs(state['inventory']))
        if changed and now < horizon:
            requote(now)
        bids = [q['price'] for q in live if q['side'] == 'bid']
        asks = [q['price'] for q in live if q['side'] == 'ask']
        counts['cross'] += bool(bids and asks and max(bids) >= min(asks))
        mark = state['cash'] + state['inventory'] * state['mid']
        peak = mark if peak is None else max(peak, mark)
        drawdown = max(drawdown, peak - mark)
        marks.append((now, state['mid']))
    for q in live:
        ended[q['id']] = ('unfilled_at_end', None, q['remaining'])

    final_mid = marks[-1][1]
    total = state['cash'] + state['inventory'] * final_mid - (cash0 + inventory0 * start_mid)
    capture = sum((mid - p) * n if side == 'bid' else (p - mid) * n for _, _, _, side, p, n, mid in fills)
    adverse, missing = Fraction(0), 0
    for _, _, time, side, _, n, mid in fills:
        if time + markout > marks[-1][0]:
            missing += 1
            continue
        later = [m for t, m in marks if t <= time + markout][-1]
        adverse += (1 if side == 'bid' else -1) * (mid - later) * n
    posted = sum(size for s, _, _ in ended.values() if s in ('filled', 'cancelled', 'unfilled_at_end'))
    traded = sum(n for *_, n, _ in fills)
    accounting = {
        'finalCash': state['cash'], 'finalInventory': state['inventory'], 'finalMid': final_mid,
        'cashConservationResidual': Fraction(0), 'inventoryConservationResidual': 0,
        'total': total, 'spreadCapture': capture, 'inventory': total - capture, 'adverseSelectionCost': adverse,
        'markoutsUnavailable': missing, 'fillRate': Fraction(traded, posted) if posted else None,
        'maxAbsInventory': max_abs, 'maxMarkToMidDrawdown': drawdown,
        'quoteStateCounts': {s: sum(e[0] == s for e in ended.values()) for s in STATES}}
    return ended, fills, accounting, counts


def compare(data, out):
    """Per execution: (formula, lifecycle, fill, accounting, limit, cross) mismatch counts summed over variants."""
    totals = [0] * 6
    for variant, got in zip(data['variants'], out['variants']):
        ended, fills, want, counts = replay(data, variant, got['quotes'])
        records = {r['id']: r for r in got['quotes']}
        lifecycle = len(set(records) ^ set(ended))
        for quote_id in set(records) & set(ended):
            r, (s, end, left) = records[quote_id], ended[quote_id]
            lifecycle += r['state'] != s or maybe(r['endedAt']) != end or (left is not None and r['unfilled'] != left)
        observed = [(f['quoteId'], f['eventSeq'], exact(f['time']), f['side'], exact(f['price']), f['quantity'], exact(f['midAtFill']))
                    for f in got['fills']]
        fill = sum(a != b for a, b in zip(observed, fills)) + abs(len(observed) - len(fills))
        pnl = got['pnl']
        reported = {
            'finalCash': exact(got['finalCash']), 'finalInventory': got['finalInventory'], 'finalMid': exact(got['finalMid']),
            'cashConservationResidual': exact(got['cashConservationResidual']),
            'inventoryConservationResidual': got['inventoryConservationResidual'],
            'total': exact(pnl['total']), 'spreadCapture': exact(pnl['spreadCapture']), 'inventory': exact(pnl['inventory']),
            'adverseSelectionCost': exact(pnl['adverseSelectionCost']), 'markoutsUnavailable': pnl['markoutsUnavailable'],
            'fillRate': maybe(got['fillRate']), 'maxAbsInventory': got['tail']['maxAbsInventory'],
            'maxMarkToMidDrawdown': exact(got['tail']['maxMarkToMidDrawdown']), 'quoteStateCounts': got['quoteStateCounts']}
        accounting = sum(reported[key] != want[key] for key in want)
        accounting += got['id'] != variant['id'] or got['fillPolicy'] != variant['fillPolicy'] \
            or exact(got['cancelLatencySeconds']) != Fraction(variant['cancelLatencySeconds'])
        for i, value in enumerate((counts['formula'], lifecycle, fill, accounting, counts['limit'], counts['cross'])):
            totals[i] += value
    totals[3] += len(data['variants']) != len(out['variants'])
    return totals


def mutate(base, name):
    data = copy.deepcopy(base)
    trade = next(e for e in data['events'] if e['type'] == 'trade')
    if name == 'trade-before-first-mid':
        data['events'] = data['events'][1:]
    elif name == 'off-tick-price':
        trade['price'] = '101.205'
    elif name == 'event-order':
        data['events'][2]['seq'] = 2
    elif name == 'zero-risk-aversion':
        data['riskAversion'] = '0'
    elif name == 'initial-inventory-over-limit':
        data['initialInventory'] = 3
    elif name == 'unknown-fill-policy':
        data['variants'][0]['fillPolicy'] = 'queue'
    elif name == 'invalid-trade-side':
        trade['side'] = 'cross'
    elif name == 'proof-required':
        data['requestedAssurance'] = 'proof_required'
    else:
        raise RuntimeError(f'GF-M65: undeclared refusal {name}')
    return data


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    inputs = cases_of(spec, set(protocol['population']['caseIds']))
    base = inputs[grid['base']]
    executions = [(inputs[name], observed[name]) for name in protocol['population']['caseIds'] if computed(observed[name])]

    def execute(change):
        data = copy.deepcopy(base)
        change(data)
        out = run(data)
        if computed(out):
            executions.append((data, out))
        return out

    latency_run = execute(lambda d: d.update(variants=copy.deepcopy(grid['latencyPolicyVariants'])))
    boundary = []
    for side, prices in (('buy', grid['buyTradePrices']), ('sell', grid['sellTradePrices'])):
        for price in prices:
            def change(d, side=side, price=price):
                trade = next(e for e in d['events'] if e['type'] == 'trade')
                trade.update(side=side, price=price)
                d['variants'] = copy.deepcopy(grid['boundaryVariants'])
            boundary.append(execute(change))
    for value in grid['inventoryLimits']:
        execute(lambda d: d.update(inventoryLimit=value))
    sweeps = {key: [execute(lambda d: d.update({field: value})) for value in grid[key]]
              for key, field in (('initialInventories', 'initialInventory'), ('liquidityK', 'liquidityK'), ('volatility', 'volatility'))}

    refusals = 0
    for refusal in grid['refusals']:
        out = run(mutate(base, refusal['id']))
        got = out.get('code') if refusal['id'] == 'proof-required' else out.get('errorCode')
        refusals += got != refusal['expectedErrorCode'] or computed(out) \
            or (refusal['id'] == 'proof-required' and out.get('computationStatus') != 'blocked')

    totals = [0] * 6
    for data, out in executions:
        totals = [a + b for a, b in zip(totals, compare(data, out))]

    def first(out):
        quotes = out['variants'][0]['quotes']
        return quotes[0], quotes[1], exact(quotes[1]['price']) - exact(quotes[0]['price'])
    monotonicity = 0
    for key, direction in (('liquidityK', -1), ('volatility', 1)):
        runs = sweeps[key]
        for low, high in zip(runs, runs[1:]):
            if not (computed(low) and computed(high)):
                monotonicity += 1
                continue
            (a, _, width_a), (b, _, width_b) = first(low), first(high)
            monotonicity += (b['optimalSpread'] - a['optimalSpread']) * direction <= 0
            monotonicity += (width_b - width_a) * direction < 0
    for low, high in zip(sweeps['initialInventories'], sweeps['initialInventories'][1:]):
        if not (computed(low) and computed(high)):
            monotonicity += 1
            continue
        monotonicity += first(high)[0]['reservationPrice'] >= first(low)[0]['reservationPrice']

    quotes = sum(len(v['quotes']) for _, out in executions for v in out['variants'])
    fills = sum(len(v['fills']) for _, out in executions for v in out['variants'])
    variants = sum(len(out['variants']) for _, out in executions)
    events = sum(len(data['events']) * len(data['variants']) for data, _ in executions)
    touch = sum(len(v['fills']) for out in boundary if computed(out) for v in out['variants'] if v['fillPolicy'] == 'touch')
    through = sum(len(v['fills']) for out in boundary if computed(out) for v in out['variants'] if v['fillPolicy'] == 'through')
    reference = observed[grid['base']]['variants'][0]['pnl']
    return [
        metric('quote-formula-mismatch-count', totals[0], 'quotes', quotes),
        metric('quote-lifecycle-mismatch-count', totals[1], 'quotes', quotes),
        metric('fill-replay-mismatch-count', totals[2], 'fills', fills),
        metric('accounting-mismatch-count', totals[3], 'fields', variants),
        metric('inventory-limit-violation-count', totals[4], 'events', events),
        metric('own-quote-cross-violation-count', totals[5], 'events', events),
        metric('quote-monotonicity-violation-count', monotonicity, 'grid steps', 6),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('reference-total-pnl', float(exact(reference['total'])), 'currency'),
        metric('reference-adverse-selection-cost', float(exact(reference['adverseSelectionCost'])), 'currency'),
        metric('boundary-touch-minus-through-fills', touch - through, 'fills', len(boundary)),
        metric('latency-grid-self-cross-rejections', sum(v['quoteStateCounts']['rejected_self_cross'] for v in latency_run['variants']),
               'quotes', len(latency_run['variants'])),
        unavailable('market-fill-rate', 'ratio'),
        unavailable('market-adverse-selection', 'currency'),
        unavailable('market-realized-pnl', 'currency'),
    ]
