"""GF-M60 (#172): a financed bond pair replayed as a gross cash ledger.

The engine adds a price change, coupons, financing and costs. This measure writes down every payment from the purchase to
the unwinding, loans included, and adds them up. Prices come from a closed sum. No engine module is imported.
"""
import calendar
import copy
from datetime import date, timedelta
from decimal import Decimal as D, localcontext
from fractions import Fraction as F

from gfm_experiments import cases_of, metric, unavailable

FUNDING = ('repoRate', 'reverseRepoRate', 'longHaircut', 'shortHaircut')
# Everything that is an amount of money, so it doubles with the face. All other numbers stay as they are.
MONEY = {'face', 'exactHedgeFace', 'lotFace', 'residualDv01', 'maxAbsResidualDv01', 'initialMarginDemand', 'entryCost', 'exitCost', 'amount', 'dirtyValueChange', 'couponCashToDate', 'financingToDate',
         'cumulativePnl', 'marginDemand', 'marginCall', 'dirtyPriceChange', 'couponCarry', 'repoFinancing', 'netOutcome', 'maxDrawdown', 'peakMarginDemand'}


def dec(value):
    value = F(value)
    return D(value.numerator) / D(value.denominator)


def coupon_days(bond, back_to):
    """coupon dates from the maturity back to the first one on or before `back_to`, oldest first"""
    end = date.fromisoformat(bond['maturity'])
    found, months = [end], end.year * 12 + end.month - 1
    while found[-1] > back_to:
        months -= 12 // bond['frequency']
        year, month = divmod(months, 12)
        found.append(date(year, month + 1, min(end.day, calendar.monthrange(year, month + 1)[1])))
    return found[::-1]


def days_between(start, end, convention):
    if convention == 'ACT/ACT_ICMA':
        return (end - start).days
    first = 30 if start.day == 31 else start.day
    last = 30 if end.day == 31 and first == 30 else end.day
    return (end.year * 12 + end.month - start.year * 12 - start.month) * 30 + last - first


def accrued(bond, when):
    days = coupon_days(bond, when)
    share = F(days_between(days[0], when, bond['dayCount']), days_between(days[0], days[1], bond['dayCount']))
    return share, share * F(bond['couponRate']) / bond['frequency'] * 100, days[1:]


def price(bond, when, annual_yield):
    share, _, left = accrued(bond, when)
    v = 1 / (1 + annual_yield / bond['frequency'])
    coupon, n = dec(F(bond['couponRate']) / bond['frequency'] * 100), len(left)
    annuity = D(n) if v == 1 else (1 - v ** n) / (1 - v)
    return v ** dec(1 - share) * (coupon * annuity + 100 * v ** (n - 1))


def basis_point(bond, when, annual_yield):
    return (price(bond, when, annual_yield - D('0.0001')) - price(bond, when, annual_yield + D('0.0001'))) / 2


