"""GF-M52 (#164): portfolios of names behind and ahead of their group, recomputed from the declared rules.

Amounts are exact fractions. Every name is followed through the days with its own amount, the size that is left after the
cost is solved from the signs of the trades, and logarithms have 40 digits. No engine module is imported.
"""
import copy
from datetime import date, timedelta
from decimal import Decimal, localcontext
from fractions import Fraction as F
from itertools import product
import math
import re

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('status', 'formation', 'correlation', 'day', 'summary', 'half-life', 'selection')
NEAR = F(1, 10 ** 12)
FLOOR = {'beta': (F(1, 10 ** 9), False), 'tStatistic': (F(1, 10 ** 5), True), 'halfLifeDates': (F(1, 10 ** 5), True)}
NUMBER = re.compile(r'-?[0-9]+\.[0-9]{12}')


class Refused(Exception):
    """a name that is really held has no return"""


def places(values):
    """place of every name in order of size, from 1; equal names share the middle place"""
    return {a: F(sum(v < values[a] for v in values.values())) + F(sum(v == values[a] for v in values.values()) + 1, 2) for a in values}


def correlation(one, two):
    names = one.keys() & two.keys()
    if len(names) < 3:
        return None
    x, y = places({a: one[a] for a in names}), places({a: two[a] for a in names})
    middle = F(len(names) + 1, 2)
    xy, xx, yy = (sum((p[a] - middle) * (q[a] - middle) for a in names) for p, q in ((x, y), (x, x), (y, y)))
    return None if not xx or not yy else math.copysign(math.sqrt(F(xy * xy, xx * yy)), xy)


def portfolio(rows, t, terms):
    """deviations, weights and flags of the names on day t"""
    back = range(t - terms['lookbackDates'] + 1, t + 1)
    grown = {a: math.prod((1 + rows[s][a]['r'] for s in back), start=F(1)) for a in rows[t] if all(a in rows[s] and rows[s][a]['status'] == 'active' and rows[s][a]['r'] is not None for s in back)}
    members = {}
    for a in grown:
        members.setdefault(rows[t][a]['group'], []).append(a)
    behind, sides, flags = {}, {}, []
    for group in sorted(members):
        names = members[group]
        if len(names) < terms['minimumGroupSize']:
            continue
        away = {a: grown[a] - sum(grown[b] for b in names) / len(names) for a in names}
        behind.update(away)
        barred = sorted(a for a in names if away[a] > 0 and not rows[t][a]['borrowable'])
        if barred:
            flags.append({'group': group, 'unborrowableShortsExcluded': barred})
        buy = {a: -d for a, d in away.items() if d < 0}
        sell = {a: d for a, d in away.items() if d > 0 and a not in barred}
        if not buy or not sell:
            flags.append({'group': group, 'state': 'no_neutral_pair'})
            continue
        size = min(sum(buy.values()), sum(sell.values()))
        sides.update({a: v / sum(buy.values()) * size for a, v in buy.items()})
        sides.update({a: -v / sum(sell.values()) * size for a, v in sell.items()})
    total = sum(abs(v) for v in sides.values())
    return behind, {a: v / total for a, v in sides.items()}, flags


def formations(dates, rows, terms):
    result = []
    t, hold = terms['lookbackDates'], terms['holdingDates']
    while t + terms['signalToTradeLagDates'] < len(rows) - 1:
        trade = t + terms['signalToTradeLagDates']
        behind, weights, flags = portfolio(rows, t, terms)
        gained = {}
        for a in behind:
            value = F(1)
            for row in rows[trade + 1:min(trade + hold, len(rows) - 1) + 1]:
                if a not in row or row[a]['r'] is None:
                    value = None
                    break
                value *= 1 + row[a]['r']
                if row[a]['status'] == 'delisted':
                    break
            if value is not None:
                gained[a] = value
        loads = {a: rows[t][a]['loads'] for a in weights}
        factors = {name for own in loads.values() for name in own}
        groups = {rows[t][a]['group'] for a in weights}
        result.append({'trade': trade, 'weights': weights, 'correlation': correlation({a: -d for a, d in behind.items()}, gained), 'shown': {
            'formationDate': dates[t], 'tradeDate': dates[trade], 'eligibleAssets': len(behind), 'weights': weights, 'groupRelativeDeviations': behind,
            'ranks': {a: str(p) for a, p in places(behind).items()}, 'grossExposure': sum((abs(w) for w in weights.values()), F(0)), 'netExposure': sum(weights.values(), F(0)),
            'groupNetExposure': {g: sum(w for a, w in weights.items() if rows[t][a]['group'] == g) for g in groups},
            'factorExposure': {name: sum(w * loads[a].get(name, 0) for a, w in weights.items()) for name in factors},
            'factorLoadingsMissing': sorted(name for name in factors if not all(name in own for own in loads.values())),
            'shortAvailability': {'shortCandidates': sum(d > 0 for d in behind.values()), 'shortsHeld': sum(w < 0 for w in weights.values())}, 'flags': flags}})
        t += hold
    return result


