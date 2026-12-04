"""GF-M73 deterministic execution-schedule simulator and simple-schedule baselines.

Simulation only: schedules are evaluated against a declared bucketed market with
linear temporary/permanent impact. No policy is trained and no order is routed.
"""
from fractions import Fraction as F
from .reference_common import fields, decimal, identity, ratio, metadata, blocked, integer, NumericalError
from .cash import format_money

VERSION = 'execution-sim-1.0.0'
MAX_BUCKETS = 390
MAX_SHARES = 10 ** 12
VIOLATIONS = ('negative_slice', 'over_participation_cap', 'exceeds_remaining_quantity', 'after_horizon')
UNITS = {'quantity': 'shares (integer)', 'prices': 'minor currency units per share (exact ratio)',
         'cash': 'minor currency units, signed: + received, - paid (exact ratio)',
         'shortfall': 'minor currency units, positive = cost versus arrival (exact ratio)',
         'bps': 'basis points (exact ratio)', 'participation': 'executed shares / bucket market volume',
         'completion': 'cumulative filled shares / order quantity'}
RULES = {'temporaryImpact': 'fillPrice = impactedMid * (1 + s*eta*participation), s=+1 buy, -1 sell',
         'permanentImpact': 'impactedMid_t = mid_t * (1 + s*gamma*filledBefore_t / horizonMarketVolume); '
                            'horizonMarketVolume = sum of non-null bucket volumes (0 -> no shift)',
         'enforcementOrder': 'negative->0; missing liquidity->0; clip to floor(cap*volume); clip to remaining; '
                             'slices at index >= horizon are not executed',
         'executionShortfall': 'buy: sum fill*(price-arrival); sell: sum fill*(arrival-price)',
         'opportunityCost': 'unfilled * s*(finalImpactedMid - arrival); finalImpactedMid = last bucket mid with '
                            'permanent impact of all filled shares',
         'executionShortfallBps': '10000 * executionShortfall / (arrival * filled); null when filled = 0',
         'totalShortfallBps': '10000 * (executionShortfall + opportunityCost) / (arrival * orderQuantity)'}
ROUTING = 'not_supported_simulation_only'


def _price(value, field):
    result = decimal(value, field)
    if result <= 0:
        raise NumericalError('NONPOSITIVE_PRICE', field)
    return result


def _order(o):
    fields(o, 'side quantity arrivalPriceMinor currency minorDigits', 'order')
    if o['side'] not in ('buy', 'sell'):
        raise NumericalError('INVALID_SIDE', 'order.side')
    format_money('0', o['currency'], o['minorDigits'])
    return {'side': o['side'], 'sign': 1 if o['side'] == 'buy' else -1,
            'quantity': integer(o['quantity'], 1, MAX_SHARES, 'order.quantity'),
            'arrival': _price(o['arrivalPriceMinor'], 'order.arrivalPriceMinor'),
            'currency': o['currency'], 'minorDigits': o['minorDigits']}


def _cap(value):
    cap = decimal(value, 'participationCap')
    if not 0 < cap <= 1:
        raise NumericalError('PARTICIPATION_CAP_RANGE', 'participationCap')
    return cap


def _impact(value, field):
    result = decimal(value, field)
    if not 0 <= result < 1:
        raise NumericalError('IMPACT_RANGE', field)
    return result


def _buckets(buckets):
    if not isinstance(buckets, list) or not 1 <= len(buckets) <= MAX_BUCKETS:
        raise NumericalError('BUCKET_COUNT', 'buckets')
    out = []
    for i, b in enumerate(buckets):
        fields(b, 'bucket marketVolume midPriceMinor', 'buckets')
        if integer(b['bucket'], 0, MAX_BUCKETS - 1, 'buckets.bucket') != i:
            raise NumericalError('BUCKET_INDEX', 'buckets.bucket')
        volume = None if b['marketVolume'] is None else integer(b['marketVolume'], 0, 10 ** 15, 'buckets.marketVolume')
        out.append({'volume': volume, 'mid': _price(b['midPriceMinor'], 'buckets.midPriceMinor'), 'midText': b['midPriceMinor']})
    return out


def _schedule(s, field='schedule'):
    if not isinstance(s, list) or not 1 <= len(s) <= 1000:
        raise NumericalError('SCHEDULE_LENGTH', field)
    if any(type(v) is not int or abs(v) > MAX_SHARES for v in s):
        raise NumericalError('INVALID_SCHEDULE', field)
    return list(s)