def ledger(data):
    """the hedge and, for each path, every payment and what the position is worth at each mark"""
    bonds, entry, start = (data['long'], data['short']), data['entry'], date.fromisoformat(data['settlement'])
    yields = [D(entry[k]) for k in ('longYield', 'shortYield')]
    dirty, point = [price(b, start, y) for b, y in zip(bonds, yields)], [basis_point(b, start, y) for b, y in zip(bonds, yields)]
    lot, wanted = D(data['hedgeLotFace']), D(entry['longFace']) * point[0] / point[1]
    lots = round(F(wanted) / F(lot))  # takes the even neighbour of a half
    faces = [D(entry['longFace']), lots * lot]
    bought, sold = (face * p / 100 for face, p in zip(faces, dirty))
    cost = [(bought + sold) * D(data['costs']['entryBpsOfPrice']) / 10000, D(data['costs']['exitBpsOfPrice']) / 10000]
    margin = bought * D(entry['longHaircut']) + sold * D(entry['shortHaircut'])
    loan = bought * (1 - D(entry['longHaircut']))
    own = {'accrued': [accrued(b, start) for b in bonds], 'dirty': dirty, 'point': point, 'wanted': wanted, 'lots': lots, 'faces': faces, 'lot': lot, 'gross': sum(faces), 'cost': cost[0], 'margin': margin,
           'residual': faces[0] * point[0] / 100 - faces[1] * point[1] / 100, 'spread': (F(entry['longYield']) - F(entry['shortYield'])) * 10000, 'target': F(entry['targetSpreadBps']), 'paths': []}
    for path in data['paths']:
        paid = [-bought, loan, sold, -sold, -cost[0]]  # buy, borrow, sell short, place the cash of the short sale, costs
        before, funding, flows, marks, coupons, interest = start, entry, [], [], D(0), D(0)
        for mark in path['marks']:
            now = date.fromisoformat(mark['date'])
            held = (now - before).days
            interest += (due := (sold * D(funding['reverseRepoRate']) - loan * D(funding['repoRate'])) * held / 360)
            paid.append(due)
            for leg, sign, bond, face in zip(('long', 'short'), (1, -1), bonds, faces):
                for when in coupon_days(bond, before)[1:]:
                    if when <= now:
                        amount = sign * face * dec(F(bond['couponRate']) / bond['frequency'])
                        flows.append((when.isoformat(), leg, amount))
                        paid.append(amount)
                        coupons += amount
            ys = [D(mark[k]) for k in ('longYield', 'shortYield')]
            prices = [price(b, now, y) for b, y in zip(bonds, ys)]
            worth = [face * p / 100 for face, p in zip(faces, prices)]
            unwind = worth[0] - worth[1] - loan + sold
            demand = worth[0] * D(mark['longHaircut']) + worth[1] * D(mark['shortHaircut'])
            points = [basis_point(b, now, y) for b, y in zip(bonds, ys)]
            marks.append({'date': mark['date'], 'spread': (F(mark['longYield']) - F(mark['shortYield'])) * 10000, 'dirty': prices, 'change': worth[0] - worth[1] - bought + sold, 'coupons': coupons, 'interest': interest,
                          'profit': sum(paid) + unwind, 'demand': demand, 'residual': faces[0] * points[0] / 100 - faces[1] * points[1] / 100})
            before, funding = now, mark
        leave = sum(worth) * cost[1]
        running = [-cost[0], *(m['profit'] for m in marks), marks[-1]['profit'] - leave]
        last = marks[-1]['spread']
        own['paths'].append({'id': path['id'], 'marks': marks, 'flows': sorted(flows), 'net': sum([*paid, unwind, -leave]), 'leave': leave,
                             'decline': max(max([D(0), *running[:i + 1]]) - value for i, value in enumerate(running)),
                             'label': 'converged' if last <= own['target'] else 'non_convergence_widened' if last > own['spread'] else 'non_convergence_partial'})
    return own


def off(pairs, tolerance):
    return sum(abs(D(found) - own) > tolerance for found, own in pairs)


def exact(ratio):
    return F(int(ratio['numerator']), int(ratio['denominator']))


