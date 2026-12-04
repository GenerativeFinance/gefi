"""GF-M35 slice 3: breakpoint errors, class recoveries and per-point invariant checks.

Runs Session 04's unchanged ``waterfall-grid-1.0.0`` (which calls Session 03's unchanged
``waterfall-1.0.0`` at every point) and compares it with caller-declared, independently
solved breakpoints. Adds exact class recoveries and recovery multiples per grid point and
re-checks, from the returned payouts, conservation, nonnegativity, permitted caps and
claims, rounding distance, order-independent tie handling and marginal conservation of
segment slopes. Checks are numerical observations only; ``experimentStatus`` stays
``not_run`` and nothing here is a statistical result.
"""
import copy
from fractions import Fraction as F
from .cash import NumericalError, amount
from .reference_common import fields, identity, nonnegative, ratio, metadata, blocked
from .waterfall import distribute_waterfall
from .waterfall_grid import waterfall_grid

VERSION = 'waterfall-checks-1.0.0'
MAX_DECLARED = 100
TYPES = ('preference_exhausted', 'cap_reached', 'conversion_decision_change', 'regime_change', 'slope_change')
GRID_FIELDS = ('waterfall', 'grid', 'breakpointSearch', 'conversionRule')


def _fraction(value):
    return F(int(value['numerator']), int(value['denominator']))


def _rational(value, field):
    """Exact nonnegative rational {numerator, denominator} of integer minor-unit strings."""
    if not isinstance(value, dict) or set(value) != {'numerator', 'denominator'}:
        raise NumericalError('INVALID_RATIO', field)
    numerator = nonnegative(value['numerator'], field + '.numerator')
    denominator = amount(value['denominator'], field + '.denominator')
    if denominator <= 0:
        raise NumericalError('INVALID_RATIO', field + '.denominator')
    return F(numerator, denominator)


def _declared(rows):
    if not isinstance(rows, list) or len(rows) > MAX_DECLARED:
        raise NumericalError('DECLARED_BREAKPOINT_LIMIT', 'declaredBreakpoints')
    out, seen = [], set()
    for i, row in enumerate(rows):
        fields(row, 'id proceedsMinor type', f'declaredBreakpoints.{i}')
        key = identity(row['id'], f'declaredBreakpoints.{i}.id')
        if key in seen:
            raise NumericalError('DUPLICATE_BREAKPOINT', key)
        seen.add(key)
        if row['type'] not in TYPES:
            raise NumericalError('BREAKPOINT_TYPE', f'declaredBreakpoints.{i}.type')
        out.append({'id': key, 'type': row['type'], 'x': _rational(row['proceedsMinor'], f'declaredBreakpoints.{i}.proceedsMinor')})
    return sorted(out, key=lambda d: (d['x'], d['id']))


def _match(declared, located, start, end, tolerance, failures):
    """Nearest unused located bracket of the declared type; error bound = farthest bracket end.

    Without a candidate the declared breakpoint is 'not_located', unless some slice-1
    evaluation failed, in which case it may lie in the failed region: 'unavailable_point_failed'.
    """
    used, results = set(), []
    empty = {'bracket': None, 'searchStatus': None, 'distanceMinor': None, 'errorBoundMinor': None}
    for d in declared:
        record = {'id': d['id'], 'type': d['type'], 'declaredProceedsMinor': ratio(d['x'])}
        if not start <= d['x'] <= end:
            results.append({**record, 'status': 'unavailable_outside_grid', **empty})
            continue
        options = []
        for i, b in enumerate(located):
            lo, hi = int(b['bracket']['loMinor']), int(b['bracket']['hiMinor'])
            if d['type'] in b['types'] and (i, d['type']) not in used:
                distance = max(lo - d['x'], d['x'] - hi, F(0))
                options.append((distance, max(d['x'] - lo, hi - d['x']), lo, i))
        if not options:
            results.append({**record, 'status': 'unavailable_point_failed' if failures else 'not_located', **empty})
            continue
        distance, bound, _, i = min(options)
        used.add((i, d['type']))
        b = located[i]
        if bound <= tolerance:
            status = 'within_tolerance'
        elif distance == 0 and b['searchStatus'] == 'bisection_limit_reached':
            status = 'not_resolved_bisection_limit'
        else:
            status = 'outside_tolerance'
        results.append({**record, 'status': status, 'bracket': b['bracket'], 'searchStatus': b['searchStatus'],
                        'distanceMinor': ratio(distance), 'errorBoundMinor': ratio(bound)})
    return results, {i for i, _ in used}


