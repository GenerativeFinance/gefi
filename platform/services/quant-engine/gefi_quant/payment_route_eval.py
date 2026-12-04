"""GF-M14 slice 3: route availability under declared partial outages, settlement-interval calibration and
selection latency.

Recommendation only: no payment is authorised, initiated or transmitted. Three replay helpers over
caller-supplied fixtures:
- `evaluate_route_availability` replays routing requests through the unchanged slice-1 router
  (`payment-router-1.0.0`) and removes feasible routes whose hops fall inside declared partial outages
  (by hop or provider and UTC window). It reports, by corridor, the share of requests with at least one
  feasible route, against the declared no-outage baseline.
- `evaluate_settlement_calibration` scores declared settlement intervals [earliest, latest] against
  observed settlement instants: interval coverage rate, early/late counts and the exact lateness beyond
  the interval, by corridor and pooled, against a declared upper-bound-only baseline.
- `measure_selection_latency` times `payment_router.recommend_route` with the shared
  `latency_probe.measure`. The numbers are environment-dependent wall-clock measurements, never
  conformance values or service-level objectives.
"""
from fractions import Fraction as F
from .reference_common import fields, decimal, identity, ratio, metadata, blocked, integer, NumericalError
from . import payment_router as pr
from . import latency_probe

VERSION = 'payment-route-eval-1.0.0'
MODEL = 'GF-M14'
MAX_CASES = 200
MAX_OUTAGES = 500
MAX_INTERVALS = 1000
MAX_LATENCY_ROUTERS = 50
TARGET_KINDS = ('hop', 'provider')
SETTLEMENT_BASELINES = ('upper_bound_only',)
UNITS = {'instants': 'UTC instants YYYY-MM-DDTHH:MM:SSZ', 'shares': 'exact {numerator, denominator} ratios of requests',
         'rates': 'exact {numerator, denominator} ratios of scored payments',
         'lateness': 'integer seconds beyond the declared latestSettlement (0 when not late)',
         'earliness': 'integer seconds before the declared earliestSettlement (0 when not early)',
         'width': 'integer seconds latestSettlement - earliestSettlement',
         'latency': latency_probe.UNITS['latency'], 'percentile': latency_probe.UNITS['percentile']}
RULES = {
    'routing': 'each availability case is routed by payment-router-1.0.0 unchanged (enumeration, fees, FX, quote '
               'validity, cut-offs, eligibility, liquidity and deadline rules as declared there)',
    'outageTarget': "targetKind 'hop' matches hopId; 'provider' matches the hop provider",
    'outageWindow': 'outage active on [startsAt, endsAt) UTC; endsAt > startsAt',
    'outageHit': 'a leg of a feasible route is affected when legStart < endsAt and legArrival >= startsAt (its '
                 'activity interval [legStart, legArrival] meets the window); a feasible route with any affected leg '
                 'becomes infeasible (declared_outage); routes already infeasible stay infeasible; outages never make '
                 'a route feasible',
    'chosenRoute': 'first remaining feasible route in the slice-1 ranking order of the case objective (ranking keys '
                   'do not depend on outages, so the order is unchanged)',
    'caseStatus': 'available if at least one feasible route; otherwise undetermined_search_truncated when the slice-1 '
                  'search was not exhaustive; otherwise unavailable',
    'availabilityShare': 'available cases / cases, per corridor and pooled; undetermined cases are counted in the '
                         'denominator and never counted as available',
    'availabilityBaseline': 'no_outage: the same cases routed with no outage applied',
    'outageUnknownTarget': 'an outage whose target matches no hop in any case -> OUTAGE_UNKNOWN_TARGET',
    'intervalPointInTime': 'an interval declared after its requestTime is withheld (declared_after_request), counted '
                           'and not scored',
    'intervalPosition': 'inside when earliest <= settledAt <= latest (both ends inclusive); early when settledAt < '
                        'earliest; late when settledAt > latest',
    'coverageRate': 'inside / scored; scored = current intervals with an observation',
    'latenessBeyondInterval': 'settledAt - latestSettlement in seconds for late payments, else 0',
    'nominalCoverage': 'optional caller-declared nominal coverage; coverageMinusNominal = coverageRate - nominal; no '
                       'threshold or pass/fail is inferred',
    'settlementBaseline': 'upper_bound_only: covered when settledAt <= latestSettlement (one-sided, the slice-1 '
                          'on-or-before rule); modelMinusBaseline = coverageRate - baselineCoverageRate',
    'selectionLatency': 'latency_probe.measure over payment_router.recommend_route on the declared routers, after '
                        'validating every router; reported as environment_dependent, never asserted',
    'ordering': 'cases, corridors, outages and payments by id; lateness lists ascending'}
