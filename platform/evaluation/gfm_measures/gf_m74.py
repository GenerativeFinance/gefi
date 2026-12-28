"""GF-M74 (#186): what a reader could have known on the day of the decision, found by going back day by day.

No engine module is imported. Every licence is read as a list of questions with an answer. A value of the panel is what the most
recent day with news for that company and period says.
"""
import copy
from datetime import date, timedelta
from fractions import Fraction as F
from itertools import product

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('admission', 'value', 'source', 'exclusion')


def fraction(value):
    return None if value is None else {'numerator': str(F(value).numerator), 'denominator': str(F(value).denominator)}


def admission(item, data):
    """(reasons, detail) for one data set; ISO days compare as texts"""
    if item['licenceId'] is None:
        return ['unlicensed'], 'no_licence_declared'
    found = [row for row in data['licences'] if row['licenceId'] == item['licenceId']]
    if not found:
        return ['unlicensed'], 'licence_not_registered'
    if found[0]['sourceId'] != item['sourceId']:
        return ['unlicensed'], 'licence_for_other_source'
    questions = (('use_not_permitted', item['use'] in found[0]['permittedUses']),
                 ('outside_coverage', sorted([found[0]['coverageStart'], item['collectedAt'], found[0]['coverageEnd']])[1] == item['collectedAt']),
                 ('expired_licence', max(found[0]['expiresOn'], data['decisionDate']) == found[0]['expiresOn']))
    return [name for name, fine in questions if not fine], None


def expected(data):
    now, end = data['decisionDate'], data['outcomeDate']
    names = {row['entityKey']: row['assetId'] for row in data['entityMap']}
    sets, usable, left_out, counts = [], [], [], {'afterDecisionRevisions': 0, 'postOutcomeRevisions': 0, 'unmappedObservations': 0, 'supersededRevisions': 0}
    unknown = {}
    for item in data['snapshots']:
        reasons, detail = admission(item, data)
        sets.append({'snapshotId': item['snapshotId'], 'sourceId': item['sourceId'], 'licenceId': item['licenceId'], 'collectedAt': item['collectedAt'], 'use': item['use'],
                     'status': 'rejected' if reasons else 'admitted', 'reason': (reasons + [None])[0], 'reasons': reasons, 'detail': detail, 'observationCount': len(item['observations'])})
        for row in [] if reasons else item['observations']:
            if row['entityKey'] not in names:
                counts['unmappedObservations'] += 1
                unknown.setdefault(item['sourceId'], set()).add(row['entityKey'])
            elif row['revisionPublishedOn'] <= now:
                usable.append((item['sourceId'], names[row['entityKey']], row['period'], row['revisionPublishedOn'], row['value'], item['snapshotId']))
            else:
                late = end is not None and row['revisionPublishedOn'] > end
                counts['postOutcomeRevisions' if late else 'afterDecisionRevisions'] += 1
                left_out.append({'snapshotId': item['snapshotId'], 'sourceId': item['sourceId'], 'entityKey': row['entityKey'], 'period': row['period'], 'revisionPublishedOn': row['revisionPublishedOn'],
                                 'reason': 'post_outcome_revision' if late else 'published_after_decision'})
    panel = {}
    for place in {row[:3] for row in usable}:
        news = [row for row in usable if row[:3] == place]
        day = date.fromisoformat(now)
        while not any(row[3] == day.isoformat() for row in news):
            day -= timedelta(days=1)
        said = [row for row in news if row[3] == day.isoformat()]
        values = {None if row[4] is None else F(row[4]) for row in said}
        only = values.pop() if len(values) == 1 else 'more than one'
        counts['supersededRevisions'] += len(news) - len(said)
        panel[place] = {'value': None if only == 'more than one' else fraction(only), 'revisionPublishedOn': day.isoformat(), 'snapshotIds': sorted({row[5] for row in said}),
                        'status': 'conflicting_revisions' if only == 'more than one' else 'reported_missing' if only is None else 'observed', 'inUniverse': place[1] in data['universe']}
    sources = []
    for source in sorted({item['sourceId'] for item in data['snapshots']}):
        admitted = sum(row['sourceId'] == source and row['status'] == 'admitted' for row in sets)
        periods = {place[2] for place in panel if place[0] == source}
        filled = [(asset, period) for asset in data['universe'] for period in periods if panel.get((source, asset, period), {}).get('value') is not None]
        places = len(data['universe']) * len(periods)
        sources.append({'sourceId': source, 'status': 'admitted_snapshots' if admitted else 'no_admitted_snapshots', 'admittedSnapshots': admitted, 'periods': len(periods),
                        'coverage': fraction(F(len({asset for asset, _ in filled}), len(data['universe']))), 'missingness': fraction(1 - F(len(filled), places)) if places else None,
                        'unmappedEntityKeys': sorted(unknown.get(source, [])), 'outOfUniverseAssets': sorted({place[1] for place in panel if place[0] == source and place[1] not in data['universe']})})
    return sets, panel, sources, left_out, counts


