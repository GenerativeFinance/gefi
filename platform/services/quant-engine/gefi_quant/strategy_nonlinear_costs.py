"""GF-M75 slice 3: convex (nonlinear) trading costs in construction and evaluation.

Model-local synthetic conformance only. The baseline is the unchanged slice-1 `construct_strategy`
run on the same configuration, whose cost model must be linear (impactCoefficient 0). A declared
convex cost model (piecewise-linear tiers in participation |q|/ADV with nondecreasing marginal rates,
plus an optional power-law impact term) is then used twice:
  * construction: per eligible asset, a deterministic search over the lot grid between current
    holdings and the baseline target maximises the slice-1 composite alpha - risk - convexCost/NAV;
  * evaluation: the baseline targets are repriced under the same convex model.
The convex cost is charged exactly once, in the cost-aware run's cost stage, on its final trades.
The repricing of the baseline is evaluation only and is never added to the baseline's own charge.
The search is separable per asset; it is not a joint optimiser. Portfolio limits are checked after
the search and a violation is reported as infeasible (with residuals), never repaired or dropped.
"""
from fractions import Fraction as F
import math
from .reference_common import fields, identity, decimal, ratio, metadata, blocked, NumericalError
from .strategy_construction import construct_strategy, _parse, VERSION as CONSTRUCTION_VERSION

VERSION = 'strategy-nonlinear-costs-1.0.0'
STAGE_VERSIONS = {'search': 'convex-cost-lot-search-1.0.0', 'constraints': 'portfolio-limit-check-1.0.0',
                  'costs': 'convex-cost-model-1.0.0'}
MAX_TIERS = 20
MAX_CANDIDATES = 2000
SQRT_SCALE = 10 ** 30
EXPONENTS = {'1.5': F(3, 2), '2': F(2)}
UNITS = {'shares': 'shares_signed', 'money': 'minor_currency_units_exact_rational',
         'weights': 'fraction_of_navMinor_signed', 'participation': 'abs(tradeShares)/advShares (advShares from construction.costModel)',
         'marginalRate': 'fraction_of_trade_notional_per_share_within_tier',
         'impactCost': 'impactCoefficient*price*|q|*(|q|/adv)^(impactExponent-1), minor units',
         'turnover': 'one_way_fraction_of_navMinor', 'objective': 'dimensionless_declared_composite_not_a_forecast',
         'expectedAlpha': 'alphaScale*sum(w*score) over eligible assets', 'riskTerm': 'riskAversion*sum((w*vol)^2), diagonal',
         'costTerm': 'charged_cost_minor / navMinor'}


def _fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def _sqrt_bounds(x):
    """Certified rational enclosure lo <= sqrt(x) <= hi with hi - lo <= 1/(SQRT_SCALE*den); exact when x is a square."""
    n, d = x.numerator, x.denominator
    m = math.isqrt(n * d * SQRT_SCALE ** 2)
    if m * m == n * d * SQRT_SCALE ** 2:
        return F(m, SQRT_SCALE * d), F(m, SQRT_SCALE * d), True
    return F(m, SQRT_SCALE * d), F(m + 1, SQRT_SCALE * d), False


