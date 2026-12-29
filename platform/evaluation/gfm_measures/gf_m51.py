"""GF-M51 (#163): the trend rules traded in a cash account.

The engine works in returns and rounds amounts to 30 places. This account holds contracts and cash in exact fractions, joins
the prices of different contracts backwards from the last one, and rounds each reported value once. No engine module is
imported.
"""
import copy
from datetime import date, timedelta
from fractions import Fraction as F
from itertools import product

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('status', 'signal', 'exposure', 'equity', 'summary', 'always-long', 'period', 'variant', 'selection', 'age-mark')
LOST = 'RESEARCH_EQUITY_EXHAUSTED'


class LostEverything(Exception):
    pass


def shown(value):
    """the 12 places that a result reports, half to even"""
    if value is None:
        return None
    digits = round(abs(value) * 10 ** 12)
    text = f'{digits:013d}'
    return f"{'-' if value < 0 and digits else ''}{text[:-12]}.{text[-12:]}"


def joined(bars):
    """prices on the level of the last contract"""
    factor, prices = F(1), []
    for i in range(len(bars) - 1, -1, -1):
        prices.append(F(bars[i]['close']) * factor)
        if bars[i]['rollFromClose'] is not None:
            factor *= F(bars[i]['close']) / F(bars[i]['rollFromClose'])
    return prices[::-1]


def direction(prices, rule):
    """what the rule says after the last of these prices"""
    now, slow, name = prices[-1], rule['slowBars'], rule['rule']
    if name == 'moving_average_crossover':
        if len(prices) < slow:
            return None
        above = sum(prices[-rule['fastBars']:]) * slow - sum(prices[-slow:]) * rule['fastBars']
    elif len(prices) <= slow:
        return None
    elif name == 'time_series_momentum':
        above = now - prices[-1 - slow]
    else:
        earlier = prices[-1 - slow:-1]
        above = all(now > p for p in earlier) - all(now < p for p in earlier)
    return (above > 0) - (above < 0)


def positions(data, prices, rule):
    signals = [direction(prices[:i + 1], rule) for i in range(len(prices))]
    wanted, last = [], 0
    for signal in signals:
        keep = rule['rule'] == 'channel_breakout' and data['breakoutHoldPolicy'] == 'hold_until_opposite'
        last = signal or (last if keep else 0)
        wanted.append(0 if last < 0 and data['exposurePolicy'] == 'long_only_unit' else last)
    delay = data['executionLagBars'] - 1
    return signals, [0] * min(delay, len(wanted)) + wanted[:max(0, len(wanted) - delay)]


def account(data, held):
    """cash and contracts from the first price to the last"""
    bars, rate = data['bars'], F(data['costBpsPerUnitTurnover'], 10000)
    cash, count, before, best = F(1), F(0), 0, F(1)
    book = {'worth': [F(1)], 'traded': F(0), 'cost': F(0), 'fall': F(0), 'changed': 0, 'gross': F(1), 'moved': 0}
    for i, (bar, after) in enumerate(zip(bars, bars[1:])):
        price, sale = F(bar['close']), F(bar['close'] if bar['rollFromClose'] is None else bar['rollFromClose'])
        worth = cash + count * sale
        wanted = held[i] * worth / price
        if bar['rollFromClose'] is None:
            traded = abs(wanted - count) * price
        else:
            traded = abs(count) * sale + abs(wanted) * price
            book['moved'] += count != 0
        cost = traded * rate
        cash, count = worth - cost - wanted * price, wanted
        end = F(after['close'] if after['rollFromClose'] is None else after['rollFromClose'])
        value = cash + count * end
        book['gross'] *= 1 + held[i] * (end - price) / price
        if value <= 0 or book['gross'] <= 0:
            raise LostEverything
        best = max(best, value)
        book['fall'] = max(book['fall'], (best - value) / best)
        book['traded'] += traded / worth
        book['cost'] += cost / worth
        book['changed'] += abs(held[i] - before)
        before = held[i]
        book['worth'].append(value)
    days = len(bars) - 1
    book['summary'] = {'grossReturn': shown(book['gross'] - 1), 'netReturn': shown(book['worth'][-1] - 1), 'maxDrawdown': shown(book['fall']), 'turnover': shown(book['traded']),
                       'targetChangeTurnover': shown(F(book['changed'])), 'averageAbsoluteExposure': shown(F(sum(map(abs, held[:-1])), days)),
                       'averageNetExposure': shown(F(sum(held[:-1]), days)), 'intervals': days}
    return book


