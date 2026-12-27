"""GF-M58 (#170): the pair replay done again with one cash account per trade.

The engine slides sums over the prices and adds up price moves. This measure solves the two normal equations of every
window as fractions, takes the decisions in its own state machine, and values each trade as cash plus holdings at the
closing price. Money is compared exactly. No engine module is imported.
"""
import copy
import math
from decimal import Decimal
from fractions import Fraction as F
from itertools import product

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('status', 'fit', 'decision', 'trade', 'amount', 'bar', 'summary')
LEGS = ('y', 'x')
COSTS = ('transactionCost', 'slippageCost', 'borrowCost', 'fundingCost')
STEP = 10 ** 12


def line(y, x):
    """slope and intercept from the normal equations, or None when x does not move"""
    n, sx, sy, sxx, sxy = len(x), sum(x), sum(y), sum(v * v for v in x), sum(a * b for a, b in zip(x, y))
    determinant = n * sxx - sx * sx
    if not determinant:
        return None
    return F(n * sxy - sx * sy, 1) / determinant, F(sxx * sy - sx * sxy, 1) / determinant


def unit_root(y, x):
    """slope, intercept, and the t value of the change of the residual on its level as (sign, square)"""
    found = line(y, x)
    if not found:
        return None, None, None
    slope, intercept = found
    rest = [b - intercept - slope * a for a, b in zip(x, y)]
    level, change = rest[:-1], [b - a for a, b in zip(rest, rest[1:])]
    size = sum(v * v for v in level)
    if len(level) < 3 or not size:
        return slope, intercept, None
    pull = sum(a * b for a, b in zip(level, change)) / size
    noise = sum((b - pull * a) ** 2 for a, b in zip(level, change)) / (len(level) - 1)
    return slope, intercept, (pull, pull * pull * size / noise) if noise else None


def root(sign_and_square):
    sign, square = sign_and_square
    return math.copysign(math.sqrt(square), sign) if sign else 0.0


def look(data, y, x, t):
    """the fit on the bars before t and the gap at t: (reason, hedge, gap, z squared)"""
    past = slice(t - data['lookbackBars'], t)
    found = line(y[past], x[past])
    if not found:
        return 'no_fit_x_constant', None, None, None
    slope, intercept = found
    variance = sum((b - intercept - slope * a) ** 2 for a, b in zip(x[past], y[past])) / (data['lookbackBars'] - 2)
    if not variance:
        return 'no_fit_no_residual', None, None, None
    gap = y[t] - intercept - slope * x[t]
    return None, F(round(slope * STEP), STEP), gap, gap * gap / variance


def strategy(data, y, x):
    """every decision, and the planned trades as (decision, entry, exit, reason, side, hedge)"""
    limit = {k: F(v) ** 2 for k, v in data['thresholds'].items()}
    first, end, wait = data['evaluation']['start'], data['evaluation']['end'], data['fillDelayBars']
    decisions, trades, state, open_trade, free_from = [], [], 'flat', None, first
    for t in range(first, end - wait):
        if t < free_from:
            continue
        reason, hedge, gap, square = look(data, y, x, t)
        action = reason or 'none'
        if reason:
            pass
        elif state == 'held' and (square >= limit['stopZ'] or square <= limit['exitZ']):
            action = 'stop' if square >= limit['stopZ'] else 'exit'
            trades.append((*open_trade[:2], t + wait, action, *open_trade[2:]))
            state, free_from = 'after_stop' if action == 'stop' else 'flat', t + wait
        elif state == 'after_stop' and square >= limit['entryZ']:
            action = 'wait_after_stop'
        elif state != 'held':
            state = 'flat'
            if limit['entryZ'] <= square < limit['stopZ']:
                side = -1 if gap > 0 else 1
                action = 'enter_long_spread' if side > 0 else 'enter_short_spread'
                open_trade, state, free_from = (t, t + wait, side, hedge), 'held', t + wait
        decisions.append((t, action, hedge, None if square is None else (gap, square)))
    if state == 'held':
        trades.append((*open_trade[:2], end - 1, 'forced_end_of_evaluation', *open_trade[2:]))
    return decisions, trades


