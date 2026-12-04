"""GF-M73 slice 3: stress cases, completion penalty and tail cost for execution schedules.

Derives market-shock and missing-liquidity cases from declared base markets, runs supplied
schedules, the slice-1 TWAP/VWAP/front-loaded baselines and (optionally) the slice-2
learned policy on the same cases, and reports the unchanged slice-1 shortfall next to a
declared completion-penalty accounting and exact empirical VaR/CVaR tail measures.
Simulation only: no order is routed and no superiority is claimed.
"""
from fractions import Fraction as F
from .reference_common import fields, decimal, identity, ratio, metadata, blocked, integer, NumericalError
from .execution_sim import VERSION as SIM_VERSION, VIOLATIONS, ROUTING, _order, _cap, _impact, _buckets, _run, baseline_schedules
from .execution_policy import VERSION as POLICY_VERSION, FAMILIES, _Env, train_and_evaluate_policy

VERSION = 'execution-stress-1.0.0'
KINDS = ('base', 'market_shock', 'missing_liquidity')
BASELINES = ('twap', 'vwap', 'arrival_front_loaded')
MAX_MARKETS, MAX_CASES, MAX_POLICIES, MAX_MULTIPLIER = 5, 20, 10, 10
UNITS = {'quantity': 'shares (integer)', 'bps': 'basis points of arrival notional (arrival * orderQuantity), '
         'positive = cost (exact ratio)', 'minor': 'minor currency units (exact ratio)',
         'completion': 'filled shares / order quantity (exact ratio)',
         'completionPenaltyBps': 'input: bps of arrival price charged per unfilled share',
         'tailQuantile': 'probability level alpha in (0,1) over equally weighted scenarios'}
RULES = {
    'marketShock': 'from startBucket on: mid_t + priceShockMinor (must stay > 0), '
                   'volume_t -> floor(volume_t * volumeMultiplier); null volumes stay null; earlier buckets unchanged',
    'missingLiquidity': 'marketVolume of every listed bucket set to null (no fill possible there)',
    'base': 'market buckets unchanged',
    'unchangedMetric': 'totalShortfallBps is the slice-1 ' + SIM_VERSION + ' definition (unfilled shares marked at '
                       'final impacted mid, no completion penalty); it is reported unchanged',
    'completionPenalty': 'penaltyMinor = unfilled * arrival * completionPenaltyBps / 10000; penaltyBps = '
                         'completionPenaltyBps * unfilled / orderQuantity; penalisedShortfall = total + penalty',
    'tail': 'per policy over its N scenario runs, equally weighted, ascending x_(1..N): k = ceil(alpha*N); '
            'VaR = x_(k); CVaR = VaR + sum(max(x_i - VaR, 0)) / ((1-alpha)*N) (Rockafellar-Uryasev expected shortfall)',
    'tailResolution': "'worst_scenario_only' when k = N (VaR = CVaR = worst), else 'order_statistic'",
    'scenarioStatus': "'unavailable_no_liquidity' if every bucket volume is null or 0; 'infeasible_full_completion' "
                      "if sum floor(cap*volume_t) < orderQuantity (no schedule can complete); else 'completion_feasible'",
    'simulator': 'step-by-step slice-2 stepper; linear-family runs are cross-checked against slice-1 _run',
    'learnedPolicy': 'optional: slice-2 ' + POLICY_VERSION + ' trained on its trainScenarios only; the stress cases '
                     'are its heldOutScenarios; its greedy proposals are re-simulated and cross-checked here',
    'comparison': 'policy - baseline for each supplied/learned policy and each baseline; lower bps is lower cost'}


def _text(x):
    """Exact decimal text of a Fraction with at most 12 fractional digits (inputs are such decimals)."""
    scaled = x * 10 ** 12
    sign = '-' if scaled < 0 else ''
    whole, frac = divmod(abs(int(scaled)), 10 ** 12)
    frac = str(frac).rjust(12, '0').rstrip('0')
    return sign + str(whole) + ('.' + frac if frac else '')


def _market(m):
    fields(m, 'id buckets temporaryImpact permanentImpact impactFamily', 'markets')
    if m['impactFamily'] not in FAMILIES:
        raise NumericalError('INVALID_IMPACT_FAMILY', 'markets.impactFamily')
    _buckets(m['buckets'])
    _impact(m['temporaryImpact'], 'markets.temporaryImpact')
    _impact(m['permanentImpact'], 'markets.permanentImpact')
    return identity(m['id'], 'markets.id')


