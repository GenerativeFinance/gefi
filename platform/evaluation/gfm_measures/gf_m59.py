"""GF-M59 (#171): a convertible bond valued by where it ends.

The engine rolls two amounts backwards through its tree. This measure uses the backward pass only for the decisions. The
value is then a sum over the nodes where the bond can end: the probability of ending there, times what is paid, discounted
at the rate for shares or for cash, plus every coupon times the probability that the bond is still alive. No engine module
is imported.
"""
import copy
import math
from decimal import Decimal as D, localcontext
from fractions import Fraction as F

from gfm_experiments import cases_of, metric, unavailable

EQUAL, NOISE = D('1e-12'), D('1e-9')  # both declared by the version
SHARES, CALLED, PUT, REPAID = 'shares', 'called', 'put', 'repaid'
AMOUNTS = {'value', 'equityComponent', 'debtComponent', 'pricingResidual', 'bondFloor', 'parity', 'convertibleValue', 'stockHedgePnl', 'timeAndCoupon', 'equityHedgeError', 'credit', 'transactionCosts',
           'hedgedPnlBeforeCosts', 'hedgedPnlAfterCosts', 'decompositionResidual'}
SLOPES = {'hedgeSharesPerBond', 'treeDelta', 'finiteDifferenceDelta', 'maxSlope', 'minSlope'}
GAMMAS = {'treeGamma', 'finiteDifferenceGamma'}


def dec(value):
    value = F(value)
    return D(value.numerator) / D(value.denominator)


UNDER, OVER = 1 - EQUAL, 1 + EQUAL


def decide(held, shares, call, put):
    """what the issuer and then the holder do with a bond worth `held`: the way it ends, or None, and what it is worth"""
    way, worth = None, held
    if call is not None and worth > call * OVER:
        way, worth = CALLED, call
    if put is not None and put > worth * OVER:
        way, worth = PUT, put
    if shares > 0 and shares >= worth * UNDER:
        way, worth = SHARES, shares
    return way, worth


def tree(bond, spot, volatility, rate, spread, dividend, n, elapsed):
    """parts of the value, slope and curvature at the start, and the probability of each way to end"""
    life = F(bond['maturityYears']) - F(elapsed)
    dt, cash_rate = dec(life / n), rate + spread
    up = (volatility * dt.sqrt()).exp()
    p = (((rate - dividend) * dt).exp() - 1 / up) / (up - 1 / up)
    ratio, face = D(bond['conversionRatio']), D(bond['face'])
    price = {0: spot}
    for k in range(1, n + 1):
        price[k], price[-k] = price[k - 1] * up, price[1 - k] / up
    due = [D(0)] * (n + 1)      # coupons of a step, as worth on that step
    today = [D(0)] * (n + 1)    # the same coupons, as worth today if they are certain
    for coupon in bond['coupons']:
        left = F(coupon['timeYears']) - F(elapsed)
        if left > 0:
            step = math.floor(left * n / life)
            now = D(coupon['amount']) * (-cash_rate * dec(left)).exp()
            today[step] += now
            due[step] += now * (cash_rate * dt * step).exp()
    open_from = {side: None if bond[side] is None else (D(bond[side]['price']), F(bond[side]['fromYears'])) for side in ('call', 'put')}
    keep_shares, keep_cash = (-rate * dt).exp(), (-cash_rate * dt).exp()
    shares_up, shares_down, cash_up, cash_down = keep_shares * p, keep_shares * (1 - p), keep_cash * p, keep_cash * (1 - p)
    converted = {k: ratio * s for k, s in price.items()}

    ways = [None] * (n + 1)
    ways[n] = [SHARES if converted[2 * j - n] > 0 and converted[2 * j - n] >= (face + due[n]) * UNDER else REPAID for j in range(n + 1)]
    parts = [(converted[2 * j - n], D(0)) if way == SHARES else (D(0), face + due[n]) for j, way in enumerate(ways[n])]
    early = {}
    for i in range(n - 1, -1, -1):
        time = F(elapsed) + life * i / n
        call, put = (None if side is None or time < side[1] else side[0] for side in (open_from['call'], open_from['put']))
        ways[i], rolled = [], []
        for j in range(i + 1):
            a, b = parts[j + 1], parts[j]
            equity, cash = shares_up * a[0] + shares_down * b[0], cash_up * a[1] + cash_down * b[1] + due[i]
            way, worth = decide(equity + cash, converted[2 * j - i], call, put)
            ways[i].append(way)
            rolled.append((equity, cash) if way is None else (worth, D(0)) if way == SHARES else (D(0), worth))
        parts = rolled
        if i in (1, 2):
            early[i] = [(price[2 * j - i], sum(parts[j])) for j in range(i + 1)]

    equity, cash, fall = D(0), D(0), 1 - p
    ended, alive = dict.fromkeys((SHARES, CALLED, PUT, REPAID), D(0)), [D(1)]
    for i in range(n + 1):
        onward, going = [D(0)] * (i + 2), D(0)
        shares_now, cash_now = (-rate * dt * i).exp(), (-cash_rate * dt * i).exp()
        for j, chance in enumerate(alive):
            way = ways[i][j]
            if way is None:
                going += chance
                onward[j + 1] += chance * p
                onward[j] += chance * fall
                continue
            ended[way] += chance
            if way == SHARES:
                equity += chance * converted[2 * j - i] * shares_now
            elif way == REPAID:
                cash += chance * face * cash_now
                going += chance  # the last coupon is paid with the face
            else:
                cash += chance * open_from['call' if way == CALLED else 'put'][0] * cash_now
        cash += today[i] * going
        alive = onward
    slope = lambda a, b: (b[1] - a[1]) / (b[0] - a[0])
    low, middle, high = early[2]
    return {'equity': equity, 'cash': cash, 'value': equity + cash, 'delta': slope(*early[1]), 'gamma': (slope(middle, high) - slope(low, middle)) / ((high[0] - low[0]) / 2), 'ended': ended}