LIMITATIONS = list(pr.LIMITATIONS) + [
    'Outages are caller-declared scenario inputs (hop or provider, UTC window); no live availability is observed.',
    'Settlement intervals and observed settlements are caller-supplied replay fixtures; coverage describes those '
    'fixtures only and is not a settlement guarantee, a calibrated probability or a delay model.',
    'Selection latency is a single-environment wall-clock measurement; it depends on machine, load and Python build '
    'and is not a service-level objective or a cross-machine comparison.']


def _err(code, field):
    raise NumericalError(code, field)


def _router(r, field):
    if not isinstance(r, dict) or r.get('requestedAssurance') != 'none':
        _err('ASSURANCE_POLICY', field + '.requestedAssurance')
    return pr._config(r)


def _outages(rows):
    if not isinstance(rows, list) or len(rows) > MAX_OUTAGES:
        _err('OUTAGE_COUNT', 'outages')
    out = []
    for i, o in enumerate(rows):
        f = f'outages[{i}]'
        fields(o, 'outageId targetKind target startsAt endsAt', f)
        if o['targetKind'] not in TARGET_KINDS:
            _err('OUTAGE_TARGET_KIND', f + '.targetKind')
        start, end = pr.instant(o['startsAt'], f + '.startsAt'), pr.instant(o['endsAt'], f + '.endsAt')
        if end <= start:
            _err('OUTAGE_WINDOW', f)
        out.append({'outageId': identity(o['outageId'], f + '.outageId'), 'kind': o['targetKind'],
                    'target': identity(o['target'], f + '.target'), 'start': start, 'end': end})
    if len({o['outageId'] for o in out}) != len(out):
        _err('DUPLICATE_OUTAGE_ID', 'outages.outageId')
    return sorted(out, key=lambda o: o['outageId'])


def _hits(route, outages):
    hits = []
    for leg in route['hops']:
        start, arrival = pr.instant(leg['startTime'], 'leg'), pr.instant(leg['arrivalTime'], 'leg')
        for o in outages:
            value = leg['hopId'] if o['kind'] == 'hop' else leg['provider']
            if value == o['target'] and start < o['end'] and arrival >= o['start']:
                hits.append({'hopId': leg['hopId'], 'outageId': o['outageId']})
    return hits


def _status(feasible, exhaustive):
    if feasible:
        return 'available'
    return 'unavailable' if exhaustive else 'undetermined_search_truncated'


def _share(rows, key):
    n = len(rows)
    counts = {s: sum(r[key] == s for r in rows) for s in ('available', 'unavailable', 'undetermined_search_truncated')}
    return {'available': counts['available'], 'unavailable': counts['unavailable'],
            'undetermined': counts['undetermined_search_truncated'],
            'availabilityShare': ratio(F(counts['available'], n)), '_share': F(counts['available'], n)}


