"""GF-M07 (#120): dated cash balances recomputed from running totals.

The engine moves cash day by day and stops at the first payment that fails. This measure puts every movement in one list,
adds it up, and reads the first sum below zero. No engine module is imported.
"""
import copy
from datetime import date, timedelta
from fractions import Fraction as F
from itertools import accumulate

from gfm_experiments import cases_of, metric, unavailable

ACCOUNTS = ('free', 'restricted')
KINDS = {'inflows_before_outflows': ('inflow', 'release_restricted', 'outflow'), 'outflows_before_inflows': ('outflow', 'release_restricted', 'inflow')}


def half_even(value):
    return round(value)  # Fraction.__round__ takes the even neighbour of a half


def supplied(row, currency, extra):
    return {**extra, 'currency': currency, **row}


def flows_of(rows, currency):
    return [supplied(r, currency, {'sourceId': 'source-' + r['id'], 'collateralId': None}) for r in rows]


def collateral_of(rows, currency):
    return [supplied(r, currency, {'fundingSourceId': 'funding-' + r['id']}) for r in rows]


def movements(data):
    """every event with its date, its effect on (free, restricted), and the collateral rows that are due"""
    s, end = data['scenario'], date.fromisoformat(data['horizonEndExclusive'])
    factor = {'inflow': F(s['inflowMultiplier']), 'outflow': F(s['outflowMultiplier']), 'release_restricted': F(1)}
    late = timedelta(days=s['inflowDelayDays'])
    events, assets = [], {}
    for r in data['collateral']:
        proceeds = int(int(r['faceMinor']) * (1 - F(s['collateralHaircut'])) * factor['inflow'])  # never negative, so int() rounds down
        when = date.fromisoformat(r['monetizationDate']) + late if r['monetizationDate'] else None
        state = 'no_monetization_instruction' if when is None else 'pledged_capacity_unavailable' if r['pledged'] else 'after_horizon' if when >= end else 'scheduled'
        assets[r['id']] = [str(proceeds), when and when.isoformat(), state]
        if state == 'scheduled':
            events.append((when, 'inflow', r['id'], 'free', proceeds, r['fundingSourceId'], 'collateral'))
    for r in data['flows']:
        when = date.fromisoformat(r['settlementDate']) + (late if r['kind'] == 'inflow' else timedelta(0))
        events.append((when, r['kind'], r['id'], r['account'], half_even(int(r['amountMinor']) * factor[r['kind']]), r['sourceId'], 'contract'))
    order = KINDS[data['settlementOrder']]
    return sorted(events, key=lambda e: (e[0], order.index(e[1]), e[2])), assets


def effect(event, account):
    _, kind, _, held, amount, *_ = event
    if kind == 'release_restricted':
        return amount if account == 'free' else -amount
    return 0 if held != account else amount if kind == 'inflow' else -amount


def recompute(data):
    start, end = (date.fromisoformat(data[k]) for k in ('asOfDate', 'horizonEndExclusive'))
    events, assets = movements(data)
    due = [e for e in events if e[0] < end]
    totals = {a: list(accumulate((effect(e, a) for e in due), initial=int(data[k]))) for a, k in zip(ACCOUNTS, ('openingCashMinor', 'openingRestrictedMinor'))}
    stop = next((i for i in range(len(due)) if min(totals[a][i + 1] for a in ACCOUNTS) < 0), None)
    settled = due if stop is None else due[:stop]
    first = None
    if stop is not None:
        when, _, name, account, amount, source, _ = due[stop]
        held = totals[account][stop]
        first = {'id': name, 'date': when.isoformat(), 'account': account, 'requiredMinor': str(amount), 'availableMinor': str(held), 'gapMinor': str(amount - held), 'sourceId': source}
    last = end if first is None else due[stop][0] + timedelta(days=1)
    days = []
    for n in range((last - start).days):
        today = start + timedelta(days=n)
        before, after = sum(e[0] < today for e in settled), sum(e[0] <= today for e in settled)
        row = {'date': today.isoformat(), 'settledIds': [e[2] for e in settled[before:after]]}
        for a in ACCOUNTS:
            effects = [effect(e, a) for e in settled[before:after]]
            row[a] = {'openingMinor': str(totals[a][before]), 'availableInflowsMinor': str(sum(v for v in effects if v > 0)), 'paidOutflowsMinor': str(-sum(v for v in effects if v < 0)), 'closingMinor': str(totals[a][after])}
        owed = sum(e[4] for e in due if e[0] == today and e[1] == 'outflow' and e[3] == 'free')
        cover = F(int(row['free']['openingMinor']) + int(row['free']['availableInflowsMinor']), owed) if owed else None
        row.update(scheduledFreeOutflowsMinor=str(owed), paidFlowReconciliationResidualMinor='0', contractualCoverageRatio=cover if cover is None else {'numerator': str(cover.numerator), 'denominator': str(cover.denominator)})
        days.append(row)
    for e in settled:
        if e[6] == 'collateral':
            assets[e[2]][2] = 'monetized_once'
    names = {e[2] for e in settled}
    return {'first': first, 'covered': ((end if first is None else due[stop][0]) - start).days, 'days': days, 'assets': assets, 'closing': [str(totals[a][len(settled)]) for a in ACCOUNTS],
            'settled': sorted(names), 'open': [e for e in events if e[2] not in names]}


def state_is_wrong(out, own):
    return (out['computationStatus'] != ('truncated_first_unmet_obligation' if own['first'] else 'computed_provisional') or out['firstUnmetObligation'] != own['first'] or out['daysCovered'] != own['covered'])


