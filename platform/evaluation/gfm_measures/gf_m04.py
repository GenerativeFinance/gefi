"""GF-M04 (#117): the forecast of an interest-rate curve, calculated again from its history.

The fit is an orthogonal projection, and the line through pairs comes from all differences between two pairs. Every
earlier forecast is made again from the curves before it. All in 80 digits. No engine module is imported.
"""
import copy
from datetime import date
from decimal import Decimal as D, localcontext
from fractions import Fraction as F
from itertools import combinations, product

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('status', 'factor', 'rate', 'band', 'discount', 'implied-rate')
NAMES = ('level', 'slope', 'curvature')
STILL, SLACK = D('1e-30'), D('1e-25')


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def shapes(term, decay):
    """how much of level, slope and curvature is in the rate of a term"""
    x = decay * term
    gone = (-x).exp()
    return 1, (1 - gone) / x, (1 - gone) / x - gone


def fit(terms, rates, decay):
    """level, slope and curvature of the nearest curve: one direction after the other, each at right angles to those before"""
    columns = [list(map(D, column)) for column in zip(*(shapes(t, decay) for t in terms))]
    square, over = [], [[D(0)] * 3 for _ in NAMES]
    for k, column in enumerate(columns):
        for _ in range(2):  # the second round removes what rounding left
            for j, unit in enumerate(square):
                part = dot(unit, column)
                over[j][k] += part
                column = [c - part * u for c, u in zip(column, unit)]
        over[k][k] = dot(column, column).sqrt()
        square.append([c / over[k][k] for c in column])
    share, out = [dot(unit, rates) for unit in square], [D(0)] * 3
    for k in (2, 1, 0):
        out[k] = (share[k] - sum(over[k][j] * out[j] for j in range(k + 1, 3))) / over[k][k]
    return out


def following(values, ahead):
    """the value `ahead` months after the last one, from a line through the pairs (value, value that many months later)"""
    pairs = list(zip(values, values[ahead:]))
    if len(pairs) < 3 or max(x for x, _ in pairs) - min(x for x, _ in pairs) < STILL:
        return values[-1], 'random_walk'
    both = [(a[0] - b[0], a[1] - b[1]) for a, b in combinations(pairs, 2)]
    steep = sum(x * y for x, y in both) / sum(x * x for x, _ in both)
    centre = [sum(column) / len(pairs) for column in zip(*pairs)]
    return centre[1] + steep * (values[-1] - centre[0]), 'direct_ar1'


def growth(rate, term, way):
    """what one unit of money grows to over the months of a term"""
    years = D(term) / 12
    if way == 'simple':
        return 1 + rate * years
    if way == 'continuous':
        return (rate * years).exp()
    times = {'annual': 1, 'semiannual': 2}[way]
    return (1 + rate / times) ** (times * years)


def earned(grown, term, way):
    """the rate that grows one unit of money to `grown`"""
    years = D(term) / 12
    if way == 'simple':
        return (grown - 1) / years
    if way == 'continuous':
        return grown.ln() / years
    times = {'annual': 1, 'semiannual': 2}[way]
    return times * (grown ** (1 / (times * years)) - 1)


def grown_until(terms, rates, term, way):
    """growth up to any month: the first rate before the first term, a straight line in logarithms between two terms"""
    if term > terms[-1]:
        return None
    if term <= terms[0]:
        return growth(rates[0], term, way)
    k = next(k for k, t in enumerate(terms) if t >= term)
    left, right = (growth(rates[j], terms[j], way).ln() for j in (k - 1, k))
    return (left + (right - left) * (term - terms[k - 1]) / (terms[k] - terms[k - 1])).exp()