def _recoveries(point, invested):
    if point['status'] != 'computed':
        return {'proceedsMinor': point['proceedsMinor'], 'status': 'unavailable_point_failed', 'classes': None}
    rows = []
    for r in point['classes']:
        capital = invested[r['classId']]
        rows.append({'classId': r['classId'], 'election': r['election'], 'recoveryExactMinor': r['payoutExactMinor'],
                     'recoveryMinor': r['payoutMinor'],
                     'recoveryMultiple': ratio(_fraction(r['payoutExactMinor']) / capital) if capital else None,
                     'recoveryMultipleStatus': 'computed' if capital else 'not_applicable_no_invested_capital'})
    return {'proceedsMinor': point['proceedsMinor'], 'status': 'computed', 'classes': rows}


def _invariants(point, template, limits):
    """Re-check one grid point from its returned payouts; violations are listed, not repaired."""
    p = int(point['proceedsMinor'])
    if point['status'] != 'computed':
        return {'proceedsMinor': str(p), 'status': 'unavailable_point_failed', 'violations': None}
    rows = point['classes']
    exact = {r['classId']: _fraction(r['payoutExactMinor']) for r in rows}
    rounded = {r['classId']: int(r['payoutMinor']) for r in rows}
    violations = []
    if sum(exact.values()) != p:
        violations.append({'check': 'exact_conservation', 'classId': None})
    if sum(rounded.values()) != p:
        violations.append({'check': 'rounded_conservation', 'classId': None})
    for r in rows:
        key, limit = r['classId'], limits[r['classId']]
        if exact[key] < 0 or rounded[key] < 0:
            violations.append({'check': 'nonnegative', 'classId': key})
        if abs(rounded[key] - exact[key]) >= 1:
            violations.append({'check': 'rounding_within_one_minor_unit', 'classId': key})
        if r['election'] == 'preference' and limit is not None and max(exact[key], rounded[key]) > limit:
            violations.append({'check': 'permitted_cap_or_claim', 'classId': key})
    # Tie handling must not depend on input order: reverse the class list and compare.
    config = copy.deepcopy(template)
    config['proceedsMinor'] = str(p)
    config['classes'] = config['classes'][::-1]
    try:
        again = {r['classId']: (r['election'], _fraction(r['payoutExactMinor']), int(r['payoutMinor']))
                 for r in distribute_waterfall(config)['classes']}
    except NumericalError:
        again = None
    if again != {r['classId']: (r['election'], exact[r['classId']], rounded[r['classId']]) for r in rows}:
        violations.append({'check': 'order_independent_tie_handling', 'classId': None})
    return {'proceedsMinor': str(p), 'status': 'violations_found' if violations else 'all_satisfied',
            'violations': violations}


def _marginal(segment):
    """Each computed segment must split every marginal unit: slopes in [0, 1] summing to 1."""
    if segment['slopes'] is None:
        return None
    slopes = [_fraction(s['slope']) for s in segment['slopes']]
    ok = sum(slopes) == 1 and all(0 <= s <= 1 for s in slopes)
    return {'startMinor': segment['startMinor'], 'endMinor': segment['endMinor'],
            'status': 'satisfied' if ok else 'violated'}


def _count(items, key):
    counts = {}
    for item in items:
        counts[item[key]] = counts.get(item[key], 0) + 1
    return dict(sorted(counts.items()))


