"""GF-M90 LP treasury & cash management (issue #202): measure the pre-registered protocol.

Invariants are recomputed here from inputs, daily account balances and event lists with
exact integers and half-even rounding. The engine's residual, yield, exposure, reserve and
available-cash fields are never read for an invariant.
"""
import copy
from datetime import date, timedelta
from fractions import Fraction as F

from gfm_experiments import metric, unavailable

COMPUTED = ('computed_provisional', 'infeasible_scenario_constraints')
USD = 'USD minor units'


def d(text):
    return date.fromisoformat(text)


def half_even(value):
    return round(F(value))  # Fraction.__round__ rounds half to even


class Totals:
    def __init__(self):
        self.maturity = self.maturity_points = 0
        self.balance = 0
        self.balance_points = 0
        self.rollforward = 0
        self.rollforward_points = 0
        self.breaches = self.limit_points = 0
        self.shortfall = 0


def check_scenario(data, res, final, accepted, t):
    """Recompute every invariant of one simulated scenario; return its daily recomputed floor gaps."""
    start, end = d(data['asOfDate']), d(data['horizonEndExclusive'])
    scenario = res['scenario']
    outages = [(o['counterpartyId'], d(o['startDate']), d(o['endDateExclusive'])) for o in scenario['outages']]
    out = lambda cp, when: any(cp == c and a <= when < b for c, a, b in outages)
    account_cp = {a['id']: a['counterpartyId'] for a in data['accounts']}
    caps = {c['id']: int(c['maxExposureMinor']) for c in data['counterparties']}
    instruments = {i['id']: i for i in data['instruments']}
    maturity = {k: d(i['maturityDate']) for k, i in instruments.items()}
    multiplier = {k: F(i['maturityMultiplier']) for k, i in instruments.items()}
    overrides = {o['callId']: d(o['dueDate']) for o in scenario['callDateOverrides']}
    calls = {c['id']: {**c, 'due': overrides.get(c['id'], d(c['dueDate'])), 'amount': int(c['amountMinor'])} for c in data['calls']}
    proposals = {p['id']: p for p in data['proposals']}
    positions = {p['id']: {'instrument': p['instrumentId'], 'account': p['accountId'], 'principal': int(p['principalMinor'])}
                 for p in data['positions']}
    proceeds = lambda p: half_even(p['principal'] * multiplier[p['instrument']])
    reserve = sum(int(c['uncalledMinor']) for c in data['commitments']) - sum(c['amount'] for c in calls.values() if c['due'] < end)
    floors = sorted((d(f['effectiveDate']), int(f['minimumAvailableMinor'])) for f in data['cashFloors'])
    restricted = {a['id']: int(a['openingRestrictedMinor']) for a in data['accounts']}
    previous = sum(int(a['openingFreeMinor']) + int(a['openingRestrictedMinor']) for a in data['accounts']) + sum(p['principal'] for p in positions.values())
    credited, paid_on, gaps = {}, {}, []
    for day_index, period in enumerate(res['periods']):
        when = d(period['date'])
        if when != start + timedelta(days=day_index):
            t.balance = max(t.balance, 1 << 62)  # a missing or misdated period cannot conserve balances
        events = period['events']
        # balance conservation
        received = sum(int(e['amountMinor']) for e in events if e['kind'] == 'distribution')
        paid = sum(int(e['amountMinor']) for e in events if e['kind'] == 'call_paid')
        yielded = sum(proceeds(p) - p['principal'] for p in positions.values() if maturity[p['instrument']] == when)
        opening, closing = int(period['openingAssetsMinor']), int(period['closingAssetsMinor'])
        t.balance = max(t.balance, abs(opening - previous), abs(opening + received + yielded - paid - closing))
        t.balance_points += 1
        previous = closing
        # maturity availability
        for e in events:
            if e['kind'] == 'maturity':
                t.maturity_points += 1
                p = positions.get(e['id'])
                if p is None or e['id'] in credited or maturity[p['instrument']] > when \
                        or out(instruments[p['instrument']]['counterpartyId'], when) or out(account_cp[p['account']], when) \
                        or int(e['amountMinor']) != proceeds(p):
                    t.maturity += 1
                credited[e['id']] = when
            elif e['kind'] == 'call_paid':
                paid_on[e['id']] = when
            elif e['kind'] == 'subscription_settled':
                proposal = proposals[e['id']]
                positions[e['id']] = {'instrument': proposal['instrumentId'], 'account': proposal['accountId'], 'principal': int(e['amountMinor'])}
        for key, balances in period['accounts'].items():
            t.maturity_points += 1
            t.maturity += int(balances['restrictedMinor']) != restricted[key]
        # recomputed cash floor gap and counterparty exposure at the daily close
        available = sum(int(b['freeMinor']) for k, b in period['accounts'].items() if not out(account_cp[k], when))
        due = sum(c['amount'] for c in calls.values() if c['due'] <= when)
        settled = sum(c['amount'] for k, c in calls.items() if k in paid_on and paid_on[k] <= when)
        floor = [v for f, v in floors if f <= when][-1]
        gap = max(0, floor - (available - reserve - (due - settled)))
        gaps.append(gap)
        exposure = {cp: 0 for cp in caps}
        for k, b in period['accounts'].items():
            exposure[account_cp[k]] += int(b['freeMinor']) + int(b['restrictedMinor']) + int(b['reservedMinor'])
        for k, p in positions.items():
            cp = instruments[p['instrument']]['counterpartyId']
            if maturity[p['instrument']] > when:
                exposure[cp] += p['principal']
            elif k not in credited:
                exposure[cp] += proceeds(p)
        if final and accepted:
            t.limit_points += 1
            t.breaches += (gap > 0) + sum(exposure[cp] > caps[cp] for cp in caps)
    for k, p in positions.items():
        t.maturity_points += 1
        if maturity[p['instrument']] < end and k not in credited and not any(
                m['id'] == k and m['state'] == 'matured_receivable_unavailable' for m in res['maturityExposure']):
            t.maturity += 1
    # commitment roll-forward
    for row in res['commitments']:
        t.rollforward_points += 1
        uncalled = next(int(c['uncalledMinor']) for c in data['commitments'] if c['id'] == row['id'])
        mine = [k for k, c in calls.items() if c['commitmentId'] == row['id']]
        called, paid, remaining, payable = (int(row[k]) for k in ('calledMinor', 'paidMinor', 'remainingUncalledMinor', 'payableMinor'))
        paid_events = sum(int(e['amountMinor']) for p in res['periods'] for e in p['events'] if e['kind'] == 'call_paid' and e['id'] in mine)
        t.rollforward = max(t.rollforward, abs(uncalled - remaining - called), abs(called - paid - payable),
                            abs(called - sum(calls[k]['amount'] for k in mine if calls[k]['due'] < end)), abs(paid - paid_events))
    missed = any(c['due'] < end and not (c['id'] in paid_on and paid_on[c['id']] <= c['due']) for c in calls.values())
    return gaps, missed


