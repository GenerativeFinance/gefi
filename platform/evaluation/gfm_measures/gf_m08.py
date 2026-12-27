"""GF-M08 (#121): one mortgage as the sum over every way in which it can end.

A loan ends by default or early repayment in one of the months, or it does not end on the path. Each way has one chance
and its own cash by month. Expected amounts are added up over all ways. No engine module is imported.
"""
import copy
from datetime import date
from decimal import Decimal as D, localcontext
from fractions import Fraction as F
from itertools import product

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('status', 'plan', 'chance', 'cash', 'total')
FLOWS = ('interest', 'scheduledPrincipal', 'prepaidPrincipal', 'defaultedBalance', 'recovery', 'loss')
HALF, LAST, SLACK = D('0.5'), D('0.0000000000005'), D('1e-25')


def dec(value):
    value = F(value)
    return D(value.numerator) / D(value.denominator)


def cents(value):
    """to a whole unit, a half to the even one"""
    down, rest = divmod(value.numerator, value.denominator)
    return down + (2 * rest > value.denominator or 2 * rest == value.denominator and down % 2)


def instalments(balance, rate, months):
    """the posted instalment and one (opening, interest, principal) for each month to the end of the loan"""
    monthly = F(rate) / 1200
    growth = (1 + monthly) ** months
    due = cents(balance * monthly * growth / (growth - 1) if monthly else F(balance, months))
    plan, open_now = [], balance
    for k in range(months):
        interest = cents(open_now * monthly)
        principal = open_now if k == months - 1 else min(open_now, due - interest)
        plan.append((open_now, interest, principal))
        open_now -= principal
    return due, plan


def recompute(data):
    """plan rows, chances and expected cash of each month, and the totals; everything in 60 digits"""
    loan, path = data['loan'], data['scenario']
    due, plan = instalments(int(loan['balanceMinor']), loan['noteRatePercent'], loan['remainingTermMonths'])
    start, severity, months = date.fromisoformat(path['asOfDate']), dec(path['lossSeverity']), len(path['months'])
    rows, ways, alive = [], [], D(1)
    for k, point in enumerate(path['months']):
        house = cents(int(loan['propertyValueMinor']) * F(point['housePriceIndex']) / F(path['baseHousePriceIndex']))
        cover, gain, age = F(plan[k][0], house), F(loan['noteRatePercent']) - F(point['marketRatePercent']), loan['loanAgeMonths'] + k + 1
        weight = {event: dec(F(c['intercept']) + F(c['age']) * age + F(c['ltv']) * cover + F(c['incentive']) * gain).exp() for event, c in data['model'].items() if event in ('default', 'prepay')}
        chance = {event: w / (1 + sum(weight.values())) for event, w in weight.items()}
        ways += [(k, event, alive * chance[event]) for event in ('default', 'prepay')]
        alive /= 1 + sum(weight.values())
        year, month = divmod(start.year * 12 + start.month + k, 12)
        rows.append({'house': house, 'cover': cover, 'gain': gain, 'age': age, 'calendar': f'{year:04d}-{month + 1:02d}', 'chance': chance, 'alive': alive, 'cash': dict.fromkeys(FLOWS, D(0)), 'left': D(0)})
    for k, event, chance in [*ways, (months, 'none', alive)]:
        for m in range(k):  # the months before the end follow the plan
            rows[m]['cash']['interest'] += chance * plan[m][1]
            rows[m]['cash']['scheduledPrincipal'] += chance * plan[m][2]
            rows[m]['left'] += chance * (plan[m][0] - plan[m][2])
        if event == 'prepay':
            rows[k]['cash']['interest'] += chance * plan[k][1]
            rows[k]['cash']['prepaidPrincipal'] += chance * plan[k][0]
        elif event == 'default':
            for name, part in (('defaultedBalance', 1), ('recovery', 1 - severity), ('loss', severity)):
                rows[k]['cash'][name] += chance * plan[k][0] * part
    ended = dict.fromkeys(('default', 'prepay'), D(0))
    for k, event, chance in ways:
        ended[event] += chance
        rows[k][event] = ended[event]
    return due, rows


def near(said, own, half):
    """a rounded number may be half of its last unit away from the exact one"""
    return abs(D(said) - own) <= half + SLACK * max(1, abs(own))


