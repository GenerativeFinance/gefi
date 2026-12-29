"""GF-M33 (#146): venture portfolio records against an exact recomputation by another route.

Units, cash and values are sums over all records up to a date, not a running state. Yearly returns are judged and counted
without solving for them (gfm_measures/dated_rates.py). No engine module is imported.
"""
import copy
from datetime import date
from fractions import Fraction as F

from gfm_experiments import cases_of, metric, unavailable
from gfm_measures.dated_rates import bracket_is_wrong, changes, display_is_wrong, due_state, exact, flows, several_are_wrong

IN, OUT = ('invest',), ('sell', 'write_off')


def half_even(value):
    whole, rest = divmod(value.numerator, value.denominator)
    twice = 2 * rest
    return whole + (twice > value.denominator or (twice == value.denominator and whole % 2 == 1))


def add_up(pairs):
    total = {}
    for key, value in pairs:
        total[key] = total.get(key, 0) + value
    return total


class Books:
    """What the records of one configuration give."""

    def __init__(self, config):
        self.config = config
        self.start, self.end = config['startDate'], config['asOfDate']
        self.quotes = {(q['currency'], q['date']): (F(int(q['baseMinorPerForeignMinorNumerator']), int(q['baseMinorPerForeignMinorDenominator'])), q['id']) for q in config['fxQuotes']}
        self.used = set()
        self.positions = [self.position(p) for p in config['positions']]
        self.fund = self.funds()

    def base(self, amount, currency, day):
        if currency == self.config['currency']:
            return int(amount)
        rate, name = self.quotes[currency, day]
        self.used.add(name)
        return half_even(int(amount) * rate)

    def position(self, p):
        events = [(e, self.base(e['amountMinor'], p['currency'], e['date'])) for e in p['events']]
        def units(rows):
            return sum(int(e['shares']) * (1 if e['kind'] in IN else -1 if e['kind'] in OUT else 0) for e, _ in rows)
        value = self.base(p['mark']['valueMinor'], p['currency'], p['mark']['date'])
        held, diluted = units(events), int(p['mark']['companyFullyDilutedUnits'])
        paid = sum(v for e, v in events if e['kind'] in IN)
        received = sum(v for e, v in events if e['kind'] not in IN)
        age = (date.fromisoformat(self.end) - date.fromisoformat(p['mark']['date'])).days
        money = [(e['date'], -v if e['kind'] in IN else v) for e, v in events]
        return {'fields': {'id': p['id'], 'sector': p['sector'], 'vintage': p['vintage'], 'units': str(held), 'markId': p['mark']['id'], 'markAgeDays': age,
                           'stale': held > 0 and age > self.config['maxMarkAgeDays'], 'navMinor': str(value), 'paidInMinor': str(paid), 'distributedMinor': str(received),
                           'trace': [{'eventId': e['id'], 'date': e['date'], 'closingUnits': str(units(events[:n + 1])), 'baseAmountMinor': str(v)} for n, (e, v) in enumerate(events)]},
                'ownership': F(held, diluted) if diluted else None, 'money': money, 'value': value, 'paid': paid, 'received': received,
                'dated': add_up([*money, (self.end, value)])}

    def funds(self):
        c = self.config
        opening = int(c['openingCashMinor'])
        funding = [(e['date'], int(e['amountMinor'])) for e in c['fundingEvents']]
        payout = [(e['date'], int(e['amountMinor'])) for e in c['lpDistributions']]
        moves = [*funding, *((d, -v) for d, v in payout), *(m for p in self.positions for m in p['money'])]
        points = [opening + sum(v for d, v in moves if d <= day) for day in sorted({d for d, _ in moves})]
        cash, marks = opening + sum(v for _, v in moves), sum(p['value'] for p in self.positions)
        stale = sum(p['value'] for p in self.positions if p['fields']['stale'])
        return {'fields': {'holdingNavMinor': str(marks), 'fundCashMinor': str(cash), 'fundNavMinor': str(marks + cash), 'fundingStatus': 'unfunded' if min([opening, *points]) < 0 else 'funded',
                           'cashPoints': [{'date': self.start, 'kind': 'opening', 'cashMinor': str(opening)},
                                          *({'date': d, 'kind': 'posting', 'cashMinor': str(v)} for d, v in zip(sorted({d for d, _ in moves}), points))],
                           'sectorNavMinor': {k: str(v) for k, v in add_up((p['fields']['sector'], p['value']) for p in self.positions).items()},
                           'vintageNavMinor': {k: str(v) for k, v in add_up((str(p['fields']['vintage']), p['value']) for p in self.positions).items()}, 'fxQuoteIdsUsed': sorted(self.used)},
                'stale': F(stale, marks) if marks else None, 'value': marks + cash, 'paid': opening + sum(v for _, v in funding), 'received': sum(v for _, v in payout),
                'dated': add_up([(self.start, -opening), *((d, -v) for d, v in funding), *payout, (self.end, marks + cash)])}


