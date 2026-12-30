"""GF-M50 (#162): the deal kept as a list of claims that are met from three purses.

The purses are the interest collected, the reserve and the principal collected. On each date the claims are met in the
declared order, and the account of each note is rebuilt from its receipts. No engine module is imported.
"""
import copy
from datetime import date, timedelta
from decimal import Decimal, localcontext
from fractions import Fraction as F
from itertools import product

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('status', 'pool', 'test', 'payment', 'balance', 'summary', 'yield', 'cash')
MILLION = 1_000_000


def cents(value):
    """to a whole cent, a half to the even one"""
    down, rest = divmod(value.numerator, value.denominator)
    return down + (2 * rest > value.denominator or 2 * rest == value.denominator and down % 2)


def part(value, rate):
    return cents(F(value * rate, MILLION))


def accrued(balance, rate, days):
    return cents(F(balance * rate * days, MILLION * 365))


def collections(pool, closing):
    """each date's (day, days, opening, interest, scheduled, prepaid, lost, recovered, closing), and the recoveries after the end"""
    rows, left, before = [], int(pool['openingBalanceMinor']), date.fromisoformat(closing)
    if pool['kind'] == 'explicit_schedule':
        for one in pool['periods']:
            day = date.fromisoformat(one['date'])
            interest, scheduled, prepaid, lost = (int(one[k]) for k in ('interestMinor', 'scheduledPrincipalMinor', 'prepaymentMinor', 'defaultMinor'))
            rows.append((day, (day - before).days, left, interest, scheduled, prepaid, lost, sum(int(r['amountMinor']) for r in one['recoveries'])))
            left, before = left - scheduled - prepaid - lost, day
        after = 0
    else:
        back = {}
        for k in range(pool['periodCount']):
            lost = part(left, pool['defaultPpm'])
            alive = left - lost
            scheduled = part(alive, pool['scheduledAmortisationPpm'])
            prepaid = part(alive - scheduled, pool['prepaymentPpm'])
            back[k + pool['recoveryLagPeriods']] = part(lost, pool['recoveryRatePpm'])
            rows.append((before + timedelta(days=pool['periodDays'] * (k + 1)), pool['periodDays'], left, accrued(alive, pool['couponPpmAnnual'], pool['periodDays']), scheduled, prepaid, lost, back.get(k, 0)))
            left = alive - scheduled - prepaid
        after = sum(v for k, v in back.items() if k >= pool['periodCount'])
    return rows, after