def check_run(data, out, t):
    accepted = out['acceptedProposalIds']
    start, end = d(data['asOfDate']), d(data['horizonEndExclusive'])
    for key in accepted:
        t.limit_points += 1
        p = next(p for p in data['proposals'] if p['id'] == key)
        i = next(i for i in data['instruments'] if i['id'] == p['instrumentId'])
        trade, amount = d(p['tradeDate']), int(p['amountMinor'])
        settle = trade + timedelta(days=i['settlementLagDays'])
        t.breaches += (not i['eligible'] or amount <= 0 or not int(i['minSubscriptionMinor']) <= amount <= int(i['maxSubscriptionMinor'])
                       or not start <= trade <= settle < d(i['maturityDate']) < end)
    for res in out['baseline']:
        check_scenario(data, res, False, accepted, t)
    missed = False
    for res in out['scenarios']:
        gaps, miss = check_scenario(data, res, True, accepted, t)
        t.shortfall = max([t.shortfall, *gaps])
        missed |= miss
    return missed


def gap(out, which='scenarios'):
    return int(out[which][0]['maximumCallFundingGapMinor'])


def feasible(out):
    return all(s['feasible'] for s in out['scenarios'])


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    inputs = {case['id']: case['input'] for case in spec['cases']}
    runs = []  # (input, output) of every computed run

    def execute(data):
        out = run(data)
        if out.get('computationStatus') in COMPUTED:
            runs.append((data, out))
        return out

    for key in grid['computedReferenceCases']:
        if observed[key].get('computationStatus') in COMPUTED:
            runs.append((inputs[key], observed[key]))

    delayed = {}
    for days in grid['distributionDelayDays']['values']:
        data = copy.deepcopy(inputs['delayed-distribution'])
        for s in data['scenarios']:
            s['distributionDelayDays'] = days
        delayed[days] = execute(data)

    lockup = {}
    for key in ('locked-before-maturity', 'same-day-receipts-first'):
        for days in grid['lockupExtensionDays']['values']:
            data = copy.deepcopy(inputs[key])
            for i in data['instruments']:
                if i['id'] == 'bill':
                    i['maturityDate'] = (d(i['maturityDate']) + timedelta(days=days)).isoformat()
            lockup[key, days] = execute(data)

    targets = [k for k in grid['computedReferenceCases'] if not any(s['outages'] for s in inputs[k]['scenarios'])]
    if ', '.join(targets) not in grid['counterpartyOutages']['appliesTo']:
        raise RuntimeError('GF-M90: outage population differs from the registered list')
    outage = {}
    for index, window in enumerate(grid['counterpartyOutages']['values']):
        for key in targets:
            data = copy.deepcopy(inputs[key])
            for s in data['scenarios']:
                s['outages'].append(dict(window))
            outage[key, index] = execute(data)

    base = copy.deepcopy(inputs['delayed-distribution'])
    base['accounts'][0]['openingFreeMinor'] = '60'
    for s in base['scenarios']:
        s['distributionDelayDays'] = 0
    base['distributions'][0].update(settlementDate='2028-03-01', amountMinor='50')
    base['commitments'].append({'id': 'fund-b', 'uncalledMinor': '50', 'sourceId': 'synthetic-contract-v1'})
    base['calls'].append({'id': 'call-b', 'commitmentId': 'fund-b', 'accountId': 'cash', 'dueDate': '2028-03-03',
                          'amountMinor': '50', 'sourceId': 'call-notice-v1'})
    clustered = copy.deepcopy(base)
    for s in clustered['scenarios']:
        s['callDateOverrides'] = [{'callId': 'call-b', 'dueDate': '2028-02-29'}]
    cluster = {'supplied': execute(base), 'clustered': execute(clustered)}

    t = Totals()
    missed = sum(check_run(data, out, t) for data, out in runs)
    liquidity = max(gap(out) for _, out in runs)

    coverage = []
    forgone = F(0)
    for key in grid['computedReferenceCases']:
        data, out = inputs[key], observed[key]
        uncalled = sum(int(c['uncalledMinor']) for c in data['commitments'])
        if uncalled:
            end = d(data['horizonEndExclusive'])
            coverage.append(F(sum(int(c['amountMinor']) for c in data['calls'] if d(c['dueDate']) < end), uncalled))
        start, end = d(data['asOfDate']), d(data['horizonEndExclusive'])
        for decision in out.get('proposalDecisions', []):
            p = next(p for p in data['proposals'] if p['id'] == decision['id'])
            i = next(i for i in data['instruments'] if i['id'] == p['instrumentId'])
            amount, trade = int(p['amountMinor']), d(p['tradeDate'])
            valid = (i['eligible'] and amount > 0 and int(i['minSubscriptionMinor']) <= amount <= int(i['maxSubscriptionMinor'])
                     and start <= trade <= trade + timedelta(days=i['settlementLagDays']) < d(i['maturityDate']) < end)
            if valid and not decision['accepted'] and any('scenarioId' in r for r in decision['reasons']):
                forgone += amount * (F(i['maturityMultiplier']) - 1)

    newly_infeasible = sum(feasible(observed[k]) and not feasible(outage[k, 0]) for k in targets)
    uncertainty = [gap(out) for out in delayed.values()] + [gap(outage['delayed-distribution', i]) for i in (0, 1)]
    return [
        metric('maturity-availability-violation-count', t.maturity, 'events', t.maturity_points),
        metric('balance-conservation-residual-max', t.balance, USD, t.balance_points),
        metric('commitment-rollforward-residual-max', t.rollforward, USD, t.rollforward_points),
        metric('limit-breach-count', t.breaches, 'breaches', t.limit_points),
        metric('liquidity-gap-max', liquidity, USD, len(runs)),
        metric('shortfall-severity-max', t.shortfall, USD, len(runs)),
        metric('missed-call-run-count', missed, 'runs', len(runs)),
        unavailable('shortfall-probability', 'ratio'),
        metric('forecast-coverage-min', min(coverage), 'ratio', len(coverage)),
        unavailable('opportunity-cost', USD),
        metric('constraint-forgone-payoff', forgone, USD),
        unavailable('call-correlation-sensitivity', USD),
        metric('call-clustering-sensitivity', gap(cluster['clustered'], 'baseline') - gap(cluster['supplied'], 'baseline'), USD),
        metric('distribution-delay-sensitivity', gap(delayed[3]) - gap(delayed[0]), USD),
        metric('lockup-sensitivity', gap(lockup['locked-before-maturity', 2]) - gap(lockup['locked-before-maturity', 0]), USD),
        metric('outage-infeasibility-count', newly_infeasible, 'cases', len(targets)),
        unavailable('simulation-error', USD),
        metric('model-uncertainty-gap-range', max(uncertainty) - min(uncertainty), USD, len(uncertainty)),
    ]