def account(data, price, planned):
    """one trade as a cash account: what it holds, owes and is worth at each close"""
    made, entry, exit_, reason, side, hedge = planned
    terms, fee, slip = data['terms'], F(data['signal']['costPerUnitGross']), F(data['slippageBps']) / 10000
    held = {'y': F(side), 'x': -side * hedge}
    worth = lambda t: sum(abs(held[k]) * price[k][t] for k in LEGS)
    absent = lambda t: [k for k in LEGS if held[k] < 0 and not terms[k]['borrowAvailable'][t]]
    out = {'decisionBar': made, 'entryBar': entry, 'hedge': hedge, 'direction': 'long_spread' if side > 0 else 'short_spread', 'scheduledExitBar': exit_, 'scheduledExitReason': reason,
           'held': held, 'entryGross': worth(entry), 'absent': absent(entry), 'bars': {}}
    if out['absent'] or worth(entry) > F(data['maxEntryGrossNotional']):
        return {**out, 'status': 'refused_borrow' if out['absent'] else 'refused_exposure'}
    recalled = next((t for t in range(entry + 1, exit_) if absent(t)), None)
    last, why = (exit_, reason) if recalled is None else (recalled, 'borrow_recalled')
    cash = -sum(held[k] * price[k][entry] for k in LEGS)  # bought legs are paid for, sold legs bring money in
    value, totals = F(0), dict.fromkeys(('grossPnl', *COSTS, 'turnover'), F(0))
    for t in range(entry, last + 1):
        now = cash + sum(held[k] * price[k][t] for k in LEGS)
        bar = {'grossPnl': now - value, 'transactionCost': F(0), 'slippageCost': F(0), 'turnover': F(0), 'borrowCost': F(0), 'fundingCost': F(0)}
        value = now
        if t > entry:
            for k in LEGS:
                kind, rate = ('borrowCost', 'borrowPerBar') if held[k] < 0 else ('fundingCost', 'fundingPerBar')
                bar[kind] += abs(held[k]) * price[k][t - 1] * F(terms[k][rate][t - 1])
        for traded in (entry, last):
            if t == traded:
                bar['transactionCost'] += fee * worth(t)
                bar['slippageCost'] += slip * worth(t)
                bar['turnover'] += worth(t)
        out['bars'][t] = bar
        for k, v in bar.items():
            totals[k] += v
    return {**out, 'status': 'simulated_closed', 'exitBar': last, 'exitReason': why, 'recalledLegs': absent(last) if recalled is not None else [], 'exitGross': worth(last),
            'fees': (fee * worth(entry), fee * worth(last)), 'slips': (slip * worth(entry), slip * worth(last)), 'totals': totals, 'net': totals['grossPnl'] - sum(totals[k] for k in COSTS)}


def near(said, own):
    """a binary number of the engine against the recomputed one"""
    if said is None or own is None:
        return said is own
    return isinstance(said, float) and math.isclose(said, float(own), rel_tol=1e-12, abs_tol=1e-12)


def mean_and_variance(values):
    n = len(values)
    if not n:
        return None, None
    mean = F(sum(values)) / n
    return mean, sum((v - mean) ** 2 for v in values) / (n - 1) if n > 1 else None


