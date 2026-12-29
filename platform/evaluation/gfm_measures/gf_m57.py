"""GF-M57 (#169): the replay of baskets done again with units of the assets and cash.

The engine works with binary fractions of the first capital. This measure uses decimals of 50 digits, solves the normal
equations of every name, chooses each limit again on the validation bars, and keeps every basket as units and cash. The
turnover is the traded units at the closing price, and the result is the change in value. No engine module is imported.
"""
import copy
import math
from decimal import Context, Decimal as D, localcontext
from itertools import product

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('status', 'formation', 'fit', 'selection', 'weight', 'amount', 'summary')
CONTROLS = ('none', 'bonferroni', 'benjamini_hochberg')
LEFT_OUT = ('fill_price_unavailable', 'short_borrow_unavailable', 'name_exposure_limit', 'beta_exposure_limit')
AMOUNTS = ('grossPnl', 'rebalanceTurnover', 'terminalTurnover', 'turnover', 'transactionCost', 'borrowCost', 'fundingCost', 'netPnl')
SLACK = D('1e-12')  # the declared tolerance of the exposure limits


def moves(prices):
    return [None] + [None if a is None or b is None else b / a - 1 for a, b in zip(prices, prices[1:])]


def names_of(world, start, end):
    """the names with a return in every bar of a range"""
    return sorted(name for name, one in world['assets'].items() if None not in one['move'][max(start, 1):end])


def fit(world, name, start, end):
    """the line of a name on the market in a training range, or None when there is no line or nothing beside it"""
    bars = range(max(start, 1), end)
    x, y, n = [world['market'][t] for t in bars], [world['assets'][name]['move'][t] for t in bars], len(bars)
    if n < 10:
        return None
    sx, sy = sum(x), sum(y)
    slope = (n * sum(a * b for a, b in zip(x, y)) - sx * sy) / (n * sum(a * a for a in x) - sx * sx)
    level = (sy - slope * sx) / n
    rest = [b - level - slope * a for a, b in zip(x, y)]
    squares = sum(e * e for e in rest)
    spread = (squares / (n - 2)).sqrt()
    if spread <= SLACK:
        return None
    repeat = sum(a * b for a, b in zip(rest, rest[1:])) / squares
    return {'alpha': level, 'beta': slope, 'residualStd': spread, 'lag1Autocorrelation': repeat, 'pValueMeanReversion': D(math.erfc(-float(repeat * D(n).sqrt()) / math.sqrt(2)) / 2), 'observations': n}


def allowed(fits, alpha):
    """the names that each control keeps"""
    p = {name: one['pValueMeanReversion'] for name, one in fits.items()}
    small = [v for v in p.values() if v <= alpha * sum(o <= v for o in p.values()) / len(p)]
    return {'none': set(p), 'bonferroni': {k for k, v in p.items() if v * len(p) <= alpha}, 'benjamini_hochberg': {k for k, v in p.items() if small and v <= max(small)}}


def basket(world, fits, t, window, limit):
    """the wanted parts of the capital after the close of bar t"""
    away = {}
    for name, one in fits.items():
        own, bars = world['assets'][name]['move'], range(t - window + 1, t + 1)
        if any(own[u] is None for u in bars):
            continue
        z = sum(own[u] - one['alpha'] - one['beta'] * world['market'][u] for u in bars) / (one['residualStd'] * D(window).sqrt())
        if abs(z) >= limit:
            away[name] = z
    if len(away) < 2:
        return {}
    middle = sum(away.values()) / len(away)
    size = sum(abs(z - middle) for z in away.values())
    return {name: (middle - z) / size for name, z in away.items() if z != middle}


