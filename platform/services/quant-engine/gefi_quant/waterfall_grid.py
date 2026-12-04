"""GF-M35 follow-up: exit-value grid, exact breakpoints, segment slopes and continuity.

Calls Session 03's unchanged ``waterfall-1.0.0`` ``distribute_waterfall`` at every grid
point and every bisection probe, using its exact (pre-rounding) payouts. Nothing here
re-allocates proceeds, interpolates across elections or smooths a jump.
"""
import copy
from fractions import Fraction as F
from .cash import NumericalError, amount, integer
from .reference_common import fields, ratio, metadata, blocked
from .waterfall import distribute_waterfall

VERSION = 'waterfall-grid-1.0.0'
MAX_POINTS = 500
MAX_BISECTIONS = 64
RULES = ('elective', 'automatic_optimal')


def _fraction(value):
    return F(int(value['numerator']), int(value['denominator']))


def _grid(grid):
    fields(grid, 'startMinor endMinor stepMinor', 'grid')
    start, end, step = (amount(grid[k], 'grid.' + k) for k in ('startMinor', 'endMinor', 'stepMinor'))
    if start < 0:
        raise NumericalError('NEGATIVE_DOMAIN', 'grid.startMinor')
    if step <= 0 or end <= start:
        raise NumericalError('GRID_RANGE', 'grid')
    if (end - start) % step:
        raise NumericalError('GRID_STEP_ALIGNMENT', 'grid.stepMinor')
    if (end - start) // step + 1 > MAX_POINTS:
        raise NumericalError('GRID_POINT_LIMIT', 'grid')
    return list(range(start, end + 1, step))


def _regimes(result, terms):
    """Per-class regime of the marginal minor unit at this proceeds value.

    A preference is 'receiving' while unpaid in the most senior unpaid tier and 'waiting'
    behind it; the residual pool opens only once every retained preference is paid; a
    participating class at its total cap is 'cap_reached'. Equality (claim met, cap met)
    belongs to the regime on the right, so an integer kink yields one bracket.
    """
    rows = result['classes']
    pay = {r['classId']: _fraction(r['payoutExactMinor']) for r in rows}
    owed = {r['classId'] for r in rows
            if r['election'] == 'preference' and pay[r['classId']] < int(r['preferenceClaimMinor'])}
    marginal = min((terms[k]['seniority'] for k in owed), default=None)
    labels = {}
    for r in rows:
        key, term = r['classId'], terms[r['classId']]
        if r['election'] != 'preference':
            labels[key] = 'residual_waiting' if owed else 'residual_receiving'
        elif key in owed:
            labels[key] = 'preference_receiving' if term['seniority'] == marginal else 'preference_waiting'
        elif owed or term['kind'] == 'non_participating':
            labels[key] = 'preference_paid'
        elif r['participationCapMinor'] is not None and pay[key] >= int(r['participationCapMinor']):
            labels[key] = 'cap_reached'
        else:
            labels[key] = 'participating'
    return pay, labels


class _Probe:
    """Cached slice-1 evaluations at integer proceeds; failures are retained, not dropped."""

    def __init__(self, template, terms):
        self.template, self.terms = template, terms
        self.points, self.exact, self.sig = {}, {}, {}

    def __call__(self, p):
        if p in self.points:
            return self.points[p]
        config = copy.deepcopy(self.template)
        config['proceedsMinor'] = str(p)
        try:
            result = distribute_waterfall(config)
        except NumericalError as error:
            self.points[p] = {'proceedsMinor': str(p), 'status': 'failed', 'code': error.code, 'field': error.field}
            self.sig[p] = ('failed', error.code)
            return self.points[p]
        pay, labels = _regimes(result, self.terms)
        self.exact[p] = pay
        self.sig[p] = tuple(sorted((r['classId'], r['election'], labels[r['classId']]) for r in result['classes']))
        self.points[p] = {
            'proceedsMinor': str(p), 'status': 'computed',
            'classes': [{'classId': r['classId'], 'election': r['election'], 'regime': labels[r['classId']],
                         'payoutExactMinor': r['payoutExactMinor'], 'payoutMinor': r['payoutMinor']}
                        for r in result['classes']],
            'conservationResidualMinor': result['conservationResidualMinor'],
            'exactConservationResidualMinor': result['exactConservationResidualMinor'],
        }
        return self.points[p]

    def failed(self, *ps):
        return any(self(p)['status'] != 'computed' for p in ps)

    def on_line(self, a, b, x):
        """Exact check that the payout at x lies on the chord between a and b, every class."""
        if self.failed(a, b, x):
            return True
        ea, eb, ex = self.exact[a], self.exact[b], self.exact[x]
        return all(ex[k] * (b - a) == ea[k] * (b - x) + eb[k] * (x - a) for k in ea)