def compare(data, out):
    """pairs of (engine, recomputation) by group, and what happened"""
    signal = data['signal']
    y, x = ([F(v) for v in signal[k]] for k in LEGS)
    price, (first, end) = {'y': y, 'x': x}, (signal['evaluation'][k] for k in ('start', 'end'))
    decisions, planned = strategy(signal, y, x)
    accounts = [account(data, price, one) for one in planned]
    closed = [one for one in accounts if one['status'] == 'simulated_closed']
    said_trades, said_rows, total = out['trades'], out['rows'], out['summary']
    number = lambda v: None if v is None else F(v)

    fit = [(len(out['decisions']), len(decisions))]
    decision = [([row['bar'] for row in out['decisions']], [row[0] for row in decisions])]
    for row, (_, action, hedge, z) in zip(out['decisions'], decisions):
        fit += [(number(row['hedgeRatio']), hedge), (near(row['zScore'], z and root(z)), True), (row['action'].startswith('no_fit'), z is None)]
        decision.append((row['action'], action))

    trade, amount = [(len(said_trades), len(accounts))], []
    for row, own in zip(said_trades, accounts):
        trade += [(row[k], own[k]) for k in ('decisionBar', 'entryBar', 'direction', 'scheduledExitBar', 'scheduledExitReason', 'status')]
        trade += [(number(row['hedgeRatio']), own['hedge']), ({k: F(v) for k, v in row['quantities'].items()}, own['held']), (row['unavailableBorrowLegs'], own['absent'])]
        amount.append((F(row['entryGrossNotional']), own['entryGross']))
        if own['status'] == 'simulated_closed' == row['status']:
            trade += [(row[k], own[k]) for k in ('exitBar', 'exitReason', 'recalledLegs')] + [(row['barsHeld'], own['exitBar'] - own['entryBar'])]
            amount += [(F(row['exitGrossNotional']), own['exitGross']), ((F(row['entryCost']), F(row['exitCost'])), own['fees']), ((F(row['entrySlippage']), F(row['exitSlippage'])), own['slips']),
                       *((F(row[k]), own['totals'][k]) for k in ('grossPnl', 'borrowCost', 'fundingCost')), (F(row['netPnl']), own['net']), (near(row['netReturnOnEntryGross'], own['net'] / own['entryGross']), True)]

    bar, nets = [([row['bar'] for row in said_rows], list(range(first, end)))], []
    for row in said_rows:
        own = {k: sum((one['bars'][row['bar']][k] for one in closed if row['bar'] in one['bars']), F(0)) for k in ('grossPnl', *COSTS, 'turnover')}
        nets.append(own['grossPnl'] - sum(own[k] for k in COSTS))
        bar += [(F(row[k]), v) for k, v in own.items()] + [(F(row['netPnl']), nets[-1])]
    bar.append((sum(F(row['netPnl']) for row in said_rows), sum(F(row['netPnl']) for row in said_trades if row['status'] == 'simulated_closed')))

    mean, variance = mean_and_variance(nets)
    curve = [sum(nets[:i], F(0)) for i in range(len(nets) + 1)]
    hedges = [hedge for _, _, hedge, _ in decisions if hedge is not None]
    hedge_mean, hedge_variance = mean_and_variance(hedges)
    critical, (start, stop) = F(signal['adfCriticalValue']), (signal['formation'][k] for k in ('start', 'end'))
    slope, intercept, statistic = unit_root(y[start:stop], x[start:stop])
    below = lambda found: found is not None and found[0] < 0 and found[1] > critical ** 2
    controls = [unit_root(*([F(v) for v in pair[k]] for k in LEGS))[2] for pair in signal['controlPairs']]
    stability, formation, false = out['relationshipStability'], out['formation'], out['falseDiscovery']
    summary = [
        *((F(total[k]), sum((one['totals'][k] for one in closed), F(0))) for k in ('grossPnl', *COSTS, 'turnover')), (F(total['netPnl']), sum(nets)),
        (total['scheduledTrades'], len(accounts)), (total['acceptedTrades'], len(closed)), (total['refusedTrades'], len(accounts) - len(closed)), (total['recalledTrades'], sum(one['exitReason'] == 'borrow_recalled' for one in closed)),
        (total['barsInPosition'], sum(one['exitBar'] - one['entryBar'] for one in closed)), (F(total['maxDrawdown']), max(max(curve[:i + 1]) - v for i, v in enumerate(curve))),
        (total['perBarNetPnl']['count'], end - first), (near(total['perBarNetPnl']['mean'], mean), True), (near(total['perBarNetPnl']['standardError'], math.sqrt(variance / len(nets))), True),
        (stability['decisions'], len(decisions)), (stability['decisionsWithoutFit'], len(decisions) - len(hedges)), (near(stability['meanHedgeRatio'], hedge_mean), True),
        (near(stability['hedgeRatioStd'], None if hedge_variance is None else math.sqrt(hedge_variance)), True),
        (number(stability['minHedgeRatio']), min(hedges, default=None)), (number(stability['maxHedgeRatio']), max(hedges, default=None)),
        (near(formation['hedgeRatio'], slope), True), (near(formation['intercept'], intercept), True), (near(formation['adfStatistic'], statistic and root(statistic)), True), (formation['rejectsUnitRoot'], below(statistic)),
        (F(formation['declaredCriticalValue']), critical), ([row['id'] for row in false['controls']], [pair['id'] for pair in signal['controlPairs']]),
        *((near(row['adfStatistic'], own and root(own)), True) for row, own in zip(false['controls'], controls)), ([row['rejectsUnitRoot'] for row in false['controls']], [below(own) for own in controls]),
        (near(false['controlRejectionRate'], F(sum(map(below, controls)), len(controls)) if controls else None), True)]
    seen = {'closed': len(closed), 'refused': len(accounts) - len(closed), 'recalled': sum(one['exitReason'] == 'borrow_recalled' for one in closed), 'without_fit': len(decisions) - len(hedges)}
    return {'fit': fit, 'decision': decision, 'trade': trade, 'amount': amount, 'bar': bar, 'summary': summary}, seen


