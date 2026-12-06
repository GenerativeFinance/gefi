"""GF-M05 physical commodity flows: as-of revisions, voyage deduplication, explicit units, visible coverage.

Supported subset: caller-declared corridors (load/discharge port sets),
observations from AIS, customs and satellite sources, ISO-week aggregation by
discharge time, exact unit conversion to one canonical unit per cargo class
(tonnes, barrels or MWh) and source-declared relative-error intervals. Weeks
below the declared AIS coverage floor return a null estimate: missing
coverage is never interpolated. Price impact is a separate, unavailable model.
"""
import re
from datetime import timedelta
from fractions import Fraction as F
from .cash import NumericalError
from .reference_common import fields, identity, metadata, blocked, integer
from .forecast_common import utc, number, rows, choice, text, mean, registration, evaluation_meta

VERSION = 'commodity-flows-1.0.0'
OBSERVED_VERSION = 'commodity-flows-1.1.0'
CANONICAL = ('tonnes', 'barrels', 'MWh')
DIMENSION = {'tonnes': 'mass', 'kg': 'mass', 'barrels': 'volume', 'm3': 'volume', 'MWh': 'energy', 'GWh': 'energy'}
# exact definitional same-dimension factors to canonical units
BUILT_IN = {('kg', 'tonnes'): F(1, 1000), ('m3', 'barrels'): 1 / F('0.158987294928'), ('GWh', 'MWh'): F(1000)}
SOURCE_PRIORITY = {'customs': 0, 'ais': 1, 'satellite': 2}


def iso_week(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]{4}-W(0[1-9]|[1-4][0-9]|5[0-3])', value):
        raise NumericalError('INVALID_WEEK', field)
    return value


def week_of(when):
    y, w, _ = when.isocalendar()
    return '%04d-W%02d' % (y, w)


def converter(canonical, conversions):
    declared = {}
    for i, x in enumerate(rows(conversions, 'conversions', 200)):
        fields(x, 'cargoClass fromUnit toUnit factor sourceId', f'conversions.{i}')
        identity(x['cargoClass'], f'conversions.{i}.cargoClass'); identity(x['sourceId'], f'conversions.{i}.sourceId')
        if x['fromUnit'] not in DIMENSION or x['toUnit'] != canonical.get(x['cargoClass']):
            raise NumericalError('UNSUPPORTED_UNIT', f'conversions.{i}')
        key = (x['cargoClass'], x['fromUnit'])
        if key in declared:
            raise NumericalError('DUPLICATE_CONVERSION', f'conversions.{i}')
        declared[key] = (number(x['factor'], f'conversions.{i}.factor', F(1, 10 ** 9), F(10 ** 9)), x['sourceId'])

    def convert(cargo, unit, quantity, field):
        target = canonical[cargo]
        if unit not in DIMENSION:
            raise NumericalError('UNSUPPORTED_UNIT', field)
        if unit == target:
            return quantity, 'identity'
        if (cargo, unit) in declared:
            factor, source = declared[(cargo, unit)]
            return quantity * factor, 'declared:' + source
        if (unit, target) in BUILT_IN:
            return quantity * BUILT_IN[(unit, target)], 'definitional'
        if DIMENSION.get(unit) != DIMENSION[target]:
            raise NumericalError('CROSS_DIMENSION_CONVERSION_UNDECLARED', field)
        raise NumericalError('UNIT_CONVERSION_UNDECLARED', field)
    return convert


def estimate_flows(c):
    return _estimate_flows(c, VERSION)


def estimate_flows_v1_1(c):
    return _estimate_flows(c, OBSERVED_VERSION)


