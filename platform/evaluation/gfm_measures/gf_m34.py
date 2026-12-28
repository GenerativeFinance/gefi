"""GF-M34 (#147): share ledgers against an exact recomputation by another route.

The engine keeps running balances. Here every event only adds signed movements to a journal, and a balance is the sum of
its movements, each restated by the splits that came after it. No engine module is imported.
"""
import copy
from fractions import Fraction as F

from gfm_experiments import cases_of, metric, unavailable

POOL = ('pool', '')


def exact(value):
    return None if value is None else F(int(value['numerator']), int(value['denominator']))


class Journal:
    def __init__(self, config):
        self.moves, self.splits, self.strikes, self.holder_of, self.holders = [], [], {}, {}, set()
        self.cash, self.steps, self.now = F(0), [], 0
        for p in config['positions']:
            self.move('held', p['holder'], p['shares'])
        for a in config['awards']:
            self.award(a)
        self.move(*POOL, config['unallocatedPoolShares'])
        self.opening = self.totals()
        applied = set()
        for event in config['events']:
            if event['id'] in applied:
                self.steps.append({'status': 'duplicate_ignored'})
                continue
            applied.add(event['id'])
            self.now += 1
            before = self.totals()
            detail = getattr(self, event['type'])(event['payload'])
            after = self.totals()
            self.steps.append({'status': 'applied', 'outstandingBefore': before[0], 'outstandingAfter': after[0],
                               'knownFullyDilutedBefore': before[1], 'knownFullyDilutedAfter': after[1], **(detail or {})})

    def move(self, account, name, shares):
        self.moves.append((self.now, account, name, F(shares)))
        if account == 'held':
            self.holders.add(name)

    def factor(self, since):
        product = F(1)
        for when, ratio in self.splits:
            if when > since:
                product *= ratio
        return product

    def balance(self, account, name=None):
        return sum((n * self.factor(when) for when, a, b, n in self.moves if a == account and name in (None, b)), F(0))

    def strike(self, award):
        when, price = self.strikes[award]
        return price / self.factor(when)

    def totals(self):
        held = self.balance('held')
        return held, held + self.balance('option') + self.balance('pool')

    def award(self, a):
        self.strikes[a['id']], self.holder_of[a['id']] = (self.now, F(a['exercisePriceMinorPerShare'])), a['holder']
        self.move('option', a['id'], a['shares'])
        self.move('vested', a['id'], a['vestedShares'])

    def grant(self, a):
        self.award(a)
        self.move(*POOL, -int(a['shares']))

    def transfer(self, p):
        self.move('held', p['from'], -int(p['shares']))
        self.move('held', p['to'], p['shares'])

    def vest(self, p):
        self.move('vested', p['awardId'], p['shares'])

    def exercise(self, p):
        award, n = p['awardId'], int(p['shares'])
        self.move('option', award, -n)
        self.move('vested', award, -n)
        self.move('held', self.holder_of[award], n)
        paid = n * self.strike(award)
        self.cash += paid
        return {'exerciseCashMinor': paid}

    def cancel(self, p):
        self.move('option', p['awardId'], -int(p['shares']))
        self.move('vested', p['awardId'], -int(p['vestedShares']))
        if p['returnToPool']:
            self.move(*POOL, p['shares'])

    def split(self, p):
        self.splits.append((self.now, F(p['numerator'], p['denominator'])))

    def round(self, p):
        value, money, extra = int(p['preMoneyMinor']), int(p['investmentMinor']), int(p['poolTopupShares'])
        price = value / (self.totals()[1] + (extra if p['poolTiming'] == 'pre_money' else 0))
        self.move(*POOL, extra)
        self.move('held', p['investor'], money / price)
        self.cash += money
        return {'priceExactMinorPerShare': price, 'newShares': money / price, 'postMoneyMinor': F(value + money)}


def balances(j):
    """{(kind, name): number} as the journal has it."""
    rows = {('held', h): j.balance('held', h) for h in j.holders}
    for a in j.strikes:
        rows |= {('option', a): j.balance('option', a), ('vested', a): j.balance('vested', a), ('strike', a): j.strike(a)}
    return {**rows, POOL: j.balance('pool')}


def reported(out):
    rows = {('held', h): F(n) for h, n in out['positions'].items()}
    for a in out['awards']:
        rows |= {('option', a['id']): F(a['shares']), ('vested', a['id']): F(a['vestedShares']), ('strike', a['id']): F(a['exercisePriceMinorPerShare'])}
    return {**rows, POOL: F(out['unallocatedPoolShares'])}


def owners(out):
    """{holder: (outstanding, fully diluted)}; the pool is under ''."""
    return {**{r['holder']: (exact(r['outstandingOwnership']), exact(r['knownFullyDilutedOwnership'])) for r in out['ownership']},
            '': (None, exact(out['unallocatedPoolOwnership']))}


def view(out, k=1):
    """Everything about shares, with strikes and cash divided by k."""
    if 'errorCode' in out:
        return out['errorCode']
    rows = {key: n / k if key[0] == 'strike' else n for key, n in reported(out).items()}
    return rows, out['outstandingShares'], out['knownFullyDilutedShares'], F(out['cashRaisedAndExerciseMinor']) / k, owners(out)


def scaled(config, k):
    def award(a):
        return {**a, 'exercisePriceMinorPerShare': str(int(a['exercisePriceMinorPerShare']) * k)}

    def event(e):
        p = e['payload']
        if e['type'] == 'grant':
            p = award(p)
        elif e['type'] == 'round':
            p = {**p, **{key: str(int(p[key]) * k) for key in ('preMoneyMinor', 'investmentMinor')}}
        return {**e, 'payload': p}
    return {**config, 'awards': [award(a) for a in config['awards']], 'events': [event(e) for e in config['events']]}