def faults(out, own, limits):
    """differences by criterion, and the number of values compared"""
    near, money = D(limits['pricePer100']), D(limits['moneyShareOfGrossFace']) * own['gross']
    legs, paths = [out['legs'][k] for k in ('long', 'short')], out['paths']
    if [p['id'] for p in paths] != [p['id'] for p in own['paths']] or any([m['date'] for m in p['marks']] != [m['date'] for m in o['marks']] for p, o in zip(paths, own['paths'])):
        return None
    both = [(m, o) for p, r in zip(paths, own['paths']) for m, o in zip(p['marks'], r['marks'])]
    prices = [(leg['dirtyPrice'], d) for leg, d in zip(legs, own['dirty'])] + [(leg['cleanPrice'], d - dec(a[1])) for leg, d, a in zip(legs, own['dirty'], own['accrued'])] + [(leg['dv01Per100'], p) for leg, p in zip(legs, own['point'])]
    prices += [(m[k], o['dirty'][i]) for m, o in both for i, k in enumerate(('dirtyLong', 'dirtyShort'))]
    hedge = [(leg['face'], face) for leg, face in zip(legs, own['faces'])] + [(out['hedge']['residualDv01'], own['residual']), (out['hedge']['lotFace'], own['lot']), (out['entryCost'], own['cost']), (out['initialMarginDemand'], own['margin'])]
    hedge += [(m['residualDv01'], o['residual']) for m, o in both] + [(p['maxAbsResidualDv01'], max(abs(m['residual']) for m in r['marks'])) for p, r in zip(paths, own['paths'])]
    results = [(m[k], o[name]) for m, o in both for k, name in (('dirtyValueChange', 'change'), ('couponCashToDate', 'coupons'), ('financingToDate', 'interest'), ('cumulativePnl', 'profit'))]
    for p, r in zip(paths, own['paths']):
        end, parts = r['marks'][-1], p['decomposition']
        results += [(p['netOutcome'], r['net']), (p['maxDrawdown'], r['decline']), (parts['dirtyPriceChange'], end['change']), (parts['couponCarry'], end['coupons']), (parts['repoFinancing'], end['interest']),
                    (parts['entryCost'], -own['cost']), (parts['exitCost'], -r['leave'])]
    margins = [pair for m, o in both for pair in ((m['marginDemand'], o['demand']), (m['marginCall'], o['demand'] - own['margin']))] + [(p['peakMarginDemand'], max(m['demand'] for m in r['marks'])) for p, r in zip(paths, own['paths'])]
    labels = [(out['entrySpreadBps'], float(own['spread'])), (out['targetSpreadBps'], float(own['target'])), *[(m['spreadBps'], float(o['spread'])) for m, o in both], *[(p['convergence'], r['label']) for p, r in zip(paths, own['paths'])]]
    dates = [(exact(leg['accruedFraction']), a[0]) for leg, a in zip(legs, own['accrued'])] + [(exact(leg['accruedPer100']), a[1]) for leg, a in zip(legs, own['accrued'])] + [(leg['nextCoupon'], a[2][0].isoformat()) for leg, a in zip(legs, own['accrued'])]
    flows = 0
    for p, r in zip(paths, own['paths']):
        found = sorted((f['date'], f['leg'], D(f['amount'])) for f in p['cashFlows'])
        flows += [f[:2] for f in found] != [f[:2] for f in r['flows']] or off([(a[2], b[2]) for a, b in zip(found, r['flows'])], money) > 0
    return {'accrual': (sum(a != b for a, b in dates), len(dates)), 'price': (off(prices, near), len(prices)),
            'hedge': (off(hedge, money) + (legs[1]['lots'] != own['lots']) + (abs(D(legs[1]['exactHedgeFace']) / own['wanted'] - 1) > D(limits['hedgeFaceRelative'])), len(hedge) + 2),
            'flows': (flows, len(paths)), 'results': (off(results, money), len(results)), 'margin': (off(margins, money), len(margins)), 'labels': (sum(a != b for a, b in labels), len(labels))}


def differs(a, b, limits, money, factor=1, name=''):
    """whether two results differ, with every amount of the first one multiplied by `factor`"""
    if isinstance(a, dict) and isinstance(b, dict):
        return set(a) != set(b) or any(differs(a[k], b[k], limits, money, factor, k) for k in a if k != 'configurationSha256')
    if isinstance(a, list) and isinstance(b, list):
        return len(a) != len(b) or any(differs(x, y, limits, money, factor, name) for x, y in zip(a, b))
    if isinstance(a, float) and isinstance(b, float):
        # exact fractions: a decimal of 50 digits would round one side of two equal numbers
        return abs(F(a) * (factor if name in MONEY else 1) - F(b)) > F(D(limits['hedgeFaceRelative']) * abs(D(b)) if name == 'exactHedgeFace' else money if name in MONEY else D(limits['pricePer100']))
    return a != b


def shifted(value, basis_points):
    return format(D(value) + D(basis_points) / 10000, 'f')


def grid_input(base, grid, pair, market, start):
    names = {'long': 'bought', 'short': 'sold'}
    yields = {k: market[k] for k in ('longYield', 'shortYield')}
    paths = [{'id': p['id'], 'marks': [{'date': (date.fromisoformat(start) + timedelta(days=m['days'])).isoformat(), 'longYield': shifted(market['longYield'], m['longBps']),
                                        'shortYield': shifted(market['shortYield'], m['shortBps']), **m.get('funding', market['funding'])} for m in p['marks']]} for p in grid['paths']]
    return {**copy.deepcopy(base), **{k: {'id': name, **pair[k]} for k, name in names.items()}, 'settlement': start, 'hedgeLotFace': market['hedgeLotFace'], 'costs': market['costs'], 'paths': paths,
            'entry': {'longFace': market['longFace'], **yields, **market['funding'], 'targetSpreadBps': market['targetSpreadBps']}}


