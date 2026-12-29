"""GF-M40 (#152): fund multiples and yearly returns against an exact recomputation by another route.

Amounts are sums over all records. A yearly return is judged by the net present value it gives, not by solving for it
again. No engine module is imported.
"""
import copy
from datetime import date
from decimal import Decimal as D, localcontext
from fractions import Fraction as F

from gfm_experiments import cases_of, metric, unavailable
from gfm_measures.dated_rates import DIGITS, TINY, bracket_is_wrong, changes, due_state, exact, flows, worth_at

SERIES = ('gross', 'net')
MULTIPLES = ('dpi', 'rvpi', 'tvpi', 'moic')


def recompute(config, name):
    series, end = config[name], date.fromisoformat(config['asOfDate'])
    paid = sum(int(f['contributionMinor']) for f in series['flows'])
    given = sum(int(f['distributionMinor']) for f in series['flows'])
    residual = int(series['residualValueMinor'])
    days = {date.fromisoformat(f['date']) for f in series['flows']} | {end}
    dated = {day: sum(int(f['distributionMinor']) - int(f['contributionMinor']) for f in series['flows'] if f['date'] == day.isoformat()) + (residual if day == end else 0)
             for day in days}
    age = (end - date.fromisoformat(series['markDate'])).days
    return {'money': (str(paid), str(given), str(residual), [{'date': d.isoformat(), 'netAmountMinor': str(dated[d])} for d in sorted(days)], sorted(f['id'] for f in series['flows'])),
            'multiples': [F(v, paid) if paid else None for v in (given, residual, given + residual, given + residual)],
            'mark': {'markDate': series['markDate'], 'ageDays': age, 'status': 'stale' if age > config['maxMarkAgeDays'] else 'fresh'}, 'dated': dated}


def multiple(row):
    return exact(row) if row['status'] == 'finite' else None if (row['numerator'], row['denominator']) == (None, None) else 'wrong'


def return_is_wrong(rows, found):
    if bracket_is_wrong(rows, found['lowerAnnualRate'], found['upperAnnualRate']) or found['annualRate'] not in (found['lowerAnnualRate'], found['upperAnnualRate']):
        return True
    left = worth_at(rows, found['annualRate'])
    with localcontext() as context:
        context.prec = DIGITS
        return abs(left) > D('1e-8') or abs(left - D(found['npvResidualMinor'])) > TINY


def swapped(config):
    """The numbers of the two series exchanged; each keeps its own label."""
    return {**config, **{a: {**config[b], 'basis': config[a]['basis']} for a, b in (SERIES, SERIES[::-1])}}


def numbers(out, name):
    return {key: value for key, value in out[name].items() if key != 'basis'} if 'errorCode' not in out else out


def reversed_flows(config):
    return {**config, **{n: {**config[n], 'flows': config[n]['flows'][::-1]} for n in SERIES}}


def scaled(config, k):
    def series(row):
        return {**row, 'residualValueMinor': str(int(row['residualValueMinor']) * k),
                'flows': [{**f, **{key: str(int(f[key]) * k) for key in ('contributionMinor', 'distributionMinor')}} for f in row['flows']]}
    return {**config, **{n: series(config[n]) for n in SERIES}}


def same_performance(a, b):
    if 'errorCode' in a or 'errorCode' in b:
        return False
    for name in SERIES:
        x, y = a[name], b[name]
        if [multiple(x[m]) for m in MULTIPLES] != [multiple(y[m]) for m in MULTIPLES] or x['irr']['status'] != y['irr']['status']:
            return False
        if x['irr']['status'] == 'unique' and (D(x['irr']['lowerAnnualRate']) > D(y['irr']['upperAnnualRate']) or D(y['irr']['lowerAnnualRate']) > D(x['irr']['upperAnnualRate'])):
            return False
    return True