def differing(expected, found):
    return sum(expected.get(key) != found.get(key) or (key in expected) != (key in found) for key in expected.keys() | found.keys())


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    executions = [(case['input'], observed[case['id']], False) for case in spec['cases']]

    def execute(data):
        out = run(data)
        executions.append((data, out, True))
        return out

    ledgers, split_changes, splits = [], 0, 0
    for row in grid['ledgers']:
        whole = {**copy.deepcopy(base), **{key: copy.deepcopy(row[key]) for key in ('positions', 'awards', 'unallocatedPoolShares', 'unresolvedInstruments', 'events')}}
        outs = [execute({**whole, 'events': whole['events'][:n]}) for n in range(len(whole['events']) + 1)]
        for event, before, after in zip(whole['events'], outs, outs[1:]):
            if event['type'] == 'split':
                splits += 1
                split_changes += 'errorCode' in before or 'errorCode' in after or owners(before) != owners(after)
        ledgers.append((whole, outs[-1]))
    twice = sum(view(execute({**data, 'events': [e for event in data['events'] for e in (event, copy.deepcopy(event))]})) != view(out) for data, out in ledgers)
    order = sum(view(execute({**data, 'positions': data['positions'][::-1], 'awards': data['awards'][::-1]})) != view(out) for data, out in ledgers)
    homogeneity = sum(view(execute(scaled(data, int(k))), int(k)) != view(out) for data, out in ledgers for k in grid['moneyScales'])
    refusals = sum(run({**copy.deepcopy(base), **copy.deepcopy(grid['refusalLedger']), 'events': copy.deepcopy(row['events']), **copy.deepcopy(row.get('change', {}))})
                   .get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    position = total = ownership = trace = computed = accounts = fields = holders = events = applied = fractional = 0
    residual = F(0)
    for data, out, must_compute in executions:
        if 'errorCode' in out:
            position += must_compute
            continue
        computed += 1
        j = Journal(data)
        held, diluted = j.totals()
        expected, found = balances(j), reported(out)
        accounts += len(expected)
        position += differing(expected, found) + len(out['awards']) - len({a['id'] for a in out['awards']})
        unresolved = len(data['unresolvedInstruments'])
        figures = {'outstandingShares': held, 'issuedShares': held, 'knownFullyDilutedShares': diluted, 'openingOutstandingShares': j.opening[0],
                   'openingKnownFullyDilutedShares': j.opening[1], 'cashRaisedAndExerciseMinor': j.cash, 'unresolvedInstrumentCount': unresolved}
        fields += len(figures) + 1
        total += sum(F(out[key]) != value for key, value in figures.items())
        total += out['fullyDilutedStatus'] != ('unavailable_unresolved_instruments' if unresolved else 'complete_for_supported_policy')
        names = j.holders | set(j.holder_of.values())
        shares = {h: j.balance('held', h) for h in names}
        options = {h: sum((j.balance('option', a) for a, owner in j.holder_of.items() if owner == h), F(0)) for h in names}
        due = {h: (shares[h] / held if held else None, (shares[h] + options[h]) / diluted if diluted else None) for h in names}
        due[''] = (None, j.balance('pool') / diluted if diluted else None)
        has = owners(out)
        holders += len(due)
        ownership += differing(due, has) + len(out['ownership']) + 1 - len(has)
        if held:
            residual = max(residual, abs(1 - sum(v[0] or 0 for v in has.values())))
        if diluted:
            residual = max(residual, abs(1 - sum(v[1] or 0 for v in has.values())))
        events += len(j.steps)
        trace += abs(len(j.steps) - len(out['trace'])) + (out['ownershipResidualShares'] != '0')
        for step, row in zip(j.steps, out['trace']):
            applied += row['status'] == 'applied'
            price = exact(row.get('priceExactMinorPerShare'))
            fractional += price is not None and price.denominator != 1
            seen = {key: price if key == 'priceExactMinorPerShare' else row.get(key) if key == 'status' else None if row.get(key) is None else F(row[key]) for key in step}
            trace += seen != step or any(row.get(key, '0') != '0' for key in ('outstandingResidualShares', 'fullyDilutedResidualShares'))
    together = []
    for data, out in ledgers:
        if 'errorCode' not in out and int(out['outstandingShares']):
            has = owners(out)
            together.append(sum((has[p['holder']][1] for p in data['positions']), F(0)))
    return [
        metric('position-mismatch-count', position, 'balances', accounts),
        metric('total-mismatch-count', total, 'fields', fields),
        metric('ownership-mismatch-count', ownership, 'holders', holders),
        metric('ownership-residual-max', residual, 'ratio', computed),
        metric('trace-mismatch-count', trace, 'events', events),
        metric('split-ownership-change-count', split_changes, 'splits', splits),
        metric('duplicate-event-mismatch-count', twice, 'executions', len(ledgers)),
        metric('order-dependence-count', order, 'executions', len(ledgers)),
        metric('money-homogeneity-mismatch-count', homogeneity, 'executions', len(ledgers) * len(grid['moneyScales'])),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('applied-event-count', applied, 'events'),
        metric('fractional-price-count', fractional, 'rounds'),
        metric('lowest-opening-holder-ownership', min(together), 'ratio'),
        unavailable('share-register-agreement', 'ratio'),
        unavailable('event-validity', 'ratio'),
    ]
