"""GF-M53 (#165): price breakouts, replayed by an observer who reads one day after the other.

The observer keeps a list of open breakouts and settles them as the closes arrive. Rates are counted from that list.
Everything is an exact fraction until it is written with 12 decimals. No engine module is imported.
"""
import copy
from datetime import date, timedelta
from fractions import Fraction as F
from itertools import combinations, product

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('status', 'event', 'state', 'outcome', 'volume-swing', 'rate', 'age')
SIDES = {'up': 1, 'down': -1}


def written(value):
    """12 decimals, a half to the even digit; a missing number stays missing"""
    if value is None:
        return None
    units, rest = divmod(abs(value).numerator * 10 ** 12, abs(value).denominator)
    units += 2 * rest > abs(value).denominator or 2 * rest == abs(value).denominator and units % 2
    return f"{'-' if value < 0 and units else ''}{units // 10 ** 12}.{units % 10 ** 12:012d}"


def swing(closes):
    """the variance of the daily returns, from all differences between two of them"""
    returns = [after / before for before, after in zip(closes, closes[1:])]
    return sum((a - b) ** 2 for a, b in combinations(returns, 2)) / (len(returns) * (len(returns) - 1))


def watch(data):
    """(days in use, breakouts, repeated crossings)"""
    days = [{**{k: F(v) for k, v in bar.items() if k != 'date'}, 'date': bar['date']} for bar in data['bars']]
    days = days[:len(days) if data['asOfIndex'] is None else data['asOfIndex'] + 1]
    span, limits, least = data['lookbackBars'], [F(v) for v in data['volatilityRegimeUpperBounds']], data['minimumVolumeRatio']
    found, again, unsettled = [], 0, {}
    for today, day in enumerate(days):
        for event in found:  # later returns that become known today
            if today - event['at'] == data['outcomeHorizonBars']:
                event['later'] = (day['date'], SIDES[event['direction']] * (day['close'] - event['close']) / event['close'])
        open_before = set(unsettled)
        for direction, event in list(unsettled.items()):
            beyond = (day['close'] - event['level']) * SIDES[direction] > 0
            event['closes'] += beyond
            if not beyond or event['closes'] == data['confirmationBars']:
                event.update(state='confirmed' if beyond else 'failed', known=day['date'], delay=today - event['at'])
                del unsettled[direction]
        if today < span:
            continue
        before = days[today - span:today]
        for direction, level in (('up', max(d['high'] for d in before)), ('down', min(d['low'] for d in before))):
            if (day['close'] - level) * SIDES[direction] <= 0:
                continue
            if direction in open_before:
                again += 1
                continue
            volume = sum(d['volume'] for d in before)
            ratio = day['volume'] * span / volume if volume else None
            moved = swing([d['close'] for d in before] + [day['close']])
            event = {'at': today, 'date': day['date'], 'direction': direction, 'level': level, 'close': day['close'], 'state': 'pending', 'known': None, 'closes': 0, 'later': None,
                     'ratio': ratio, 'enough': None if ratio is None or least is None else ratio >= F(least), 'swing': sum(limit ** 2 < moved for limit in limits)}
            found.append(event)
            unsettled[direction] = event
    return days, found, again


def rates(events, cost):
    count = lambda state: sum(e['state'] == state for e in events)
    share = lambda part, whole: written(F(part, whole)) if whole else None
    settled, later = count('confirmed') + count('failed'), [e['later'][1] - cost for e in events if e['later']]
    return {'events': len(events), 'resolved': settled, 'pending': count('pending'), 'precision': share(count('confirmed'), settled), 'falseBreakoutRate': share(count('failed'), settled),
            'meanConfirmationDelayBars': share(sum(e['delay'] for e in events if e['state'] == 'confirmed'), count('confirmed')),
            'outcomesObserved': len(later), 'meanCostAdjustedReturn': written(sum(later) / len(later)) if later else None}