def _derive(case, markets, horizon):
    """Return the raw slice-2 scenario for one declared case (validated again by _buckets)."""
    if not isinstance(case, dict) or case.get('kind') not in KINDS:
        raise NumericalError('INVALID_CASE_KIND', 'cases.kind')
    extra = {'base': '', 'market_shock': ' startBucket priceShockMinor volumeMultiplier',
             'missing_liquidity': ' missingBuckets'}[case['kind']]
    fields(case, 'id market kind' + extra, 'cases')
    cid = identity(case['id'], 'cases.id')
    if case['market'] not in markets:
        raise NumericalError('UNKNOWN_MARKET', 'cases.market')
    m = markets[case['market']]
    if len(m['buckets']) != horizon:
        raise NumericalError('SCENARIO_HORIZON_MISMATCH', 'markets.buckets')
    rows = [dict(b) for b in m['buckets']]
    if case['kind'] == 'market_shock':
        start = integer(case['startBucket'], 0, horizon - 1, 'cases.startBucket')
        shift = decimal(case['priceShockMinor'], 'cases.priceShockMinor')
        mult = decimal(case['volumeMultiplier'], 'cases.volumeMultiplier')
        if not 0 <= mult <= MAX_MULTIPLIER:
            raise NumericalError('VOLUME_MULTIPLIER_RANGE', 'cases.volumeMultiplier')
        for r in rows[start:]:
            mid = F(r['midPriceMinor']) + shift
            if mid <= 0:
                raise NumericalError('NONPOSITIVE_PRICE', 'cases.priceShockMinor')
            r['midPriceMinor'] = _text(mid)
            if r['marketVolume'] is not None:
                r['marketVolume'] = int(r['marketVolume'] * mult)  # floor of a nonnegative ratio
    elif case['kind'] == 'missing_liquidity':
        gone = case['missingBuckets']
        if not isinstance(gone, list) or not gone or len(set(map(repr, gone))) != len(gone):
            raise NumericalError('MISSING_BUCKETS', 'cases.missingBuckets')
        for i in gone:
            rows[integer(i, 0, horizon - 1, 'cases.missingBuckets')]['marketVolume'] = None
    scenario = {'id': cid, 'buckets': rows, 'temporaryImpact': m['temporaryImpact'],
                'permanentImpact': m['permanentImpact'], 'impactFamily': m['impactFamily']}
    parsed = {'id': cid, 'buckets': _buckets(rows), 'family': m['impactFamily'],
              'eta': _impact(m['temporaryImpact'], 'markets.temporaryImpact'),
              'gamma': _impact(m['permanentImpact'], 'markets.permanentImpact')}
    return scenario, parsed, {'scenarioId': cid, 'market': case['market'], 'kind': case['kind']}


def _status(order, parsed, cap):
    volumes = [b['volume'] for b in parsed['buckets'] if b['volume'] is not None]
    capacity = sum(int(cap * v) for v in volumes)
    if not any(volumes):
        status = 'unavailable_no_liquidity'
    elif capacity < order['quantity']:
        status = 'infeasible_full_completion'
    else:
        status = 'completion_feasible'
    return status, capacity


def _simulate(order, sc, cap, schedule, penalty):
    """One schedule on one case: slice-1/2 arithmetic unchanged, plus the declared completion penalty."""
    env = _Env(order, sc, cap, 'evaluation', {'training': {}, 'evaluation': {}})
    for t in range(len(sc['buckets'])):
        env.step(schedule[t] if t < len(schedule) else 0)
    r = env.summary(schedule)
    after = sum(1 for v in schedule[len(sc['buckets']):] if v != 0)
    r['violations']['after_horizon'] = after
    r['totalViolations'] += after
    if sc['family'] == 'linear':
        ref = _run(order, sc['buckets'], cap, sc['eta'], sc['gamma'], schedule)
        if (ref['_totalBps'], ref['filledShares'], ref['violations']) != (r['_bps'], r['filledShares'], r['violations']):
            raise NumericalError('SIMULATOR_CONSISTENCY', 'cases')
    q, unfilled = order['quantity'], r['unfilledShares']
    pen_bps = penalty * F(unfilled, q)
    pen_minor = unfilled * order['arrival'] * penalty / 10000
    r.update({'completionPenaltyMinor': ratio(pen_minor), 'completionPenaltyBps': ratio(pen_bps),
              'penalisedShortfallMinor': ratio(env.shortfall + env.opportunity + pen_minor),
              'penalisedShortfallBps': ratio(r['_bps'] + pen_bps), '_pen': r['_bps'] + pen_bps})
    return r