def multiples(row):
    return [exact(row[k]) if row[k]['status'] == 'finite' else None for k in ('dpi', 'rvpi', 'tvpi')]


def due_multiples(row):
    return [F(v, row['paid']) if row['paid'] else None for v in (row['received'], row['value'], row['received'] + row['value'])]


def judge(due, found):
    """(state is wrong, wrong returns, reported returns, state) of one position or fund."""
    rows = flows({date.fromisoformat(d): v for d, v in due['dated'].items()})
    state, count = due_state(rows)
    if changes(rows) <= 1:
        wrong = found['status'] != state or (found['annualRate'] is None) != (state != 'unique')
        if state != 'unique' or wrong:
            return wrong, int(wrong and state == 'unique'), int(state == 'unique'), state
        low, high = found['lowerAnnualRate'], found['upperAnnualRate']
        return False, int(bracket_is_wrong(rows, low, high) or display_is_wrong(found['annualRate'], low, high)), 1, state
    wrong = found['status'] != state or len(found['roots']) != (count or 0) or (state != 'unique' and found['annualRate'] is not None) \
        or (state == 'unique' and found['annualRate'] != found['roots'][0]['annualRate'])
    return wrong, sum(several_are_wrong(rows, found['roots'])) if count else len(found['roots']), len(found['roots']), state


def reversed_lists(config):
    return {**config, **{key: config[key][::-1] for key in ('positions', 'fundingEvents', 'lpDistributions', 'fxQuotes')}}


def in_order(out, back=False):
    return out if 'errorCode' in out else {**out, 'positions': out['positions'][::-1] if back else out['positions']}


def more_units(config, k):
    return {**config, 'positions': [{**p, 'events': [{**e, 'shares': str(int(e['shares']) * k)} for e in p['events']],
                                     'mark': {**p['mark'], 'companyFullyDilutedUnits': str(int(p['mark']['companyFullyDilutedUnits']) * k)}} for p in config['positions']]}


def fewer_units(out, k):
    """The output with every unit count divided by k."""
    if 'errorCode' in out:
        return out
    return {**out, 'positions': [{**p, 'units': str(F(int(p['units']), k)), 'trace': [{**t, 'closingUnits': str(F(int(t['closingUnits']), k))} for t in p['trace']]} for p in out['positions']]}


def more_money(config, k):
    def times(rows):
        return [{**row, 'amountMinor': str(int(row['amountMinor']) * k)} for row in rows]
    return {**config, 'openingCashMinor': str(int(config['openingCashMinor']) * k), 'fundingEvents': times(config['fundingEvents']), 'lpDistributions': times(config['lpDistributions']),
            'positions': [{**p, 'events': times(p['events']), 'mark': {**p['mark'], 'valueMinor': str(int(p['mark']['valueMinor']) * k)}} for p in config['positions']]}