def compare(data, out):
    days, own, again = watch(data)
    checks, cost = {name: [] for name in GROUPS}, F(data['costBpsRoundTrip'], 10000)
    last, said = days[-1]['date'], out['events']
    checks['status'].append((out['computationStatus'], out['asOf'], out['duplicatePolicy'], out['confirmationScore']['status']) == ('computed', last, data['duplicatePolicy'], 'unavailable'))
    checks['event'] += [len(said) == len(own), out['suppressedDuplicateCrossings'] == again]
    for a, b in zip(said, own):
        checks['event'] += [a['eventDate'] == b['date'], a['direction'] == b['direction'], a['levelPrice'] == written(b['level']), a['closePrice'] == written(b['close']), a['distance'] == written(b['close'] / b['level'] - 1)]
        checks['state'] += [a['signalState'] == b['state'], a['stateObservedAt'] == b['known']]
        checks['outcome'].append(a['outcome'] == (b['later'] and {'availableAt': b['later'][0], 'directionalReturn': written(b['later'][1]), 'costAdjustedReturn': written(b['later'][1] - cost)}))
        checks['volume-swing'] += [a['volumeRatio'] == written(b['ratio']), a['volumeQualified'] is b['enough'], a['volatilityRegimeIndex'] == b['swing']]
    table = out['metrics']
    checks['rate'] += [table['all'] == rates(own, cost), table['volumeQualified'] == (None if data['minimumVolumeRatio'] is None else rates([e for e in own if e['enough']], cost)),
                       table['byVolatilityRegime'] == [{'regimeIndex': k, **rates([e for e in own if e['swing'] == k], cost)} for k in sorted({e['swing'] for e in own})]]
    age = (date.fromisoformat(data['decisionDate']) - date.fromisoformat(last)).days
    old, mark = age > data['maxAgeDays'], out['dataFreshness']
    checks['age'] += [[mark[k] for k in ('status', 'newestBar', 'decisionDate', 'ageDays', 'maxAgeDays')] == ['stale' if old else 'fresh', last, data['decisionDate'], age, data['maxAgeDays']],
                      out['warnings'] == (['stale_source_observation'] if old else [])]
    return checks, len(own), sum(e['state'] == 'failed' for e in own)


def grid_input(base, grid, path, setting, upto, age):
    first = date.fromisoformat(grid['firstDay'])
    bars = [{'date': str(first + timedelta(k * path['everyDays'])), **dict(zip(grid['columns'], row))} for k, row in enumerate(path['bars'])]
    last = date.fromisoformat(bars[-1 if upto is None else upto]['date'])
    return {**copy.deepcopy(base), 'bars': bars, **{k: v for k, v in setting.items() if k != 'id'}, 'asOfIndex': upto, 'decisionDate': str(last + timedelta(age['daysAfter'])), 'maxAgeDays': age['maxAgeDays']}


def wild_afterwards(data):
    """every price after the last day in use is a hundred times higher or lower"""
    data = copy.deepcopy(data)
    for k, bar in enumerate(data['bars'][data['asOfIndex'] + 1:]):
        bar.update({name: value for name, value in zip(('high', 'low', 'close', 'volume'), ('9000', '8000', '8500', '1') if k % 2 else ('0.9', '0.8', '0.85', '99999'))})
    return data


def other_unit(data, factor):
    data = copy.deepcopy(data)
    for bar in data['bars']:
        for name in ('high', 'low', 'close'):
            value = F(bar[name]) * F(factor)
            bar[name] = written(value)
    return data


def without_prices(out, factor=1):
    """the result with its prices in the first unit"""
    rows = [{**e, **{k: F(e[k]) * F(factor) for k in ('levelPrice', 'closePrice')}} for e in out['events']]
    return {**{k: v for k, v in out.items() if k != 'configurationSha256'}, 'events': rows}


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
    later = cut = unit = points = 0
    ok = lambda *answers: all('events' in out for out in answers)
    for parts in product(grid['paths'], grid['settings'], grid['lastDaysInUse'], grid['ages']):
        data = grid_input(base, grid, *parts)
        out = run(data)
        executions.append((data, out))
        points += 1
        # An answer without a list of breakouts is never right here.
        if data['asOfIndex'] is not None:
            cut += 1
            wild = run(wild_afterwards(data))
            later += not ok(out, wild) or without_prices(out) != without_prices(wild)
        again = run(other_unit(data, grid['priceFactor']))
        unit += not ok(out, again) or without_prices(out, grid['priceFactor']) != without_prices(again)
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared, computed, breakouts, failed = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0), 0, 0, 0
    for data, out in executions:
        if not ok(out):
            wrong['status'] += 1
            compared['status'] += 1
            continue
        computed += 1
        groups, count, lost = compare(data, out)
        breakouts, failed = breakouts + count, failed + lost
        for name, agreements in groups.items():
            wrong[name] += agreements.count(False)
            compared[name] += len(agreements)
    return [
        metric('status-mismatch-count', wrong['status'], 'executions', compared['status']),
        *[metric(f'{group}-mismatch-count', wrong[group], 'fields', compared[group]) for group in GROUPS[1:]],
        metric('later-price-mismatch-count', later, 'executions', cut),
        metric('price-unit-mismatch-count', unit, 'executions', points),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('compared-breakout-count', breakouts, 'breakouts'),
        metric('failed-breakout-count', failed, 'breakouts'),
        unavailable('real-market-return', 'ratio'),
    ]
