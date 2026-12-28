"""GF-M05 (#118): the last record of each chain, voyages as connected groups, and weeks counted in days.

No engine module is imported. A chain is followed from the last record received back to the first. Two records belong to one
voyage when their times at sea touch or lie at most the limit apart, directly or through others.
"""
import copy
from datetime import datetime, timedelta
from fractions import Fraction as F
from itertools import product

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('record-count', 'voyage', 'voyage-quantity', 'cell-quantity', 'coverage')
FACTORS = {('kg', 'tonnes'): F(1, 1000), ('GWh', 'MWh'): F(1000), ('m3', 'barrels'): F(10 ** 12, 158987294928)}
RANK = ['customs', 'ais', 'satellite']


def hours(text):
    """whole seconds since the first day of the calendar, in hours"""
    since = datetime.strptime(text, '%Y-%m-%dT%H:%M:%SZ') - datetime.min
    return F(since.days * 86400 + since.seconds, 3600)


def week(text):
    """The week of a day is that of its Thursday, counted from the first Thursday of that year."""
    day = datetime.strptime(text[:10], '%Y-%m-%d').date()
    thursday = day.toordinal() - (day.toordinal() - 1) % 7 + 3
    year = day.year + (thursday > datetime(day.year, 12, 31).date().toordinal()) - (thursday < datetime(day.year, 1, 1).date().toordinal())
    first = datetime(year, 1, 1).date().toordinal() if year <= 9999 else None
    return f'{year:04d}-W{(thursday - first) // 7 + 1:02d}'


def rounded(value):
    """12 decimals, half to even"""
    whole = round(F(value) * 10 ** 12)
    return f'{whole // 10 ** 12}.{whole % 10 ** 12:012d}'


def amount(row, data):
    unit = data['canonicalUnits'][row['cargoClass']]
    if row['unit'] == unit:
        return F(row['quantity']), 'identity'
    said = [item for item in data['conversions'] if (item['cargoClass'], item['fromUnit']) == (row['cargoClass'], row['unit'])]
    if said:
        return F(row['quantity']) * F(said[0]['factor']), 'declared:' + said[0]['sourceId']
    return F(row['quantity']) * FACTORS[row['unit'], unit], 'definitional'


def expected(data):
    now, known = hours(data['asOf']), {}
    for row in data['observations']:
        if hours(row['receivedAt']) <= now:
            known[row['recordId']] = row
    replaced = set()
    for row in known.values():
        while row['revisionOf'] is not None:
            replaced.add(row['revisionOf'])
            row = known[row['revisionOf']]
    last = [row for name, row in known.items() if name not in replaced]
    confirmed = [row for row in last if hours(row['receivedAt']) >= hours(row['arrivedAt'])]
    where = lambda row: next((lane['id'] for lane in data['corridors'] if row['loadPort'] in lane['loadPorts'] and row['dischargePort'] in lane['dischargePorts']), None)
    placed = [row for row in confirmed if where(row) is not None]

    def near(a, b):
        same = all(a[key] == b[key] for key in ('vesselId', 'cargoClass')) and where(a) == where(b)
        gap = max(hours(a['departedAt']), hours(b['departedAt'])) - min(hours(a['arrivedAt']), hours(b['arrivedAt']))
        return same and gap <= data['overlapToleranceHours']
    groups = []
    for row in placed:
        touching = [group for group in groups if any(near(row, other) for other in group)]
        groups = [group for group in groups if group not in touching] + [[row, *(other for group in touching for other in group)]]
    voyages = {}
    for group in groups:
        kind = min(RANK.index(row['sourceType']) for row in group)
        best = [row for row in group if RANK.index(row['sourceType']) == kind]
        newest = max(hours(row['receivedAt']) for row in best)
        best = min((row for row in best if hours(row['receivedAt']) == newest), key=lambda row: row['recordId'])
        quantity, method = amount(best, data)
        voyages[best['recordId']] = {'corridor': where(best), 'cargoClass': best['cargoClass'], 'week': week(best['arrivedAt']), 'source': best['sourceType'], 'conversion': method,
                                     'mergedRecordIds': sorted(row['recordId'] for row in group), 'quantity': quantity, 'relativeError': F(best['relativeError'])}
    return {'notYetReceived': len(data['observations']) - len(known), 'supersededRevisions': len(replaced), 'provisionalArrival': len(last) - len(confirmed),
            'unmappedLane': len(confirmed) - len(placed), 'mergedDuplicates': len(placed) - len(groups)}, voyages


def cells(data, voyages):
    seen = {(row['corridorId'], row['week']): F(row['fraction']) for row in data['coverage']}
    for lane in data['corridors']:
        for name in data['weeks']:
            for cargo in sorted(data['canonicalUnits']):
                inside = [v for v in voyages.values() if (v['corridor'], v['week'], v['cargoClass']) == (lane['id'], name, cargo)]
                share, total = seen.get((lane['id'], name)), sum((v['quantity'] for v in inside), F(0))
                state = 'coverage_unavailable' if share is None else 'insufficient_coverage' if share < F(data['minCoverage']) else 'sufficient'
                limits = [rounded(sum((v['quantity'] * (1 + sign * v['relativeError']) for v in inside), F(0))) for sign in (-1, 1)]
                yield ({'corridorId': lane['id'], 'week': name, 'cargoClass': cargo, 'unit': data['canonicalUnits'][cargo]}, {'observedQuantity': rounded(total), 'voyages': len(inside)},
                       {'coverage': None if share is None else rounded(share), 'coverageFlag': state, 'estimate': rounded(total) if state == 'sufficient' else None,
                        'interval': {'lower': limits[0], 'upper': limits[1], 'method': 'linear sum of source-declared relative errors'} if state == 'sufficient' else None})