def replay(data, world, fits, start, end, limit):
    """every bar of a range, from an account that holds units and cash"""
    window, delay = data['signalBars'], data['fillDelayBars']
    fee, lend, fund, most, slope = (D(data[k]) for k in ('costPerTurnover', 'borrowPerBar', 'fundingPerBar', 'maxAbsWeight', 'maxAbsBetaExposure'))
    price = lambda name, t: world['assets'][name]['price'][t]
    held, rows = {}, []
    for t in range(start, end - 1):
        made = t - delay
        wanted = basket(world, fits, made, window, limit) if made >= start else {}
        gone = sorted(name for name in wanted if price(name, t) is None)
        closed = sorted(name for name, w in wanted.items() if w < 0 and not world['assets'][name]['loan'][t])
        checks = ((made < start, 'awaiting_delayed_signal'), (not wanted, 'no_two_sided_signal'), (gone, LEFT_OUT[0]), (closed, LEFT_OUT[1]),
                  (max(map(abs, wanted.values()), default=0) > most + SLACK, LEFT_OUT[2]), (abs(sum(w * fits[name]['beta'] for name, w in wanted.items())) > slope + SLACK, LEFT_OUT[3]))
        reason = next((why for hit, why in checks if hit), None)
        parts = {} if reason else wanted
        units = {name: w / price(name, t) for name, w in parts.items()}
        traded = sum(abs(units.get(name, 0) - held.get(name, 0)) * price(name, t) for name in {*units, *held})
        cash = -sum(units[name] * price(name, t) for name in units)  # what the new units cost
        last = {name: price(name, t + 1) for name in units}
        settled = sorted(name for name, v in last.items() if v is None)
        worth = {name: units[name] * (price(name, t) * (1 + world['assets'][name]['settles']) if v is None else v) for name, v in last.items()}
        held = {name: units[name] for name, v in last.items() if v is not None}
        ending = sum(abs(worth[name]) for name in held) if t == end - 2 else D(0)
        row = {'grossPnl': cash + sum(worth.values()), 'rebalanceTurnover': traded, 'terminalTurnover': ending, 'turnover': traded + ending, 'transactionCost': fee * (traded + ending),
               'borrowCost': lend * -sum(w for w in parts.values() if w < 0), 'fundingCost': fund * sum(w for w in parts.values() if w > 0)}
        row['netPnl'] = row['grossPnl'] - row['transactionCost'] - row['borrowCost'] - row['fundingCost']
        rows.append({**row, 'fillBar': t, 'decisionBar': made if made >= start else None, 'weights': parts, 'closing': {name: worth[name] for name in held}, 'reason': reason, 'gone': gone, 'closed': closed, 'settled': settled,
                     'betaExposure': sum(w * fits[name]['beta'] for name, w in parts.items()), 'netExposure': D(0), 'grossExposure': D(1 if parts else 0)})
    return rows


def account(rows, periods):
    """the figures of a list of results"""
    nets, n = [row['netPnl'] for row in rows], len(rows)
    mean, total, top, fall = sum(nets) / n, D(0), D(0), D(0)
    for net in nets:
        total += net
        top = max(top, total)
        fall = max(fall, top - total)
    spread = (sum((v - mean) ** 2 for v in nets) / (n - 1)).sqrt()
    year = D(periods).sqrt()
    return {'observations': n, 'netPnlFractionOfInitialCapital': total, 'sampleMeanPerBar': mean, 'sampleStdPerBar': spread, 'annualizedVolatilityIIDDiagnostic': spread * year,
            'annualizedSharpeToZeroIIDDiagnostic': mean / spread * year if spread else None, 'maxDrawdownFractionOfInitialCapital': fall}


def near(said, own):
    if said is None or own is None:
        return said is own
    return type(said) in (int, float) and math.isfinite(said) and math.isclose(said, float(own), rel_tol=1e-9, abs_tol=1e-12)


def alike(said, own):
    """named numbers: the same names, and each number near the other"""
    return said.keys() == own.keys() and all(near(said[k], own[k]) for k in own)


def world_of(data):
    price = lambda values: [None if v is None else D(v) for v in values]
    assets = {}
    for one in data['assets']:
        prices = price(one['prices'])
        assets[one['id']] = {'price': prices, 'move': moves(prices), 'loan': one['borrowAvailable'], 'settles': None if one['delistingReturn'] is None else D(one['delistingReturn'])}
    return {'market': moves(price(data['market'])), 'assets': assets}