def _estimate_flows(c, version):
    observed_only = version == OBSERVED_VERSION
    fields(c, 'asOf canonicalUnits conversions corridors observations coverage weeks minCoverage overlapToleranceHours requestedAssurance', 'flows')
    meta = metadata(c, 'GF-M05', version)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    as_of = utc(c['asOf'], 'asOf')
    if not isinstance(c['canonicalUnits'], dict) or not 1 <= len(c['canonicalUnits']) <= 20:
        raise NumericalError('INPUT_FIELDS', 'canonicalUnits')
    for cargo, unit in c['canonicalUnits'].items():
        identity(cargo, 'canonicalUnits'); choice(unit, CANONICAL, 'canonicalUnits.' + cargo)
    convert = converter(c['canonicalUnits'], c['conversions'])
    lanes = {}
    corridor_ids = []
    for i, k in enumerate(rows(c['corridors'], 'corridors', 100, 1)):
        fields(k, 'id loadPorts dischargePorts', f'corridors.{i}')
        corridor_ids.append(identity(k['id'], f'corridors.{i}.id'))
        for a in rows(k['loadPorts'], f'corridors.{i}.loadPorts', 100, 1):
            for b in rows(k['dischargePorts'], f'corridors.{i}.dischargePorts', 100, 1):
                if (identity(a), identity(b)) in lanes:
                    raise NumericalError('OVERLAPPING_CORRIDOR', f'corridors.{i}')
                lanes[(a, b)] = k['id']
    if len(set(corridor_ids)) != len(corridor_ids):
        raise NumericalError('DUPLICATE_CORRIDOR', 'corridors')
    weeks = [iso_week(w, f'weeks.{i}') for i, w in enumerate(rows(c['weeks'], 'weeks', 520, 1))]
    floor = number(c['minCoverage'], 'minCoverage', 0, 1)
    tolerance = timedelta(hours=integer(c['overlapToleranceHours'], 0, 240, 'overlapToleranceHours'))
    cover = {}
    for i, x in enumerate(rows(c['coverage'], 'coverage', 52000)):
        fields(x, 'corridorId week fraction', f'coverage.{i}')
        key = (x['corridorId'], iso_week(x['week'], f'coverage.{i}.week'))
        if x['corridorId'] not in corridor_ids or key in cover:
            raise NumericalError('COVERAGE_KEY', f'coverage.{i}')
        cover[key] = number(x['fraction'], f'coverage.{i}.fraction', 0, 1)
    # 1. as-of visibility and revision chains
    records, counts = {}, {'notYetReceived': 0, 'supersededRevisions': 0, 'unmappedLane': 0, 'mergedDuplicates': 0}
    for i, o in enumerate(rows(c['observations'], 'observations', 100000)):
        fields(o, 'recordId sourceId sourceType vesselId loadPort dischargePort departedAt arrivedAt cargoClass quantity unit revisionOf receivedAt relativeError', f'observations.{i}')
        rid = identity(o['recordId'], f'observations.{i}.recordId')
        if rid in records:
            raise NumericalError('DUPLICATE_RECORD', f'observations.{i}.recordId')
        choice(o['sourceType'], SOURCE_PRIORITY, f'observations.{i}.sourceType')
        for k in ('sourceId', 'vesselId', 'loadPort', 'dischargePort'):
            identity(o[k], f'observations.{i}.{k}')
        if o['cargoClass'] not in c['canonicalUnits']:
            raise NumericalError('UNDECLARED_CARGO_CLASS', f'observations.{i}.cargoClass')
        dep, arr, got = (utc(o[k], f'observations.{i}.{k}') for k in ('departedAt', 'arrivedAt', 'receivedAt'))
        if arr < dep:
            raise NumericalError('VOYAGE_ORDER', f'observations.{i}')
        if got < arr and o['sourceType'] == 'customs':
            raise NumericalError('CUSTOMS_BEFORE_ARRIVAL', f'observations.{i}.receivedAt')
        quantity = number(o['quantity'], f'observations.{i}.quantity', 0, 10 ** 12)
        canonical, method = convert(o['cargoClass'], o['unit'], quantity, f'observations.{i}.unit')
        records[rid] = dict(o, dep=dep, arr=arr, got=got, q=canonical, method=method,
                            err=number(o['relativeError'], f'observations.{i}.relativeError', 0, 1))
    for rid, o in records.items():
        if o['revisionOf'] is not None:
            parent = records.get(o['revisionOf'])
            if parent is None or parent['got'] >= o['got'] or parent['vesselId'] != o['vesselId']:
                raise NumericalError('REVISION_CHAIN', rid)
    children = {}
    for rid, o in records.items():
        if o['revisionOf'] is not None:
            children.setdefault(o['revisionOf'], []).append(rid)
    if any(len(v) > 1 for v in children.values()):
        raise NumericalError('REVISION_FORK', 'revisionOf')
    visible = []
    if observed_only:
        counts['provisionalArrival'] = 0
    eligible = {rid for rid, o in records.items()
                if o['got'] <= as_of and (not observed_only or o['got'] >= o['arr'])}
    for rid, o in records.items():
        if o['got'] > as_of:
            counts['notYetReceived'] += 1
            continue
        if rid not in eligible:
            counts['provisionalArrival'] += 1
            continue
        child = children.get(rid, [None])[0]
        if child in eligible:
            counts['supersededRevisions'] += 1
            continue
        lane = lanes.get((o['loadPort'], o['dischargePort']))
        if lane is None:
            counts['unmappedLane'] += 1
            continue
        visible.append(dict(o, corridor=lane))
    # 2. voyage deduplication: same vessel, corridor, cargo and overlapping windows
    visible.sort(key=lambda o: (o['vesselId'], o['corridor'], o['cargoClass'], o['dep'], o['recordId']))
    voyages = []
    for o in visible:
        last = voyages[-1] if voyages else None
        if last and (last['vesselId'], last['corridor'], last['cargoClass']) == (o['vesselId'], o['corridor'], o['cargoClass']) \
                and o['dep'] <= last['end'] + tolerance:
            last['members'].append(o); last['end'] = max(last['end'], o['arr'])
            counts['mergedDuplicates'] += 1
        else:
            voyages.append({'vesselId': o['vesselId'], 'corridor': o['corridor'], 'cargoClass': o['cargoClass'], 'end': o['arr'], 'members': [o]})
    chosen = []
    for v in voyages:
        best = min(v['members'], key=lambda o: (SOURCE_PRIORITY[o['sourceType']], -o['got'].timestamp(), o['recordId']))
        chosen.append({'voyageId': best['recordId'], 'corridor': v['corridor'], 'cargoClass': v['cargoClass'], 'week': week_of(best['arr']),
                       'quantity': best['q'], 'relativeError': best['err'], 'source': best['sourceType'], 'conversion': best['method'],
                       'mergedRecordIds': sorted(o['recordId'] for o in v['members'])})
    # 3. weekly corridor aggregation with visible coverage
    cells = []
    for corridor in corridor_ids:
        for w in weeks:
            fraction = cover.get((corridor, w), None if observed_only else F(0))
            coverage = ('coverage_unavailable' if fraction is None
                        else 'sufficient' if fraction >= floor else 'insufficient_coverage')
            for cargo in sorted(c['canonicalUnits']):
                inside = [v for v in chosen if v['corridor'] == corridor and v['week'] == w and v['cargoClass'] == cargo]
                observed = sum((v['quantity'] for v in inside), F(0))
                low = sum((v['quantity'] * (1 - v['relativeError']) for v in inside), F(0))
                high = sum((v['quantity'] * (1 + v['relativeError']) for v in inside), F(0))
                ok = coverage == 'sufficient'
                cells.append({'corridorId': corridor, 'week': w, 'cargoClass': cargo, 'unit': c['canonicalUnits'][cargo],
                              'coverage': text(fraction), 'coverageFlag': coverage,
                              'observedQuantity': text(observed), 'voyages': len(inside),
                              'estimate': text(observed) if ok else None,
                              'interval': {'lower': text(low), 'upper': text(high), 'method': 'linear sum of source-declared relative errors'} if ok else None})
    return {**meta, 'computationStatus': 'completed', 'asOf': c['asOf'], 'cells': cells, 'voyages': chosen, 'counts': counts,
            'priceImpact': {'status': 'unavailable', 'reason': 'SEPARATE_VERSIONED_MODEL_REQUIRED'},
            'limitations': ['estimate is the deduplicated observed flow; no coverage scaling or interpolation',
                            'source priority customs > ais > satellite, then latest receipt', 'no entity resolution beyond declared vessel ids']
                           + (['arrival must be confirmed by a record received on or after arrival',
                               'a missing coverage observation has no estimate'] if observed_only else [])}