def check_waterfall(c):
    """Breakpoint errors against declared solutions, recoveries and invariant checks."""
    fields(c, 'waterfall grid breakpointSearch conversionRule declaredBreakpoints breakpointToleranceMinor '
              'requestedAssurance', 'waterfallChecks')
    meta = metadata(c, 'GF-M35', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    declared = _declared(c['declaredBreakpoints'])
    tolerance = nonnegative(c['breakpointToleranceMinor'], 'breakpointToleranceMinor')
    grid = waterfall_grid({**{k: c[k] for k in GRID_FIELDS}, 'requestedAssurance': 'none'})
    template = c['waterfall']
    base = distribute_waterfall({**template, 'proceedsMinor': '0'})
    kinds = {t['id']: t['kind'] for t in template['classes']}
    # A retained preference may not exceed its total cap (participating) or its claim
    # (non-participating); uncapped participating classes and common have no ceiling.
    limits = {r['classId']: int(r['participationCapMinor']) if r['participationCapMinor'] is not None
              else int(r['preferenceClaimMinor']) if kinds[r['classId']] == 'non_participating' else None
              for r in base['classes']}
    invested = {t['id']: int(t['investedMinor']) for t in template['classes']}
    start, end = int(grid['grid']['startMinor']), int(grid['grid']['endMinor'])
    located = grid['breakpoints']
    failures = any(f['kind'] == 'point_failed' for f in grid['findings'])
    matches, used = _match(declared, located, start, end, tolerance, failures)
    unexpected = [{'bracket': b['bracket'], 'types': b['types']} for i, b in enumerate(located)
                  if i not in used and b['types'] != ['point_failure_boundary']]
    invariants = [_invariants(p, template, limits) for p in grid['points']]
    marginal = [m for m in map(_marginal, grid['segments']) if m is not None]
    continuity = _count(located, 'continuity')
    violated = (any(i['status'] == 'violations_found' for i in invariants)
                or any(m['status'] == 'violated' for m in marginal)
                or any(m['status'] in ('outside_tolerance', 'not_located') for m in matches)
                or bool(unexpected) or any(f['kind'] != 'point_failed' for f in grid['findings']))
    incomplete = (grid['computationStatus'] != 'computed_provisional'
                  or any(m['status'].startswith(('unavailable', 'not_resolved')) for m in matches)
                  or any(k.startswith('not_assessed') for k in continuity))
    currency = template['currency']
    return {
        **meta,
        'computationStatus': grid['computationStatus'],
        'checkOutcome': 'checks_violated' if violated else 'checks_incomplete' if incomplete
        else 'all_declared_checks_satisfied',
        'gridModelVersion': grid['modelVersion'], 'baseModelVersion': grid['baseModelVersion'],
        'conversionRule': c['conversionRule'], 'currency': currency, 'minorDigits': template['minorDigits'],
        'grid': grid['grid'],
        'breakpointToleranceMinor': str(tolerance),
        'breakpointErrors': matches,
        'unexpectedBreakpoints': unexpected,
        'continuityCounts': continuity,
        'recoveries': [_recoveries(p, invested) for p in grid['points']],
        'invariantChecks': invariants,
        'marginalConservation': marginal,
        'gridFindings': grid['findings'],
        'summary': {
            'declaredBreakpoints': len(declared), 'breakpointStatusCounts': _count(matches, 'status'),
            'locatedBreakpoints': len(located), 'unexpectedBreakpoints': len(unexpected),
            'pointsChecked': sum(i['status'] != 'unavailable_point_failed' for i in invariants),
            'pointsWithViolations': sum(i['status'] == 'violations_found' for i in invariants),
            'segmentsMarginalViolated': sum(m['status'] == 'violated' for m in marginal),
        },
        'units': {
            'proceeds': f'{currency} integer minor units (10^-{template["minorDigits"]} {currency})',
            'declaredProceedsMinor': f'{currency} exact rational minor units, caller-declared hand solution',
            'distanceMinor': f'{currency} exact rational minor units from the declared value to the located bracket',
            'errorBoundMinor': f'{currency} exact rational minor units, farthest bracket end from the declared value',
            'recoveryExactMinor': f'{currency} exact rational minor units before slice-1 rounding',
            'recoveryMinor': f'{currency} integer minor units after slice-1 largest-remainder rounding',
            'recoveryMultiple': 'exact dimensionless ratio, exact payout / invested capital',
        },
    }