def window(data, book, start, end):
    """return and number of days whose price date lies in the period"""
    inside = [i for i, bar in enumerate(data['bars']) if i and start <= bar['date'] <= end]
    return (book['worth'][inside[-1]] / book['worth'][inside[0] - 1] - 1 if inside else None), len(inside)


def selections(data, books):
    rows, equal = [], 0
    for fold in data['walkForward']['folds']:
        ranked = sorted((-window(data, book, fold['trainStart'], fold['trainEnd'])[0], i) for i, book in enumerate(books))
        equal += len(ranked) > 1 and ranked[0][0] == ranked[1][0]
        score, i = ranked[0]
        test, days = window(data, books[i], fold['testStart'], fold['testEnd'])
        rows.append({'id': fold['id'], 'selected': data['walkForward']['candidates'][i], 'trainNetReturn': shown(-score), 'testNetReturn': shown(test), 'testIntervals': days,
                     'testOutcome': None if test is None else 'gain_or_flat' if test >= 0 else 'loss'})
    return rows, equal


def recomputed(data):
    prices = joined(data['bars'])

    def trade(rule):
        signals, held = positions(data, prices, rule)
        return signals, held, account(data, held)
    try:
        signals, held, book = trade(data['parameters'])
        long = account(data, [1] * len(prices))
        variants = [{'parameters': rule, **trade(rule)[2]['summary']} for rule in data['sensitivityGrid']]
        books = [trade(rule)[2] for rule in data['walkForward']['candidates']] if data['walkForward'] else []
    except LostEverything:
        return None
    periods = []
    for row in data['regimes']:
        value, days = window(data, book, row['startDate'], row['endDate'])
        periods.append({'id': row['id'], 'intervals': days, 'netReturn': shown(value), 'buyAndHoldNetReturn': shown(window(data, long, row['startDate'], row['endDate'])[0])})
    folds, equal = selections(data, books) if books else ([], 0)
    newest = data['bars'][-1]['date']
    age = date.fromisoformat(data['decisionDate']).toordinal() - date.fromisoformat(newest).toordinal()
    old = age > data['maxAgeDays']
    return {
        'signal': [(bar['date'], signal) for bar, signal in zip(data['bars'], signals)], 'exposure': [shown(F(v)) for v in held], 'equity': [shown(v) for v in book['worth']],
        'summary': {**book['summary'], 'costTotal': shown(book['cost'])}, 'always-long': {'id': 'buy_and_hold_unit', **long['summary']}, 'period': periods, 'variant': variants,
        'selection': {'status': 'computed', 'selectionTolerance': '0.000000000001', 'foldsRetainedIncludingLosses': len(folds), 'folds': folds} if books else {'status': 'not_requested'},
        'age-mark': {'status': 'stale' if old else 'fresh', 'measuredFrom': 'date_of_newest_bar', 'newestBar': newest, 'decisionDate': data['decisionDate'], 'ageDays': age,
                     'maxAgeDays': data['maxAgeDays'], 'warnings': ['stale_source_observation'] if old else []},
        'equal': equal, 'moved': book['moved']}


def reported(out):
    bars = out['bars']
    return {'signal': [(bar['date'], bar['signal']) for bar in bars], 'exposure': [bar['exposureOverNextInterval'] for bar in bars], 'equity': [bar['researchEquity'] for bar in bars],
            'summary': {**out['strategy'], 'costTotal': out['costTotal']}, 'always-long': out['baseline'], 'period': out['regimes'], 'variant': out['sensitivity']['rows'],
            'selection': out['walkForward'], 'age-mark': {**out['dataFreshness'], 'warnings': out['warnings']}}


def leaves(value, path=()):
    if isinstance(value, dict):
        return {k: v for key, item in value.items() for k, v in leaves(item, (*path, key)).items()} or {path: {}}
    if isinstance(value, (list, tuple)):
        return {k: v for i, item in enumerate(value) for k, v in leaves(item, (*path, i)).items()} or {path: ()}
    return {path: value}


def differences(found, own):
    """differing and compared values. A value that only one side has differs."""
    found, own = leaves(found), leaves(own)
    names = found.keys() | own.keys()
    return sum(k not in found or k not in own or type(found[k]) is not type(own[k]) or found[k] != own[k] for k in names), len(names)