def _summary(rows):
    model, base = _share(rows, 'statusUnderOutages'), _share(rows, 'statusWithoutOutages')
    diff = model.pop('_share') - base.pop('_share')
    return {'requests': len(rows), 'underOutages': model, 'noOutageBaseline': base,
            'modelMinusBaselineShare': ratio(diff),
            'casesLosingAllRoutes': sum(r['statusWithoutOutages'] == 'available' and r['statusUnderOutages'] != 'available'
                                        for r in rows),
            'casesRerouted': sum(r['rerouted'] for r in rows),
            'routesRemovedByOutages': sum(len(r['routesRemovedByOutages']) for r in rows)}


def evaluate_route_availability(c):
    """Share of replayed requests with at least one feasible route under declared partial outages, by corridor."""
    fields(c, 'cases outages requestedAssurance', 'routeAvailability')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if not isinstance(c['cases'], list) or not 1 <= len(c['cases']) <= MAX_CASES:
        _err('CASE_COUNT', 'cases')
    outages = _outages(c['outages'])
    parsed = []
    for i, case in enumerate(c['cases']):
        f = f'cases[{i}]'
        fields(case, 'caseId corridorId router', f)
        parsed.append((identity(case['caseId'], f + '.caseId'), identity(case['corridorId'], f + '.corridorId'),
                       _router(case['router'], f + '.router')))
    if len({p[0] for p in parsed}) != len(parsed):
        _err('DUPLICATE_CASE_ID', 'cases.caseId')
    targets = {('hop', h['hopId']) for _, _, cfg in parsed for h in cfg['hops']} | \
              {('provider', h['provider']) for _, _, cfg in parsed for h in cfg['hops']}
    for o in outages:
        if (o['kind'], o['target']) not in targets:
            _err('OUTAGE_UNKNOWN_TARGET', 'outages.' + o['outageId'])
    rows, groups = [], {}
    for case_id, corridor, cfg in sorted(parsed, key=lambda p: p[0]):
        r = pr._route(cfg)
        kept, removed = [], []
        for route in r['feasible']:
            hits = _hits(route, outages)
            if hits:
                removed.append({'routeId': route['routeId'], 'rejectionReason': 'declared_outage', 'affectedHops': hits})
            else:
                kept.append(route)
        before = r['feasible'][0]['routeId'] if r['feasible'] else None
        after = kept[0]['routeId'] if kept else None
        row = {'caseId': case_id, 'corridorId': corridor, 'paymentId': cfg['payment']['paymentId'],
               'objective': cfg['objective'], 'candidatesEvaluated': r['candidates'], 'searchExhaustive': r['exhaustive'],
               'feasibleWithoutOutages': len(r['feasible']), 'feasibleUnderOutages': len(kept),
               'statusWithoutOutages': _status(r['feasible'], r['exhaustive']),
               'statusUnderOutages': _status(kept, r['exhaustive']),
               'chosenRouteWithoutOutages': before, 'chosenRouteUnderOutages': after,
               'rerouted': before is not None and after is not None and before != after,
               'routesRemovedByOutages': removed}
        rows.append(row)
        groups.setdefault(corridor, []).append(row)
    return {**meta, 'computationStatus': 'computed_provisional', 'paymentInitiation': 'not_supported_recommendation_only',
            'units': dict(UNITS), 'rules': dict(RULES), 'routerVersion': pr.VERSION,
            'outages': [{'outageId': o['outageId'], 'targetKind': o['kind'], 'target': o['target'],
                         'startsAt': pr._text(o['start']), 'endsAt': pr._text(o['end'])} for o in outages],
            'cases': rows, 'byCorridor': {k: _summary(groups[k]) for k in sorted(groups)}, 'pooled': _summary(rows),
            'baselineRule': 'no_outage: ' + RULES['availabilityBaseline'],
            'thresholds': 'none_declared: metrics are descriptive only', 'limitations': list(LIMITATIONS)}


