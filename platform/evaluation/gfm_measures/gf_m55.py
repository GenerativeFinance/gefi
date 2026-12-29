"""GF-M55 (#167): macro surprises and positions, from a calendar that is read one day after the other.

A diary keeps, for each series, the newest period that has come out. Positions come from one table of series and assets,
rank correlations from comparisons of pairs and drawdowns from all pairs of events. Amounts are exact fractions. No
engine module is imported.
"""
import copy
from datetime import date, timedelta
from fractions import Fraction as F
from itertools import product
from math import inf, nextafter

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('status', 'release', 'position', 'return', 'rank', 'comparison', 'summary')


def sign(value):
    return (value > 0) - (value < 0)


def close(said, exact):
    """the nearest binary64 number, or one of its two neighbours"""
    if said is None or exact is None:
        return said is exact
    return isinstance(said, float) and nextafter(said, -inf) <= exact <= nextafter(said, inf)


def close_root(said, side, square):
    """the same for side * sqrt(square)"""
    if not isinstance(said, float) or sign(said) != (side if square else 0):
        return False
    return F(max(0.0, nextafter(abs(said), -inf))) ** 2 <= square <= F(nextafter(abs(said), inf)) ** 2


def month_of(period):
    """months since year 0; a quarter counts from its first month"""
    year, rest = period.split('-')
    return 12 * int(year) + (3 * int(rest[1:]) - 3 if rest[0] == 'Q' else int(rest) - 1)


def diary(data):
    """for each signal: {series: (period, first day, first value, last day of a change)}, and how often an older period came out last"""
    signals = [(row['signalOn'], 1, k) for k, row in enumerate(data['events'])]
    # On one day the releases come first.
    known, last, pages, late = {}, {}, {}, 0
    for day, kind, item in sorted([(row['publishedOn'], 0, k) for k, row in enumerate(data['releases'])] + signals):
        if kind == 0:
            row = data['releases'][item]
            mine = known.setdefault(row['series'], {})
            if row['period'] in mine:
                mine[row['period']][2] = day
            else:
                mine[row['period']] = [day, F(row['value']), day]
                last[row['series']] = row['period']
        else:
            pages[item] = {}
            for series, mine in known.items():
                newest = max(mine, key=month_of)
                late += last[series] != newest and mine[last[series]][0] > mine[newest][0]
                pages[item][series] = (newest, *mine[newest])
    return [pages[k] for k in range(len(signals))], late


def rank_score(left, right):
    """(side, square) of Spearman's coefficient: a rank is half the number of values below minus half the number above"""
    if len(left) < 3:
        return None
    place = lambda values: [sum(sign(v - w) for w in values) for v in values]
    a, b = place(left), place(right)
    both, spread = sum(x * y for x, y in zip(a, b)), sum(x * x for x in a) * sum(y * y for y in b)
    return (sign(both), F(both * both, spread)) if spread else None


def recompute(data):
    policy = {k: F(v) for k, v in data['policy'].items()}
    names = [a['id'] for a in data['assets']]
    themes = sorted({s['theme'] for s in data['series']})
    table = {(s['id'], a['id']): s['sign'] * F(a['exposures'].get(s['theme'], '0')) for s in data['series'] for a in data['assets']}
    expected = {(k['series'], k['period']): F(k['value']) for k in data['consensus']}
    pages, late = diary(data)
    rows = []
    nothing = dict.fromkeys(names, F(0))
    for event, page in zip(data['events'], pages):
        returns = {a: F(v) for a, v in event['forwardReturns'].items()}
        used = {}
        for s in data['series']:
            period, first, value, changed = page.get(s['id'], (None,) * 4)
            if period and (date.fromisoformat(event['signalOn']) - date.fromisoformat(first)).days <= data['policy']['maxStalenessDays'] and (s['id'], period) in expected:
                used[s['id']] = {'period': period, 'first': first, 'value': value, 'changed': changed, 'expected': expected[s['id'], period], 'z': (value - expected[s['id'], period]) / F(s['scale'])}
        count = {t: sum(s['id'] in used and s['theme'] == t for s in data['series']) for t in themes}
        # What one series adds to one position, before the limit.
        share = {(s['id'], a): policy['positionScale'] * table[s['id'], a] * used[s['id']]['z'] / count[s['theme']] for s in data['series'] if s['id'] in used for a in names}
        raw = {a: sum(v for (_, b), v in share.items() if b == a) for a in names}
        size = sum(abs(v) for v in raw.values())
        factor = min(F(1), policy['maxGrossPosition'] / size) if size else F(1)
        simple = data['baselines']['simpleSurpriseSeries']
        books = {'signal': {a: factor * v for a, v in raw.items()},
                 'simple': {a: table[simple, a] * sign(used[simple]['z']) for a in names} if simple in used else nothing,
                 'held': {a: F(v) for a, v in data['baselines']['unchangedExposure'].items()}}
        before = rows[-1]['books'] if rows else dict.fromkeys(books, nothing)
        traded = {k: sum(abs(books[k][a] - before[k][a]) for a in names) for k in books}
        earned = {k: sum(books[k][a] * returns[a] for a in names) for k in books}
        rows.append({'used': used, 'factor': factor, 'books': books, 'traded': traded, 'earned': earned, 'kept': {k: earned[k] - policy['costPerUnitTurnover'] * traded[k] for k in books},
                     'score': {t: sum(s['sign'] * used[s['id']]['z'] for s in data['series'] if s['id'] in used and s['theme'] == t) / F(count[t] or 1) for t in themes},
                     'part': {t: factor * sum(v * returns[a] for (name, a), v in share.items() if next(s['theme'] for s in data['series'] if s['id'] == name) == t) for t in themes},
                     'cost': policy['costPerUnitTurnover'] * traded['signal'], 'rank': rank_score([books['signal'][a] for a in names], [returns[a] for a in names])})
    return rows, late