def belongs(data, out):
    return (out.get('computationStatus') == 'completed' and out['asOf'] == data['asOf'] and out['priceImpact'] == {'status': 'unavailable', 'reason': 'SEPARATE_VERSIONED_MODEL_REQUIRED'}
            and [{key: cell[key] for key in ('corridorId', 'week', 'cargoClass', 'unit')} for cell in out['cells']] == [place for place, _, _ in cells(data, {})])


def compare(data, out):
    checks, (counts, voyages) = {name: [] for name in GROUPS}, expected(data)
    checks['record-count'] += [out['counts'].get(key) == value for key, value in counts.items()]
    said = {row['voyageId']: row for row in out['voyages']}
    checks['voyage'].append(sorted(row['voyageId'] for row in out['voyages']) == sorted(voyages))
    for name, mine in voyages.items():
        row = said.get(name, {})
        checks['voyage'] += [row.get(key) == mine[key] for key in ('corridor', 'cargoClass', 'week', 'source', 'conversion', 'mergedRecordIds')]
        checks['voyage-quantity'] += [row.get(key) == {'numerator': str(mine[key].numerator), 'denominator': str(mine[key].denominator)} for key in ('quantity', 'relativeError')]
    for cell, (_, quantity, state) in zip(out['cells'], cells(data, voyages)):
        checks['cell-quantity'] += [cell[key] == value for key, value in quantity.items()]
        checks['coverage'] += [cell[key] == value for key, value in state.items()]
    return checks


def grid_input(base, grid, fleet, setting):
    start = datetime.strptime(grid['start'], '%Y-%m-%dT%H:%M:%SZ')
    at = lambda hour: (start + timedelta(hours=hour)).strftime('%Y-%m-%dT%H:%M:%SZ')
    observations = [{'recordId': f'r{k}', 'sourceId': f'{kind}-feed', 'sourceType': kind, 'vesselId': ship, 'loadPort': load, 'dischargePort': port, 'departedAt': at(left), 'arrivedAt': at(left + sea),
                     'receivedAt': at(left + sea + wait), 'cargoClass': cargo, 'quantity': quantity, 'unit': unit, 'revisionOf': None if before is None else f'r{before}', 'relativeError': error}
                    for k, (ship, kind, load, port, left, sea, wait, cargo, quantity, unit, before, error) in enumerate(fleet['records'])]
    return {**copy.deepcopy({key: value for key, value in base.items()}), **{key: copy.deepcopy(grid[key]) for key in ('corridors', 'canonicalUnits', 'conversions', 'weeks')}, 'observations': observations,
            'coverage': [{'corridorId': lane, 'week': name, 'fraction': share} for lane, name, share in grid['coverage']],
            'asOf': at(setting['asOfHour']), 'minCoverage': setting['minCoverage'], 'overlapToleranceHours': setting['overlapToleranceHours']}


def refusal_input(base, row):
    data = copy.deepcopy(base)

    def parent(path):
        at = data
        for step in path[:-1]:
            at = at[step]
        return at
    for path, value in row['set']:
        parent(path)[path[-1]] = copy.deepcopy(value)
    for path in row['remove']:
        del parent(path)[path[-1]]
    return data


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    refused = {case['id'] for case in spec['cases'] if any(check['path'] in ('errorCode', 'code') for check in case['checks'])}
    executions = [(case['input'], observed[case['id']]) for case in spec['cases'] if case['id'] not in refused]
    answer = lambda out: {k: v for k, v in out.items() if k != 'configurationSha256'}
    order = later = with_later = points = 0
    for parts in product(grid['fleets'], grid['settings']):
        data = grid_input(base, grid, *parts)
        out = run(data)
        executions.append((data, out))
        points += 1
        # An answer without cells is never right here.
        fine = 'cells' in out
        order += not fine or answer(run({**data, **{key: data[key][::-1] for key in ('observations', 'coverage', 'conversions')}})) != answer(out)
        now = hours(data['asOf'])
        other = [{**row, 'quantity': '77777', 'dischargePort': 'R', 'relativeError': '0.5'} if hours(row['receivedAt']) > now else row for row in data['observations']]
        if other != data['observations']:
            with_later += 1
            later += not fine or answer(run({**data, 'observations': other})) != answer(out)
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    status, wrong, compared = 0, dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0)
    computed = records = voyages = replaced = 0
    for data, out in executions:
        if 'cells' not in out or not belongs(data, out):
            status += 1
            continue
        computed += 1
        counts, mine = expected(data)
        records += len(data['observations'])
        voyages += len(mine)
        replaced += counts['supersededRevisions']
        for name, agreements in compare(data, out).items():
            wrong[name] += agreements.count(False)
            compared[name] += len(agreements)
    return [
        metric('status-mismatch-count', status, 'executions', len(executions)),
        *[metric(f'{group}-mismatch-count', wrong[group], 'fields', compared[group]) for group in GROUPS],
        metric('record-order-mismatch-count', order, 'executions', points),
        metric('later-record-mismatch-count', later, 'executions', with_later),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('record-count', records, 'records'),
        metric('voyage-count', voyages, 'voyages'),
        metric('replaced-record-count', replaced, 'records'),
        unavailable('volume-mean-absolute-error', 'tonnes'),
        unavailable('price-impact-error', 'currency per unit'),
    ]