def balance_faults(out, own):
    if len(out['periods']) != len(own['days']):
        return abs(len(out['periods']) - len(own['days']))
    return ([out['closingFreeMinor'], out['closingRestrictedMinor']] != own['closing']) + sum(set(a) != set(b) or sum(a[k] != b[k] for k in b) for a, b in zip(out['periods'], own['days']))


def asset_faults(out, own, data):
    if [r['id'] for r in out['collateral']] != [r['id'] for r in data['collateral']]:
        return max(len(data['collateral']), 1)
    return sum([r['proceedsMinor'], r['cashDate'], r['state']] != own['assets'][r['id']] or [r['faceMinor'], r['maturityDate'], r['fundingSourceId']] != [s['faceMinor'], s['maturityDate'], s['fundingSourceId']]
               for r, s in zip(out['collateral'], data['collateral']))


def accounting_is_wrong(out, own):
    pending = [(e['date'], e['kind'], e['id'], e['account'], e['amountMinor'], e['sourceId'], e['sourceKind']) for e in out['unprocessedEvents']]
    due = [(e[0].isoformat(), *e[1:4], str(e[4]), *e[5:]) for e in own['open']]
    return sorted(i for day in out['periods'] for i in day['settledIds']) != own['settled'] or sorted(pending) != sorted(due)


def outcome(out):
    return {k: sorted(v, key=lambda r: r['id']) if k == 'collateral' else v for k, v in out.items() if k != 'configurationSha256'}


def gap_is_wrong(data, out, execute):
    first = out['firstUnmetObligation']
    key = 'openingCashMinor' if first['account'] == 'free' else 'openingRestrictedMinor'
    enough, short = (execute({**data, key: str(int(data[key]) + int(first['gapMinor']) - less)})['firstUnmetObligation'] for less in (0, 1))
    return (enough or {}).get('id') == first['id'] or short is None or short['id'] != first['id'] or short['gapMinor'] != '1'


def refusal_input(base, row):
    data = {k: v for k, v in {**copy.deepcopy(base), **row.get('change', {})}.items() if k not in row.get('remove', ())}
    data['scenario'].update(row.get('scenario', {}))
    data['flows'][0].update(row.get('flow', {}))
    if 'collateral' in row:
        data['collateral'] = collateral_of(row['collateral'], base['currency'])
    return data


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    executions = [(case['input'], observed[case['id']]) for case in spec['cases']]
    refused = {case['id'] for case in spec['cases'] if any(check['path'] == 'errorCode' for check in case['checks'])}
    states = sum('errorCode' in observed[case['id']] and case['id'] not in refused for case in spec['cases'])

    def execute(data):
        out = run(data)
        executions.append((data, out))
        return out

    points = []
    for s in grid['structures']:
        for scenario in grid['scenarios']:
            for order in grid['settlementOrders']:
                data = {**copy.deepcopy(base), **{k: s[k] for k in ('openingCashMinor', 'openingRestrictedMinor')}, 'flows': flows_of(s['flows'], base['currency']), 'collateral': collateral_of(s['collateral'], base['currency']),
                        'scenario': {**base['scenario'], **scenario}, 'settlementOrder': order, 'horizonEndExclusive': grid['horizonEndExclusive']}
                points.append((data, execute(data)))
    order = gaps = prefix = unmet_points = 0
    for data, out in points:
        if 'errorCode' in out:
            states += 1
            continue
        order += outcome(execute({**data, 'flows': data['flows'][::-1], 'collateral': data['collateral'][::-1]})) != outcome(out)
        longer = execute({**data, 'horizonEndExclusive': grid['longerHorizonEndExclusive']})
        prefix += longer['periods'][:len(out['periods'])] != out['periods'] or out['firstUnmetObligation'] is not None and longer['firstUnmetObligation'] != out['firstUnmetObligation']
        if out['firstUnmetObligation']:
            unmet_points += 1
            gaps += gap_is_wrong(data, out, execute)
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    balances = assets = accounting = computed = unmet = restricted = monetized = rows = days = 0
    for data, out in executions:
        if 'errorCode' in out:
            continue
        computed += 1
        own = recompute(data)
        states += state_is_wrong(out, own)
        balances += balance_faults(out, own)
        assets += asset_faults(out, own, data)
        accounting += accounting_is_wrong(out, own)
        rows += len(data['collateral'])
        days += len(own['days'])
        unmet += out['firstUnmetObligation'] is not None
        restricted += (out['firstUnmetObligation'] or {}).get('account') == 'restricted'
        monetized += sum(r['state'] == 'monetized_once' for r in out['collateral'])
    return [
        metric('state-mismatch-count', states, 'executions', computed),
        metric('balance-mismatch-count', balances, 'fields', days * 13 + computed),
        metric('collateral-mismatch-count', assets, 'assets', rows),
        metric('event-accounting-mismatch-count', accounting, 'executions', computed),
        metric('list-order-dependence-count', order, 'executions', len(points)),
        metric('gap-sufficiency-mismatch-count', gaps, 'executions', unmet_points),
        metric('horizon-prefix-mismatch-count', prefix, 'executions', len(points)),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('unmet-count', unmet, 'executions'),
        metric('restricted-unmet-count', restricted, 'executions'),
        metric('monetized-count', monetized, 'assets'),
        unavailable('observed-run-off-error', 'ratio'),
        unavailable('regulatory-ratio-agreement', 'ratio'),
    ]