def refusal_input(base, row):
    data = {**copy.deepcopy(base), **copy.deepcopy(row.get('change', {}))}
    for name in SERIES:
        data[name].update(row.get(name, {}))
        data[name]['flows'][0].update(row.get(f'{name}Flow', {}))
    return data


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    executions = [(case['input'], observed[case['id']], False) for case in spec['cases']]

    def execute(data):
        out = run(data)
        executions.append((data, out, True))
        return out

    points = []
    for s in grid['structures']:
        for rule in grid['markRules']:
            series = {n: {**copy.deepcopy(s[n]), 'basis': base[n]['basis'], 'flows': [{**f, 'currency': base['currency']} for f in s[n]['flows']]} for n in SERIES}
            data = {**copy.deepcopy(base), **rule, 'asOfDate': s['asOfDate'], **series}
            points.append((s['id'], data, execute(data)))
    order = sum(execute(reversed_flows(data)) != out for _, data, out in points)
    independence = 0
    for _, data, out in points:
        other = execute(swapped(data))
        independence += any(numbers(other, a) != numbers(out, b) for a, b in (SERIES, SERIES[::-1]))
    small = [(data, out) for i, data, out in points if i in grid['scaledStructures']]
    homogeneity = sum(not same_performance(out, execute(scaled(data, int(k)))) for data, out in small for k in grid['moneyScales'])
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    money = multiples = state = returns = marks = computed = unique = several = outside = 0
    residual = F(0)
    for data, out, must_compute in executions:
        if 'errorCode' in out:
            money += must_compute
            continue
        computed += 1
        dates = {}
        for name in SERIES:
            due, found = recompute(data, name), out[name]
            money += sum(a != b for a, b in zip(due['money'], (found['paidInMinor'], found['distributedMinor'], found['residualValueMinor'], found['cashDates'], found['sourceFlowIds'])))
            values = [multiple(found[m]) for m in MULTIPLES]
            multiples += sum(a != b for a, b in zip(due['multiples'], values))
            if None not in values and 'wrong' not in values:
                residual = max(residual, abs(values[0] + values[1] - values[2]), abs(exact(found['tvpiIdentityResidual'])))
            marks += sum(found['markFreshness'][key] != value for key, value in due['mark'].items())
            dates[name] = {d.isoformat() for d in due['dated']}
            rows = flows(due['dated'])
            # This engine gives no return at all when the sign changes more than once.
            expected = 'unavailable' if changes(rows) > 1 else due_state(rows)[0]
            wrong_state = found['irr']['status'] != expected or (found['irr']['annualRate'] is None) != (expected != 'unique')
            state += wrong_state
            if expected == 'unique':
                unique += 1
                returns += wrong_state or return_is_wrong(rows, found['irr'])
            several += expected == 'unavailable'
            outside += expected == 'inconclusive'
        same = dates['gross'] == dates['net']
        due_alignment = {'status': 'same_dates' if same else 'different_gross_net_dates', 'grossOnly': sorted(dates['gross'] - dates['net']), 'netOnly': sorted(dates['net'] - dates['gross'])}
        marks += sum(out['periodAlignment'][key] != value for key, value in due_alignment.items())
    return [
        metric('money-mismatch-count', money, 'fields', computed * 10),
        metric('multiple-mismatch-count', multiples, 'fields', computed * 8),
        metric('return-state-mismatch-count', state, 'series', computed * 2),
        metric('return-mismatch-count', returns, 'series', unique),
        metric('mark-and-date-mismatch-count', marks, 'fields', computed * 9),
        metric('identity-residual-max', residual, 'ratio', computed * 2),
        metric('flow-order-dependence-count', order, 'executions', len(points)),
        metric('series-independence-mismatch-count', independence, 'executions', len(points)),
        metric('money-homogeneity-mismatch-count', homogeneity, 'executions', len(small) * len(grid['moneyScales'])),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('unique-return-count', unique, 'series'),
        metric('unavailable-return-count', several, 'series'),
        metric('return-outside-bounds-count', outside, 'series'),
        unavailable('audited-report-agreement', 'ratio'),
        unavailable('benchmark-comparison', 'ratio'),
    ]