def evaluate_flows(c):
    """Holdout ports/weeks: volume MAE, coverage share and revision magnitude; price impact kept separate."""
    fields(c, 'registration holdout unit rows', 'evaluation')
    fields(c['holdout'], 'ports fromWeek', 'holdout')
    ports = {identity(p) for p in rows(c['holdout']['ports'], 'holdout.ports', 100)}
    from_week = iso_week(c['holdout']['fromWeek'], 'holdout.fromWeek')
    choice(c['unit'], CANONICAL, 'unit')
    holdout = []
    for i, r in enumerate(rows(c['rows'], 'rows', 100000, 1)):
        fields(r, 'corridorId port week split estimate actual previousEstimate actualPublishedAt', f'rows.{i}')
        identity(r['corridorId']); identity(r['port'])
        week = iso_week(r['week'], f'rows.{i}.week')
        choice(r['split'], ('train', 'holdout'), f'rows.{i}.split')
        is_holdout = r['port'] in ports or week >= from_week
        if r['split'] == 'train' and is_holdout:
            raise NumericalError('HOLDOUT_LEAKAGE', f'rows.{i}')
        if r['split'] == 'holdout' and not is_holdout:
            raise NumericalError('HOLDOUT_UNDECLARED', f'rows.{i}')
        if r['split'] == 'holdout':
            holdout.append({'corridor': r['corridorId'], 'published': utc(r['actualPublishedAt'], f'rows.{i}.actualPublishedAt'),
                            'e': None if r['estimate'] is None else number(r['estimate'], f'rows.{i}.estimate', 0),
                            'a': number(r['actual'], f'rows.{i}.actual', 0),
                            'p': None if r['previousEstimate'] is None else number(r['previousEstimate'], f'rows.{i}.previousEstimate', 0)})
    if not holdout:
        raise NumericalError('SPLIT_REQUIRED', 'rows.split')
    registration(c['registration'], [h['published'] for h in holdout])

    def summary(group):
        est = [h for h in group if h['e'] is not None]
        rev = [abs(h['e'] - h['p']) for h in est if h['p'] is not None]
        return {'cells': len(group), 'estimated': len(est), 'coverageShare': text(F(len(est), len(group))),
                'volumeMae': text(mean(abs(h['e'] - h['a']) for h in est)), 'meanRevisionMagnitude': text(mean(rev))}

    return {**evaluation_meta('GF-M05', 'commodity-flows-evaluation-1.0.0'), 'registrationId': c['registration']['id'], 'unit': c['unit'],
            'overall': summary(holdout),
            'byCorridor': {k: summary([h for h in holdout if h['corridor'] == k]) for k in sorted({h['corridor'] for h in holdout})},
            'priceImpact': {'status': 'unavailable', 'reason': 'SEPARATE_VERSIONED_MODEL_REQUIRED'}}