def _tail(values, alpha):
    xs, n = sorted(values), len(values)
    k = -(-alpha.numerator * n // alpha.denominator)  # ceil(alpha*n) >= 1 because alpha > 0
    var = xs[k - 1]
    cvar = var + sum((max(x - var, 0) for x in xs), F(0)) / ((1 - alpha) * n)
    return {'valueAtRiskBps': ratio(var), 'conditionalValueAtRiskBps': ratio(cvar), 'orderStatisticIndex': k,
            'scenarioCount': n, 'tailResolution': 'worst_scenario_only' if k == n else 'order_statistic',
            '_var': var, '_cvar': cvar}


def _summary(runs, alpha):
    total = [r['_bps'] for r in runs]
    pen = [r['_pen'] for r in runs]
    tails = {'totalShortfallBps': _tail(total, alpha), 'penalisedShortfallBps': _tail(pen, alpha)}
    out = {'meanTotalShortfallBps': ratio(sum(total, F(0)) / len(total)), 'worstTotalShortfallBps': ratio(max(total)),
           'meanPenalisedShortfallBps': ratio(sum(pen, F(0)) / len(pen)), 'worstPenalisedShortfallBps': ratio(max(pen)),
           'completionRate': ratio(F(sum(r['executionStatus'] == 'complete' for r in runs), len(runs))),
           'unfilledShares': sum(r['unfilledShares'] for r in runs),
           'totalViolations': sum(r['totalViolations'] for r in runs),
           'violationsByType': {v: sum(r['violations'][v] for r in runs) for v in VIOLATIONS}}
    raw = {'meanTotal': sum(total, F(0)) / len(total), 'meanPen': sum(pen, F(0)) / len(pen), 'worstPen': max(pen),
           'cvarPen': tails['penalisedShortfallBps']['_cvar'], 'cvarTotal': tails['totalShortfallBps']['_cvar'],
           'completion': F(sum(r['executionStatus'] == 'complete' for r in runs), len(runs))}
    for t in tails.values():
        t.pop('_var'), t.pop('_cvar')
    return {**out, 'tail': tails}, raw


def _learned(c, raw_scenarios, parsed, cap, penalty, order, baselines):
    lp = c['learnedPolicy']
    fields(lp, 'trainScenarios learning', 'learnedPolicy')
    inner = {'order': c['order'], 'forecastVolumes': c['forecastVolumes'], 'participationCap': c['participationCap'],
             'trainScenarios': lp['trainScenarios'], 'heldOutScenarios': raw_scenarios, 'learning': lp['learning'],
             'requestedAssurance': 'none'}
    trained = train_and_evaluate_policy(inner)
    runs = []
    for row, sc in zip(trained['heldOut']['results'], parsed):
        r = _simulate(order, sc, cap, row['learnedSchedule'], penalty)
        reported = row['schedules']['learned']
        if (r['totalShortfallBps'], r['filledShares']) != (reported['totalShortfallBps'], reported['filledShares']):
            raise NumericalError('SIMULATOR_CONSISTENCY', 'learnedPolicy')
        for name in BASELINES:
            if row['schedules'][name]['proposedSchedule'] != baselines[name]:
                raise NumericalError('SIMULATOR_CONSISTENCY', 'learnedPolicy')
        r['unvisitedStateDecisions'] = row['unvisitedStateDecisions']
        runs.append(r)
    provenance = {'modelVersion': POLICY_VERSION, 'configurationSha256': trained['configurationSha256'],
                  'trainScenarioIds': trained['training']['scenarioIds'], 'seed': trained['training']['seed'],
                  'episodes': trained['training']['episodes'], 'scenarioAccess': trained['scenarioAccess'],
                  'rewardDefinition': 'slice-1 total shortfall without completion penalty (training unchanged)'}
    return runs, provenance


def evaluate_execution_stress(c):
    """Run baselines, supplied schedules and an optional learned policy over declared stress cases."""
    fields(c, 'order forecastVolumes participationCap markets cases policies learnedPolicy completionPenaltyBps '
              'tailQuantile requestedAssurance', 'executionStress')
    meta = metadata(c, 'GF-M73', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    order, cap = _order(c['order']), _cap(c['participationCap'])
    forecast = c['forecastVolumes']
    if not isinstance(forecast, list) or not 1 <= len(forecast) <= 390:
        raise NumericalError('BUCKET_COUNT', 'forecastVolumes')
    forecast = [integer(v, 0, 10 ** 15, 'forecastVolumes') for v in forecast]
    if sum(forecast) == 0:
        raise NumericalError('FORECAST_PROFILE_ZERO', 'forecastVolumes')
    penalty = decimal(c['completionPenaltyBps'], 'completionPenaltyBps')
    if penalty < 0:
        raise NumericalError('PENALTY_RANGE', 'completionPenaltyBps')
    alpha = decimal(c['tailQuantile'], 'tailQuantile')
    if not 0 < alpha < 1:
        raise NumericalError('TAIL_QUANTILE_RANGE', 'tailQuantile')
    if not isinstance(c['markets'], list) or not 1 <= len(c['markets']) <= MAX_MARKETS:
        raise NumericalError('MARKET_COUNT', 'markets')
    markets = {_market(m): m for m in c['markets']}
    if len(markets) != len(c['markets']):
        raise NumericalError('DUPLICATE_MARKET_ID', 'markets.id')
    if not isinstance(c['cases'], list) or not 1 <= len(c['cases']) <= MAX_CASES:
        raise NumericalError('CASE_COUNT', 'cases')
    derived = [_derive(case, markets, len(forecast)) for case in c['cases']]
    if len({d[2]['scenarioId'] for d in derived}) != len(derived):
        raise NumericalError('DUPLICATE_SCENARIO_ID', 'cases.id')
    raw, parsed, labels = [d[0] for d in derived], [d[1] for d in derived], [d[2] for d in derived]
    if not isinstance(c['policies'], list) or len(c['policies']) > MAX_POLICIES:
        raise NumericalError('POLICY_COUNT', 'policies')
    schedules, kinds = {}, {}
    for p in c['policies']:
        fields(p, 'id schedule', 'policies')
        pid = identity(p['id'], 'policies.id')
        if pid in BASELINES or pid == 'learned':
            raise NumericalError('POLICY_ID_RESERVED', 'policies.id')
        if pid in schedules:
            raise NumericalError('DUPLICATE_POLICY_ID', 'policies.id')
        s = p['schedule']
        if not isinstance(s, list) or not 1 <= len(s) <= 1000 or any(type(v) is not int or abs(v) > 10 ** 12 for v in s):
            raise NumericalError('INVALID_SCHEDULE', 'policies.schedule')
        schedules[pid], kinds[pid] = list(s), 'supplied'
    baselines = baseline_schedules(order['quantity'], forecast, cap)
    for name in BASELINES:
        schedules[name], kinds[name] = baselines[name], 'baseline'
    results = {name: [_simulate(order, sc, cap, s, penalty) for sc in parsed] for name, s in schedules.items()}
    provenance = None
    if c['learnedPolicy'] is not None:
        results['learned'], provenance = _learned(c, raw, parsed, cap, penalty, order, baselines)
        kinds['learned'] = 'learned'
    scenarios = []
    for label, sc in zip(labels, parsed):
        status, capacity = _status(order, sc, cap)
        scenarios.append({**label, 'impactFamily': sc['family'], 'scenarioStatus': status, 'capacityShares': capacity,
                          'marketVolumes': [b['volume'] for b in sc['buckets']],
                          'midPricesMinor': [b['midText'] for b in sc['buckets']]})
    policies, raw_summary = {}, {}
    for name, runs in results.items():
        summary, raw_summary[name] = _summary(runs, alpha)
        by_kind = {}
        for kind in KINDS:
            idx = [i for i, lab in enumerate(labels) if lab['kind'] == kind]
            if idx:
                sub, _ = _summary([runs[i] for i in idx], alpha)
                by_kind[kind] = {'scenarioIds': [labels[i]['scenarioId'] for i in idx],
                                 **{k: sub[k] for k in ('meanTotalShortfallBps', 'meanPenalisedShortfallBps',
                                                        'worstPenalisedShortfallBps', 'completionRate', 'unfilledShares')}}
        for r in runs:
            r.pop('_bps'), r.pop('_pen')
        policies[name] = {'policyKind': kinds[name], 'summary': summary, 'byCaseKind': by_kind,
                          'runs': [{'scenarioId': lab['scenarioId'], 'caseKind': lab['kind'], **r}
                                   for lab, r in zip(labels, runs)]}
    keys = {'meanTotalShortfallBps': 'meanTotal', 'meanPenalisedShortfallBps': 'meanPen',
            'worstPenalisedShortfallBps': 'worstPen', 'cvarTotalShortfallBps': 'cvarTotal',
            'cvarPenalisedShortfallBps': 'cvarPen', 'completionRate': 'completion'}
    comparison = {name: {b: {out: ratio(raw_summary[name][key] - raw_summary[b][key]) for out, key in keys.items()}
                         for b in BASELINES}
                  for name in results if kinds[name] != 'baseline'}
    return {**meta, 'computationStatus': 'computed_provisional', 'routing': ROUTING, 'units': dict(UNITS),
            'rules': dict(RULES), 'simulatorVersion': SIM_VERSION, 'side': order['side'],
            'orderQuantity': order['quantity'], 'horizon': len(forecast), 'completionPenaltyBps': c['completionPenaltyBps'],
            'tailQuantile': c['tailQuantile'], 'baselineSchedules': baselines,
            'baselineInformation': 'baselines and supplied schedules see only forecastVolumes, not case paths',
            'scenarios': scenarios, 'policies': policies, 'learnedPolicyProvenance': provenance,
            'policyMinusBaseline': comparison,
            'rankingClaim': 'none: numbers are conditional on the declared simulator, cases, penalty and quantile only'}