def series(grid, market):
    """the made-up prices of a market, in cents"""
    wave = lambda c, k: (c[0] * k ** 3 + c[1] * k + c[2]) % 101 - 50
    still, straight = market['still'] or [grid['bars']] * 2, market['onALine'] or [grid['bars']] * 2
    x = [market['xStart']]
    for k in range(1, grid['bars']):
        x.append(x[-1] + (0 if still[0] < k <= still[1] else wave(market['step'], k)))
    y = [market['level'] + market['slope'] * x[k] + (0 if straight[0] <= k <= straight[1] else market['noiseFactor'] * wave(market['noise'], k)) + market['drift'] * max(0, k - market['driftFrom']) for k in range(grid['bars'])]
    return y, x


def cents(values):
    return [format(Decimal(v).scaleb(-2), 'f') for v in values]


def grid_input(base, grid, market, limits, lookback, delay, terms):
    data, bars = copy.deepcopy(base), grid['bars']
    y, x = map(cents, series(grid, market))
    data.update(currency='EUR', maxEntryGrossNotional=market['tightLimit'] if terms['tight'] else '1000000', slippageBps=terms['slippageBps'])
    data['signal'].update(y=y, x=x, formation=dict(grid['formation']), evaluation=dict(grid['evaluation']), lookbackBars=lookback, fillDelayBars=delay, thresholds=dict(limits['thresholds']),
                          costPerUnitGross=terms['costPerUnitGross'], adfCriticalValue=grid['adfCriticalValue'], controlPairs=[{'id': 'swapped', 'y': x, 'x': y}])
    data['terms'] = {leg: {'borrowAvailable': [k not in terms[absent] for k in range(bars)], **{rate: [terms[rate][k % len(terms[rate])] for k in range(bars)] for rate in ('borrowPerBar', 'fundingPerBar')}}
                     for leg, absent in (('y', 'noLoanOfY'), ('x', 'noLoanOfX'))}
    return data


def with_prices(data, change):
    data = copy.deepcopy(data)
    for leg in LEGS:
        data['signal'][leg] = [format(change(leg, k, Decimal(v)), 'f') for k, v in enumerate(data['signal'][leg])]
    return data


def other_future(data, future):
    """other prices, loans and rates from one bar on"""
    start, factor = future['fromBar'], {'y': future['yFactor'], 'x': future['xFactor']}
    data = with_prices(data, lambda leg, k, v: v * factor[leg] if k >= start else v)
    for terms in data['terms'].values():
        terms['borrowAvailable'][start:] = [not v for v in terms['borrowAvailable'][start:]]
        for rate in ('borrowPerBar', 'fundingPerBar'):
            terms[rate][start:] = ['0.01'] * len(terms[rate][start:])
    return data


def before(out, bar):
    """all that was known and done before a bar"""
    return ([row for row in out['decisions'] if row['bar'] < bar], [row for row in out['rows'] if row['bar'] < bar], [row for row in out['trades'] if row['scheduledExitBar'] < bar], out['formation'])


def times(value, factor, name=''):
    """a result with its amounts of money multiplied, and without its input digest"""
    if isinstance(value, dict):
        return {k: times(v, factor, k) for k, v in value.items() if k != 'configurationSha256'}
    if isinstance(value, list):
        return [times(v, factor, name) for v in value]
    money = {'entryGrossNotional', 'exitGrossNotional', 'entryCost', 'exitCost', 'entrySlippage', 'exitSlippage', 'netPnl', 'maxDrawdown', 'grossPnl', 'turnover', *COSTS}
    if name in money:
        return F(value) * factor
    if name in ('intercept', 'mean', 'standardError'):
        value = value and value * factor
    # A binary number is compared at 11 digits: scaling a price does not keep its last binary digit.
    return float(f'{value:.10e}') if isinstance(value, float) else value