def compare(data, out):
    checks = {name: [] for name in GROUPS}
    due, own = recompute(data)
    loan, path, end = data['loan'], data['scenario'], out['terminal']
    checks['status'].append((out['computationStatus'], out['loanId'], out['servicerId'], out['vintage'], out['currency'], out['scenario'], len(out['periods']), end['massConserved'], end['survivorsMatured']) == (
        'completed', loan['id'], loan['servicerId'], loan['vintage'], loan['currency'], {**{k: path[k] for k in ('id', 'sourceId', 'asOfDate')}, 'firstMonth': own[0]['calendar'], 'lastMonth': own[-1]['calendar']},
        data['horizonMonths'], True, data['horizonMonths'] == loan['remainingTermMonths']))
    checks['plan'].append(out['scheduledPaymentMinor'] == str(due))
    chance = lambda said, value: near(said, value, LAST)
    money = lambda said, value: near(said, value, HALF)
    for k, (said, row) in enumerate(zip(out['periods'], own)):
        checks['plan'] += [(said['month'], said['calendarMonth'], said['loanAgeMonths'], said['propertyValueMinor']) == (k + 1, row['calendar'], row['age'], str(row['house'])), D(said['marketRatePercent']) == D(path['months'][k]['marketRatePercent']),
                           chance(said['ltv'], dec(row['cover'])), D(said['incentivePercentagePoints']) == dec(row['gain'])]
        checks['chance'] += [chance(said['defaultHazard'], row['chance']['default']), chance(said['prepayHazard'], row['chance']['prepay']), chance(said['survival'], row['alive']),
                             chance(said['cumulativeDefault'], row['default']), chance(said['cumulativePrepay'], row['prepay'])]
        checks['cash'] += [money(said['cashFlowsMinor'][name], row['cash'][name]) for name in FLOWS] + [
            money(said['expectedSurvivingBalanceMinor'], row['left']), money(said['investorCashMinor'], sum(row['cash'][name] for name in ('interest', 'scheduledPrincipal', 'prepaidPrincipal', 'recovery')))]
    checks['chance'].append((end['survival'], end['cumulativeDefault'], end['cumulativePrepay']) == tuple(out['periods'][-1][k] for k in ('survival', 'cumulativeDefault', 'cumulativePrepay')))
    checks['total'] = [money(out['totalsMinor'][name], sum(row['cash'][name] for row in own)) for name in FLOWS]
    return checks, len(own), sum(row['cash']['loss'] for row in own) / int(loan['balanceMinor'])


def grid_input(base, grid, loan, response, path, severity):
    data = copy.deepcopy(base)
    data['loan'].update(loan['loan'])
    data['model'].update({event: dict(response[event]) for event in ('default', 'prepay')})
    first = date.fromisoformat(grid['asOfDate'])
    names = [divmod(first.year * 12 + first.month + k, 12) for k in range(len(path['months']))]
    data['scenario'].update(asOfDate=grid['asOfDate'], baseHousePriceIndex=path['baseHousePriceIndex'], lossSeverity=severity, months=[{'month': f'{y:04d}-{m + 1:02d}', **row} for (y, m), row in zip(names, path['months'])])
    data['horizonMonths'] = len(names)
    return data


def shorter(data):
    data = copy.deepcopy(data)
    data['scenario']['months'].pop()
    return {**data, 'horizonMonths': data['horizonMonths'] - 1}


def other_unit(data, factor):
    data, times = copy.deepcopy(data), lambda level: format((D(level) * D(factor)).normalize(), 'f')
    data['scenario']['baseHousePriceIndex'] = times(data['scenario']['baseHousePriceIndex'])
    for row in data['scenario']['months']:
        row['housePriceIndex'] = times(row['housePriceIndex'])
    return data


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
    early = unit = points = 0
    ok = lambda *answers: all('periods' in out for out in answers)
    result = lambda out: {k: v for k, v in out.items() if k != 'configurationSha256'}
    for parts in product(grid['loans'], grid['responses'], grid['paths'], grid['lossSeverities']):
        data = grid_input(base, grid, *parts)
        out = run(data)
        executions.append((data, out))
        points += 1
        # An answer without months is never right here.
        less = run(shorter(data))
        early += not ok(out, less) or out['periods'][:-1] != less['periods']
        again = run(other_unit(data, grid['priceUnit']))
        unit += not ok(out, again) or result(out) != result(again)
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared, computed, months, loss = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0), 0, 0, D(0)
    with localcontext() as context:
        context.prec = 60
        for data, out in executions:
            if not ok(out):
                wrong['status'] += 1
                compared['status'] += 1
                continue
            computed += 1
            groups, count, share = compare(data, out)
            months, loss = months + count, max(loss, share)
            for name, agreements in groups.items():
                wrong[name] += agreements.count(False)
                compared[name] += len(agreements)
    return [
        metric('status-mismatch-count', wrong['status'], 'executions', compared['status']),
        *[metric(f'{group}-mismatch-count', wrong[group], 'fields', compared[group]) for group in GROUPS[1:]],
        metric('shorter-path-mismatch-count', early, 'executions', points),
        metric('price-unit-mismatch-count', unit, 'executions', points),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('compared-month-count', months, 'months'),
        metric('largest-loss-share', float(round(loss, 12)), 'ratio'),
        unavailable('default-forecast-error', 'ratio'),
    ]
