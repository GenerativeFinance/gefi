"""GF-M36 (#149): SAFE and note conversion against an exact recomputation by another route.

The engine tries every set of binding post-money caps. Here the total of all conversion shares T is the root of
f(T) = sum of each instrument's shares at T, minus T. f is convex and piecewise linear, so its root is found exactly
between the points where a cap starts to bind. No engine module is imported.
"""
import calendar
import copy
from datetime import date
from fractions import Fraction as F

from gfm_experiments import cases_of, metric, unavailable

CIRCULAR = 'CIRCULAR_CONVERSION_NO_UNIQUE_FINITE_SOLUTION'


def exact(value):
    return F(int(value['numerator']), int(value['denominator']))


def half_even(value):
    whole, rest = divmod(value.numerator, value.denominator)
    twice = 2 * rest
    return whole + (twice > value.denominator or (twice == value.denominator and whole % 2 == 1))


def years_between(start, end, convention):
    """Year fraction from day counts per calendar year."""
    start, end = date.fromisoformat(start), date.fromisoformat(end)
    days = {}
    for year in range(start.year, end.year + 1):
        first, last = max(start, date(year, 1, 1)), min(end, date(year + 1, 1, 1))
        days[year] = (last - first).days
    if convention == 'ACT/ACT_ISDA':
        return sum((F(n, 366 if calendar.isleap(year) else 365) for year, n in days.items()), F(0))
    return F(sum(days.values()), {'ACT/365F': 365, 'ACT/360': 360}[convention])


def accrued(config, item):
    if item['annualInterestPpm'] == 0:
        return 0
    years = years_between(item['issuedOn'], config['conversionDate'], item['dayCount'])
    return half_even(int(item['principalMinor']) * F(item['annualInterestPpm'], 1_000_000) * years)


def terms(config):
    """Per instrument: id, interest, amount, discounted price, cap and whether the cap counts all conversions."""
    price = exact(config['roundPriceExactMinorPerShare'])
    rows = []
    for item in config['instruments']:
        interest = accrued(config, item)
        rows.append({'id': item['id'], 'interest': interest, 'amount': int(item['principalMinor']) + interest,
                     'discounted': price * (1 - F(item['discountPpm'], 1_000_000)),
                     'cap': None if item['capMinor'] is None else int(item['capMinor']),
                     'post': item['kind'] == 'post_money_safe'})
    return rows


def cap_load(rows):
    return sum((F(r['amount'], r['cap']) for r in rows if r['post'] and r['cap'] is not None), F(0))


def solve(config):
    """The exact conversion, or None when no unique finite total exists."""
    base, rows = int(config['baseCapitalizationShares']), terms(config)
    if cap_load(rows) >= 1:
        return None

    def shares(row, total):
        if row['cap'] is None:
            return row['amount'] / row['discounted']
        counted = base + total if row['post'] else base
        return max(row['amount'] / row['discounted'], F(row['amount'] * counted, row['cap']))

    def excess(total):
        return sum((shares(r, total) for r in rows), F(0)) - total

    # A post-money cap starts to bind where cap / (base + T) equals the discounted price.
    points = sorted({F(0)} | {t for r in rows if r['post'] and r['cap'] is not None
                              for t in [r['cap'] / r['discounted'] - base] if t > 0})
    low = max(p for p in points if excess(p) >= 0)
    later = [p for p in points if p > low]
    high = later[0] if later else low + 1
    slope = (excess(high) - excess(low)) / (high - low)
    total = low - excess(low) / slope if excess(low) else low
    price = exact(config['roundPriceExactMinorPerShare'])
    money = int(config['newInvestmentMinor']) / price
    whole = base + total + money
    out = []
    for r in rows:
        n = shares(r, total)
        cap_price = None if r['cap'] is None else F(r['cap']) / (base + total if r['post'] else base)
        rule = ('discounted_round' if cap_price is None or cap_price > r['discounted']
                else 'cap' if cap_price < r['discounted'] else 'cap_discount_tie')
        out.append({**r, 'shares': n, 'price': r['amount'] / n, 'rule': rule, 'ownership': n / whole})
    return {'rows': out, 'total': total, 'money': money, 'whole': whole, 'base': F(base) / whole}


def with_instruments(base, instruments, price=None, **changes):
    data = {**copy.deepcopy(base), **changes, 'instruments': copy.deepcopy(instruments)}
    if price is not None:
        data['roundPriceExactMinorPerShare'] = dict(price)
    return data


def scaled(config, k):
    data = copy.deepcopy(config)
    data['newInvestmentMinor'] = str(int(data['newInvestmentMinor']) * k)
    price = exact(data['roundPriceExactMinorPerShare']) * k
    data['roundPriceExactMinorPerShare'] = {'numerator': str(price.numerator), 'denominator': str(price.denominator)}
    for item in data['instruments']:
        for key in ('principalMinor', 'capMinor', 'qualifiedFinancingMinimumMinor'):
            if item[key] is not None:
                item[key] = str(int(item[key]) * k)
    return data


def share_view(out):
    """What must not depend on the money unit or on the order of the instruments."""
    if 'errorCode' in out:
        return out['errorCode']
    rows = {r['id']: (r['conversionShares'], r['postFinancingOwnership'], r['bindingRule']) for r in out['instruments']}
    return rows, out['totalConversionShares'], out['newMoneyShares'], out['postFinancingShares']