def recompute(data):
    decay, ahead, last = D(data['lambdaPerMonth']), data['horizonMonths'], data['curves'][-1]
    terms, way = [p['tenorMonths'] for p in last['points']], last['compounding']
    table = [[D(p['rate']) / {'percent': 100, 'bp': 10000}[c['unit']] for p in c['points']] for c in data['curves']]
    parts = [fit(terms, rates, decay) for rates in table]
    use = [shapes(t, decay) for t in terms]

    def forecast(count):
        factors = [following([row[k] for row in parts[:count]], ahead) for k in range(3)]
        return factors, [dot(u, [value for value, _ in factors]) for u in use]
    misses = [[abs(a - b) for a, b in zip(forecast(count)[1], table[count + ahead - 1])] for count in range(data['minHistory'], len(table) - ahead + 1)]
    place = F(data['intervalLevel']) * (len(misses) + 1)
    place = -(-place.numerator // place.denominator)
    widths = [sorted(column)[place - 1] for column in zip(*misses)] if place <= len(misses) else [None] * len(terms)
    factors, rates = forecast(len(table))
    start = grown_until(terms, table[-1], ahead, way)
    ends = [grown_until(terms, table[-1], ahead + t, way) for t in terms]
    implied = [None if start is None or end is None else earned(end / start, t, way) for t, end in zip(terms, ends)]
    return {'factors': factors, 'misses': misses, 'terms': [
        {'term': t, 'rate': r, 'width': w, 'implied': i, 'now': now, 'fitted': dot(u, parts[-1]), 'factor': 1 / growth(r, t, way)}
        for t, r, w, i, now, u in zip(terms, rates, widths, implied, table[-1], use)]}


def near(said, own, places=12):
    """a rounded number may be half of its last decimal away from the exact one"""
    if own is None or said is None:
        return own is said
    return abs(D(said) - own) <= D(5).scaleb(-places - 1) + SLACK * max(1, abs(own))


def compare(data, out):
    checks = {name: [] for name in GROUPS}
    own, last = recompute(data), data['curves'][-1]
    year, month = divmod(int(last['period'][:4]) * 12 + int(last['period'][5:]) - 1 + data['horizonMonths'], 12)
    checks['status'].append([out[k] for k in ('computationStatus', 'geography', 'constructionVersion', 'compounding', 'originCurveId', 'originPeriod', 'originPublishedAt', 'targetPeriod', 'horizonMonths', 'historyCurves')] == [
        'computed_provisional', last['geography'], last['constructionVersion'], last['compounding'], last['curveId'], last['period'], last['asOf'], f'{year:04d}-{month + 1:02d}', data['horizonMonths'], len(data['curves'])]
        and [p['tenorMonths'] for p in out['points']] == [row['term'] for row in own['terms']])
    for name, (value, method) in zip(NAMES, own['factors']):
        checks['factor'] += [near(out['factors'][name]['forecastPercent'], 100 * value), out['factors'][name]['method'] == method]
    band, known = out['interval'], own['terms'][0]['width'] is not None
    checks['band'].append((D(band['level']), band['maturedErrors'], band['status']) == (D(data['intervalLevel']), len(own['misses']), 'available' if known else 'insufficient_matured_errors'))
    for said, row in zip(out['points'], own['terms']):
        side = (lambda sign: None if row['width'] is None else 100 * (row['rate'] + sign * row['width']))
        checks['rate'] += [near(said['forecastRatePercent'], 100 * row['rate']), near(said['changeFromOriginBp'], 10000 * (row['rate'] - row['now'])),
                           near(said['originFitResidualBp'], 10000 * (row['fitted'] - row['now'])), near(said['unchangedRatePercent'], 100 * row['now'])]
        checks['band'] += [near(said['intervalLowPercent'], side(-1)), near(said['intervalHighPercent'], side(1))]
        checks['discount'].append(near(said['forecastDiscountFactor'], row['factor'], 18))
        checks['implied-rate'].append(near(said['forwardImpliedRatePercent'], None if row['implied'] is None else 100 * row['implied']))
    return checks, len(own['terms']), max((10000 * miss for row in own['misses'] for miss in row), default=D(0))


def grid_input(grid, history, horizon, setting):
    first = date.fromisoformat(grid['firstMonth'] + '-01')
    names = [f'{y:04d}-{m + 1:02d}' for y, m in (divmod(first.year * 12 + first.month - 1 + k, 12) for k in range(len(history['rates']) + 1))]
    day = f"-{grid['publishedOnDay']:02d}T12:00:00Z"
    curves = [{'curveId': f"{history['id']}-{k + 1}", 'geography': 'XX', 'asOf': names[k + 1] + day, 'period': names[k], 'constructionVersion': 'made-up', 'compounding': setting['compounding'], 'unit': history['unit'],
               'regime': 'unlabelled', 'points': [{'tenorMonths': t, 'rate': r} for t, r in zip(history['tenorMonths'], rates)]} for k, rates in enumerate(history['rates'])]
    return {'curves': curves, 'informationCutoff': names[-1] + day, 'horizonMonths': horizon, **{k: setting[k] for k in ('lambdaPerMonth', 'minHistory', 'intervalLevel')}, 'requestedAssurance': 'none'}


def every_rate(data, change, unit=None):
    data = copy.deepcopy(data)
    for curve in data['curves']:
        for point in curve['points']:
            point['rate'] = format(change(D(point['rate']), curve['unit']), 'f')
        curve['unit'] = unit(curve['unit']) if unit else curve['unit']
    return data


def moved(out, higher, step):
    """every forecast and band is `step` percent higher, and nothing else about the forecast changes"""
    plus = lambda value: None if value is None else D(value) + step
    number = lambda value: None if value is None else D(value)
    return (out['interval'], [out['factors'][k] for k in NAMES[1:]], plus(out['factors']['level']['forecastPercent'])) == (higher['interval'], [higher['factors'][k] for k in NAMES[1:]], number(higher['factors']['level']['forecastPercent'])) and all(
        [plus(a[k]) for k in ('forecastRatePercent', 'intervalLowPercent', 'intervalHighPercent')] == [number(b[k]) for k in ('forecastRatePercent', 'intervalLowPercent', 'intervalHighPercent')]
        and a['changeFromOriginBp'] == b['changeFromOriginBp'] for a, b in zip(out['points'], higher['points'], strict=True))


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
    unit = shift = points = 0
    ok = lambda *answers: all('points' in out for out in answers)
    result = lambda out: {k: v for k, v in out.items() if k != 'configurationSha256'}
    step = D(grid['shiftPercent'])
    for parts in product(grid['histories'], grid['horizons'], grid['settings']):
        data = grid_input(grid, *parts)
        out = run(data)
        executions.append((data, out))
        points += 1
        # An answer without terms is never right here.
        again = run(every_rate(data, lambda rate, now: rate * 100 if now == 'percent' else rate / 100, {'percent': 'bp', 'bp': 'percent'}.get))
        unit += not ok(out, again) or result(out) != result(again)
        higher = run(every_rate(data, lambda rate, now: rate + step * (1 if now == 'percent' else 100)))
        shift += not ok(out, higher) or not moved(out, higher, step)
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared, computed, terms, miss = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0), 0, 0, D(0)
    with localcontext() as context:
        context.prec = 80
        for data, out in executions:
            if not ok(out):
                wrong['status'] += 1
                compared['status'] += 1
                continue
            computed += 1
            groups, count, largest = compare(data, out)
            terms, miss = terms + count, max(miss, largest)
            for name, agreements in groups.items():
                wrong[name] += agreements.count(False)
                compared[name] += len(agreements)
    return [
        metric('status-mismatch-count', wrong['status'], 'executions', compared['status']),
        *[metric(f'{group}-mismatch-count', wrong[group], 'fields', compared[group]) for group in GROUPS[1:]],
        metric('quote-unit-mismatch-count', unit, 'executions', points),
        metric('level-shift-mismatch-count', shift, 'executions', points),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('compared-term-count', terms, 'terms'),
        metric('largest-earlier-miss-bp', float(round(miss, 9)), 'basis points'),
        unavailable('real-rate-forecast-error', 'basis points'),
    ]