def _intervals(rows):
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_INTERVALS:
        _err('INTERVAL_COUNT', 'intervals')
    out = []
    for i, x in enumerate(rows):
        f = f'intervals[{i}]'
        fields(x, 'paymentId corridorId requestTime declaredAt earliestSettlement latestSettlement', f)
        req = pr.instant(x['requestTime'], f + '.requestTime')
        lo, hi = pr.instant(x['earliestSettlement'], f + '.earliestSettlement'), pr.instant(x['latestSettlement'],
                                                                                              f + '.latestSettlement')
        if hi < lo:
            _err('INTERVAL_ORDER', f)
        if lo < req:
            _err('INTERVAL_BEFORE_REQUEST', f + '.earliestSettlement')
        out.append({'paymentId': identity(x['paymentId'], f + '.paymentId'),
                    'corridorId': identity(x['corridorId'], f + '.corridorId'), 'request': req,
                    'declared': pr.instant(x['declaredAt'], f + '.declaredAt'), 'earliest': lo, 'latest': hi})
    if len({x['paymentId'] for x in out}) != len(out):
        _err('DUPLICATE_PAYMENT_ID', 'intervals.paymentId')
    return sorted(out, key=lambda x: x['paymentId'])


def _mean(values):
    return ratio(F(sum(values), len(values))) if values else None


def _calibration(rows, nominal):
    scored = [r for r in rows if r['position'] is not None]
    n = len(scored)
    inside = sum(r['position'] == 'inside' for r in scored)
    late = sorted(r['latenessBeyondSeconds'] for r in scored if r['position'] == 'late')
    early = sorted(r['earlinessBeforeSeconds'] for r in scored if r['position'] == 'early')
    upper = sum(r['position'] != 'late' for r in scored)
    out = {'intervals': len(rows), 'withheld': sum(r['status'] == 'withheld_declared_after_request' for r in rows),
           'unobserved': sum(r['status'] == 'unobserved' for r in rows), 'scored': n, 'inside': inside,
           'early': len(early), 'late': len(late),
           'coverageRate': ratio(F(inside, n)) if n else None, 'lateRate': ratio(F(len(late), n)) if n else None,
           'earlyRate': ratio(F(len(early), n)) if n else None,
           'latenessBeyondIntervalSeconds': late, 'meanLatenessGivenLateSeconds': _mean(late),
           'meanLatenessAllScoredSeconds': _mean([r['latenessBeyondSeconds'] for r in scored]),
           'maxLatenessSeconds': late[-1] if late else None,
           'earlinessBeforeIntervalSeconds': early, 'meanEarlinessGivenEarlySeconds': _mean(early),
           'meanIntervalWidthSeconds': _mean([r['widthSeconds'] for r in scored]),
           'coverageMinusNominal': ratio(F(inside, n) - nominal) if n and nominal is not None else None,
           'baseline': {'rule': 'upper_bound_only', 'covered': upper,
                        'coverageRate': ratio(F(upper, n)) if n else None},
           'modelMinusBaselineCoverage': ratio(F(inside - upper, n)) if n else None}
    return out