def certain(bond, cash_rate, elapsed='0'):
    """a bond that cannot end early and cannot convert"""
    rows = [(F(c['timeYears']), D(c['amount'])) for c in bond['coupons']] + [(F(bond['maturityYears']), D(bond['face']))]
    return sum((amount * (-cash_rate * dec(when - F(elapsed))).exp() for when, amount in rows if when > F(elapsed)), D(0))


def option_formula(spot, volatility, rate, years, face):
    """repayment plus the right to one share for it"""
    s, v, r, t = float(spot), float(volatility), float(rate), float(years)
    d = (math.log(s / face) + (r + v * v / 2) * t) / (v * math.sqrt(t))
    normal = lambda x: math.erfc(-x / math.sqrt(2)) / 2
    return face * math.exp(-r * t) + s * normal(d) - face * math.exp(-r * t) * normal(d - v * math.sqrt(t))


def largest(data):
    """the largest payment or conversion value that takes part in any of the valuations"""
    bond, moves = data['bond'], [D('0.95'), *(D(s['stockMove']) for s in data['scenarios'])]
    return max([D(bond['face']) + sum(D(c['amount']) for c in bond['coupons']), D(bond['conversionRatio']) * D(data['market']['spot']) * (1 + max(moves)), *(D(bond[k]['price']) for k in ('call', 'put') if bond[k])])