def grid_input(base, grid, prices, rule, delay, mode, cost):
    keys = 'date', 'contractId', 'close', 'rollFromClose'
    return {**copy.deepcopy(base), **mode, 'bars': [dict(zip(keys, row)) for row in zip(grid['dates'], prices['contracts'], prices['closes'], prices['rollFromClose'])],
            'parameters': rule, 'executionLagBars': delay, 'costBpsPerUnitTurnover': cost, 'decisionDate': grid['dates'][-1], 'maxAgeDays': grid['maxAgeDays'],
            **{key: copy.deepcopy(grid[key]) for key in ('regimes', 'sensitivityGrid', 'walkForward')}}


def grid_inputs(base, grid):
    return [grid_input(base, grid, *row) for row in product(grid['series'], grid['rules'], grid['delays'], grid['modes'], grid['costs'])]


def times(text, factor):
    if text is None:
        return None
    value = F(text) * factor
    return str(value.numerator) if value.denominator == 1 else str(float(value))


def scaled(data, factor):
    return {**data, 'bars': [{**bar, 'close': times(bar['close'], factor), 'rollFromClose': times(bar['rollFromClose'], factor)} for bar in data['bars']]}


def shorter(data, days):
    bars = data['bars'][:-days]
    return {**data, 'bars': bars, 'decisionDate': bars[-1]['date'], 'walkForward': None}


def renamed(data, at):
    """from this day on, until the contract changes anyway, the same price under another name"""
    bars, name = copy.deepcopy(data['bars']), data['bars'][at]['contractId']
    bars[at]['rollFromClose'] = bars[at]['close']
    for bar in bars[at:]:
        if bar['contractId'] != name:
            break
        bar['contractId'] = name + '-next'
    return {**data, 'bars': bars}


def later(data, days):
    return {**data, 'decisionDate': (date.fromisoformat(data['decisionDate']) + timedelta(days=days)).isoformat()}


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


def same(first, second, *without):
    keep = lambda out: {k: v for k, v in out.items() if k not in ('configurationSha256', *without)}
    return keep(first) == keep(second)


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    # A study case about another refusal is a reference check only. One that loses everything is compared.
    executions = [(case['input'], observed[case['id']]) for case in spec['cases'] if observed[case['id']].get('computationStatus') == 'computed' or observed[case['id']].get('errorCode') == LOST]
    price = ahead = free = points = without_cost = age_only = 0
    for data in grid_inputs(base, grid):
        out = run(data)
        executions.append((data, out))
        points += 1
        price += not same(out, run(scaled(data, grid['priceFactor'])))
        if data['costBpsPerUnitTurnover'] == 0:
            without_cost += 1
            free += not same(out, run(renamed(data, grid['extraContractChangeAt'])))
        if 'errorCode' not in out:
            short = run(shorter(data, grid['barsLeftOut']))
            ahead += 'errorCode' in short or short['bars'] != out['bars'][:-grid['barsLeftOut']]
            late = run(later(data, grid['laterDecisionDays']))
            executions.append((later(data, grid['laterDecisionDays']), late))
            age_only += not same(out, late, 'dataFreshness', 'warnings')
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0)
    computed = lost = equal = moved = 0
    for data, out in executions:
        own = recomputed(data)
        compared['status'] += 1
        lost += out.get('errorCode') == LOST
        if own is None or out.get('computationStatus') != 'computed':
            wrong['status'] += own is not None or out.get('errorCode') != LOST
            continue
        computed += 1
        equal += own.pop('equal')
        moved += own.pop('moved')
        for group, found in reported(out).items():
            bad, count = differences(found, own[group])
            wrong[group] += bad
            compared[group] += count
    wrong['age-mark'] += age_only
    return [
        metric('status-mismatch-count', wrong['status'], 'executions', compared['status']),
        *[metric(f'{group}-mismatch-count', wrong[group], 'fields', compared[group]) for group in GROUPS[1:]],
        metric('price-scale-mismatch-count', price, 'executions', points),
        metric('look-ahead-count', ahead, 'executions', points),
        metric('free-contract-change-mismatch-count', free, 'executions', without_cost),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('lost-everything-executions', lost, 'executions'),
        metric('equal-training-fold-count', equal, 'folds'),
        metric('contract-change-trade-count', moved, 'trades'),
        unavailable('realised-net-return', 'ratio'),
        unavailable('return-significance', 'ratio'),
    ]