def _run(order, buckets, cap, eta, gamma, schedule):
    """Enforce constraints on one schedule and track inventory, fills and cash exactly."""
    q, s, arrival, horizon = order['quantity'], order['sign'], order['arrival'], len(buckets)
    total_volume = sum(b['volume'] for b in buckets if b['volume'] is not None)
    counts = dict.fromkeys(VIOLATIONS, 0)
    filled, cash, shortfall, rows, missing = 0, F(0), F(0), [], 0

    def impacted(mid, done):
        return mid * (1 + s * gamma * F(done, total_volume)) if total_volume else mid

    for t, b in enumerate(buckets):
        proposed = schedule[t] if t < len(schedule) else 0
        slice_, notes, state = proposed, [], 'executed'
        if slice_ < 0:
            notes.append('negative_slice')
            slice_ = 0
        mid = impacted(b['mid'], filled)
        if b['volume'] is None:
            missing += 1
            slice_, state = 0, 'missing_liquidity'
        else:
            limit = int(cap * b['volume'])  # floor; cap and volume are nonnegative
            if slice_ > limit:
                notes.append('over_participation_cap')
                slice_ = limit
            if slice_ > q - filled:
                notes.append('exceeds_remaining_quantity')
                slice_ = q - filled
        for n in notes:
            counts[n] += 1
        if state != 'missing_liquidity' and slice_ == 0:
            state = 'no_fill'
        participation = F(slice_, b['volume']) if b['volume'] else None
        price = mid * (1 + s * eta * participation) if slice_ else None
        flow = -s * slice_ * price if slice_ else F(0)
        if slice_:
            shortfall += s * slice_ * (price - arrival)
        filled += slice_
        cash += flow
        rows.append({'bucket': t, 'marketVolume': b['volume'], 'midPriceMinor': b['midText'],
                     'impactedMidMinor': ratio(mid), 'proposedShares': proposed, 'executedShares': slice_,
                     'participation': ratio(participation) if participation is not None else None,
                     'fillPriceMinor': ratio(price) if price is not None else None, 'cashMinor': ratio(flow),
                     'cumulativeFilled': filled, 'completion': ratio(F(filled, q)), 'state': state, 'violations': notes})
    beyond = [{'index': t, 'proposedShares': v} for t, v in enumerate(schedule) if t >= horizon and v != 0]
    counts['after_horizon'] = len(beyond)
    unfilled = q - filled
    if filled + unfilled != q or not 0 <= filled <= q:
        raise NumericalError('QUANTITY_CONSERVATION', 'simulation')
    final_mid = impacted(buckets[-1]['mid'], filled)
    opportunity = s * unfilled * (final_mid - arrival)
    total = shortfall + opportunity
    return {'executionStatus': 'complete' if unfilled == 0 else 'incomplete_unfilled',
            'buckets': rows, 'notExecutedAfterHorizon': beyond,
            'completionTrajectory': [r['completion'] for r in rows],
            'filledShares': filled, 'unfilledShares': unfilled, 'quantityResidual': q - filled - unfilled,
            'cashMinor': ratio(cash),
            'averageFillPriceMinor': ratio(-s * cash / filled) if filled else None,
            'executionShortfallMinor': ratio(shortfall),
            'executionShortfallBps': ratio(10000 * shortfall / (arrival * filled)) if filled else None,
            'finalImpactedMidMinor': ratio(final_mid), 'opportunityCostMinor': ratio(opportunity),
            'totalShortfallMinor': ratio(total), 'totalShortfallBps': ratio(10000 * total / (arrival * q)),
            'violations': counts, 'totalViolations': sum(counts.values()), 'missingLiquidityBuckets': missing,
            '_totalBps': 10000 * total / (arrival * q)}