def moves(out, side):
    """what y and its mirror image share"""
    names = {'enter_long_spread': 1, 'enter_short_spread': -1}
    return ([(row['bar'], names.get(row['action'], 0) * side or row['action'], row['hedgeRatio'] and F(row['hedgeRatio']) * side) for row in out['decisions']],
            [(row['entryBar'], row.get('exitBar'), row.get('exitReason'), F(row['quantities']['y']) * side, F(row['quantities']['x']), F(row.get('grossPnl', 0))) for row in out['trades']])


def still_trades(data, out):
    """entries decided on a window without movement or without a deviation"""
    signal, seen = data['signal'], 0
    for trade in out['trades']:
        past = slice(trade['decisionBar'] - signal['lookbackBars'], trade['decisionBar'])
        y, x = ([F(v) for v in signal[k][past]] for k in LEGS)
        found = line(y, x)
        seen += not found or all(b == found[1] + found[0] * a for a, b in zip(x, y))
    return seen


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
    early = scale = mirror = points = free = 0
    factor, future = grid['currencyFactor'], grid['otherFuture']
    replayed = lambda *answers: all('trades' in out for out in answers)
    for market, limits, lookback, delay, terms in product(grid['markets'], grid['limits'], grid['lookbackBars'], grid['fillDelayBars'], grid['terms']):
        data = grid_input(base, grid, market, limits, lookback, delay, terms)
        out = run(data)
        executions.append((data, out))
        points += 1
        # An answer without a replay is never right here.
        later = run(other_future(data, future))
        early += not replayed(out, later) or before(out, future['fromBar']) != before(later, future['fromBar'])
        dearer = with_prices(data, lambda leg, k, v: v * factor)
        dearer['maxEntryGrossNotional'] = str(Decimal(data['maxEntryGrossNotional']) * factor)
        dearer = run(dearer)
        scale += not replayed(out, dearer) or times(out, factor) != times(dearer, 1)
        if terms['id'] == 'free':
            level = Decimal(market['mirrorAt']).scaleb(-2)
            image = run(with_prices(data, lambda leg, k, v: level - v if leg == 'y' else v))
            free += 1
            mirror += not replayed(out, image) or moves(out, 1) != moves(image, -1)
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared, happened = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0), dict.fromkeys(('closed', 'refused', 'recalled', 'without_fit'), 0)
    computed = still = entries = 0
    for data, out in executions:
        compared['status'] += 1
        if 'trades' not in out:
            wrong['status'] += 1
            continue
        computed += 1
        bars = data['signal']['evaluation']
        wrong['status'] += (out['computationStatus'], out['executionStatus'], out['currency'], len(out['rows'])) != ('computed_provisional', 'simulated_only', data['currency'], bars['end'] - bars['start'])
        groups, seen = compare(data, out)
        for name, pairs in groups.items():
            wrong[name] += sum(a != b for a, b in pairs)
            compared[name] += len(pairs)
        for name, count in seen.items():
            happened[name] += count
        still += still_trades(data, out)
        entries += len(out['trades'])
    return [
        metric('status-mismatch-count', wrong['status'], 'executions', compared['status']),
        *[metric(f'{group}-mismatch-count', wrong[group], 'fields', compared[group]) for group in GROUPS[1:]],
        metric('later-price-mismatch-count', early, 'executions', points),
        metric('currency-scale-mismatch-count', scale, 'executions', points),
        metric('mirror-mismatch-count', mirror, 'executions', free),
        metric('still-price-trade-count', still, 'decisions', entries),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('closed-trade-count', happened['closed'], 'trades'),
        metric('refused-trade-count', happened['refused'], 'trades'),
        metric('recalled-trade-count', happened['recalled'], 'trades'),
        metric('bars-without-fit-count', happened['without_fit'], 'bars'),
        unavailable('out-of-sample-return', 'ratio'),
        unavailable('false-discovery-rate', 'ratio'),
    ]