def _convex_model(m):
    fields(m, 'modelId version tiers impactCoefficient impactExponent', 'convexCostModel')
    identity(m['modelId'], 'convexCostModel.modelId')
    identity(m['version'], 'convexCostModel.version')
    tiers = m['tiers']
    if not isinstance(tiers, list) or not 1 <= len(tiers) <= MAX_TIERS:
        raise NumericalError('INPUT_FIELDS', 'convexCostModel.tiers')
    parsed, prev_cap, prev_rate = [], F(0), F(0)
    for i, t in enumerate(tiers):
        fields(t, 'upToParticipation marginalRate', f'convexCostModel.tiers.{i}')
        rate = decimal(t['marginalRate'], f'convexCostModel.tiers.{i}.marginalRate')
        if not 0 <= rate <= 1:
            raise NumericalError('RATE_DOMAIN', f'convexCostModel.tiers.{i}.marginalRate')
        if rate < prev_rate:
            raise NumericalError('COST_NOT_CONVEX', f'convexCostModel.tiers.{i}.marginalRate')
        last = i == len(tiers) - 1
        if (t['upToParticipation'] is None) != last:
            raise NumericalError('TIER_UNBOUNDED', f'convexCostModel.tiers.{i}.upToParticipation')
        cap = None if last else decimal(t['upToParticipation'], f'convexCostModel.tiers.{i}.upToParticipation')
        if cap is not None and cap <= prev_cap:
            raise NumericalError('TIER_ORDER', f'convexCostModel.tiers.{i}.upToParticipation')
        parsed.append((cap, rate))
        prev_cap, prev_rate = (cap if cap is not None else prev_cap), rate
    eta = decimal(m['impactCoefficient'], 'convexCostModel.impactCoefficient')
    if eta < 0:
        raise NumericalError('NEGATIVE_DOMAIN', 'convexCostModel.impactCoefficient')
    if m['impactExponent'] not in EXPONENTS:
        raise NumericalError('IMPACT_EXPONENT_POLICY', 'convexCostModel.impactExponent')
    return parsed, eta, EXPONENTS[m['impactExponent']]


def _cost(q, price, adv, tiers, eta, exponent):
    """Convex cost of a trade of q shares: exact tiers + impact (charged at the certified upper bound)."""
    q = abs(F(q))
    u = q / adv
    tier, start = F(0), F(0)
    for cap, rate in tiers:  # shares in each participation band times its marginal rate and price
        end = u if cap is None else min(u, cap)
        tier += rate * (end - start) * adv * price
        if cap is None or u <= cap:
            break
        start = cap
    if eta == 0 or q == 0:
        lo = hi = F(0)
        exact = True
    elif exponent == 2:
        lo = hi = eta * price * q * u
        exact = True
    else:
        root_lo, root_hi, exact = _sqrt_bounds(u)
        lo, hi = eta * price * q * root_lo, eta * price * q * root_hi
    return {'tier': tier, 'impactLower': lo, 'impact': hi, 'exact': exact}


def _cost_row(a, held, shares, price, adv, model):
    c = _cost(shares - held, price, adv, *model)
    q = shares - held
    return {'assetId': a, 'currentShares': held, 'targetShares': shares, 'tradeShares': q,
            'participation': ratio(F(abs(q)) / adv), 'tradeNotionalMinor': ratio(abs(q) * price),
            'tierCostMinor': ratio(c['tier']), 'impactCostMinor': ratio(c['impact']),
            'impactEnclosureMinor': [ratio(c['impactLower']), ratio(c['impact'])],
            'impactExactness': 'exact_rational' if c['exact'] else 'certified_upper_bound_sqrt_scale_1e-30',
            'costMinor': ratio(c['tier'] + c['impact'])}, c['tier'] + c['impact'], c['tier'] + c['impactLower']