def _search(probe, a, b, depth, limit, found):
    """Integer bisection: split while the regime differs or the midpoint leaves the chord."""
    probe(a), probe(b)
    same = probe.sig[a] == probe.sig[b]
    if same and (b - a < 2 or probe.on_line(a, b, (a + b) // 2)):
        return
    if b - a <= 1:
        if not same:
            found.append((a, b, depth, 'located_one_minor_unit'))
        return
    if depth >= limit:
        found.append((a, b, depth, 'bisection_limit_reached'))
        return
    m = (a + b) // 2
    _search(probe, a, m, depth + 1, limit, found)
    _search(probe, m, b, depth + 1, limit, found)


def _side(point):
    if point['status'] != 'computed':
        return {'status': 'failed', 'code': point['code']}
    return {'status': 'computed', 'classes': [{k: r[k] for k in ('classId', 'election', 'regime')}
                                              for r in point['classes']]}


def _types(left, right):
    types = set()
    for l, r in zip(left['classes'], right['classes']):
        if l['election'] != r['election']:
            types.add('conversion_decision_change')
        if l['regime'] == 'preference_receiving' and r['regime'] != l['regime']:
            types.add('preference_exhausted')
        if r['regime'] == 'cap_reached' != l['regime']:
            types.add('cap_reached')
    if not types:
        types.add('regime_change' if left != right else 'slope_change')
    return sorted(types)


def _breakpoint(probe, a, b, depth, status, rule):
    left, right = probe.points[a], probe.points[b]
    record = {'bracket': {'loMinor': str(a), 'hiMinor': str(b)}, 'widthMinor': str(b - a),
              'searchStatus': status, 'bisections': depth, 'regimeLeft': _side(left), 'regimeRight': _side(right)}
    if probe.failed(a, b):
        return {**record, 'types': ['point_failure_boundary'], 'payoutJumpMinor': None,
                'continuity': 'not_assessed_point_failed'}
    jumps = {k: probe.exact[b][k] - probe.exact[a][k] for k in probe.exact[a]}
    types = _types(_side(left), _side(right))
    # Under the declared rules every class receives a nonnegative share of each marginal
    # minor unit, so a continuous payout moves by between 0 and 1 across a 1-unit bracket.
    if b - a > 1:
        continuity = 'not_assessed_bisection_limit'
    elif all(0 <= j <= 1 for j in jumps.values()):
        continuity = 'continuous_within_one_minor_unit'
    elif 'conversion_decision_change' in types and rule == 'elective':
        continuity = 'jump_at_elective_conversion'
    else:
        continuity = 'unexpected_discontinuity'
    return {**record, 'types': types, 'continuity': continuity,
            'payoutJumpMinor': [{'classId': k, 'jumpMinor': ratio(jumps[k])} for k in sorted(jumps)]}


def _segment(probe, s, e):
    record = {'startMinor': str(s), 'endMinor': str(e), 'regime': _side(probe.points[s])}
    if probe.failed(s, e):
        return {**record, 'slopeStatus': 'unavailable_point_failed', 'slopes': None, 'pointsVerified': 0}
    if s == e:
        return {**record, 'slopeStatus': 'unavailable_single_point', 'slopes': None, 'pointsVerified': 1}
    if e - s >= 2:
        probe((s + e) // 2)
    inside = sorted(p for p in probe.points if s <= p <= e)
    slopes = {k: (probe.exact[e][k] - probe.exact[s][k]) / (e - s) for k in probe.exact[s]}
    if any(probe.sig[p] != probe.sig[s] for p in inside):
        status = 'regime_not_constant_finding'
    elif not all(probe.on_line(s, e, p) for p in inside):
        status = 'not_affine_finding'
    else:
        status = 'computed_affine_verified'
    return {**record, 'slopeStatus': status, 'pointsVerified': len(inside),
            'slopes': [{'classId': k, 'slope': ratio(slopes[k])} for k in sorted(slopes)]}


def waterfall_grid(c):
    """Grid payouts, located breakpoints, segment slopes and continuity labels."""
    fields(c, 'waterfall grid breakpointSearch conversionRule requestedAssurance', 'waterfallGrid')
    meta = metadata(c, 'GF-M35', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    template = c['waterfall']
    if not isinstance(template, dict) or 'proceedsMinor' not in template or template['proceedsMinor'] is not None:
        raise NumericalError('GRID_TEMPLATE_PROCEEDS', 'waterfall.proceedsMinor')
    grid = _grid(c['grid'])
    fields(c['breakpointSearch'], 'maxBisections', 'breakpointSearch')
    limit = integer(c['breakpointSearch']['maxBisections'], 1, MAX_BISECTIONS, 'breakpointSearch.maxBisections')
    if c['conversionRule'] not in RULES:
        raise NumericalError('CONVERSION_RULE_POLICY', 'conversionRule')
    # Zero proceeds admits exactly one stable election profile, so any error here is a
    # template error from slice 1 itself and is raised unchanged.
    base = distribute_waterfall({**template, 'proceedsMinor': '0'})
    terms = {r['id']: {'kind': r['kind'], 'seniority': r['seniority']} for r in template['classes']}
    probe = _Probe(template, terms)
    points = [probe(p) for p in grid]
    found = []
    for a, b in zip(grid, grid[1:]):
        _search(probe, a, b, 0, limit, found)
    breakpoints = [_breakpoint(probe, *f, c['conversionRule']) for f in found]
    edges = [grid[0]] + [p for a, b, *_ in found for p in (a, b)] + [grid[-1]]
    segments = [_segment(probe, s, e) for s, e in zip(edges[::2], edges[1::2])]
    findings = ([{'kind': 'point_failed', 'proceedsMinor': p['proceedsMinor'], 'code': p['code']}
                 for p in probe.points.values() if p['status'] != 'computed']
                + [{'kind': b['continuity'], 'bracket': b['bracket']} for b in breakpoints
                   if b['continuity'] == 'unexpected_discontinuity']
                + [{'kind': s['slopeStatus'], 'startMinor': s['startMinor'], 'endMinor': s['endMinor']}
                   for s in segments if s['slopeStatus'].endswith('_finding')])
    currency = template['currency']
    return {
        **meta,
        'computationStatus': 'computed_provisional' if all(p['status'] == 'computed' for p in points)
        else 'partial_points_failed',
        'baseModelVersion': base['modelVersion'],
        'conversionRule': c['conversionRule'],
        'currency': currency, 'minorDigits': template['minorDigits'],
        'grid': {'startMinor': str(grid[0]), 'endMinor': str(grid[-1]),
                 'stepMinor': str(grid[1] - grid[0]), 'pointCount': len(grid)},
        'maxBisections': limit,
        'points': points,
        'breakpoints': breakpoints,
        'segments': segments,
        'findings': findings,
        'slice1Evaluations': len(probe.points),
        'units': {
            'proceeds': f'{currency} integer minor units (10^-{template["minorDigits"]} {currency})',
            'payoutExactMinor': f'{currency} exact rational minor units before slice-1 rounding',
            'payoutMinor': f'{currency} integer minor units after slice-1 largest-remainder rounding',
            'slope': 'class payout minor units per proceeds minor unit, exact dimensionless ratio',
            'jumpMinor': f'{currency} exact rational minor units, payout(hi) - payout(lo)',
            'bracket': 'closed proceeds interval [lo, hi] in integer minor units containing the breakpoint',
        },
    }