def after_cost(worth, aims, amounts, cost):
    """the size that leaves `worth` once every trade to its share of that size is paid"""
    size = worth
    while True:
        # With the signs of the trades known, size + cost * sum(sign * (aim * size - amount)) = worth is linear.
        signs = {a: 1 if w * size >= amounts.get(a, 0) else -1 for a, w in aims.items()}
        again = (worth + cost * sum(sign * amounts.get(a, 0) for a, sign in signs.items())) / (1 + cost * sum(sign * aims[a] for a, sign in signs.items()))
        if again == size:
            return size
        size = again


def ledger(dates, rows, terms):
    formed = formations(dates, rows, terms)
    plans = {f['trade']: f['weights'] for f in formed}
    cost, fee = F(terms['costBpsPerUnitTurnover'], 10_000), F(terms['borrowFeeBpsPerDate'], 10_000)
    amounts, plan, worth, top, fall, changed, days = {}, {}, F(1), F(1), F(0), F(0), []
    for t in range(len(rows) - 1):
        if t in plans:
            changed += sum(abs(plans[t].get(a, 0) - plan.get(a, 0)) for a in {*plans[t], *plan})
            plan = plans[t]
        untraded, scarce, aims = [], [], {}
        for a in sorted({*amounts, *plan}):
            row = rows[t].get(a)
            if row is None or row['status'] != 'active':
                untraded.append(a)
            elif plan.get(a, 0) < 0 and not row['borrowable']:
                scarce.append(a)
                # A short stays as it is. Anything else goes to nothing.
                if not (a in amounts and amounts[a]['short']):
                    aims[a] = F(0)
            else:
                aims[a] = plan.get(a, F(0))
        now = {a: own['amount'] for a, own in amounts.items()}
        size = after_cost(worth, aims, now, cost)
        traded = sum((abs(w * size - now.get(a, 0)) for a, w in aims.items()), F(0))
        held = {**{a: own for a, own in amounts.items() if a not in aims}, **{a: {'amount': w * size, 'short': w < 0} for a, w in aims.items() if w}}
        for a in held:
            if a not in rows[t + 1] or rows[t + 1][a]['r'] is None:
                raise Refused
        gain = sum((own['amount'] * rows[t + 1][a]['r'] for a, own in held.items()), F(0))
        lent = -sum((own['amount'] for own in held.values() if own['amount'] < 0), F(0)) * fee
        gone = sorted(a for a in held if rows[t + 1][a]['status'] == 'delisted')
        new = worth - cost * traded - lent + gain
        assert new > 0
        days.append({'date': dates[t + 1], 'grossReturn': gain / size, 'borrowFee': lent / size, 'tradeCost': cost * traded / worth, 'turnover': traded / worth, 'netReturn': new / worth - 1,
                     'netExposure': sum((own['amount'] for a, own in held.items() if a not in gone), F(0)) / size, 'researchEquity': new, 'delisted': gone, 'notTraded': untraded, 'notBorrowable': scarce})
        amounts = {a: {**own, 'amount': own['amount'] * (1 + rows[t + 1][a]['r'])} for a, own in held.items() if a not in gone}
        plan = {a: w for a, w in plan.items() if a not in gone}
        worth, top = new, max(top, new)
        fall = max(fall, 1 - worth / top)
    return formed, days, {'netReturn': worth - 1, 'maxDrawdown': fall, 'turnover': sum((d['turnover'] for d in days), F(0)), 'targetChangeTurnover': changed}


