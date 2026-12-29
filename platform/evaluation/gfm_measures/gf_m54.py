"""GF-M54 (#166): turning points, separated periods and scores of supplied signals, recomputed from the declared rules.

Everything is an exact fraction until it is compared. Turns are found from the first later day that passes the price or
completes the move, and purging compares sets of days. No engine module is imported.
"""
import copy
from fractions import Fraction as F
from itertools import product
import math

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('status', 'turn', 'partition', 'base-rate', 'score', 'match', 'trade', 'summary')
NEAR = F(1, 10 ** 12)


def turning(prices, move, prior, horizon):
    rows = []
    for i in range(prior, len(prices)):
        for name, side in (('top', 1), ('bottom', -1)):
            if any((prices[i] - p) * side <= 0 for p in prices[i - prior:i]):
                continue
            for j, later in enumerate(prices[i + 1:i + 1 + horizon], i + 1):
                change = (later - prices[i]) * side
                if change > 0:
                    break
                if -change >= move * prices[i]:
                    rows.append({'bar': i, 'direction': name, 'confirmationBar': j, 'targetWindow': [i - prior, i + horizon]})
                    break
    return rows


def periods(data):
    """days that each partition keeps, and what is said about it"""
    prior, horizon, n = data['event']['priorBars'], data['event']['horizonBars'], len(data['prices'])
    full = {p['id']: [t for t in range(p['start'], p['end']) if t >= prior and t + horizon < n] for p in data['partitions']}
    around = lambda t: set(range(t - prior, t + horizon + 1))
    tests = [full[p['id']] for p in data['partitions'] if p['role'] == 'test' and full[p['id']]]
    seen = set().union(*(around(t) for days in tests for t in days))
    after = {days[-1] + k for days in tests for k in range(1, data['embargoBars'] + 1)}
    rows, kept = [], {}
    for p in data['partitions']:
        days = full[p['id']]
        purged = [t for t in days if p['role'] == 'train' and around(t) & seen]
        embargoed = [t for t in days if p['role'] == 'train' and t in after and t not in purged]
        kept[p['id']] = [t for t in days if t not in purged and t not in embargoed]
        rows.append({**p, 'purgedBars': len(purged), 'embargoedBars': len(embargoed), 'usableBars': len(kept[p['id']]), 'unresolvedBars': p['end'] - p['start'] - len(days)})
    overlap = sum(bool(around(t) & seen) for p in data['partitions'] if p['role'] == 'train' for t in kept[p['id']])
    roles = {p['role'] for p in data['partitions'] if full[p['id']]}
    window = {'firstBar': prior, 'lastBar': n - 1 - horizon, 'unresolvedBarsByPartition': {row['id']: row['unresolvedBars'] for row in rows}}
    return rows, kept, window, roles == {'train', 'test'}, overlap


def average(values):
    return sum(values, F(0)) / len(values) if values else None


def summary(events, points, trades, matched, regime=None):
    here = lambda name: regime in (None, name)
    events = [e for e in events if here(e['regime'])]
    points = [p for p in points if here(p['regime'])]
    trades = [t for t in trades if here(t['regime'])]
    net = [t['netReturn'] for t in trades if t['status'] == 'complete']
    found = sum((p['bar'], p['direction']) in matched for p in points)
    mean = average(net)
    error = math.sqrt(sum((v - mean) ** 2 for v in net) / (len(net) - 1) / len(net)) if len(net) > 1 else None
    total, high, fall = F(0), F(0), F(0)
    for value in net:
        total += value
        high = max(high, total)
        fall = max(fall, high - total)
    return {'signals': len(events), 'turningPoints': len(points), 'precision': F(sum(e['turn'] is not None for e in events), len(events)) if events else None,
            'recall': F(found, len(points)) if points else None, 'missedReversals': len(points) - found, 'completeTrades': len(net), 'incompleteTrades': len(trades) - len(net),
            'netReturn': {'count': len(net), 'mean': mean, 'standardError': error}, 'cumulativeNetReturn': total, 'maxDrawdown': fall}