def split(data):
    """the same paths with one more mark inside every interval of two days or more"""
    paths = []
    for path in data['paths']:
        before, funding, marks = date.fromisoformat(data['settlement']), data['entry'], []
        for mark in path['marks']:
            now = date.fromisoformat(mark['date'])
            if (now - before).days > 1:
                marks.append({'date': (before + (now - before) // 2).isoformat(), **{k: data['entry'][k] for k in ('longYield', 'shortYield')}, **{k: funding[k] for k in FUNDING}})
            marks.append(mark)
            before, funding = now, mark
        paths.append({'id': path['id'], 'marks': marks})
    return {**data, 'paths': paths}


def at_original_marks(out, data):
    keep = []
    for path, supplied in zip(out['paths'], data['paths']):
        dates = {m['date'] for m in supplied['marks']}
        path = {**path, 'cashFlows': sorted(path['cashFlows'], key=lambda f: (f['date'], f['leg']))}  # the model lists them by interval
        keep.append({k: [m for m in v if m['date'] in dates] if k == 'marks' else v for k, v in path.items() if k not in ('maxDrawdown', 'peakMarginDemand', 'maxAbsResidualDv01')})
    return keep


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
    executions = [(case['input'], observed[case['id']]) for case in spec['cases'] if case['id'] not in refused]
    scale = divided = order = points = 0
    for pair in grid['pairs']:
        for start in grid['settlements']:
            for market in grid['markets']:
                data = grid_input(base, grid, pair, market, start)
                out = run(data)
                executions.append((data, out))
                points += 1
                if 'errorCode' in out:
                    continue
                entry = data['entry']
                double = {**data, 'hedgeLotFace': format(2 * D(data['hedgeLotFace']), 'f'), 'entry': {**entry, 'longFace': format(2 * D(entry['longFace']), 'f')}}
                money = D(limits['moneyShareOfGrossFace']) * sum(D(leg['face']) for leg in out['legs'].values())
                variants = [run(double), run(split(data)), run({**data, 'paths': data['paths'][::-1]})]
                executions += zip((double, split(data), {**data, 'paths': data['paths'][::-1]}), variants)
                if any('errorCode' in v for v in variants):
                    continue  # counted below as a grid case that returns an error
                scale += differs(out, variants[0], limits, 2 * money, 2)
                divided += differs(at_original_marks(out, data), at_original_marks(variants[1], data), limits, money)
                order += differs(out, {**variants[2], 'paths': variants[2]['paths'][::-1]}, limits, D(0))
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong = {k: [0, 0] for k in ('accrual', 'price', 'hedge', 'flows', 'results', 'margin', 'labels')}
    computed = converged = widened = payments = 0
    for data, out in executions:
        found = None if out.get('computationStatus') != 'computed_provisional' else faults(out, ledger(data), limits)
        if found is None:
            wrong['accrual'][0] += 1
            continue
        computed += 1
        for k, (bad, compared) in found.items():
            wrong[k][0] += bad
            wrong[k][1] += compared
        converged += sum(p['convergence'] == 'converged' for p in out['paths'])
        widened += sum(p['convergence'] == 'non_convergence_widened' for p in out['paths'])
        payments += sum(len(p['cashFlows']) for p in out['paths'])
    return [
        metric('accrual-mismatch-count', wrong['accrual'][0], 'fields', wrong['accrual'][1]),
        metric('price-mismatch-count', wrong['price'][0], 'fields', wrong['price'][1]),
        metric('hedge-mismatch-count', wrong['hedge'][0], 'fields', wrong['hedge'][1]),
        metric('cash-flow-mismatch-count', wrong['flows'][0], 'executions', wrong['flows'][1]),
        metric('path-result-mismatch-count', wrong['results'][0], 'fields', wrong['results'][1]),
        metric('margin-mismatch-count', wrong['margin'][0], 'fields', wrong['margin'][1]),
        metric('label-mismatch-count', wrong['labels'][0], 'fields', wrong['labels'][1]),
        metric('scale-mismatch-count', scale, 'executions', points),
        metric('split-interval-mismatch-count', divided, 'executions', points),
        metric('path-order-dependence-count', order, 'executions', points),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('converged-count', converged, 'paths'),
        metric('widened-count', widened, 'paths'),
        metric('coupon-payment-count', payments, 'payments'),
        unavailable('observed-convergence-rate', 'ratio'),
        unavailable('executable-net-return', 'ratio'),
    ]