def shared(amount, balances):
    """an amount in proportion to the balances; the last cents go to the largest remainders, and of equal ones to the first name"""
    total = sum(balances.values())
    exact = {i: F(amount * b, total) for i, b in balances.items()}
    whole = {i: v.numerator // v.denominator for i, v in exact.items()}
    for i in sorted(exact, key=lambda i: (whole[i] - exact[i], i))[:amount - sum(whole.values())]:
        whole[i] += 1
    return whole


def replay(data):
    """every payment date and the account of every note"""
    rows, after = collections(data['pool'], data['closingDate'])
    ranked = sorted(data['tranches'], key=lambda t: t['priority'])
    order, coupon = [t['id'] for t in ranked], {t['id']: t['couponPpmAnnual'] for t in ranked}
    owed, unpaid, lost, returned = {t['id']: int(t['openingBalanceMinor']) for t in ranked}, dict.fromkeys(order, 0), dict.fromkeys(order, 0), dict.fromkeys(order, 0)
    start, first_pool = dict(owed), int(data['pool']['openingBalanceMinor'])
    target, fee_debt, by_rank = int(data['reserve']['targetMinor']), 0, data['waterfallVersion'].startswith('sequential')
    purse = {'reserve': int(data['reserve']['openingMinor'])}
    dates, receipts, closing_day = [], {i: [] for i in order}, date.fromisoformat(data['closingDate'])
    for k, (day, days, pool_open, interest, scheduled, prepaid, default, recovered) in enumerate(rows):
        purse.update(interest=interest, principal=scheduled + prepaid + recovered)
        pool_left, reserve_before = pool_open - scheduled - prepaid - default, purse['reserve']

        def meet(claim, *purses):
            """take a claim from the purses in turn"""
            open_claim = claim
            for name in purses:
                taken = min(open_claim, purse[name])
                purse[name] -= taken
                open_claim -= taken
            return claim - open_claim
        fee = accrued(pool_open, data['fees']['servicingFeePpmAnnual'], days) + int(data['fees']['trusteeFeeMinorPerPeriod']) + fee_debt
        due = {i: accrued(owed[i], coupon[i], days) + unpaid[i] for i in order}
        tests = []
        for t in data['triggers']:
            above = order[:order.index(t['trancheId']) + 1]
            top, bottom = {'overcollateralization': (pool_left + purse['principal'], sum(owed[i] for i in above)),
                           'interest_coverage': (max(0, interest - fee), sum(due[i] for i in above)),
                           'cumulative_net_loss': (sum(r[6] - r[7] for r in rows[:k + 1]), first_pool)}[t['kind']]
            sign = 1 if t['kind'] == 'cumulative_net_loss' else -1
            tests.append((t['id'], top, bottom, 'not_applicable' if not bottom else 'failed' if sign * (top * MILLION - t['thresholdPpm'] * bottom) > 0 else 'passed', len(above)))
        failed = [t for t in tests if t[3] == 'failed']
        cut = min((t[4] for t in failed), default=len(order))
        cause = min((t[0] for t in failed if t[4] == cut), default=None)
        opening = dict(owed)
        line = {i: dict.fromkeys(('interest', 'principal', 'arrears', 'returned', 'loss'), 0) for i in order}
        fee_paid = meet(fee, 'interest', 'reserve')
        fee_debt = fee - fee_paid
        for i in order[:cut]:
            line[i]['interest'] = meet(due[i], 'interest', 'reserve')
        drawn, saved, moved = reserve_before - purse['reserve'], 0, 0
        if failed:
            moved, by_rank = purse['interest'], True
            purse['principal'], purse['interest'] = purse['principal'] + moved, 0
        else:
            saved = meet(target - purse['reserve'], 'interest')
            purse['reserve'] += saved
        freed = purse['reserve'] if k == len(rows) - 1 else 0
        purse['reserve'], purse['principal'] = purse['reserve'] - freed, purse['principal'] + freed
        wanted = owed if by_rank or not any(owed.values()) else shared(min(purse['principal'], sum(owed.values())), owed)
        for i in order:
            line[i]['principal'] = meet(wanted[i], 'principal')
        for i in order:
            line[i]['arrears'] = meet(due[i] - line[i]['interest'], 'interest', 'principal')
        for i in order:
            line[i]['returned'] = meet(lost[i] - returned[i], 'interest', 'principal')
            returned[i] += line[i]['returned']
            owed[i] -= line[i]['principal']
            unpaid[i] = due[i] - line[i]['interest'] - line[i]['arrears']
        gap = sum(owed.values()) - pool_left
        for i in order[::-1]:
            line[i]['loss'] = max(0, min(gap, owed[i]))
            gap -= line[i]['loss']
            owed[i] -= line[i]['loss']
            lost[i] += line[i]['loss']
            receipts[i].append((day, line[i]['interest'] + line[i]['arrears'], line[i]['principal'] + line[i]['returned']))
        support = {i: F(pool_left + purse['reserve'] - sum(owed[j] for j in order[:n + 1]), pool_left) if pool_left else None for n, i in enumerate(order)}
        dates.append({'day': day.isoformat(), 'days': days, 'tests': tests, 'cause': cause, 'cut': cut, 'moved': moved, 'mode': 'sequential' if by_rank else 'pro_rata', 'fee': (fee, fee_paid, fee_debt), 'reserve': (drawn, saved, freed, purse['reserve']),
                      'left': purse['interest'] + purse['principal'], 'line': line, 'opening': opening, 'due': due, 'owed': dict(owed), 'unpaid': dict(unpaid), 'support': support,
                      'pool': (pool_open, pool_left, interest, scheduled, prepaid, default, recovered)})
    notes = {}
    for i in order:
        interest, principal = sum(r[1] for r in receipts[i]), sum(r[2] for r in receipts[i])
        life = F(sum(r[2] * (r[0] - closing_day).days for r in receipts[i]), 365 * principal) if principal else None
        notes[i] = {'openingBalanceMinor': start[i], 'interestPaidMinor': interest, 'principalPaidMinor': principal - returned[i], 'writedownMinor': lost[i], 'closingBalanceMinor': owed[i], 'interestShortfallMinor': unpaid[i],
                    'writedownReimbursedMinor': returned[i], 'principalShortfallMinor': start[i] - principal, 'weightedAverageLifeYears': life, 'cashMultiple': F(interest + principal, start[i]) if start[i] else None}
    return {'dates': dates, 'notes': notes, 'order': order, 'receipts': receipts, 'after': after, 'coupon': coupon}


def same_ratio(said, own):
    return said is None if own is None else said is not None and (said['numerator'], said['denominator']) == (str(own.numerator), str(own.denominator))


def right_yield(data, own, name, said):
    """the declared reason, or a rate that discounts the receipts to the price"""
    pricing = data.get('investorPricing') or {'purchasePricesMinor': {}}
    answer = tuple(said.get(k) for k in ('status', 'reason', 'annualRate'))
    price, note = pricing['purchasePricesMinor'].get(name), own['notes'][name]
    if price is None:
        return said == {'status': 'unavailable', 'reason': 'PURCHASE_PRICE_REQUIRED'}
    if said.get('purchasePriceMinor') != price:
        return False
    if note['closingBalanceMinor'] or note['interestShortfallMinor']:
        return answer[:2] == ('unavailable', 'OUTSTANDING_CLAIM_AT_HORIZON')
    flows = [((day - date.fromisoformat(pricing['settlementDate'])).days, a + b) for day, a, b in own['receipts'][name] if a + b]
    if not flows:
        return answer[:2] == ('undefined', 'no_opposite_sign_cashflows')
    with localcontext() as context:
        context.prec = 50
        price = Decimal(price)

        def worth(log_growth):
            return sum(amount * (-log_growth * days / 365).exp() for days, amount in flows)

        def fits(rate):
            return rate > -1 and abs(worth((1 + Decimal(rate)).ln()) - price) <= price / 10 ** 9
        if answer[0] == 'unique':
            return answer[2] is not None and fits(answer[2])
        low, high = Decimal(-32), Decimal(32)  # the declared search range for the logarithm of the yearly growth
        if not worth(low) >= price >= worth(high):
            return answer == ('inconclusive', 'root_outside_declared_log_rate_bounds', None)
        for _ in range(140):
            middle = (low + high) / 2
            low, high = (middle, high) if worth(middle) > price else (low, middle)
        # Without a rate, the nearest binary number must really fail to give the price.
        return answer == ('inconclusive', 'rate_too_close_to_total_loss', None) and not fits(float(low.exp() - 1))


def compare(data, out):
    own = replay(data)
    checks = {name: [] for name in GROUPS}
    seen = {'failed': 0, 'diverted': 0, 'written_down': sum(v['writedownMinor'] > 0 for v in own['notes'].values()), 'yields': sum(t['realisedYield']['status'] == 'unique' for t in out['tranches'])}
    text = lambda row, keys: tuple(row[k] for k in keys)
    words = lambda values: tuple(map(str, values))
    for said, one in zip(out['periods'], own['dates']):
        checks['pool'] += [said['date'] == one['day'], said['days'] == one['days'],
                           *(a == b for a, b in zip(text(said['pool'], ('openingBalanceMinor', 'endingBalanceMinor', 'interestMinor', 'scheduledPrincipalMinor', 'prepaymentMinor', 'defaultMinor', 'recoveryMinor')), words(one['pool'])))]
        checks['test'].append([t['id'] for t in said['triggerTests']] == [t[0] for t in one['tests']])
        for test, (_, top, bottom, state, _rank) in zip(said['triggerTests'], one['tests']):
            checks['test'] += [test['numeratorMinor'] == str(top), test['denominatorMinor'] == str(bottom), test['state'] == state, same_ratio(test['ratio'], F(top, bottom) if bottom else None)]
            seen['failed'] += state == 'failed'
        checks['test'].append(said['diversion'] == (one['cause'] and {'cause': one['cause'], 'trancheId': own['order'][one['cut'] - 1], 'divertedToPrincipalMinor': str(one['moved'])}))
        seen['diverted'] += one['cause'] is not None
        checks['payment'] += [said['principalMode'] == one['mode'], text(said, ('feesDueMinor', 'feesPaidMinor', 'feeArrearsMinor')) == words(one['fee']), said['residualMinor'] == str(one['left']),
                              text(said['reserve'], ('drawMinor', 'depositMinor', 'releaseMinor', 'closingMinor')) == words(one['reserve'])]
        checks['balance'].append([t['trancheId'] for t in said['tranches']] == own['order'])
        for row in said['tranches']:
            i = row['trancheId']
            checks['payment'] += [a == b for a, b in zip(text(row, ('interestDueMinor', 'interestPaidMinor', 'principalPaidMinor', 'arrearsPaidMinor', 'writedownReimbursedMinor')),
                                                         words((one['due'][i], *(one['line'][i][k] for k in ('interest', 'principal', 'arrears', 'returned')))))]
            checks['balance'] += [text(row, ('openingBalanceMinor', 'writedownMinor', 'closingBalanceMinor', 'interestArrearsMinor')) == words((one['opening'][i], one['line'][i]['loss'], one['owed'][i], one['unpaid'][i])),
                                  same_ratio(row['creditEnhancement'], one['support'][i])]
        number = lambda *keys: sum(int(said['pool'][k]) for k in keys)
        came = number('interestMinor', 'scheduledPrincipalMinor', 'prepaymentMinor', 'recoveryMinor') + int(said['reserve']['drawMinor']) + int(said['reserve']['releaseMinor'])
        went = int(said['feesPaidMinor']) + int(said['reserve']['depositMinor']) + int(said['residualMinor']) + sum(int(row[k]) for row in said['tranches'] for k in ('interestPaidMinor', 'principalPaidMinor', 'arrearsPaidMinor', 'writedownReimbursedMinor'))
        checks['cash'].append(came == went and said['conservationResidualMinor'] == '0')
    for row in out['tranches']:
        note = own['notes'][row['trancheId']]
        checks['summary'] += [same_ratio(row[k], v) if k in ('weightedAverageLifeYears', 'cashMultiple') else row[k] == str(v) for k, v in note.items()] + [row['promisedCouponPpmAnnual'] == str(own['coupon'][row['trancheId']])]
        checks['yield'].append(right_yield(data, own, row['trancheId'], row['realisedYield']))
    first = next(({'date': one['day'], 'cause': one['cause']} for one in own['dates'] if one['cause']), None)
    lost, back = (sum(one['pool'][k] for one in own['dates']) for k in (5, 6))
    checks['summary'] += [out['firstDiversion'] == first, out['residualTotalMinor'] == str(sum(one['left'] for one in own['dates'])), out['feeArrearsMinor'] == str(own['dates'][-1]['fee'][2]),
                          text(out['poolSummary'], ('openingBalanceMinor', 'endingBalanceMinor', 'recoveredDefaultsMinor', 'unrecoveredDefaultsMinor', 'recoveriesBeyondHorizonMinor'))
                          == words((data['pool']['openingBalanceMinor'], own['dates'][-1]['pool'][1], back, lost - back, own['after']))]
    return checks, seen


def grid_input(base, grid, pool, notes, support, tests, version):
    named = lambda name: notes['names'].get(name, name)
    data = {**copy.deepcopy(base), 'closingDate': grid['closingDate'], 'waterfallVersion': version, 'pool': copy.deepcopy(pool['pool']), 'tranches': copy.deepcopy(notes['tranches']),
            'fees': dict(support['fees']), 'reserve': dict(support['reserve']), 'triggers': [{**t, 'trancheId': named(t['trancheId'])} for t in tests['triggers']]}
    if support['prices']:
        data['investorPricing'] = {'settlementDate': grid['closingDate'], 'purchasePricesMinor': {named(k): v for k, v in support['prices'].items()}}
    return data


def shorter(data):
    pool = copy.deepcopy(data['pool'])
    if pool['kind'] == 'explicit_schedule':
        pool['periods'].pop()
    else:
        pool['periodCount'] -= 1
    return {**data, 'pool': pool}


def unordered(out):
    """a result without the order in which its tests are listed"""
    return {**{k: v for k, v in out.items() if k != 'configurationSha256'}, 'periods': [{**p, 'triggerTests': sorted(p['triggerTests'], key=lambda t: t['id'])} for p in out['periods']]}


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
    early = order = points = 0
    ok = lambda *answers: all('periods' in out for out in answers)
    for parts in product(grid['pools'], grid['notes'], grid['support'], grid['tests'], grid['waterfallVersions']):
        data = grid_input(base, grid, *parts)
        out = run(data)
        executions.append((data, out))
        points += 1
        # An answer without payment dates is never right here.
        less = run(shorter(data))
        early += not ok(out, less) or out['periods'][:len(less['periods']) - 1] != less['periods'][:-1]
        turned = run({**data, 'tranches': data['tranches'][::-1], 'triggers': data['triggers'][::-1]})
        order += not ok(out, turned) or unordered(out) != unordered(turned)
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared, happened, computed = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0), dict.fromkeys(('failed', 'diverted', 'written_down', 'yields'), 0), 0
    for data, out in executions:
        compared['status'] += 1
        if 'periods' not in out:
            wrong['status'] += 1
            continue
        computed += 1
        length = len(data['pool']['periods']) if 'periods' in data['pool'] else data['pool']['periodCount']
        wrong['status'] += (out['computationStatus'], *(out[k] for k in ('currency', 'minorDigits', 'waterfallVersion', 'dayCountConvention')), out['poolModel'], len(out['periods']), sorted(t['trancheId'] for t in out['tranches'])) != (
            'computed', *(data[k] for k in ('currency', 'minorDigits', 'waterfallVersion', 'dayCountConvention')), data['pool']['kind'], length, sorted(t['id'] for t in data['tranches']))
        groups, seen = compare(data, out)
        for name, agreements in groups.items():
            wrong[name] += agreements.count(False)
            compared[name] += len(agreements)
        for name, count in seen.items():
            happened[name] += count
    return [
        metric('status-mismatch-count', wrong['status'], 'executions', compared['status']),
        *[metric(f'{group}-mismatch-count', wrong[group], {'yield': 'notes', 'cash': 'payment dates'}.get(group, 'fields'), compared[group]) for group in GROUPS[1:]],
        metric('shorter-pool-mismatch-count', early, 'executions', points),
        metric('list-order-mismatch-count', order, 'executions', points),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('failed-test-count', happened['failed'], 'tests'),
        metric('diverted-date-count', happened['diverted'], 'payment dates'),
        metric('written-down-note-count', happened['written_down'], 'notes'),
        metric('yield-count', happened['yields'], 'notes'),
        unavailable('default-forecast-error', 'ratio'),
    ]