def evaluate_settlement_calibration(c):
    """Coverage of declared settlement intervals by observed settlements and lateness beyond the interval."""
    fields(c, 'intervals observations nominalCoverage baseline requestedAssurance', 'settlementCalibration')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if c['baseline'] not in SETTLEMENT_BASELINES:
        _err('BASELINE_POLICY', 'baseline')
    nominal = None
    if c['nominalCoverage'] is not None:
        nominal = decimal(c['nominalCoverage'], 'nominalCoverage')
        if not 0 < nominal <= 1:
            _err('NOMINAL_COVERAGE_RANGE', 'nominalCoverage')
    intervals = _intervals(c['intervals'])
    by_id = {x['paymentId']: x for x in intervals}
    if not isinstance(c['observations'], list) or len(c['observations']) > MAX_INTERVALS:
        _err('OBSERVATION_COUNT', 'observations')
    observed = {}
    for i, o in enumerate(c['observations']):
        f = f'observations[{i}]'
        fields(o, 'paymentId settledAt', f)
        if o['paymentId'] not in by_id:
            _err('OBSERVATION_UNKNOWN_PAYMENT', f + '.paymentId')
        if o['paymentId'] in observed:
            _err('DUPLICATE_OBSERVATION', f + '.paymentId')
        t = pr.instant(o['settledAt'], f + '.settledAt')
        if t < by_id[o['paymentId']]['request']:
            _err('SETTLEMENT_BEFORE_REQUEST', f + '.settledAt')
        observed[o['paymentId']] = t
    rows, groups = [], {}
    for x in intervals:
        s = observed.get(x['paymentId'])
        row = {'paymentId': x['paymentId'], 'corridorId': x['corridorId'], 'requestTime': pr._text(x['request']),
               'declaredAt': pr._text(x['declared']), 'earliestSettlement': pr._text(x['earliest']),
               'latestSettlement': pr._text(x['latest']), 'settledAt': pr._text(s) if s else None,
               'widthSeconds': int((x['latest'] - x['earliest']).total_seconds()), 'position': None,
               'latenessBeyondSeconds': None, 'earlinessBeforeSeconds': None}
        if x['declared'] > x['request']:
            row['status'] = 'withheld_declared_after_request'
        elif s is None:
            row['status'] = 'unobserved'
        else:
            row['status'] = 'scored'
            row['position'] = 'early' if s < x['earliest'] else 'late' if s > x['latest'] else 'inside'
            row['latenessBeyondSeconds'] = max(0, int((s - x['latest']).total_seconds()))
            row['earlinessBeforeSeconds'] = max(0, int((x['earliest'] - s).total_seconds()))
        rows.append(row)
        groups.setdefault(x['corridorId'], []).append(row)
    return {**meta, 'computationStatus': 'computed_provisional', 'paymentInitiation': 'not_supported_recommendation_only',
            'units': dict(UNITS), 'rules': dict(RULES),
            'nominalCoverage': ratio(nominal) if nominal is not None else None,
            'payments': rows, 'byCorridor': {k: _calibration(groups[k], nominal) for k in sorted(groups)},
            'pooled': _calibration(rows, nominal), 'baselineRule': 'upper_bound_only: ' + RULES['settlementBaseline'],
            'thresholds': 'none_declared: metrics are descriptive only', 'limitations': list(LIMITATIONS)}


def measure_selection_latency(c):
    """Wall-clock selection latency of payment_router.recommend_route via the shared latency probe."""
    fields(c, 'routers repetitions warmupPasses requestedAssurance', 'selectionLatency')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    routers = c['routers']
    if not isinstance(routers, list) or not 1 <= len(routers) <= MAX_LATENCY_ROUTERS:
        _err('ROUTER_COUNT', 'routers')
    repetitions = integer(c['repetitions'], 1, latency_probe.MAX_REPETITIONS, 'repetitions')
    warmup = integer(c['warmupPasses'], 0, 10, 'warmupPasses')
    inputs = []
    for i, r in enumerate(routers):
        cfg = _router(r, f'routers[{i}]')
        found = pr._route(cfg)
        inputs.append({'paymentId': cfg['payment']['paymentId'], 'objective': cfg['objective'], 'hops': len(cfg['hops']),
                       'candidatesEvaluated': found['candidates'], 'feasibleRoutes': len(found['feasible'])})
    measured = latency_probe.measure(pr.recommend_route, list(routers), repetitions, warmup)
    return {**meta, 'computationStatus': 'computed_provisional', 'paymentInitiation': 'not_supported_recommendation_only',
            'units': dict(UNITS), 'rules': dict(RULES), 'measuredFunction': 'payment_router.recommend_route',
            'routerVersion': pr.VERSION, 'inputs': inputs, 'selectionLatency': measured,
            'reportedAs': 'environment_dependent',
            'thresholds': 'none_declared: latency is descriptive of one environment only',
            'limitations': list(LIMITATIONS)}