def switch_cases(base, grid):
    template = base['instruments'][0]
    for kind in grid['kinds']:
        note, post = kind == 'note_pre_money', kind == 'post_money_safe'
        for price in grid['roundPrices']:
            for discount in grid['discountPpm']:
                for cap in grid['capMinor']:
                    item = {**template, 'kind': kind, 'principalMinor': grid['principalMinor'], 'capMinor': cap, 'discountPpm': discount,
                            'annualInterestPpm': 0, 'dayCount': 'ACT/365F' if note else 'not_applicable',
                            'maturityDate': '2030-12-31' if note else None,
                            'interestTreatment': 'simple_same_conversion_price' if note else 'none',
                            'capitalizationPolicy': 'base_plus_all_conversions_excludes_new_money' if post else 'base_excludes_all_conversions'}
                    yield with_instruments(base, [item], price)


def accrual_case(base, row):
    item = {**base['instruments'][0], 'id': row['id'], 'kind': 'note_pre_money', 'principalMinor': row['principalMinor'], 'capMinor': None,
            'discountPpm': 0, 'issuedOn': row['issuedOn'], 'annualInterestPpm': row['annualInterestPpm'], 'dayCount': row['dayCount'],
            'maturityDate': '2030-12-31', 'interestTreatment': 'simple_same_conversion_price'}
    return with_instruments(base, [item], conversionDate=row['conversionDate'])


def solvability_case(base, pair):
    item = {**base['instruments'][0], 'kind': 'post_money_safe', 'capMinor': '1000', 'discountPpm': 0,
            'capitalizationPolicy': 'base_plus_all_conversions_excludes_new_money'}
    return with_instruments(base, [{**item, 'id': f'p{n}', 'principalMinor': amount} for n, amount in enumerate(pair)])


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    executions = [(case['input'], observed[case['id']]) for case in spec['cases']]

    def execute(data):
        out = run(data)
        executions.append((data, out))
        return out

    for data in switch_cases(base, grid['switch']):
        execute(data)
    sets = [with_instruments(base, row['instruments'], price) for row in grid['simultaneous']['sets']
            for price in grid['simultaneous']['roundPrices']]
    simultaneous = [(data, execute(data)) for data in sets]
    for row in grid['accrual']['rows']:
        execute(accrual_case(base, row))
    for pair in grid['solvability']['principalPairs']:
        execute(solvability_case(base, pair))
    order = sum(share_view(execute({**data, 'instruments': data['instruments'][::-1]})) != share_view(out)
                for data, out in simultaneous)
    plain = [(data, out) for data, out in [(c['input'], observed[c['id']]) for c in spec['cases']] + simultaneous
             if 'errorCode' not in out and all(i['annualInterestPpm'] == 0 for i in data['instruments'])]
    homogeneity = sum(share_view(execute(scaled(data, int(k)))) != share_view(out) for data, out in plain for k in grid['moneyScales'])
    refusals = 0
    for row in grid['refusals']:
        data = {**copy.deepcopy(base), **row.get('change', {})}
        if 'instrument' in row:
            data['instruments'] = [{**data['instruments'][0], **row['instrument']}]
        refusals += run(data).get('errorCode') != row['expectedErrorCode']

    accrual = fields = solvability = computed = binding = ties = instruments = 0
    residual = ownership = F(0)
    for data, out in executions:
        if 'errorCode' in out:
            if out['errorCode'] == CIRCULAR:
                solvability += cap_load(terms(data)) < 1
            continue
        computed += 1
        expected = solve(data)
        if expected is None:
            solvability += 1
            continue
        whole = exact(out['postFinancingShares'])
        fields += (exact(out['totalConversionShares']) != expected['total']) + (exact(out['newMoneyShares']) != expected['money'])
        fields += whole != expected['whole']
        fields += len(out['instruments']) != len(expected['rows'])
        parts = exact(out['baseOwnership']) + exact(out['newMoneyOwnership'])
        ownership = max(ownership, abs(exact(out['baseOwnership']) - int(data['baseCapitalizationShares']) / whole),
                        abs(exact(out['newMoneyOwnership']) - exact(out['newMoneyShares']) / whole))
        for row, want in zip(out['instruments'], expected['rows']):
            instruments += 1
            accrual += (row['id'], row['accruedInterestMinor'], row['conversionAmountMinor']) != (want['id'], str(want['interest']), str(want['amount']))
            price, shares = exact(row['conversionPriceExactMinorPerShare']), exact(row['conversionShares'])
            fields += (price != want['price']) + (shares != want['shares']) + (row['bindingRule'] != want['rule'])
            residual = max(residual, abs(want['amount'] - shares * price))
            parts += exact(row['postFinancingOwnership'])
            ownership = max(ownership, abs(exact(row['postFinancingOwnership']) - shares / whole))
            binding += row['bindingRule'] == 'cap'
            ties += row['bindingRule'] == 'cap_discount_tie'
        ownership = max(ownership, abs(1 - parts))
    return [
        metric('accrual-mismatch-count', accrual, 'instruments', instruments),
        metric('conversion-mismatch-count', fields, 'fields', computed),
        metric('amount-reconciliation-residual-max', residual, 'USD minor units', instruments),
        metric('ownership-residual-max', ownership, 'ratio', computed),
        metric('solvability-mismatch-count', solvability, 'executions', len(executions)),
        metric('order-dependence-count', order, 'executions', len(simultaneous)),
        metric('money-homogeneity-mismatch-count', homogeneity, 'executions', len(plain) * len(grid['moneyScales'])),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('cap-binding-share', F(binding, instruments), 'ratio'),
        metric('tie-count', ties, 'instruments'),
        metric('lowest-base-ownership', min(exact(out['baseOwnership']) for _, out in simultaneous if 'errorCode' not in out), 'ratio'),
        unavailable('signed-instrument-agreement', 'ratio'),
        unavailable('clause-reading-accuracy', 'ratio'),
    ]