def compare(data, out):
    """agreements by group, and what happened"""
    world, checks, limits = world_of(data), {name: [] for name in GROUPS}, [D(v) for v in data['thresholdCandidates']]
    seen, everything = dict.fromkeys(('filled', 'left_out', 'settled', 'idle'), 0), []
    control, alpha = data['multipleTesting']['control'], D(data['multipleTesting']['alpha'])
    for fold, said in zip(data['folds'], out['folds']):
        (a, b), (u, v) = ((fold[k]['start'], fold[k]['end']) for k in ('train', 'test'))
        middle = b - data['innerValidationBars']
        checks['formation'] += [said['train'] == [a, b], said['innerTrain'] == [a, middle], said['innerValidation'] == [middle, b], said['test'] == [u, v]]
        both = {}
        for start, end, names, fits in ((a, middle, 'innerFormationNames', 'innerFits'), (a, b, 'outerFormationNames', 'fits')):
            own = names_of(world, start, end)
            checks['formation'].append(said[names] == own)
            both[fits] = {name: one for name in own if (one := fit(world, name, start, end))}
            checks['fit'].append(said[fits].keys() == both[fits].keys())
            checks['fit'] += [near(said[fits].get(name, {}).get(k), value) for name, one in both[fits].items() for k, value in one.items()]
        scores = [sum(row['netPnl'] for row in replay(data, world, both['innerFits'], middle, b, limit)) for limit in limits]
        best = min(limit for limit, score in zip(limits, scores) if score == max(scores))  # of equal results the lowest limit
        checks['selection'] += [len(said['candidateScores']) == len(limits), near(said['selectedThreshold'], best)]
        checks['selection'] += [near(row['threshold'], limit) and near(row['validationNetPnl'], score) for row, limit, score in zip(said['candidateScores'], limits, scores)]
        seen['idle'] += max(scores) == 0
        for name, kept in allowed(both['fits'], alpha).items():
            rows, sizes = replay(data, world, {k: one for k, one in both['fits'].items() if k in kept}, u, v, best), said['multipleTestingSensitivity'][name]
            checks['selection'].append(sizes['candidateCount'] == len(kept))
            checks['summary'] += [alike(sizes['metrics'], account(rows, data['annualizationPeriods'])), near(sizes['turnover'], sum(row['turnover'] for row in rows))]
            if name == control:
                chosen = rows
        everything += chosen
        checks['weight'].append(len(said['rows']) == len(chosen))
        for row, own in zip(said['rows'], chosen):
            checks['weight'] += [row['fillBar'] == own['fillBar'], row['returnEndBar'] == own['fillBar'] + 1, row['decisionBar'] == own['decisionBar'], row['reason'] == own['reason'], alike(row['weights'], own['weights']),
                                 row['unavailablePriceIds'] == own['gone'], row['unavailableBorrowIds'] == own['closed'], row['delistedIds'] == own['settled']]
            checks['amount'] += [near(row[k], own[k]) for k in (*AMOUNTS, 'betaExposure', 'netExposure', 'grossExposure')] + [alike(row['closingExposuresBeforeUnwind'], own['closing'])]
            seen['filled'] += own['reason'] is None
            seen['left_out'] += own['reason'] in LEFT_OUT
            seen['settled'] += len(own['settled'])
    total = {**account(everything, data['annualizationPeriods']), **{k: sum(row[k] for row in everything) for k in ('grossPnl', 'transactionCost', 'borrowCost', 'fundingCost', 'turnover')}}
    checks['summary'] += [out['summary'].keys() == total.keys(), *(near(out['summary'].get(k), value) for k, value in total.items())]
    return checks, seen


def grid_input(base, grid, world, terms, window, delay, testing):
    data, bars, rule = copy.deepcopy(base), grid['bars'], grid['series']['assets']
    wave = lambda c, k: (c[0] * k ** 3 + c[1] * k + c[2]) % 101 - 50
    cents = lambda v: format(D(v).scaleb(-2), 'f')
    market = [10000]
    for k in range(1, bars):
        market.append(market[-1] + world['marketFactor'] * wave(world['market'], k))
    data['market'], data['assets'] = [cents(v) for v in market], []
    for one in rule:
        end, settles = world['ends'].get(one['id'], (bars, None))
        steps = [0]
        for k in range(1, bars):
            steps.append(steps[-1] + wave(one['own'], k))
        prices = [cents(one['level'] + one['slope'] * market[k] + one['swing'] * wave(one['own'], k) + one['walk'] * steps[k]) if k < end else None for k in range(bars)]
        data['assets'].append({'id': one['id'], 'prices': prices, 'delistingReturn': settles, 'borrowAvailable': [k not in terms['noLoan'].get(one['id'], ()) for k in range(bars)]})
    data.update({k: terms[k] for k in ('costPerTurnover', 'borrowPerBar', 'fundingPerBar', 'maxAbsWeight', 'maxAbsBetaExposure')}, currency='EUR', folds=copy.deepcopy(grid['folds']), signalBars=window, fillDelayBars=delay,
                thresholdCandidates=list(grid['thresholdCandidates']), innerValidationBars=grid['innerValidationBars'], annualizationPeriods=grid['annualizationPeriods'], multipleTesting=dict(testing))
    return data