def recomputed(data):
    event, terms, back = data['event'], data['evaluation'], data['features']['lookbackBars']
    prices, regimes = [F(p) for p in data['prices']], data['regimes']
    rows, kept, window, both, overlap = periods(data)
    out = {'partition': {'window': window}, 'overlap': overlap, 'turns': 0, 'matches': 0}
    if not both:
        return {**out, 'status': 'unavailable_no_resolved_bars', 'base-rate': None}
    turns = turning(prices, F(event['minimumMove']), event['priorBars'], event['horizonBars'])
    is_turn = {(t['bar'], t['direction']) for t in turns}
    ends = {p['id']: p['end'] for p in data['partitions']}
    counted = [t for p in rows if p['role'] == 'train' for t in kept[p['id']] if t >= back and t + event['horizonBars'] <= ends[p['id']] - 1]
    rate = {'bars': len(counted), **{d: F(sum((t, d) in is_turn for t in counted), len(counted)) for d in ('top', 'bottom')}} if counted else None
    days = sorted(t for p in rows if p['role'] == 'test' for t in kept[p['id']])
    given = [(t, data['signals'][t]['direction'], F(data['signals'][t]['probability'])) for t in days if data['signals'][t] is not None and t >= back]
    out.update({'base-rate': rate, 'score': {'abstainedBars': len(days) - len(given)}})
    if not given:
        return {**out, 'status': 'abstained_insufficient_data'}
    out['partition']['rows'] = rows

    points = [{**t, 'regime': regimes[t['bar']]} for t in turns if t['bar'] in days]
    events, trades = [], []
    for t, d, p in given:
        if p < F(terms['threshold']):
            continue
        close = sorted((abs(t - x['bar']), x['bar']) for x in points if x['direction'] == d and abs(t - x['bar']) <= terms['matchToleranceBars'])
        turn = close[0][1] if close else None
        events.append({'bar': t, 'direction': d, 'turn': turn, 'regime': regimes[t]})
        start = t + terms['signalDelayBars']
        end = start + event['horizonBars']
        trade = {'signalBar': t, 'direction': d, 'regime': regimes[t], 'status': 'complete' if end < len(prices) else 'incomplete_beyond_series'}
        if end < len(prices):
            gain = prices[end] / prices[start] - 1
            gross = gain if d == 'bottom' else -gain
            trade.update(entryBar=start, exitBar=end, matched=turn is not None, grossReturn=gross, netReturn=gross - F(terms['costPerTrade']) * 2)
        trades.append(trade)
    matched = {(e['turn'], e['direction']) for e in events if e['turn'] is not None}
    right = {t: int((t, d) in is_turn) for t, d, _ in given}
    n, table = terms['calibrationBins'], []
    for b in range(n):
        low, high = F(b, n), F(b + 1, n)
        members = [(t, p) for t, _, p in given if low <= p and (p < high or b == n - 1)]
        table.append({'lower': low, 'upper': high, 'count': len(members), 'meanProbability': average([p for _, p in members]), 'observedFrequency': average([F(right[t]) for t, _ in members])})
    lags = sorted(e['bar'] - e['turn'] for e in events if e['turn'] is not None)
    middle = F(lags[(len(lags) - 1) // 2] + lags[len(lags) // 2], 2) if lags else None
    out['score'].update(scoredBars=len(given), brierScore=average([(p - right[t]) ** 2 for t, _, p in given]), calibration=table,
                        trainingBaseRateBrier=average([(rate[d] - right[t]) ** 2 for t, d, _ in given]) if rate else None)
    return {**out, 'status': 'computed_provisional', 'turn': turns, 'trade': trades, 'turns': len(turns), 'matches': len(lags),
            'match': {'values': lags, 'median': middle, 'early': sum(v < 0 for v in lags), 'onTime': sum(v == 0 for v in lags), 'late': sum(v > 0 for v in lags)},
            'summary': {'threshold': F(terms['threshold']), 'overall': summary(events, points, trades, matched),
                        'byRegime': {name: summary(events, points, trades, matched, name) for name in {regimes[t] for t in days}},
                        'noSignal': {'signals': 0, 'recall': 0 if points else None, 'missedReversals': len(points), 'netReturn': 0}}}


def reported(out):
    found = {'partition': {'window': out['resolvedWindow']}, 'base-rate': out['trainingBaseRate']}
    if 'abstainedBars' in out:
        found['score'] = {'abstainedBars': out['abstainedBars']}
    if out['computationStatus'] != 'computed_provisional':
        return found
    scores = out['evaluation']
    found['partition']['rows'] = out['partitions']
    found['score'].update(scoredBars=out['scoredBars'], brierScore=scores['brierScore'], calibration=scores['calibration'], trainingBaseRateBrier=scores['baselines']['trainingBaseRateBrier'])
    return {**found, 'turn': out['labels'], 'match': scores['leadLag'], 'trade': scores['trades'],
            'summary': {'threshold': scores['threshold'], 'overall': scores['overall'], 'byRegime': scores['byRegime'], 'noSignal': scores['baselines']['noSignal']}}


def leaves(value, path=()):
    if isinstance(value, dict):
        return {k: v for key, item in value.items() for k, v in leaves(item, (*path, key)).items()} or {path: 'empty'}
    if isinstance(value, (list, tuple)):
        return {k: v for i, item in enumerate(value) for k, v in leaves(item, (*path, i)).items()} or {path: 'empty'}
    return {path: value}


def equal(found, own):
    if isinstance(found, bool) or isinstance(own, bool) or not isinstance(found, (int, float)) or not isinstance(own, (int, float, F)):
        return type(found) is type(own) and found == own
    return math.isfinite(found) and abs(F(found) - F(own)) <= NEAR


def differences(found, own):
    """differing and compared values. A value that only one side has differs."""
    found, own = leaves(found), leaves(own)
    names = found.keys() | own.keys()
    return sum(k not in found or k not in own or not equal(found[k], own[k]) for k in names), len(names)


def grid_input(base, grid, prices, event, partitions, embargo, signals, terms):
    count, cycle = len(prices['prices']), signals['cycle']
    return {**copy.deepcopy(base), 'prices': list(prices['prices']), 'regimes': [row['name'] for row in grid['regimes'] for _ in range(row['bars'])],
            'event': {key: event[key] for key in ('minimumMove', 'priorBars', 'horizonBars')}, 'features': {'lookbackBars': event['lookbackBars']},
            'partitions': copy.deepcopy(partitions), 'embargoBars': embargo, 'signals': [copy.deepcopy(cycle[i % len(cycle)]) for i in range(count)], 'evaluation': dict(terms)}


def grid_inputs(base, grid):
    return [grid_input(base, grid, *row) for row in product(*(grid[key] for key in ('series', 'events', 'partitions', 'embargoBars', 'signals', 'evaluations')))]


def text(value):
    """a decimal of at most 12 places"""
    whole = value * 10 ** 12
    assert whole.denominator == 1
    return f'{whole.numerator // 10 ** 12}.{whole.numerator % 10 ** 12:012d}'.rstrip('0').rstrip('.')


def scaled(data, factor, last=None):
    start = 0 if last is None else len(data['prices']) - last
    return {**data, 'prices': [text(F(p) * F(factor)) if i >= start else p for i, p in enumerate(data['prices'])]}


def refusal_input(base, row):
    data = copy.deepcopy(base)

    def parent(path):
        at = data
        for step in path[:-1]:
            at = at[step]
        return at
    for path, value in row['set']:
        parent(path)[path[-1]] = copy.deepcopy(value)
    for path in row['remove']:
        del parent(path)[path[-1]]
    return data


def plain(out):
    return {k: v for k, v in out.items() if k != 'configurationSha256'}


def early_turns(out, last):
    return out.get('computationStatus'), [row for row in out.get('labels', []) if row['targetWindow'][1] < last]


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    # Study cases about a refusal or a blocked request are reference checks only.
    executions = [(case['input'], observed[case['id']]) for case in spec['cases'] if observed[case['id']].get('computationStatus') not in (None, 'blocked')]
    price = ahead = order = points = 0
    later = grid['laterPrices']
    for data in grid_inputs(base, grid):
        out = run(data)
        executions.append((data, out))
        points += 1
        price += plain(out) != plain(run(scaled(data, grid['priceFactor'])))
        first = len(data['prices']) - later['bars']
        ahead += early_turns(out, first) != early_turns(run(scaled(data, later['factor'], later['bars'])), first)
        turned = plain(run({**data, 'partitions': data['partitions'][::-1]}))
        if 'partitions' in turned:
            turned['partitions'] = turned['partitions'][::-1]
        order += plain(out) != turned
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0)
    computed = unscored = turns = matches = overlap = training = 0
    for data, out in executions:
        own = recomputed(data)
        compared['status'] += 1
        overlap += own['overlap']
        training += sum(p['usableBars'] for p in own['partition'].get('rows', []) if p['role'] == 'train')
        if out.get('computationStatus') != own['status']:
            wrong['status'] += 1
            continue
        computed += own['status'] == 'computed_provisional'
        unscored += own['status'] != 'computed_provisional'
        turns += own['turns']
        matches += own['matches']
        for group, found in reported(out).items():
            bad, count = differences(found, own[group])
            wrong[group] += bad
            compared[group] += count
    named = lambda group, unit='fields': metric(f'{group}-mismatch-count', wrong[group], unit, compared[group])
    return [
        named('status', 'executions'), named('turn'), named('partition'),
        metric('training-overlap-count', overlap, 'days', training),
        *[named(group) for group in GROUPS[3:]],
        metric('price-scale-mismatch-count', price, 'executions', points),
        metric('look-ahead-count', ahead, 'executions', points),
        metric('partition-order-dependence-count', order, 'executions', points),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('unscored-executions', unscored, 'executions'),
        metric('turning-point-count', turns, 'turns'),
        metric('matched-signal-count', matches, 'signals'),
        unavailable('market-precision', 'ratio'),
        unavailable('realised-net-return', 'ratio'),
    ]