def own(data):
    """every number the model reports, from the supplied record"""
    bond, m, n = data['bond'], data['market'], data['model']['steps']
    spot, volatility, rate, spread, dividend = (D(m[k]) for k in ('spot', 'volatility', 'riskFreeRate', 'creditSpread', 'dividendYield'))
    known = {}

    def at(s=spot, cs=spread, elapsed='0'):
        if (s, cs, F(elapsed)) not in known:
            a, b = (tree(bond, s, volatility, rate, cs, dividend, k, elapsed) for k in (n, n + 1))
            known[s, cs, F(elapsed)] = {**{k: (a[k] + b[k]) / 2 for k in ('equity', 'cash', 'value', 'delta', 'gamma')}, 'ended': a['ended']}
        return known[s, cs, F(elapsed)]

    base, step = at(), spot * D(data['model']['finiteDifferenceBump'])
    above, below = at(spot + step), at(spot - step)
    prices = [spot * (25 + 10 * k) / 100 for k in range(18)]
    slopes = [(at(b)['value'] - at(a)['value']) / (b - a) for a, b in zip(prices, prices[1:])]
    ratio, value, delta, gamma = D(bond['conversionRatio']), base['value'], base['delta'], base['gamma']
    moved_delta, moved_gamma = (above['value'] - below['value']) / (2 * step), (above['delta'] - below['delta']) / (2 * step)
    limit = {k: D(v) for k, v in data['tolerances'].items()}
    small = NOISE * value / spot
    costs = value * D(data['hedge']['convertibleCostBps']) / 10000 + abs(delta) * spot * D(data['hedge']['stockCostBps']) / 10000
    scenarios = []
    for row in data['scenarios']:
        later, wider, when = spot * (1 + D(row['stockMove'])), spread + D(row['spreadShiftBps']) / 10000, row['elapsedYears']
        paid = sum((D(c['amount']) for c in bond['coupons'] if F(c['timeYears']) <= F(when)), D(0))
        waited, moved, end = at(spot, spread, when)['value'], at(later, spread, when)['value'], at(later, wider, when)['value']
        short = delta * spot - delta * later  # sold at the start, bought back at the end
        total = (end + paid + short) - value
        scenarios.append({'id': row['id'], 'stock': later, 'creditSpread': wider, 'elapsedYears': D(when), 'convertibleValue': end, 'stockHedgePnl': short, 'hedgedPnlBeforeCosts': total, 'hedgedPnlAfterCosts': total - costs, 'decompositionResidual': D(0),
                          'decomposition': {'timeAndCoupon': waited + paid - value, 'equityHedgeError': moved - waited + short, 'credit': end - moved, 'transactionCosts': -costs}})
    return {'value': value, 'equityComponent': base['equity'], 'debtComponent': base['cash'], 'pricingResidual': None if m['marketPrice'] is None else D(m['marketPrice']) - value, 'hedgeSharesPerBond': delta, 'scenarios': scenarios,
            'ended': base['ended'],
            'checks': {'bondFloor': certain(bond, rate + spread), 'parity': ratio * spot, 'valueAtLeastParity': value >= ratio * spot * (1 - EQUAL), 'treeDelta': delta, 'finiteDifferenceDelta': moved_delta, 'treeGamma': gamma,
                       'finiteDifferenceGamma': moved_gamma, 'maxSlope': max(slopes), 'minSlope': min(slopes), 'deltaConsistent': abs(delta - moved_delta) <= limit['deltaRelative'] * abs(moved_delta) + small,
                       'gammaConsistent': abs(gamma - moved_gamma) <= limit['gammaRelative'] * abs(moved_gamma) + small / spot,
                       'continuity': max(slopes) <= ratio + limit['continuitySlack'] + small and min(slopes) >= -limit['continuitySlack'] - small}}


def allowed(limits, data):
    amount, spot = largest(data), D(data['market']['spot'])
    return {'amount': D(limits['amountShareOfLargest']) * amount, 'slope': D(limits['deltaShareOfLargest']) * amount / spot, 'gamma': D(limits['gammaShareOfLargest']) * amount / spot ** 2}


def kind(name):
    return 'amount' if name in AMOUNTS else 'slope' if name in SLOPES else 'gamma' if name in GAMMAS else None


def wrong(name, found, expected, tolerance):
    if expected is None or found is None or isinstance(expected, bool) or isinstance(expected, str):
        return type(found) is not type(expected) or found != expected
    allowance = tolerance[kind(name)] if kind(name) else abs(expected) * D('1e-12')
    return isinstance(found, bool) or abs(D(found) - expected) > allowance


