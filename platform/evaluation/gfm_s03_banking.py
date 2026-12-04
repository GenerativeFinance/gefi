"""Session 03 GF-M experiment measurements: banking group (GF-M81..GF-M84).

Each function measures one pre-registered protocol (``gfm_protocols/GF-M8x.json``). Invariants are
recomputed here from the inputs and outputs with exact rationals or integers; the engines' own
residual, check and status-summary fields are never read where the protocol forbids it. The one float
criterion (GF-M84 IRB risk weight) uses the owner test's pre-existing absolute tolerance 1e-12.
"""
import copy
import hashlib
import json
import math
from datetime import date
from decimal import Decimal
from statistics import NormalDist

from gfm_s03_common import F, cases_of, computed, metric, rational  # noqa: F401


def half_even(value):
    """Half-even rounding of an exact rational to an integer (Python's round on Fraction)."""
    return round(F(value))


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False)


# --- GF-M81 ECL (#193) ----------------------------------------------------------------------

ECL_IFRS9_ONLY = ('stage', 'originationLifetimePd', 'daysPastDue', 'creditImpaired')
# The computed reference cases named by the GF-M81 protocol's crossoverVariants.
ECL_CROSSOVER_SOURCES = ('reference-ifrs9-stages-bridge', 'dpd-backstop-transfer', 'downturn-weight-zero',
                         'cecl-straight-line-reversion', 'cecl-immediate-reversion')


def ecl_weights(data):
    return {s['id']: F(s['weight']) for s in data['scenarios']}


def ecl_stage(data, exposure):
    """Stage, measurement and horizon of an IFRS 9 exposure under the declared policy rule."""
    policy, life = data['policy'], len(exposure['eadMinor'])
    if policy['stageAssignment'] == 'supplied':
        stage = exposure['stage']
    elif exposure['creditImpaired']:
        stage = 3
    else:
        weights = ecl_weights(data)
        lifetime = sum(w * sum(F(p) for p in exposure['marginalPd'][s]) for s, w in weights.items())
        origin = F(exposure['originationLifetimePd'])
        sicr = (lifetime >= F(policy['sicrLifetimePdRatio']) * origin) if origin > 0 else lifetime > 0
        stage = 2 if sicr or exposure['daysPastDue'] >= policy['dpdBackstop'] else 1
    if stage == 3:
        return 3, 'lifetime_credit_impaired', 0
    if stage == 2:
        return 2, 'lifetime', life
    return 1, 'twelve_month', min(data['periodsPerYear'], life)


def ecl_loss(data, exposure, stage, scenario):
    """Independent scenario loss: PD x LGD x EAD x DF with the declared timing rule."""
    m = data['periodsPerYear']
    ead = [int(x) for x in exposure['eadMinor']]
    life = len(ead)
    pd = [F(x) for x in exposure['marginalPd'][scenario]]
    lgd = [F(x) for x in exposure['lgd'][scenario]]
    step = 1 + F(exposure['eirPpm'], 1_000_000) / m
    df = [1 / step ** t for t in range(life + 1)]
    if data['framework'] == 'ifrs9':
        if stage == 3:
            return lgd[0] * ead[0]
        horizon = min(m, life) if stage == 1 else life
        return sum((pd[t - 1] * lgd[t - 1] * ead[t - 1] * df[t] for t in range(1, horizon + 1)), F(0))
    policy = data['policy']
    forecast, reversion = policy['forecastPeriods'], policy['reversionPeriods']
    historical = F(policy['historicalLossRate'])
    k = min(forecast, life)
    last = pd[k - 1] * lgd[k - 1]
    total = F(0)
    for t in range(1, life + 1):
        if t <= forecast:
            rate = pd[t - 1] * lgd[t - 1]
        elif t <= forecast + reversion:
            rate = last + (historical - last) * F(t - forecast, reversion + 1)
        else:
            rate = historical
        total += rate * ead[t - 1] * (df[t] if policy['discounting'] == 'eir' else 1)
    return total


def ecl_crossover(data, variant):
    data = copy.deepcopy(data)
    ifrs9 = data['framework'] == 'ifrs9'
    if variant == 'framework_flipped':
        data['framework'] = 'cecl' if ifrs9 else 'ifrs9'
    else:  # exposure_fields_crossed
        for exposure in data['exposures']:
            if ifrs9:
                for key in ECL_IFRS9_ONLY:
                    exposure.pop(key, None)
            else:
                exposure.update(stage=None, originationLifetimePd='0.04', daysPastDue=0, creditImpaired=False)
    return data