def simulate_execution(c):
    """Simulate one proposed schedule; constraint breaches are clipped and counted, never accepted."""
    fields(c, 'order market schedule requestedAssurance', 'executionSim')
    meta = metadata(c, 'GF-M73', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    order = _order(c['order'])
    m = c['market']
    fields(m, 'buckets participationCap temporaryImpact permanentImpact', 'market')
    buckets = _buckets(m['buckets'])
    result = _run(order, buckets, _cap(m['participationCap']), _impact(m['temporaryImpact'], 'temporaryImpact'),
                  _impact(m['permanentImpact'], 'permanentImpact'), _schedule(c['schedule']))
    result.pop('_totalBps')
    return {**meta, 'computationStatus': 'computed_provisional', 'routing': ROUTING, 'units': dict(UNITS), 'rules': dict(RULES),
            'side': order['side'], 'orderQuantity': order['quantity'], 'arrivalPriceMinor': c['order']['arrivalPriceMinor'],
            'currency': order['currency'], 'minorDigits': order['minorDigits'], 'horizon': len(buckets), **result}


def baseline_schedules(quantity, forecast, cap):
    """TWAP, forecast-volume VWAP and cap-limited arrival-front-loaded integer schedules."""
    h = len(forecast)
    base, extra = divmod(quantity, h)
    twap = [base + (1 if i < extra else 0) for i in range(h)]
    total = sum(forecast)
    ideal = [F(quantity * v, total) for v in forecast]
    vwap = [int(v) for v in ideal]  # floor of nonnegative ratios
    # Largest remainder; ties go to the earliest bucket.
    for i in sorted(range(h), key=lambda i: (-(ideal[i] - vwap[i]), i))[:quantity - sum(vwap)]:
        vwap[i] += 1
    front, left = [], quantity
    for v in forecast:
        front.append(min(left, int(cap * v)))
        left -= front[-1]
    return {'twap': twap, 'vwap': vwap, 'arrival_front_loaded': front}


def _mean(values):
    return sum(values, F(0)) / len(values)


def compare_schedules(c):
    """Run the supplied schedule and every baseline across independently parameterised scenarios."""
    fields(c, 'order schedule forecastVolumes participationCap scenarios requestedAssurance', 'compareSchedules')
    meta = metadata(c, 'GF-M73', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    order = _order(c['order'])
    cap = _cap(c['participationCap'])
    forecast = c['forecastVolumes']
    if not isinstance(forecast, list) or not 1 <= len(forecast) <= MAX_BUCKETS:
        raise NumericalError('BUCKET_COUNT', 'forecastVolumes')
    forecast = [integer(v, 0, 10 ** 15, 'forecastVolumes') for v in forecast]
    if sum(forecast) == 0:
        raise NumericalError('FORECAST_PROFILE_ZERO', 'forecastVolumes')
    scenarios = c['scenarios']
    if not isinstance(scenarios, list) or not 1 <= len(scenarios) <= 50:
        raise NumericalError('SCENARIO_COUNT', 'scenarios')
    parsed = []
    for sc in scenarios:
        fields(sc, 'id buckets temporaryImpact permanentImpact', 'scenarios')
        buckets = _buckets(sc['buckets'])
        if len(buckets) != len(forecast):
            raise NumericalError('SCENARIO_HORIZON_MISMATCH', 'scenarios.buckets')
        parsed.append((identity(sc['id'], 'scenarios.id'), buckets, _impact(sc['temporaryImpact'], 'temporaryImpact'),
                       _impact(sc['permanentImpact'], 'permanentImpact')))
    if len({p[0] for p in parsed}) != len(parsed):
        raise NumericalError('DUPLICATE_SCENARIO_ID', 'scenarios.id')
    schedules = {'supplied': _schedule(c['schedule']), **baseline_schedules(order['quantity'], forecast, cap)}
    summary = {}
    for name, schedule in schedules.items():
        runs = [(sid, _run(order, buckets, cap, eta, gamma, schedule)) for sid, buckets, eta, gamma in parsed]
        bps = [r['_totalBps'] for _, r in runs]
        counts = {k: sum(r['violations'][k] for _, r in runs) for k in VIOLATIONS}
        summary[name] = {
            'schedule': list(schedule),
            'scenarios': [{'scenarioId': sid, 'executionStatus': r['executionStatus'], 'filledShares': r['filledShares'],
                           'unfilledShares': r['unfilledShares'], 'totalShortfallMinor': r['totalShortfallMinor'],
                           'totalShortfallBps': r['totalShortfallBps'], 'executionShortfallBps': r['executionShortfallBps'],
                           'totalViolations': r['totalViolations']} for sid, r in runs],
            'meanTotalShortfallBps': ratio(_mean(bps)), 'worstTotalShortfallBps': ratio(max(bps)),
            'completionRate': ratio(F(sum(r['executionStatus'] == 'complete' for _, r in runs), len(runs))),
            'violationsByType': counts, 'totalViolations': sum(counts.values()),
            '_m': _mean(bps), '_w': max(bps),
            '_c': F(sum(r['executionStatus'] == 'complete' for _, r in runs), len(runs))}
    s = summary['supplied']
    differences = {name: {'meanTotalShortfallBps': ratio(s['_m'] - b['_m']),
                          'worstTotalShortfallBps': ratio(s['_w'] - b['_w']),
                          'completionRate': ratio(s['_c'] - b['_c']),
                          'totalViolations': s['totalViolations'] - b['totalViolations']}
                   for name, b in summary.items() if name != 'supplied'}
    for v in summary.values():
        for k in ('_m', '_w', '_c'):
            v.pop(k)
    return {**meta, 'computationStatus': 'computed_provisional', 'routing': ROUTING, 'units': dict(UNITS), 'rules': dict(RULES),
            'baselineRules': {'twap': 'floor(Q/H) per bucket, remainder one share each to earliest buckets',
                              'vwap': 'Q*forecast_i/sum(forecast), floored, remainder by largest fractional part, ties earliest',
                              'arrival_front_loaded': 'greedy from bucket 0: min(remaining, floor(cap*forecast_i))'},
            'baselineInformation': 'baselines and supplied schedule see only forecastVolumes, not scenario paths',
            'side': order['side'], 'orderQuantity': order['quantity'], 'horizon': len(forecast),
            'scenarioIds': [p[0] for p in parsed], 'schedules': summary,
            'suppliedMinusBaseline': differences, 'differenceSign': 'supplied - baseline; lower bps is lower cost',
            'rankingClaim': 'none: numbers are conditional on the declared simulator and scenarios only'}