def _grid(held, target, lot):
    """Candidates from current holdings toward the baseline target: held, interior lot multiples, target.

    Returns (count, list); the list is None when count exceeds MAX_CANDIDATES (counted lazily, never built).
    """
    if held == target:
        return 1, [held]
    step = 1 if target > held else -1
    first = (held // lot + 1) if step == 1 else -((-held) // lot + 1)
    last = (target - 1) // lot if step == 1 else -((-target - 1) // lot)
    interior = range(first, last + step, step)
    count = len(interior) + 2
    return count, (None if count > MAX_CANDIDATES else [held] + [k * lot for k in interior] + [target])


def _terms(v, shares, eligible):
    w = {a: F(shares[a] * v['price'][a], v['nav']) for a in v['ids']}
    alpha = v['alpha_scale'] * sum(w[a] * v['signals'][a][0] for a in eligible)
    risk = v['aversion'] * sum((w[a] * v['vol'][a]) ** 2 for a in eligible)
    return w, alpha, risk


def _objective(alpha, risk, cost, nav):
    return {'expectedAlpha': ratio(alpha), 'riskTerm': ratio(risk), 'costTerm': ratio(cost / nav),
            'net': ratio(alpha - risk - cost / nav)}


def _not_run(stage, reason):
    return {'version': STAGE_VERSIONS[stage], 'status': f'not_run_{reason}', 'costChargedMinor': ratio(0), 'assets': None}


def construct_with_convex_costs(c):
    fields(c, 'construction convexCostModel requestedAssurance', 'strategyNonlinearCosts')
    meta = metadata(c, 'GF-M75', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    k = c['construction']
    if not isinstance(k, dict) or k.get('requestedAssurance') != 'none':
        raise NumericalError('ASSURANCE_POLICY', 'construction.requestedAssurance')
    baseline = construct_strategy(k)
    v = _parse(k)
    if v['impact'] != 0:
        raise NumericalError('BASELINE_COST_NOT_LINEAR', 'construction.costModel.impactCoefficient')
    model = _convex_model(c['convexCostModel'])
    ids, nav = v['ids'], v['nav']
    common = {**meta, 'baselineVersion': CONSTRUCTION_VERSION, 'stageVersions': dict(STAGE_VERSIONS), 'units': UNITS,
              'convexCostModel': {'modelId': c['convexCostModel']['modelId'], 'version': c['convexCostModel']['version'],
                                  'convexity': 'verified_nondecreasing_tier_rates_and_impact_exponent_at_least_1'},
              'searchMethod': 'separable_per_asset_lot_grid_between_holdings_and_baseline_target_not_joint_optimiser',
              'baseline': baseline}
    if baseline['targets'] is None:
        return {**common, 'computationStatus': 'not_run_baseline_' + baseline['computationStatus'],
                'costAware': {'status': 'not_run_baseline_without_targets', 'targets': None,
                              'stages': {s: _not_run(s, 'baseline_without_targets') for s in STAGE_VERSIONS}},
                'comparison': None, 'costChargeLedger': _ledger(baseline, None)}
    base = {t['assetId']: t['targetShares'] for t in baseline['targets']}
    eligible = [r['assetId'] for r in baseline['stages']['riskScaling']['assets'] if r['rawWeight'] is not None]
    counted = {a: _grid(v['held'][a], base[a], v['lot'][a]) for a in eligible}
    grids = {a: grid for a, (_, grid) in counted.items()}
    over = [a for a in eligible if grids[a] is None]
    if over:
        return {**common, 'computationStatus': 'unavailable_candidate_limit',
                'costAware': {'status': 'unavailable_candidate_limit', 'targets': None, 'maxCandidatesPerAsset': MAX_CANDIDATES,
                              'assetsOverLimit': [{'assetId': a, 'candidateCount': counted[a][0]} for a in over],
                              'stages': {s: _not_run(s, 'candidate_limit') for s in STAGE_VERSIONS}},
                'comparison': None, 'costChargeLedger': _ledger(baseline, None)}
    # Stage A: per-asset search. Excluded assets keep the baseline target (0, liquidation), as in slice 1.
    chosen, search_rows, infeasible_assets = dict(base), [], []
    for a in ids:
        if a not in grids:
            search_rows.append({'assetId': a, 'status': 'excluded_baseline_target_kept', 'chosenShares': base[a],
                                'baselineTargetShares': base[a], 'candidateCount': 0, 'candidatesWithinBounds': 0,
                                'chosenObjectiveContribution': None, 'choiceCertification': 'not_applicable'})
            continue
        p, adv = v['price'][a], v['adv'][a]
        score, vol = v['signals'][a][0], v['vol'][a]
        scored = []
        for s in grids[a]:
            w = F(s * p, nav)
            if not v['lower'][a] <= w <= v['upper'][a]:
                continue
            _, hi, lo = _cost_row(a, v['held'][a], s, p, adv, model)
            gain = v['alpha_scale'] * w * score - v['aversion'] * (w * vol) ** 2
            scored.append((s, gain - hi / nav, gain - lo / nav))  # (shares, objective at charged cost, at lower bound)
        if not scored:
            infeasible_assets.append(a)
            search_rows.append({'assetId': a, 'status': 'infeasible_no_candidate_within_bounds', 'chosenShares': None,
                                'baselineTargetShares': base[a], 'candidateCount': len(grids[a]), 'candidatesWithinBounds': 0,
                                'chosenObjectiveContribution': None, 'choiceCertification': 'not_applicable'})
            continue
        best = scored[0]
        for row in scored[1:]:
            if row[1] > best[1]:  # strict: ties keep the candidate nearest current holdings
                best = row
        others = [row for row in scored if row is not best]
        exact = all(row[1] == row[2] for row in scored)
        certified = all(best[1] >= row[2] for row in others)
        chosen[a] = best[0]
        search_rows.append({'assetId': a, 'status': 'computed', 'chosenShares': best[0], 'baselineTargetShares': base[a],
                            'candidateCount': len(grids[a]), 'candidatesWithinBounds': len(scored),
                            'chosenObjectiveContribution': ratio(best[1]),
                            'choiceCertification': 'exact' if exact else 'certified_by_enclosure' if certified
                            else 'uncertified_enclosure_overlap'})
    search = {'version': STAGE_VERSIONS['search'], 'status': 'infeasible' if infeasible_assets else 'computed',
              'costChargedMinor': ratio(0), 'costUse': 'decision_only_not_charged', 'assets': search_rows}
    if infeasible_assets:
        return {**common, 'computationStatus': 'infeasible_cost_aware_constraints',
                'costAware': {'status': 'infeasible_no_candidate_within_bounds', 'targets': None,
                              'stages': {'search': search, 'constraints': _not_run('constraints', 'search_infeasible'),
                                         'costs': _not_run('costs', 'search_infeasible')}},
                'comparison': _comparison(v, baseline, base, None, eligible, model), 'costChargeLedger': _ledger(baseline, None)}
    # Stage B: portfolio limits on the chosen book; violations are reported, not repaired.
    w, alpha, risk = _terms(v, chosen, eligible)
    gross, net = sum(abs(x) for x in w.values()), sum(w.values())
    explanations = [{'code': 'bound_violated', 'assetId': a, 'weight': ratio(w[a])} for a in ids
                    if not v['lower'][a] <= w[a] <= v['upper'][a]]
    if gross > v['max_gross']:
        explanations.append({'code': 'gross_above_max', 'gross': ratio(gross), 'maxGross': ratio(v['max_gross'])})
    if not v['min_net'] <= net <= v['max_net']:
        explanations.append({'code': 'net_exposure_outside_band', 'net': ratio(net),
                             'netBand': [ratio(v['min_net']), ratio(v['max_net'])]})
    residuals = {'gross': ratio(gross), 'net': ratio(net), 'grossSlack': ratio(v['max_gross'] - gross),
                 'netLowerSlack': ratio(net - v['min_net']), 'netUpperSlack': ratio(v['max_net'] - net),
                 'boundSlack': [{'assetId': a, 'lowerSlack': ratio(w[a] - v['lower'][a]),
                                 'upperSlack': ratio(v['upper'][a] - w[a])} for a in ids]}
    limits = {'version': STAGE_VERSIONS['constraints'], 'status': 'infeasible' if explanations else 'feasible',
              'costChargedMinor': ratio(0), 'explanations': explanations, 'residuals': residuals}
    if explanations:
        return {**common, 'computationStatus': 'infeasible_cost_aware_constraints',
                'costAware': {'status': 'infeasible_portfolio_limits', 'targets': None, 'proposedShares': chosen,
                              'stages': {'search': search, 'constraints': limits, 'costs': _not_run('costs', 'infeasible_limits')}},
                'comparison': _comparison(v, baseline, base, None, eligible, model), 'costChargeLedger': _ledger(baseline, None)}
    # Stage C: convex cost charged exactly once on the final cost-aware trade list.
    rows, total = [], F(0)
    for a in ids:
        row, charged, _ = _cost_row(a, v['held'][a], chosen[a], v['price'][a], v['adv'][a], model)
        rows.append(row)
        total += charged
    costs = {'version': STAGE_VERSIONS['costs'], 'status': 'computed', 'costChargedMinor': ratio(total),
             'totalCostMinor': ratio(total), 'assets': rows}
    exposure = {a: chosen[a] * v['price'][a] for a in ids}
    traded = sum(abs(chosen[a] - v['held'][a]) * v['price'][a] for a in ids)
    aware = {'status': 'computed', 'stages': {'search': search, 'constraints': limits, 'costs': costs},
             'targets': [{'assetId': a, 'targetShares': chosen[a], 'targetExposureMinor': ratio(exposure[a]),
                          'finalWeight': ratio(w[a]), 'minusBaselineShares': chosen[a] - base[a]} for a in ids],
             'residualCashMinor': ratio(nav - sum(exposure.values())),
             'oneWayTurnover': ratio(F(traded, nav) / 2), 'objective': _objective(alpha, risk, total, nav)}
    return {**common, 'computationStatus': 'computed_provisional', 'costAware': aware,
            'comparison': _comparison(v, baseline, base, (alpha, risk, total), eligible, model),
            'costChargeLedger': _ledger(baseline, total)}


def _comparison(v, baseline, base, aware, eligible, model):
    """Baseline under its own linear charge and repriced under the convex model; cost-aware run if computed."""
    nav = v['nav']
    rows = [_cost_row(a, v['held'][a], base[a], v['price'][a], v['adv'][a], model) for a in v['ids']]
    repriced = sum(r[1] for r in rows)
    o = baseline['objective']
    alpha, risk = _fr(o['expectedAlpha']), _fr(o['riskTerm'])
    out = {'baselineLinearCharged': {**o, 'chargedCostMinor': baseline['stages']['costs']['totalCostMinor']},
           'baselineUnderConvexCost': {**_objective(alpha, risk, repriced, nav), 'repricedCostMinor': ratio(repriced),
                                       'assets': [r[0] for r in rows], 'costUse': 'evaluation_only_not_charged'},
           'baselineOneWayTurnover': baseline['oneWayTurnover'], 'costAwareUnderConvexCost': None,
           'costAwareMinusBaselineUnderConvexCost': None}
    if aware is not None:
        a_alpha, a_risk, a_cost = aware
        out['costAwareUnderConvexCost'] = _objective(a_alpha, a_risk, a_cost, nav)
        out['costAwareMinusBaselineUnderConvexCost'] = {
            'expectedAlpha': ratio(a_alpha - alpha), 'riskTerm': ratio(a_risk - risk),
            'costTerm': ratio((a_cost - repriced) / nav),
            'net': ratio((a_alpha - a_risk - a_cost / nav) - (alpha - risk - repriced / nav))}
    return out


def _ledger(baseline, aware_total):
    """One charge per run: the baseline's slice-1 linear charge and, if computed, the cost-aware convex charge."""
    rows = [{'run': 'baseline', 'costModel': 'slice1_linear_proportional', 'stage': 'costs',
             'chargedMinor': baseline['stages']['costs']['costChargedMinor'],
             'stagesCharging': [s for s, x in baseline['stages'].items() if _fr(x['costChargedMinor']) != 0]}]
    if aware_total is not None:
        rows.append({'run': 'costAware', 'costModel': 'declared_convex', 'stage': 'costs', 'chargedMinor': ratio(aware_total),
                     'stagesCharging': ['costs'] if aware_total != 0 else []})
    return rows