def performance(out, k=1):
    """Everything that may not change with the money unit, and the amounts over k."""
    if 'errorCode' in out:
        return out['errorCode']
    def less(value):
        return F(int(value), k)
    return ([(p['id'], p['units'], p['ownership'], p['stale'], multiples(p['metrics']), p['metrics']['irr']['status'], *(less(p[m]) for m in ('navMinor', 'paidInMinor', 'distributedMinor'))) for p in out['positions']],
            multiples(out['fundMetrics']), out['fundMetrics']['irr']['status'], [less(out[m]) for m in ('holdingNavMinor', 'fundCashMinor', 'fundNavMinor')], [(c['date'], less(c['cashMinor'])) for c in out['cashPoints']],
            out['staleHoldingNavShare'], {s: less(v) for s, v in out['sectorNavMinor'].items()})


def refusal_input(base, row):
    data = {**copy.deepcopy(base), **copy.deepcopy(row.get('change', {}))}
    for position in data['positions']:
        position.update(copy.deepcopy(row.get('position', {})))
        position['mark'].update(row.get('mark', {}))
        if 'events' in row:
            position['events'] = copy.deepcopy(row['events'])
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
            data = {**copy.deepcopy(base), **{k: copy.deepcopy(v) for k, v in s.items() if k not in ('id', 'note')}, **rule}
            points.append((data, execute(data)))
    order = sum(in_order(execute(reversed_lists(data)), back=True) != in_order(out) for data, out in points)
    units = sum(fewer_units(execute(more_units(data, int(k))), int(k)) != out for data, out in points for k in grid['unitScales'])
    single = [(data, out) for data, out in points if all(p['currency'] == data['currency'] for p in data['positions'])]
    money = sum(performance(execute(more_money(data, int(k))), int(k)) != performance(out) for data, out in single for k in grid['moneyScales'])
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    position = fund = multiple = state = returns = 0
    computed = position_count = return_count = unfunded = several = missing = 0
    residual = F(0)
    for data, out, must_compute in executions:
        if 'errorCode' in out:
            position += must_compute
            continue
        computed += 1
        books = Books(data)
        position += [p['id'] for p in out['positions']] != [p['id'] for p in data['positions']]
        for due, found in zip(books.positions, out['positions']):
            position_count += 1
            position += sum(found[key] != value for key, value in due['fields'].items()) + (exact(found['ownership']) != due['ownership'])
        fund += sum(out[key] != value for key, value in books.fund['fields'].items()) + (exact(out['staleHoldingNavShare']) != books.fund['stale'])
        unfunded += books.fund['fields']['fundingStatus'] == 'unfunded'
        for due, found in [*((d, p['metrics']) for d, p in zip(books.positions, out['positions'])), (books.fund, out['fundMetrics'])]:
            multiple += sum(a != b for a, b in zip(due_multiples(due), multiples(found)))
            wrong, bad, reported, kind = judge(due, found['irr'])
            state, returns, return_count = state + wrong, returns + bad, return_count + reported
            several += kind == 'multiple'
            missing += kind == 'unavailable'
            residual = max(residual, abs(exact(found['tvpiResidual']) or 0))
        residual = max(residual, abs(int(out['cashResidualMinor'])), abs(int(out['navResidualMinor'])))
    records = position_count + computed
    return [
        metric('position-mismatch-count', position, 'fields', position_count * 12),
        metric('fund-mismatch-count', fund, 'fields', computed * 9),
        metric('multiple-mismatch-count', multiple, 'fields', records * 3),
        metric('return-state-mismatch-count', state, 'records', records),
        metric('return-mismatch-count', returns, 'returns', return_count),
        metric('identity-residual-max', residual, 'mixed: USD minor units and ratio', computed),
        metric('position-order-dependence-count', order, 'executions', len(points)),
        metric('unit-homogeneity-mismatch-count', units, 'executions', len(points) * len(grid['unitScales'])),
        metric('money-homogeneity-mismatch-count', money, 'executions', len(single) * len(grid['moneyScales'])),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('unfunded-count', unfunded, 'executions'),
        metric('several-returns-count', several, 'records'),
        metric('unavailable-return-count', missing, 'records'),
        unavailable('audited-report-agreement', 'ratio'),
        unavailable('mark-quality', 'ratio'),
    ]