def same_path(said, values):
    n, total = len(values), sum(values)
    after = [sum(values[:k]) for k in range(n + 1)]
    fall = max(after[i] - after[j] for i in range(n + 1) for j in range(i, n + 1))
    error = said['perEvent']['standardError']
    # The variance from all pairs of values.
    square = sum((a - b) ** 2 for a in values for b in values) / F(2 * n * n * (n - 1)) if n > 1 else None
    return [close(said['total'], total), said['perEvent']['count'] == n, close(said['perEvent']['mean'], total / n), close(said['maxDrawdown'], fall), error is None if n < 2 else close_root(error, 1, square)]


def compare(data, out):
    rows, late = recompute(data)
    checks = {name: [] for name in GROUPS}
    numbers = lambda said, own: [said.keys() == own.keys(), *(said.get(k) == float(v) for k, v in own.items())]
    checks['status'].append((out['computationStatus'], out['tradeLagDays'], [[e[k] for k in ('id', 'signalOn', 'tradeOn')] for e in out['events']]) ==
                            ('computed_provisional', data['policy']['tradeLagDays'], [[e[k] for k in ('id', 'signalOn', 'tradeOn')] for e in data['events']]))
    for said, own in zip(out['events'], rows):
        listed = [{'series': k, 'period': u['period'], 'firstReleaseValue': float(u['value']), 'firstPublishedOn': u['first'], 'latestVintageOn': u['changed'], 'consensus': float(u['expected']), 'standardisedSurprise': float(u['z'])} for k, u in own['used'].items()]
        checks['release'] += [[row['series'] for row in said['inputsUsed']] == list(own['used']), *(a == b for a, b in zip(said['inputsUsed'], listed)), said['coverage'] == len(listed) / len(data['series'])]
        mine = own['books']['signal'].values()
        checks['position'] += [*numbers(said['themeScores'], own['score']), *numbers(said['positions'], own['books']['signal']), said['grossScaleFactor'] == float(own['factor']),
                               said['grossExposure'] == float(sum(map(abs, mine))), said['netExposure'] == float(sum(mine))]
        checks['return'] += [said['grossReturn'] == float(own['earned']['signal']), said['turnover'] == float(own['traded']['signal']), said['cost'] == float(own['cost']), said['netReturn'] == float(own['kept']['signal']),
                             *numbers(said['themeAttribution'], own['part'])]
        checks['rank'].append(said['informationCoefficient'] is None if own['rank'] is None else close_root(said['informationCoefficient'], *own['rank']))
        checks['comparison'] += numbers(said['baselines'], {'unchangedExposure': own['kept']['held'], 'simpleSurprise': own['kept']['simple']})
    total, ranks = out['summary'], [e['informationCoefficient'] for e in out['events'] if e['informationCoefficient'] is not None]
    checks['summary'] += [total['events'] == len(rows), total['informationCoefficientCount'] == sum(r['rank'] is not None for r in rows), close(total['turnover'], sum(r['traded']['signal'] for r in rows)),
                          total['themeAttribution'].keys() == rows[0]['part'].keys(), *(close(v, sum(r['part'].get(t, 0) for r in rows)) for t, v in total['themeAttribution'].items())]
    # Each listed correlation was checked above. Their mean may differ by the rounding of the list.
    mean = total['meanInformationCoefficient']
    checks['summary'].append(mean is None if not ranks else mean is not None and abs(F(mean) - sum(map(F, ranks)) / len(ranks)) <= F(1, 2 ** 52))
    for name, key in (('signal', 'signal'), ('unchangedExposure', 'held'), ('simpleSurprise', 'simple')):
        checks['summary'] += same_path(total[name], [r['kept'][key] for r in rows])
    return checks, len(rows), late