def faults(out, mine, tolerance):
    """differences by criterion, and the number of values compared"""
    count = lambda names, a, b: (sum(wrong(k, a.get(k, ''), b[k], tolerance) for k in names), len(names))
    add = lambda rows: tuple(map(sum, zip(*rows)))
    checks, own_checks = out['checks'], mine['checks']
    if [s['id'] for s in out['scenarios']] != [s['id'] for s in mine['scenarios']]:
        return None
    pairs = list(zip(out['scenarios'], mine['scenarios']))
    return {'value': count(('value', 'equityComponent', 'debtComponent', 'pricingResidual'), out, mine), 'floor': count(('bondFloor', 'parity', 'valueAtLeastParity'), checks, own_checks),
            'sensitivity': add([count(('hedgeSharesPerBond',), out, mine), count(('treeDelta', 'finiteDifferenceDelta', 'treeGamma', 'finiteDifferenceGamma', 'maxSlope', 'minSlope'), checks, own_checks)]),
            'flags': count(('deltaConsistent', 'gammaConsistent', 'continuity'), checks, own_checks),
            'scenario-value': add([count(('stock', 'creditSpread', 'elapsedYears', 'convertibleValue'), a, b) for a, b in pairs]),
            'scenario-result': add([row for a, b in pairs for row in (count(('stockHedgePnl', 'hedgedPnlBeforeCosts', 'hedgedPnlAfterCosts', 'decompositionResidual'), a, b), count(tuple(b['decomposition']), a['decomposition'], b['decomposition']))])}


def differs(a, b, tolerance, amounts=1, shares=1):
    """whether result b is not result a with every amount times `amounts` and every share price times `shares`; the flags are left out, because the allowed slope does not grow with the bond"""
    factor = {'amount': F(amounts), 'slope': F(amounts) / shares, 'gamma': F(amounts) / shares ** 2}

    def unlike(x, y, name):
        if isinstance(x, dict) and isinstance(y, dict):
            return set(x) != set(y) or any(unlike(x[k], y[k], k) for k in x if k not in ('configurationSha256', 'deltaConsistent', 'gammaConsistent', 'continuity'))
        if isinstance(x, list) and isinstance(y, list):
            return len(x) != len(y) or any(unlike(p, q, name) for p, q in zip(x, y))
        if type(x) is float and type(y) is float and (kind(name) or name == 'stock'):
            by = factor[kind(name)] if kind(name) else F(shares)
            return abs(F(x) * by - F(y)) > (F(tolerance[kind(name)]) * by if kind(name) else abs(F(y)) / 10 ** 12)
        return type(x) is not type(y) or x != y
    return unlike(a, b, '')


def text(value):
    return format(D(value).normalize(), 'f')


def grid_input(base, grid, row, market, steps):
    keys = ('volatility', 'riskFreeRate', 'creditSpread', 'dividendYield', 'marketPrice')
    return {**copy.deepcopy(base), 'bond': copy.deepcopy(row['bond']), 'market': {'spot': text(D(row['parSharePrice']) * D(market['sharePriceOverPar'])), **{k: market[k] for k in keys}},
            'model': {'steps': steps, 'finiteDifferenceBump': market['finiteDifferenceBump']}, 'hedge': market['hedge'], 'tolerances': market['tolerances'], 'scenarios': copy.deepcopy(grid['scenarios'])}


def twice(data):
    bond, quote = data['bond'], data['market']['marketPrice']
    double = lambda x: text(2 * D(x))
    return {**data, 'market': {**data['market'], 'marketPrice': None if quote is None else double(quote)},
            'bond': {**bond, 'face': double(bond['face']), 'conversionRatio': double(bond['conversionRatio']), 'coupons': [{**c, 'amount': double(c['amount'])} for c in bond['coupons']],
                     **{k: bond[k] and {**bond[k], 'price': double(bond[k]['price'])} for k in ('call', 'put')}}}


def merged_shares(data):
    """one new share for two old ones"""
    return {**data, 'market': {**data['market'], 'spot': text(2 * D(data['market']['spot']))}, 'bond': {**data['bond'], 'conversionRatio': text(D(data['bond']['conversionRatio']) / 2)}}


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
    with localcontext() as context:
        context.prec = 50
        return compare(protocol['population']['perturbationGrid'], spec, run, observed)