def half_life(rows, terms):
    if terms is None:
        return {'status': 'not_requested'}
    with localcontext() as context:
        context.prec = 40
        exact = lambda value: Decimal(value.numerator) / Decimal(value.denominator)
        lost, level, pairs = set(), {}, []
        for row in rows:
            lost |= {a for a, own in row.items() if own['r'] == -1}
            groups = {}
            for a, own in row.items():
                if a not in lost and own['status'] == 'active' and own['r'] is not None:
                    groups.setdefault(own['group'], {})[a] = 1 + own['r']
            fresh = {}
            for names in groups.values():
                if len(names) > 1:
                    middle = exact(sum(names.values()) / len(names)).ln()
                    for a, grown in names.items():
                        step = exact(grown).ln() - middle
                        if a in level:
                            pairs.append((level[a], step))
                        fresh[a] = level.get(a, Decimal(0)) + step
            level = fresh
        base = {'method': 'pooled_ar1_on_group_relative_log_level', 'observations': len(pairs), 'tStatisticThreshold': terms['tStatisticThreshold'], 'excludedAfterTotalLoss': sorted(lost), 'halfLifeDates': None}
        n = len(pairs)
        if n < terms['minimumObservations']:
            return {**base, 'status': 'flagged_insufficient_observations'}
        mx, my = sum(x for x, _ in pairs) / n, sum(y for _, y in pairs) / n
        spread = sum((x - mx) ** 2 for x, _ in pairs)
        if not spread:
            return {**base, 'status': 'flagged_degenerate_levels'}
        slope = sum((x - mx) * (y - my) for x, y in pairs) / spread
        left = sum((y - my - slope * (x - mx)) ** 2 for x, y in pairs)
        value = slope / (left / (n - 2) / spread).sqrt()
        found = {**base, 'beta': float(slope), 'tStatistic': float(value)}
        if not -1 < slope < 0 or value >= Decimal(terms['tStatisticThreshold']):
            return {**found, 'status': 'flagged_unsupported_stationarity'}
        return {**found, 'status': 'estimated_conditional_on_declared_threshold', 'halfLifeDates': float(-Decimal(2).ln() / (1 + slope).ln())}


def selection(data, dates, rows):
    if data['walkForward'] is None:
        return {'status': 'not_requested'}
    folds = []
    for fold in data['walkForward']['folds']:
        train, test = fold['trainEndIndex'], fold['testEndIndex']
        upto = lambda rule, last: ledger(dates[:last + 1], rows[:last + 1], {**data, **rule})
        results = [upto(rule, train)[2]['netReturn'] for rule in data['walkForward']['candidates']]
        place = [value + NEAR >= max(results) for value in results].index(True)
        rule = data['walkForward']['candidates'][place]
        value = math.prod((1 + day['netReturn'] for day in upto(rule, test)[1] if dates.index(day['date']) > train), start=F(1)) - 1
        folds.append({'id': fold['id'], 'selected': rule, 'trainNetReturn': results[place], 'testNetReturn': value, 'trainEnd': dates[train], 'testEnd': dates[test]})
    return {'status': 'computed', 'selection': 'train_net_return_then_candidate_order', 'selectionTolerance': NEAR, 'folds': folds}


def recomputed(data):
    dates = [snap['date'] for snap in data['panel']]
    rows = [{a['id']: {'group': a['group'], 'status': a['status'], 'borrowable': a['borrowable'], 'r': None if a['returnSincePrior'] is None else F(a['returnSincePrior']),
                       'loads': {name: F(v) for name, v in a['factorLoadings'].items()}} for a in snap['assets']} for snap in data['panel']]
    try:
        formed, days, total = ledger(dates, rows, data)
        chosen = selection(data, dates, rows)
    except Refused:
        return {'status': 'HELD_RETURN_MISSING'}
    seen = [f['correlation'] for f in formed]
    known = [v for v in seen if v is not None]
    return {'status': 'computed', 'formation': [f['shown'] for f in formed], 'correlation': {'each': seen, 'meanRankIc': sum(known) / len(known) if known else None, 'rankIcObservations': len(known)},
            'day': days, 'summary': total, 'half-life': half_life(rows, data['halfLife']), 'selection': chosen}


def reported(out):
    formed, total = out['rebalances'], dict(out['strategy'])
    return {'formation': [{k: v for k, v in f.items() if k != 'rankIc'} for f in formed],
            'correlation': {'each': [f['rankIc'] for f in formed], 'meanRankIc': total.pop('meanRankIc'), 'rankIcObservations': total.pop('rankIcObservations')},
            'day': out['dated'], 'summary': total, 'half-life': out['halfLife'], 'selection': out['walkForward']}


def leaves(value, path=()):
    if isinstance(value, dict):
        return {k: v for key, item in value.items() for k, v in leaves(item, (*path, key)).items()} or {path: 'empty'}
    if isinstance(value, (list, tuple)):
        return {k: v for i, item in enumerate(value) for k, v in leaves(item, (*path, i)).items()} or {path: 'empty'}
    return {path: value}


def equal(name, found, own):
    """texts that are no numbers, whole numbers and missing values must be equal; others may be a stated distance apart"""
    if isinstance(own, F) or isinstance(found, str) and isinstance(own, str) and NUMBER.fullmatch(found) and NUMBER.fullmatch(own):
        return isinstance(found, str) and NUMBER.fullmatch(found) is not None and abs(F(found) - F(own)) <= NEAR
    if isinstance(found, float) and isinstance(own, float):
        limit, relative = FLOOR.get(name, (NEAR, False))
        return math.isfinite(found) and abs(F(found) - F(own)) <= limit * (max(F(1), abs(F(own))) if relative else 1)
    return type(found) is type(own) and found == own