def grid_input(base, grid, world, policy, simple):
    year, month = map(int, grid['firstMonth'].split('-'))
    month -= (month - 1) % world['step']
    start = lambda k: (year + (month - 1 + k * world['step']) // 12, (month - 1 + k * world['step']) % 12 + 1)
    label = lambda k: '{}-{}'.format(start(k)[0], f'Q{start(k)[1] // 3 + 1}' if world['step'] == 3 else f'{start(k)[1]:02d}')
    names, assets = [f's{k}' for k in range(len(world['series']))], [f'a{k}' for k in range(len(world['assets']))]
    releases, consensus, events = [], [], []
    for series, k, days, values, expected in world['releases']:
        first = date(*start(k), 1)
        releases += [{'series': names[series], 'period': label(k), 'value': v, 'publishedOn': str(first + timedelta(d))} for d, v in zip(days, values)]
        if expected is not None:
            consensus.append({'series': names[series], 'period': label(k), 'value': expected, 'snapshotOn': str(first + timedelta(days[0] - 1))})
    for k, (days, returns) in enumerate(world['events']):
        signal = date(*start(0), 1) + timedelta(days)
        events.append({'id': f'e{k}', 'signalOn': str(signal), 'tradeOn': str(signal + timedelta(policy['tradeLagDays'])), 'forwardReturns': dict(zip(assets, returns))})
    return {**copy.deepcopy(base), 'series': [{'id': n, 'theme': t, 'sign': s, 'scale': c} for n, (t, s, c) in zip(names, world['series'])], 'releases': releases, 'consensus': consensus, 'events': events,
            'assets': [{'id': n, 'exposures': e} for n, e in zip(assets, world['assets'])], 'policy': {k: v for k, v in policy.items() if k != 'id'},
            'baselines': {'unchangedExposure': dict(zip(assets, world['unchanged'])), 'simpleSurpriseSeries': names[simple]}}


def known_until(data, k):
    """the input of somebody who stands at signal k; without any release yet, the next one stands in, because the list may not be empty"""
    day = data['events'][k]['signalOn']
    known = [row for row in data['releases'] if row['publishedOn'] <= day]
    return {**data, 'events': data['events'][:k + 1], 'releases': known or [min(data['releases'], key=lambda row: row['publishedOn'])]}


def refusal_input(base, row):
    data = copy.deepcopy(base)

    def parent(path):
        at = data
        for step in path[:-1]:
            at = at[step]
        return at
    for path, value in row['set']:
        at = parent(path)
        at.append(value) if isinstance(at, list) and path[-1] == len(at) else at.__setitem__(path[-1], value)
    for path in row['remove']:
        del parent(path)[path[-1]]
    return data


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    refused = {case['id'] for case in spec['cases'] if any(check['path'] in ('errorCode', 'code') for check in case['checks'])}
    executions = [(case['input'], observed[case['id']]) for case in spec['cases'] if case['id'] not in refused]
    later = cut = order = points = 0
    for parts in product(grid['worlds'], grid['policies'], grid['simpleSeries']):
        data = grid_input(base, grid, *parts)
        out = run(data)
        executions.append((data, out))
        points += 1
        whole = out.get('events', [])
        # An answer without events is never right here.
        order += not whole or run({**data, 'releases': data['releases'][::-1], 'consensus': data['consensus'][::-1]}).get('events') != whole
        for k in range(len(data['events']) - 1):
            cut += 1
            later += not whole or run(known_until(data, k)).get('events') != whole[:k + 1]
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared, computed, signals, late = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0), 0, 0, 0
    for data, out in executions:
        if len(out.get('events', [])) != len(data['events']):
            wrong['status'] += 1
            compared['status'] += 1
            continue
        computed += 1
        groups, count, old = compare(data, out)
        signals, late = signals + count, late + old
        for name, agreements in groups.items():
            wrong[name] += agreements.count(False)
            compared[name] += len(agreements)
    return [
        metric('status-mismatch-count', wrong['status'], 'executions', compared['status']),
        *[metric(f'{group}-mismatch-count', wrong[group], 'fields', compared[group]) for group in GROUPS[1:]],
        metric('later-number-mismatch-count', later, 'executions', cut),
        metric('list-order-mismatch-count', order, 'executions', points),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('compared-signal-count', signals, 'signals'),
        metric('late-old-number-count', late, 'signals'),
        unavailable('real-market-return', 'ratio'),
    ]