def belongs(data, out):
    some = any(row['status'] == 'admitted' for row in out['snapshots'])
    return (out['computationStatus'] == ('computed_provisional' if some else 'unavailable_no_admitted_snapshots') and (out['decisionDate'], out['outcomeDate']) == (data['decisionDate'], data['outcomeDate'])
            and out['postOutcomeCheck'] == ('not_declared' if data['outcomeDate'] is None else 'declared')
            and (out['federatedPooling'], out['privacyFindings']) == ('unavailable_requires_reviewed_protocol', 'not_run'))


def compare(data, out):
    checks, (sets, panel, sources, left_out, counts) = {name: [] for name in GROUPS}, expected(data)
    for name, said, mine in (('admission', out['snapshots'], sets), ('source', out['sources'], sources)):
        checks[name].append(len(said) == len(mine))
        checks[name] += [row.get(key) == value for row, own in zip(said, mine) for key, value in own.items()]
    places = [(row['sourceId'], row['assetId'], row['period']) for row in out['panel']]
    checks['value'].append(places == sorted(panel))
    for place, row in zip(places, out['panel']):
        checks['value'] += [row[key] == panel.get(place, {}).get(key, 'nothing') for key in ('value', 'revisionPublishedOn', 'snapshotIds', 'status', 'inUniverse')]
    checks['exclusion'] += [out['excludedRevisions'] == left_out, *(out['revisionCounts'].get(key) == value for key, value in counts.items())]
    return checks


def grid_input(base, grid, collection, setting):
    start = date.fromisoformat(grid['start'])
    at = lambda day: None if day is None else (start + timedelta(days=day)).isoformat()
    return {**copy.deepcopy(base), 'decisionDate': at(setting['decisionDay']), 'outcomeDate': at(setting['outcomeDay']), 'universe': [f'COMPANY-{n}' for n in setting['listed']],
            'entityMap': [{'entityKey': f'name-{n}', 'assetId': f'COMPANY-{(n * 4) % grid["companies"]}'} for n in range(grid['names'])],
            'licences': [{'licenceId': f'licence-{n}', 'sourceId': source, 'permittedUses': list(uses), 'coverageStart': at(first), 'coverageEnd': at(last), 'expiresOn': at(till)}
                         for n, (source, uses, first, last, till) in enumerate(grid['licences'])],
            'snapshots': [{'snapshotId': f'set-{k}', 'sourceId': source, 'licenceId': None if licence is None else f'licence-{licence}', 'collectedAt': at(day), 'use': use,
                           'observations': [{'entityKey': f'name-{name}', 'period': grid['periods'][period], 'value': value, 'revisionPublishedOn': at(day - before)} for name, period, value, before in rows]}
                          for k, (source, licence, day, use, rows) in enumerate(collection['sets'])]}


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


def unordered(out):
    """An answer without the order in which the data sets were given."""
    key = lambda row: sorted(map(str, row.items()))
    return {**{k: v for k, v in out.items() if k != 'configurationSha256'}, 'snapshots': sorted(out['snapshots'], key=key), 'excludedRevisions': sorted(out['excludedRevisions'], key=key)}


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    refused = {case['id'] for case in spec['cases'] if any(check['path'] in ('errorCode', 'code') for check in case['checks'])}
    executions = [(case['input'], observed[case['id']]) for case in spec['cases'] if case['id'] not in refused]
    order = later = with_later = points = 0
    for parts in product(grid['collections'], grid['settings']):
        data = grid_input(base, grid, *parts)
        out = run(data)
        executions.append((data, out))
        points += 1
        # An answer without a panel is never right here.
        turned = run({**data, **{key: data[key][::-1] for key in ('licences', 'entityMap', 'universe')}, 'snapshots': [{**item, 'observations': item['observations'][::-1]} for item in data['snapshots'][::-1]]})
        order += 'panel' not in out or 'panel' not in turned or unordered(turned) != unordered(out)
        late = lambda row: row['revisionPublishedOn'] > data['decisionDate']
        other = [{**item, 'observations': [{**row, 'value': '77777'} if late(row) else row for row in item['observations']]} for item in data['snapshots']]
        if other != data['snapshots']:
            with_later += 1
            changed = run({**data, 'snapshots': other})
            later += 'panel' not in out or any(changed.get(key) != out[key] for key in ('panel', 'sources', 'revisionCounts'))
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    status, wrong, compared = 0, dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0)
    computed = sets = admitted = values = 0
    for data, out in executions:
        if 'panel' not in out:
            status += 1
            continue
        status += not belongs(data, out)
        computed += 1
        sets += len(out['snapshots'])
        admitted += sum(not admission(item, data)[0] for item in data['snapshots'])
        values += len(out['panel'])
        for name, agreements in compare(data, out).items():
            wrong[name] += agreements.count(False)
            compared[name] += len(agreements)
    return [
        metric('status-mismatch-count', status, 'executions', len(executions)),
        *[metric(f'{group}-mismatch-count', wrong[group], 'fields', compared[group]) for group in GROUPS],
        metric('list-order-mismatch-count', order, 'executions', points),
        metric('later-value-mismatch-count', later, 'executions', with_later),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('data-set-count', sets, 'data sets'),
        metric('admitted-data-set-count', admitted, 'data sets'),
        metric('panel-value-count', values, 'values'),
        unavailable('holdout-error-improvement', 'squared units of the target'),
        unavailable('net-return-after-costs', 'fraction'),
    ]