def compare(grid, spec, run, observed):
    base, limits = cases_of(spec, {grid['base']})[grid['base']], grid['tolerances']
    refused = {case['id'] for case in spec['cases'] if any(check['path'] in ('errorCode', 'code') for check in case['checks'])}
    executions = [(case['input'], observed[case['id']], False) for case in spec['cases'] if case['id'] not in refused]
    straight = scale = split = order = points = 0
    for row in grid['bonds']:
        for market in grid['markets']:
            for steps in grid['steps']:
                data = grid_input(base, grid, row, market, steps)
                out = run(data)
                executions.append((data, out, True))
                points += 1
                plain = {**data, 'bond': {**data['bond'], 'conversionRatio': '0', 'call': None, 'put': None}}
                backwards = {**data, 'scenarios': data['scenarios'][::-1]}
                variants = [run(v) for v in (plain, twice(data), merged_shares(data), backwards)]
                if any('errorCode' in v for v in (out, *variants)):
                    straight, scale, split, order = straight + 1, scale + 1, split + 1, order + 1
                    continue
                tolerance = allowed(limits, data)
                worth = certain(plain['bond'], D(market['riskFreeRate']) + D(market['creditSpread']))
                straight += abs(D(variants[0]['value']) - worth) > tolerance['amount'] or variants[0]['equityComponent'] != 0
                scale += differs(out, variants[1], tolerance, amounts=2)
                split += differs(out, variants[2], tolerance, shares=2)
                exact = dict.fromkeys(('amount', 'slope', 'gamma'), D(0))
                order += differs(out, {**variants[3], 'scenarios': variants[3]['scenarios'][::-1]}, exact)
    formula, listed = 0, grid['optionFormula']
    for case in listed['cases']:
        data = {**copy.deepcopy(base), 'bond': {'face': '100', 'conversionRatio': '1', 'coupons': [], 'maturityYears': case['maturityYears'], 'call': None, 'put': None}, 'model': {**base['model'], 'steps': listed['steps']},
                'market': {**base['market'], 'spot': case['spot'], 'volatility': case['volatility'], 'riskFreeRate': case['riskFreeRate'], 'creditSpread': '0', 'dividendYield': '0'},
                'scenarios': [{**base['scenarios'][0], 'elapsedYears': '0'}]}
        found = run(data).get('value')
        formula += found is None or abs(found - option_formula(case['spot'], case['volatility'], case['riskFreeRate'], case['maturityYears'], 100.0)) > float(limits['formulaPer100'])
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    bad = {k: [0, 0] for k in ('value', 'floor', 'sensitivity', 'flags', 'scenario-value', 'scenario-result')}
    computed, ended = 0, []
    for data, out, in_grid in executions:
        found = None
        if out.get('computationStatus') == 'computed_provisional':
            mine = own(data)
            found = faults(out, mine, allowed(limits, data))
        if found is None:
            bad['value'][0] += 1
            continue
        computed += 1
        for k, (differences, compared) in found.items():
            bad[k][0] += differences
            bad[k][1] += compared
        if in_grid:
            ended.append(mine['ended'])
    share = lambda way: float(sum((e[way] for e in ended), D(0)) / len(ended)) if ended else 0.0
    return [
        metric('value-mismatch-count', bad['value'][0], 'fields', bad['value'][1]),
        metric('floor-mismatch-count', bad['floor'][0], 'fields', bad['floor'][1]),
        metric('sensitivity-mismatch-count', bad['sensitivity'][0], 'fields', bad['sensitivity'][1]),
        metric('check-flag-mismatch-count', bad['flags'][0], 'fields', bad['flags'][1]),
        metric('scenario-value-mismatch-count', bad['scenario-value'][0], 'fields', bad['scenario-value'][1]),
        metric('scenario-result-mismatch-count', bad['scenario-result'][0], 'fields', bad['scenario-result'][1]),
        metric('straight-bond-mismatch-count', straight, 'executions', points),
        metric('option-formula-mismatch-count', formula, 'executions', len(listed['cases'])),
        metric('scale-mismatch-count', scale, 'executions', points),
        metric('share-split-mismatch-count', split, 'executions', points),
        metric('scenario-order-dependence-count', order, 'executions', points),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('ended-by-conversion-share', share(SHARES), 'ratio'),
        metric('ended-by-call-share', share(CALLED), 'ratio'),
        metric('ended-by-put-share', share(PUT), 'ratio'),
        unavailable('market-price-error', 'ratio'),
        unavailable('realised-hedge-result', 'ratio'),
    ]