def differences(found, own):
    """differing and compared values. A value that only one side has differs."""
    found, own = leaves(found), leaves(own)
    names = found.keys() | own.keys()
    return sum(k not in found or k not in own or not equal(next((n for n in reversed(k) if isinstance(n, str)), None), found[k], own[k]) for k in names), len(names)


def panels(grid):
    start, names = date.fromisoformat(grid['firstDate']), grid['names']
    for series, *marks in product(grid['series'], grid['borrowing'], grid['events']):
        days = [[None] * len(names), *(line.split() for line in series['returns'])]
        rows = [{a: {'id': a, 'group': grid['groups'][a], 'status': 'active', 'returnSincePrior': value, 'borrowable': True, 'factorLoadings': dict(grid['factorLoadings'][a])}
                 for a, value in zip(names, day, strict=True)} for day in days]
        for change in (c for mark in marks for c in mark['changes']):
            for t, a in product(change['days'], change['names']):
                if change['set'] is None:
                    rows[t].pop(a, None)
                elif a in rows[t]:
                    rows[t][a].update(change['set'])
        yield [{'date': (start + timedelta(days=t)).isoformat(), 'assets': list(row.values())} for t, row in enumerate(rows)]


def grid_inputs(base, grid):
    return [{**copy.deepcopy(base), 'panel': copy.deepcopy(panel), **terms, 'halfLife': grid['halfLife'], 'walkForward': copy.deepcopy(grid['walkForward'])} for panel in panels(grid) for terms in grid['terms']]


def later_returns(data, grid):
    data, rule = copy.deepcopy(data), grid['laterReturns']
    for snap in data['panel'][-rule['days']:]:
        for asset in snap['assets']:
            if asset['returnSincePrior'] is not None and asset['status'] != 'delisted':
                asset['returnSincePrior'] = rule['set'] if grid['names'].index(asset['id']) % 2 == 0 else rule['setOther']
    return data


def before(out, data, days):
    """what was known before the last days"""
    if 'errorCode' in out:
        return out['errorCode']
    first = data['panel'][-days]['date']
    return [[{k: v for k, v in f.items() if k != 'rankIc'} for f in out['rebalances'] if f['formationDate'] < first], [d for d in out['dated'] if d['date'] < first], out['walkForward']]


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


def status(out):
    return out.get('errorCode') or out['computationStatus']


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    # Study cases about a refusal or a blocked request are reference checks only.
    executions = [(case['input'], observed[case['id']]) for case in spec['cases'] if observed[case['id']].get('computationStatus') == 'computed']
    ahead = order = refused = 0
    inputs, rules = grid_inputs(base, grid), set()
    for data in inputs:
        out = run(data)
        executions.append((data, out))
        refused += 'errorCode' in out
        ahead += before(out, data, grid['laterReturns']['days']) != before(run(later_returns(data, grid)), data, grid['laterReturns']['days'])
        turned = run({**data, 'panel': [{**snap, 'assets': snap['assets'][::-1]} for snap in data['panel']]})
        order += status(out) != status(turned) or 'errorCode' not in out and differences(reported(turned), reported(out))[0] > 0
        rules |= {str(fold['selected']) for fold in out.get('walkForward', {}).get('folds', [])}
    codes = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0)
    computed = withheld = 0
    for data, out in executions:
        own = recomputed(data)
        compared['status'] += 1
        if status(out) != own['status']:
            wrong['status'] += 1
            continue
        if own['status'] != 'computed':
            continue
        computed += 1
        withheld += sum(len(day['notBorrowable']) for day in own['day'])
        for group, found in reported(out).items():
            bad, count = differences(found, own[group])
            wrong[group] += bad
            compared[group] += count
    named = lambda group, unit='fields': metric(f'{group}-mismatch-count', wrong[group], unit, compared[group])
    return [
        named('status', 'executions'), *[named(group) for group in GROUPS[1:]],
        metric('look-ahead-count', ahead, 'executions', len(inputs)),
        metric('name-order-dependence-count', order, 'executions', len(inputs)),
        metric('controlled-refusal-mismatch-count', codes, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('refused-executions', refused, 'executions'),
        metric('withheld-short-count', withheld, 'days'),
        metric('selected-rule-count', len(rules), 'rules'),
        unavailable('market-net-return', 'ratio'),
        unavailable('rank-correlation-of-a-market', 'ratio'),
    ]