def rescaled(data, market, assets):
    """each price times its own factor; `assets[i](bar)` and `market(bar)` give the factor"""
    data = copy.deepcopy(data)
    times = lambda values, factor: [None if v is None else format(D(v) * factor(k), 'f') for k, v in enumerate(values)]
    data['market'] = times(data['market'], market)
    for one, factor in zip(data['assets'], assets):
        one['prices'] = times(one['prices'], factor)
    return data


def other_future(data, future):
    """other prices and loan flags from one bar on"""
    start, (low, high) = future['fromBar'], future['factors']
    later = lambda factor: lambda k: factor if k >= start else 1
    data = rescaled(data, later(low), [later(high if i % 2 else low) for i in range(len(data['assets']))])
    for one in data['assets']:
        one['borrowAvailable'][start:] = [not v for v in one['borrowAvailable'][start:]]
    return data


def before(out, bar):
    """what is fitted and chosen in training, and every row that ends before a bar"""
    late = ('rows', 'multipleTestingSensitivity')
    return [({k: v for k, v in fold.items() if k not in late}, {k: v['candidateCount'] for k, v in fold['multipleTestingSensitivity'].items()}, [row for row in fold['rows'] if row['returnEndBar'] < bar]) for fold in out['folds']]


def same(a, b):
    """equal results, with numbers near each other"""
    if isinstance(a, dict):
        return isinstance(b, dict) and a.keys() == b.keys() and all(same(v, b[k]) for k, v in a.items() if k != 'configurationSha256')
    if isinstance(a, (list, tuple)):
        return isinstance(b, (list, tuple)) and len(a) == len(b) and all(map(same, a, b))
    return near(a, b) if isinstance(a, float) else a == b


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
    early = alone = order = unit = points = 0
    ok = lambda *answers: all('folds' in out for out in answers)
    constant = lambda factor: lambda k: factor
    for world, terms, window, delay, testing in product(grid['worlds'], grid['terms'], grid['signalBars'], grid['fillDelayBars'], grid['multipleTesting']):
        data = grid_input(base, grid, world, terms, window, delay, testing)
        out = run(data)
        executions.append((data, out))
        points += 1
        # An answer without a replay is never right here.
        later = run(other_future(data, grid['otherFuture']))
        early += not ok(out, later) or before(out, grid['otherFuture']['fromBar']) != before(later, grid['otherFuture']['fromBar'])
        second = run({**data, 'folds': data['folds'][1:]})
        alone += not ok(out, second) or out['folds'][1:] != second['folds']
        turned = run({**data, 'assets': data['assets'][::-1]})
        order += not ok(out, turned) or (out['folds'], out['summary']) != (turned['folds'], turned['summary'])
        dearer = run(rescaled(data, constant(grid['priceUnits']['market']), [constant(v) for v in grid['priceUnits']['assets']]))
        unit += not ok(out, dearer) or not same(out, dearer)
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared, happened, computed = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0), dict.fromkeys(('filled', 'left_out', 'settled', 'idle'), 0), 0
    for data, out in executions:
        compared['status'] += 1
        if 'folds' not in out:
            wrong['status'] += 1
            continue
        computed += 1
        wrong['status'] += (out['computationStatus'], out['executionStatus'], out['currency'], len(out['folds']), out['separation']['fillDelayBars'], out['separation']['annualizationPeriods']) != (
            'computed_provisional', 'simulated_only', data['currency'], len(data['folds']), data['fillDelayBars'], data['annualizationPeriods'])
        with localcontext(Context(prec=50)):
            groups, seen = compare(data, out)
        for name, agreements in groups.items():
            wrong[name] += agreements.count(False)
            compared[name] += len(agreements)
        for name, count in seen.items():
            happened[name] += count
    return [
        metric('status-mismatch-count', wrong['status'], 'executions', compared['status']),
        *[metric(f'{group}-mismatch-count', wrong[group], 'fields', compared[group]) for group in GROUPS[1:]],
        metric('later-price-mismatch-count', early, 'executions', points),
        metric('single-fold-mismatch-count', alone, 'executions', points),
        metric('asset-order-mismatch-count', order, 'executions', points),
        metric('price-unit-mismatch-count', unit, 'executions', points),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('filled-basket-count', happened['filled'], 'baskets'),
        metric('refused-basket-count', happened['left_out'], 'baskets'),
        metric('settled-name-count', happened['settled'], 'names'),
        metric('never-trading-limit-count', happened['idle'], 'ranges'),
        unavailable('out-of-sample-return', 'ratio'),
        unavailable('false-discovery-rate', 'ratio'),
    ]