def gf_m81(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    executions = [(case['input'], observed[case['id']]) for case in spec['cases'] if computed(observed[case['id']])]
    reference_computed = [case['id'] for case in spec['cases'] if computed(observed[case['id']])]

    bridge_case = cases_of(spec, {'reference-ifrs9-stages-bridge'})['reference-ifrs9-stages-bridge']
    weight_points = []
    for down in grid['downScenarioWeight']:
        data = copy.deepcopy(bridge_case)
        weights = {'base': str(Decimal(1) - Decimal(down)), 'down': down}
        data['scenarios'] = [{'id': s['id'], 'weight': weights[s['id']]} for s in data['scenarios']]
        out = run(data)
        weight_points.append(out)
        executions.append((data, out))
    forecast = {}
    for name in ('cecl-straight-line-reversion', 'cecl-immediate-reversion'):
        data = copy.deepcopy(cases_of(spec, {name})[name])
        for exposure in data['exposures']:
            exposure['marginalPd'] = {s: [grid['forecastMarginalPd']] * len(v) for s, v in exposure['marginalPd'].items()}
        forecast[name] = run(data)
        executions.append((data, forecast[name]))
    crossover = [observed['framework-crossover-rejected']]
    for name in ECL_CROSSOVER_SOURCES:
        for variant in grid['crossoverVariants']:
            crossover.append(run(ecl_crossover(cases_of(spec, {name})[name], variant)))

    weighting = timing = allowance = F(0)
    stage_violations = stage_checked = crossover_violations = 0
    measured = 0
    for data, out in executions:
        if not computed(out):
            continue
        measured += 1
        if out.get('framework') != data['framework']:
            # A result computed under the other framework is a crossover; the framework-specific
            # recomputations below are undefined for it.
            crossover_violations += 1
            continue
        weights = ecl_weights(data)
        exposures = {e['id']: e for e in data['exposures']}
        rows = out['exposures']
        for row in rows:
            weighting = max(weighting, abs(rational(row['weightedEcl']) - sum(w * rational(row['scenarioEcl'][s]) for s, w in weights.items())))
            for s in weights:
                timing = max(timing, abs(rational(row['scenarioEcl'][s]) - ecl_loss(data, exposures[row['id']], row['stage'], s)))
            allowance = max(allowance, abs(int(row['allowanceMinor']) - half_even(rational(row['weightedEcl']))))
            if data['framework'] == 'ifrs9':
                stage_checked += 1
                expected = ecl_stage(data, exposures[row['id']])
                stage_violations += (row['stage'], row['measurement'], row['horizonPeriods']) != expected
        for s in weights:
            weighting = max(weighting, abs(rational(out['scenarioOnlyEcl'][s]) - sum(rational(r['scenarioEcl'][s]) for r in rows)))
        exact = sum((rational(r['weightedEcl']) for r in rows), F(0))
        weighting = max(weighting, abs(rational(out['exactWeightedEcl']) - exact),
                        abs(rational(out['postingRoundingResidual']) - (int(out['allowanceMinor']) - rational(out['exactWeightedEcl']))))
        closing = sum(int(r['allowanceMinor']) for r in rows)
        opening = sum(int(a['allowanceMinor']) for a in data['priorAllowances'])
        bridge = out['bridge']
        movements = sum(int(v) for v in bridge['movements'].values())
        allowance = max(allowance, abs(opening + movements - closing), abs(int(bridge['openingMinor']) - opening),
                        abs(int(bridge['closingMinor']) - closing), abs(int(out['allowanceMinor']) - closing))
        if data['framework'] == 'ifrs9':
            allowance = max(allowance, abs(sum(int(v) for v in out['stageAllowancesMinor'].values()) - int(out['allowanceMinor'])))
        # Framework form of a computed output (a framework mismatch was counted above).
        if data['framework'] == 'cecl':
            crossover_violations += (any(r['stage'] is not None or r['stageReasons'] is not None or r['measurement'] != 'lifetime' for r in rows)
                                     or out['stageAllowancesMinor'] is not None
                                     or any(k.startswith('transfer_stage') for k in bridge['movements']))
        else:
            crossover_violations += any(r['stage'] not in (1, 2, 3) for r in rows) or out['stageAllowancesMinor'] is None
    crossover_violations += sum('errorCode' not in out for out in crossover)

    reference = observed['reference-ifrs9-stages-bridge']
    provision = sum(int(r['allowanceMinor']) for r in reference['exposures']) - sum(int(a['allowanceMinor']) for a in bridge_case['priorAllowances'])
    totals = [int(out['allowanceMinor']) for out in weight_points]
    straight = observed['cecl-straight-line-reversion']
    transfers = 0
    unresolved = 0
    for name in reference_computed:
        data, out = cases_of(spec, {name})[name], observed[name]
        unresolved += (out['calibration'] != 'validated') + (out['accountingPolicyCompliance'] != 'established')
        if data['framework'] == 'ifrs9':
            prior = {a['id']: a['stage'] for a in data['priorAllowances']}
            transfers += sum(r['id'] in prior and r['stage'] != prior[r['id']] for r in out['exposures'])
    unit = 'input-currency minor units'
    return [
        metric('scenario-weighting-residual-max', weighting, unit, measured),
        metric('loss-timing-residual-max', timing, unit, measured),
        metric('stage-rule-violation-count', stage_violations, 'exposures', stage_checked),
        metric('allowance-reconciliation-residual-max', allowance, unit, measured),
        metric('framework-crossover-violation-count', crossover_violations, 'executions', len(crossover) + measured),
        metric('provision-delta-reference', provision, unit),
        metric('scenario-weight-allowance-range', max(totals) - min(totals), unit),
        metric('forecast-pd-sensitivity', rational(forecast['cecl-straight-line-reversion']['exactWeightedEcl']) - rational(straight['exactWeightedEcl']), unit),
        metric('stage-transfer-count', transfers, 'exposures'),
        metric('unresolved-policy-assumption-count', unresolved, 'items'),
    ]


# --- GF-M82 IRRBB (#194) --------------------------------------------------------------------

PPM = 1_000_000


def irrbb_shocks(data):
    n = len(data['baseCurvePpm'])
    shocks = [('base', [0] * n)]
    for s in data['shocks']:
        shocks.append((s['id'], [s['bps']] * n if s['kind'] == 'parallel' else list(s['bps'])))
    return shocks


def irrbb_curve(data, shock_id, bps):
    floor = data['floorPpm']
    rates = []
    for z, b in zip(data['baseCurvePpm'], bps):
        r = z + 100 * b
        rates.append(max(r, floor) if floor is not None and shock_id != 'base' else r)
    return rates


def irrbb_principal(instrument):
    n, T = int(instrument['notionalMinor']), instrument['maturityPeriods']
    if instrument['kind'] == 'nmd':
        flows = [F(x) * n for x in instrument['nmd']['runOffProfile']]
        flows[-1] += n - sum(flows)
        return flows
    if instrument['amortisation'] == 'bullet':
        return [F(0)] * (T - 1) + [F(n)]
    return [F(n, T)] * T


def irrbb_value(data, shock_id, bps):
    """Independent exact pricing of one shock: per instrument signed (PV, horizon interest)."""
    m, horizon = data['periodsPerYear'], data['niiHorizonPeriods']
    rates = irrbb_curve(data, shock_id, bps)
    n = len(rates)
    df = [F(1)] + [1 / (1 + F(rates[t - 1], PPM * m)) ** t for t in range(1, n + 1)]
    fwd = [None] + [df[t - 1] / df[t] - 1 for t in range(1, n + 1)]
    values = []
    for i in data['instruments']:
        sign = 1 if i['side'] == 'asset' else -1
        T = i['maturityPeriods']
        principal = irrbb_principal(i)
        if i['kind'] == 'nmd':
            deposit = max(F(0), (i['nmd']['ratePpm'] + F(i['nmd']['passThroughBeta']) * 100 * bps[0]) / (PPM * m))
        balance, pv, income = F(int(i['notionalMinor'])), F(0), F(0)
        for t in range(1, T + 1):
            if i['kind'] == 'fixed':
                rate = F(i['couponPpm'], PPM * m)
            elif i['kind'] == 'floating':
                rate = F(i['couponPpm'], PPM * m) if t == 1 else fwd[t] + F(i['spreadPpm'], PPM * m)
            else:
                rate = deposit
            pv += (balance * rate + principal[t - 1]) * df[t]
            if t <= horizon:
                income += balance * rate
            balance -= principal[t - 1]
        if data['balanceSheetTreatment'] == 'constant_balance_sheet':
            repaid = F(0)
            for t in range(1, horizon + 1):
                if i['kind'] == 'nmd':
                    rate = deposit
                elif i['kind'] == 'floating':
                    rate = fwd[t] + F(i['spreadPpm'], PPM * m)
                else:
                    rate = fwd[t] + F(i['replacementSpreadPpm'], PPM * m)
                income += repaid * rate
                if t <= T:
                    repaid += principal[t - 1]
        values.append((sign * pv, sign * income))
    return rates, values


def irrbb_gap(data):
    edges = list(data['gapBucketsPeriods']) + [None]
    buckets = [[F(0), F(0)] for _ in edges]
    for i in data['instruments']:
        flows = [(1, F(int(i['notionalMinor'])))] if i['kind'] == 'floating' else [(t + 1, p) for t, p in enumerate(irrbb_principal(i)) if p]
        for t, p in flows:
            k = next(j for j, e in enumerate(edges) if e is None or t <= e)
            buckets[k][0 if i['side'] == 'asset' else 1] += p
    return buckets


def gf_m82(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    executions = [(case['input'], observed[case['id']]) for case in spec['cases'] if computed(observed[case['id']])]
    separation_points = []
    for point in grid['niiSettings']:
        source = cases_of(spec, {point['case']})[point['case']]
        data = copy.deepcopy(source)
        data.update(balanceSheetTreatment=point['balanceSheetTreatment'], niiHorizonPeriods=point['niiHorizonPeriods'])
        out = run(data)
        executions.append((data, out))
        separation_points.append((observed[point['case']], out))
    floored_case = grid['floorRemoved']['case']
    data = dict(copy.deepcopy(cases_of(spec, {floored_case})[floored_case]), floorPpm=grid['floorRemoved']['floorPpm'])
    unfloored = run(data)
    executions.append((data, unfloored))

    shock_violations = tenors = 0
    valuation = earnings = gap_residual = F(0)
    measured = results = 0
    for data, out in executions:
        if not computed(out):
            continue
        measured += 1
        by_id = {r['shockId']: r for r in out['results']}
        _, base_values = irrbb_value(data, 'base', [0] * len(data['baseCurvePpm']))
        base_eve, base_nii = sum(v for v, _ in base_values), sum(i for _, i in base_values)
        for shock_id, bps in irrbb_shocks(data):
            result = by_id[shock_id]
            results += 1
            rates, values = irrbb_value(data, shock_id, bps)
            tenors += len(rates)
            reported = result['shockedCurvePpm']
            shock_violations += len(rates) if len(reported) != len(rates) else sum(a != b for a, b in zip(reported, rates))
            eve, nii = sum(v for v, _ in values), sum(i for _, i in values)
            for row, (pv, income) in zip(result['instruments'], values):
                valuation = max(valuation, abs(rational(row['presentValue']) - pv))
                earnings = max(earnings, abs(rational(row['horizonInterest']) - income))
            valuation = max(valuation, abs(rational(result['eve']) - eve), abs(int(result['eveMinor']) - half_even(eve)),
                            abs(int(result['deltaEveMinor']) - half_even(eve - base_eve)))
            earnings = max(earnings, abs(rational(result['nii']) - nii), abs(int(result['niiMinor']) - half_even(nii)),
                           abs(int(result['deltaNiiMinor']) - half_even(nii - base_nii)))
        # Repricing gap reconciliation.
        gap = out['repricingGap']
        expected = irrbb_gap(data)
        notional = {side: sum(int(i['notionalMinor']) for i in data['instruments'] if i['side'] == side) for side in ('asset', 'liability')}
        if len(gap) != len(expected):
            gap_residual = max(gap_residual, notional['asset'] + notional['liability'] + 1)
            continue
        gap_residual = max(gap_residual, abs(sum(int(g['assetsMinor']) for g in gap) - notional['asset']),
                           abs(sum(int(g['liabilitiesMinor']) for g in gap) - notional['liability']))
        running = 0
        for g, (assets, liabilities) in zip(gap, expected):
            running += int(g['gapMinor'])
            gap_residual = max(gap_residual, abs(int(g['gapMinor']) - (int(g['assetsMinor']) - int(g['liabilitiesMinor']))),
                               abs(int(g['cumulativeGapMinor']) - running),
                               abs(int(g['assetsMinor']) - half_even(assets)), abs(int(g['liabilitiesMinor']) - half_even(liabilities)))

    separation = compared = 0
    for source, out in separation_points:
        by_id = {r['shockId']: r for r in out['results']}
        for result in source['results']:
            compared += 1
            other = by_id.get(result['shockId'])
            separation += other is None or rational(other['eve']) != rational(result['eve']) or (
                [rational(i['presentValue']) for i in other['instruments']] != [rational(i['presentValue']) for i in result['instruments']])

    def shock(out, shock_id):
        return next(r for r in out['results'] if r['shockId'] == shock_id)

    reference = observed['reference-parallel-shocks']
    base = shock(reference, 'base')
    deltas = [rational(r['eve']) - rational(base['eve']) for r in reference['results'] if r['shockId'] != 'base']
    behaviour = next(b for b in reference['behaviouralSensitivity'] if b['shockId'] == 'up200')
    floored = observed[floored_case]
    unit = 'USD minor units'
    return [
        metric('shock-unit-violation-count', shock_violations, 'tenor points', tenors),
        metric('valuation-residual-max', valuation, unit, results),
        metric('earnings-residual-max', earnings, unit, results),
        metric('measure-separation-violation-count', separation, 'shock results', compared),
        metric('repricing-gap-reconciliation-residual-max', gap_residual, unit, measured),
        metric('eve-sensitivity-up200', rational(shock(reference, 'up200')['eve']) - rational(base['eve']), unit),
        metric('nii-sensitivity-up200', rational(shock(reference, 'up200')['nii']) - rational(base['nii']), unit),
        metric('eve-worst-shock-delta', min(deltas), unit),
        metric('floor-optionality-eve', rational(shock(floored, 'down700')['eve']) - rational(shock(unfloored, 'down700')['eve']), unit),
        metric('behavioural-switch-eve-effect', int(behaviour['deltaEveBehaviouralMinor']) - int(behaviour['deltaEveContractualMinor']), unit),
    ]


# --- GF-M83 deposit behaviour (#195) --------------------------------------------------------

def deposit_km(rows, horizons):
    """Exact Kaplan-Meier from (duration days, event) rows; None when the cohort is empty."""
    if not rows:
        return None
    times = sorted({d for d, e in rows if e})
    out = []
    for h in horizons:
        survival = F(1)
        for t in times:
            if t <= h:
                at_risk = sum(d >= t for d, _ in rows)
                survival *= F(at_risk - sum(e and d == t for d, e in rows), at_risk)
        at_risk = sum(d >= h for d, _ in rows)
        out.append({'survival': survival, 'atRisk': at_risk, 'status': 'estimated' if at_risk else 'beyond_follow_up'})
    return out


def deposit_expected(data):
    """Recompute exclusions, cohorts, balances, betas and retention from the input."""
    cutoff = date.fromisoformat(data['informationCutoff'])
    reference = date.fromisoformat(data['balanceReferenceDate'])
    excluded = {'rateObservations': 0, 'accountEvents': 0, 'balanceSnapshots': 0, 'accountsOpenedAfterCutoff': 0}
    segments = {}
    for segment in data['segments']:
        points = sorted((date.fromisoformat(o['date']), o) for o in data['rateObservations']
                        if o['segment'] == segment and date.fromisoformat(o['date']) <= cutoff)
        dx = [b['policyRatePpm'] - a['policyRatePpm'] for (_, a), (_, b) in zip(points, points[1:])]
        dy = [b['depositRatePpm'] - a['depositRatePpm'] for (_, a), (_, b) in zip(points, points[1:])]
        beta = None
        if len(dx) >= 3:
            mx, my = F(sum(dx), len(dx)), F(sum(dy), len(dy))
            sxx = sum((x - mx) ** 2 for x in dx)
            if sxx:
                beta = sum((x - mx) * (y - my) for x, y in zip(dx, dy)) / sxx
        segments[segment] = {'beta': beta, 'cumulative': F(sum(dy), sum(dx)) if sum(dx) else None, 'accounts': []}
    excluded['rateObservations'] = sum(date.fromisoformat(o['date']) > cutoff for o in data['rateObservations'])
    for a in data['accounts']:
        opened = date.fromisoformat(a['openDate'])
        if opened > cutoff:
            excluded['accountsOpenedAfterCutoff'] += 1
            continue
        exit_day, kind = None, None
        if a['exit'] is not None:
            when = date.fromisoformat(a['exit']['date'])
            if when > cutoff:
                excluded['accountEvents'] += 1
            else:
                exit_day, kind = when, a['exit']['kind']
        snaps = []
        for s in a['snapshots']:
            when = date.fromisoformat(s['date'])
            if when > cutoff:
                excluded['balanceSnapshots'] += 1
            else:
                snaps.append((when, int(s['balanceMinor']), int(s['surgeMinor'])))
        segments[a['segment']]['accounts'].append({'duration': ((exit_day or cutoff) - opened).days, 'kind': kind,
                                                   'exit': exit_day, 'snaps': sorted(snaps)})

    def balance(account, when):
        if account['exit'] is not None and account['exit'] <= when:
            return 0, 0
        last = (0, 0)
        for d, b, s in account['snaps']:
            if d <= when:
                last = (b, s)
        return last

    horizons = data['retentionHorizonsDays']
    for seg in segments.values():
        cohort = seg['accounts']
        seg['inCohort'] = len(cohort)
        seg['closures'] = sum(a['kind'] == 'customer_closure' for a in cohort)
        seg['migrations'] = sum(a['kind'] == 'internal_migration' for a in cohort)
        seg['open'] = sum(a['kind'] is None for a in cohort)
        seg['km'] = deposit_km([(a['duration'], a['kind'] == 'customer_closure') for a in cohort], horizons)
        seg['kmExit'] = deposit_km([(a['duration'], a['kind'] is not None) for a in cohort], horizons)
        totals = {}
        for label, when in (('reference', reference), ('cutoff', cutoff)):
            values = [balance(a, when) for a in cohort]
            totals[label] = (sum(b for b, _ in values), sum(b - s for b, s in values))
        seg['all'] = (totals['reference'][0], totals['cutoff'][0])
        seg['exSurge'] = (totals['reference'][1], totals['cutoff'][1])
    return excluded, segments


def gf_m83(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']['futureAppend']
    reference_computed = [case['id'] for case in spec['cases'] if computed(observed[case['id']])]
    executions = [(cases_of(spec, {name})[name], observed[name]) for name in reference_computed]
    leakage = []
    for name in reference_computed:
        data = copy.deepcopy(cases_of(spec, {name})[name])
        day = grid['date']
        for segment in data['segments']:
            data['rateObservations'].append(dict(segment=segment, date=day, **grid['rateObservation']))
        for account in data['accounts']:
            account['snapshots'].append(dict(date=day, **grid['snapshot']))
            if account['exit'] is None:
                account['exit'] = dict(grid['openAccountExit'])
        data['accounts'].append(dict(copy.deepcopy(grid['lateAccount']), segment=data['segments'][0]))
        out = run(data)
        executions.append((data, out))
        leakage.append((observed[name], out))

    exclusion_mismatch = measured = 0
    denominator_violations = segments_checked = 0
    residual = F(0)

    def growth(pair):
        return F(pair[1], pair[0]) - 1 if pair[0] else None

    for data, out in executions:
        if not computed(out):
            continue
        measured += 1
        excluded, expected = deposit_expected(data)
        exclusion_mismatch += out['excludedAfterCutoff'] != excluded
        reported = {s['segment']: s for s in out['segments']}
        for segment, exp in expected.items():
            segments_checked += 1
            got = reported.get(segment)
            if got is None:
                denominator_violations += 1
                continue
            accounts, balances, beta = got['accounts'], got['balances'], got['pricingBeta']
            bad = (accounts['inCohort'] != exp['inCohort'] or balances['denominatorAccounts'] != exp['inCohort']
                   or accounts['customerClosures'] != exp['closures'] or accounts['internalMigrations'] != exp['migrations']
                   or accounts['openAtCutoff'] != exp['open']
                   or [int(balances['allBalancesMinor'][k]) for k in ('reference', 'cutoff')] != list(exp['all'])
                   or [int(balances['excludingSurgeMinor'][k]) for k in ('reference', 'cutoff')] != list(exp['exSurge'])
                   or (beta['status'] == 'estimated') != (exp['beta'] is not None)
                   or (beta['cumulativeBeta'] is None) != (exp['cumulative'] is None)
                   or (balances['allBalancesMinor']['growth'] is None) != (growth(exp['all']) is None)
                   or (balances['excludingSurgeMinor']['growth'] is None) != (growth(exp['exSurge']) is None))
            for rows, km in ((got['retention']['atHorizons'], exp['km']), (got['retentionMigrationAsExit'], exp['kmExit'])):
                if km is None:  # empty cohort: retention is undefined and no horizon rows are expected
                    bad = bad or rows != []
                    continue
                if len(rows) != len(km):
                    bad = True
                    continue
                for row, want in zip(rows, km):
                    bad = bad or row['atRisk'] != want['atRisk'] or row['status'] != want['status']
                    residual = max(residual, abs(rational(row['survival']) - want['survival']))
            denominator_violations += bool(bad)
            if beta['status'] == 'estimated' and exp['beta'] is not None:
                residual = max(residual, abs(rational(beta['beta']) - exp['beta']))
            if beta['cumulativeBeta'] is not None and exp['cumulative'] is not None:
                residual = max(residual, abs(rational(beta['cumulativeBeta']) - exp['cumulative']))
            for key, pair in (('allBalancesMinor', exp['all']), ('excludingSurgeMinor', exp['exSurge'])):
                if balances[key]['growth'] is not None and growth(pair) is not None:
                    residual = max(residual, abs(rational(balances[key]['growth']) - growth(pair)))
    leaks = sum(canonical(a['segments']) != canonical(b.get('segments')) for a, b in leakage)

    def retail(name):
        return next(s for s in observed[name]['segments'] if s['segment'] == 'retail')

    ref = retail('reference-beta-km-balances')

    def at(rows, day):
        return rational(next(r for r in rows if r['day'] == day)['survival'])

    survival = at(ref['retention']['atHorizons'], 180)
    return [
        metric('cutoff-exclusion-mismatch-count', exclusion_mismatch, 'executions', measured),
        metric('cohort-denominator-violation-count', denominator_violations, 'segments', segments_checked),
        metric('estimate-recomputation-residual-max', residual, 'ratio', segments_checked),
        metric('future-leakage-violation-count', leaks, 'executions', len(leakage)),
        metric('pricing-beta-retail', rational(ref['pricingBeta']['beta']), 'ratio'),
        metric('cumulative-beta-cutoff-shift', rational(ref['pricingBeta']['cumulativeBeta'])
               - rational(retail('earlier-information-cutoff')['pricingBeta']['cumulativeBeta']), 'ratio'),
        metric('retention-180-retail', survival, 'ratio'),
        metric('migration-exit-sensitivity', survival - at(ref['retentionMigrationAsExit'], 180), 'ratio'),
        metric('surge-exclusion-sensitivity', rational(ref['balances']['allBalancesMinor']['growth'])
               - rational(ref['balances']['excludingSurgeMinor']['growth']), 'ratio'),
        metric('surge-definition-sensitivity', rational(retail('surge-flag-removed')['balances']['excludingSurgeMinor']['growth'])
               - rational(ref['balances']['excludingSurgeMinor']['growth']), 'ratio'),
    ]


# --- GF-M84 Basel RWA (#196) ----------------------------------------------------------------

N = NormalDist()


def asrf_corporate(pd, lgd, maturity, scaling):
    """BCBS corporate ASRF risk weight (K x 12.5 x scaling), written independently in float."""
    w = (1 - math.exp(-50 * pd)) / (1 - math.exp(-50))
    r = 0.12 * w + 0.24 * (1 - w)
    b = (0.11852 - 0.05478 * math.log(pd)) ** 2
    conditional = N.cdf(N.inv_cdf(pd) / math.sqrt(1 - r) + math.sqrt(r / (1 - r)) * N.inv_cdf(0.999))
    k = (lgd * conditional - pd * lgd) * (1 + (maturity - 2.5) * b) / (1 - 1.5 * b)
    return k * 12.5 * scaling


def basel_has_output(out):
    return computed(out) and 'rulePack' in out


def basel_rows(data, out):
    """Per exposure row: (posting residual, IRB float deviation or None)."""
    pack = data['rulePack']
    exposures = {e['id']: e for e in data['exposures']}
    sa = pack['saRiskWeights']
    for row in out['exposures']:
        e = exposures[row['id']]
        ead = int(e['onBalanceMinor']) + sum(F(pack['ccf'][o['type']]) * int(o['amountMinor']) for o in e['offBalance'])
        residual = abs(int(row['eadMinor']) - half_even(ead))
        if e['approach'] == 'irb_foundation':
            irb = pack['irbFoundationCorporate']
            pd = max(F(e['pd']), F(irb['pdFloor']))
            w = asrf_corporate(float(pd), float(F(irb['lgdSeniorUnsecured'])), float(F(irb['maturityYears'])), float(F(irb['scalingFactor'])))
            residual = max(residual, abs(int(row['rwaMinor']) - half_even(F(row['riskWeightFloat']) * ead)))
            yield residual, abs(row['riskWeightFloat'] - w)
            continue
        adjusted = F(0)
        for c in e['collateral']:
            if c['type'] in pack['collateralHaircuts']:
                haircut = F(pack['collateralHaircuts'][c['type']]) + (F(pack['fxHaircut']) if c['currencyMismatch'] else 0)
                adjusted += int(c['valueMinor']) * max(F(0), 1 - haircut)
        exposure = max(F(0), ead - adjusted)
        if e['defaulted']:
            obligor = F(pack['defaultedRiskWeight'])
        elif e['exposureClass'] == 'residential_mortgage':
            ltv = F(e['ltv'])
            obligor = next(F(b['riskWeight']) for b in pack['ltvBands'] if b['maxLtv'] is None or ltv <= F(b['maxLtv']))
        else:
            obligor = F(sa[e['exposureClass']][e['grade']])
        covered, guarantor = F(0), F(0)
        g = e['guarantee']
        if g is not None:
            guarantor = F(sa[g['guarantorClass']][g['guarantorGrade']])
            if guarantor < obligor:
                covered = min(exposure, F(int(g['coveredMinor'])))
        expected = covered * guarantor + (exposure - covered) * obligor
        residual = max(residual, abs(rational(row['rwaExact']) - expected), abs(int(row['rwaMinor']) - half_even(expected)))
        yield residual, None


def gf_m84(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {'reference-sa-crm-firb'})['reference-sa-crm-firb']

    def derive(exposure_id, change):
        data = copy.deepcopy(base)
        change(next(e for e in data['exposures'] if e['id'] == exposure_id))
        return data

    executions = [(case['input'], observed[case['id']]) for case in spec['cases']]
    irb_points = {}
    for ltv in grid['mortgageLtv']:
        data = derive('mortgage-75', lambda e: e.update(ltv=ltv))
        executions.append((data, run(data)))
    for pd in grid['irbPd']:
        data = derive('corp-irb', lambda e: e.update(pd=pd))
        irb_points[pd] = run(data)
        executions.append((data, irb_points[pd]))
    for value in grid['equityCollateralValueMinor']:
        data = derive('corp-bbb-equity-fx', lambda e: e['collateral'][0].update(valueMinor=value))
        executions.append((data, run(data)))
    for kind in grid['commitmentCcfType']:
        data = derive('corp-unrated-guaranteed', lambda e: e['offBalance'][0].update(type=kind))
        executions.append((data, run(data)))
    controls = []
    for change in ('reportingDate', 'ccf', 'pdFloor'):
        data = copy.deepcopy(base)
        if change == 'reportingDate':
            data['reportingDate'] = '2025-12-31'
        elif change == 'ccf':
            del data['rulePack']['ccf']['commitment_other']
        else:
            del data['rulePack']['irbFoundationCorporate']['pdFloor']
        controls.append(run(data))
    expected_codes = [c['expectedErrorCode'] for c in grid['rejectionControls']]

    pin = sum(out.get('errorCode') != code for out, code in zip(controls, expected_codes))
    allocation = posting = F(0)
    irb_deviation = 0.0
    irb_rows = capital_items = capital_violations = measured = 0
    for data, out in executions:
        if not basel_has_output(out):
            continue
        measured += 1
        pack = data['rulePack']
        digest = hashlib.sha256(json.dumps(pack, sort_keys=True, separators=(',', ':'), ensure_ascii=True).encode()).hexdigest()
        pinned = out['rulePack']
        pin += pinned['sha256'] != digest or any(pinned[k] != pack[k] for k in ('id', 'version', 'jurisdiction', 'effectiveFrom', 'effectiveUntil'))
        rows = out['exposures']
        total = sum(int(r['rwaMinor']) for r in rows)
        by_class = {}
        for r in rows:
            by_class[r['exposureClass']] = by_class.get(r['exposureClass'], 0) + int(r['rwaMinor'])
        reported = {k: int(v) for k, v in out['rwaByClassMinor'].items()}
        allocation = max(allocation, abs(int(out['totalRwaMinor']) - total), abs(int(out['totalRwaMinor']) - sum(reported.values())),
                         *(abs(reported.get(k, 0) - by_class.get(k, 0)) for k in set(reported) | set(by_class)))
        for residual, deviation in basel_rows(data, out):
            posting = max(posting, residual)
            if deviation is not None:
                irb_rows += 1
                irb_deviation = max(irb_deviation, deviation)
        # Capital bridge and ratios.
        cap = data['capital']
        cet1 = int(cap['cet1GrossMinor']) - sum(int(d['amountMinor']) for d in cap['deductions'])
        capital = {'cet1': cet1, 'tier1': cet1 + int(cap['at1Minor'])}
        capital['total'] = capital['tier1'] + int(cap['tier2Minor'])
        bridge = out['capitalBridgeMinor']
        for name, value in capital.items():
            capital_items += 1
            capital_violations += int(bridge[name]) != value
        unavailable = bool(out['unresolvedClassifications']) or total == 0
        for name, value in capital.items():
            capital_items += 1
            ratio = out['capitalRatios'][name]
            if unavailable:
                capital_violations += ratio['status'] != 'unavailable'
                continue
            exact = F(value, total)
            capital_violations += (ratio['status'] != 'computed' or int(ratio['numeratorMinor']) != value
                                   or int(ratio['denominatorRwaMinor']) != total or rational(ratio['ratio']) != exact
                                   or ratio['meetsMinimum'] != (exact >= F(pack['capitalMinimums'][name])))

    coverage, unresolved, exceptions, completeness = [], 0, 0, []
    for case in spec['cases']:
        out = observed[case['id']]
        if not basel_has_output(out):
            continue
        coverage.append(F(len(out['exposures']), len(case['input']['exposures'])))
        unresolved += len(out['unresolvedClassifications'])
        exceptions += len(out['dataExceptions'])
        used = out['sourceReferences']['rulesUsed']
        completeness.append(F(sum(k in case['input']['rulePack']['references'] for k in used), len(used)))

    def irb_rwa(out):
        return int(next(r for r in out['exposures'] if r['id'] == 'corp-irb')['rwaMinor'])

    return [
        metric('rule-pack-control-violation-count', pin, 'executions', measured + len(controls)),
        metric('rwa-allocation-residual-max', allocation, 'EUR minor units', measured),
        metric('rwa-posting-residual-max', posting, 'EUR minor units', measured),
        metric('irb-risk-weight-deviation-max', irb_deviation, 'ratio', irb_rows),
        metric('capital-reconciliation-violation-count', capital_violations, 'items', capital_items),
        metric('exposure-coverage-min', min(coverage), 'ratio'),
        metric('unresolved-classification-count', unresolved, 'exposures'),
        metric('data-exception-count', exceptions, 'items'),
        metric('source-reference-completeness-min', min(completeness), 'ratio'),
        metric('irb-pd-sensitivity', irb_rwa(irb_points['0.01']) - irb_rwa(irb_points['0.001']), 'EUR minor units'),
    ]


MEASURES = {'GF-M81': gf_m81, 'GF-M82': gf_m82, 'GF-M83': gf_m83, 'GF-M84': gf_m84}
