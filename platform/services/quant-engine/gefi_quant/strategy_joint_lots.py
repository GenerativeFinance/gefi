"""GF-M75 bounded joint hold-or-lot construction; proposals, never orders.

Exact finite enumeration with full supplied PSD covariance and quadratic/tier
costs. Certificates cover only this declared finite domain, not a continuous,
larger-universe, calibrated-return or authorized application problem.
Legacy constructors, observations and experimental holdouts are unchanged.
"""
from fractions import Fraction as F
from itertools import product
import math

from .reference_common import fields, decimal, ratio, metadata, blocked, NumericalError, integer, amount, day
from .strategy_construction import _parse
from .strategy_nonlinear_costs import _convex_model, _cost_row
from .strategy_outcomes import _covariance

VERSION = 'strategy-joint-lots-1.0.0'
MAX_ASSETS = 3
MAX_JOINT_CANDIDATES = 20000
MAX_ABS_SHARES = 10**9
STAGE_VERSIONS = {'signalValidation': 'joint-signal-eligibility-1.0.0',
                  'search': 'exact-joint-hold-or-lot-grid-1.0.0',
                  'constraints': 'joint-covariance-cash-limits-1.0.0',
                  'costs': 'exact-tier-quadratic-costs-1.0.0'}


def _status(v, a):
    if a not in v['signals']:
        return 'missing_signal'
    if v['signals'][a][2] != v['horizon']:
        return 'incompatible_horizon'
    if v['signals'][a][1] > v['max_age']:
        return 'stale_signal'
    if a not in v['vol']:
        return 'missing_risk_estimate'
    return 'eligible'


def _domain(v, a, eligible, limit):
    """Count lazily before constructing any range; retained odd-lot holdings allowed."""
    held, lot = v['held'][a], v['lot'][a]
    unit = F(v['price'][a], v['nav'])
    if not eligible:
        allowed = v['lower'][a] <= held * unit <= v['upper'][a]
        return {'firstLot': None, 'lastLot': None, 'includeHeld': allowed, 'count': int(allowed)}
    first = max(math.ceil(v['lower'][a] / (unit * lot)), math.ceil(F(held - limit, lot)))
    last = min(math.floor(v['upper'][a] / (unit * lot)), math.floor(F(held + limit, lot)))
    extra = held % lot != 0 and v['lower'][a] <= held * unit <= v['upper'][a]
    return {'firstLot': first, 'lastLot': last, 'includeHeld': extra,
            'count': max(0, last - first + 1) + int(extra)}


def construct_joint_lots(c):
    fields(c, 'construction convexCostModel covarianceModel jointPolicy requestedAssurance', 'strategyJointLots')
    meta = metadata(c, 'GF-M75', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    construction = c['construction']
    fields(construction, 'decisionDate signalPolicy signals portfolio riskModel targetGross constraints costModel objective requestedAssurance', 'construction')
    if construction['requestedAssurance'] != 'none':
        raise NumericalError('ASSURANCE_POLICY', 'construction.requestedAssurance')
    positions = construction.get('portfolio', {}).get('positions') if isinstance(construction.get('portfolio'), dict) else None
    if not isinstance(positions, list) or not 1 <= len(positions) <= MAX_ASSETS:
        raise NumericalError('JOINT_ASSET_LIMIT', 'construction.portfolio.positions')
    v = _parse(construction); ids = sorted(v['ids']); nav = v['nav']
    if any(abs(s) > MAX_ABS_SHARES for s in v['held'].values()):
        raise NumericalError('JOINT_SHARE_DOMAIN', 'construction.portfolio.positions.currentShares')
    if v['rate'] != 0 or v['impact'] != 0:
        raise NumericalError('BASELINE_COST_MUST_BE_ZERO', 'construction.costModel')
    model = _convex_model(c['convexCostModel'])
    if c['convexCostModel']['impactExponent'] != '2':
        raise NumericalError('JOINT_QUADRATIC_PROFILE_REQUIRED', 'convexCostModel.impactExponent')
    sigma = _covariance(c['covarianceModel'], ids, day(construction['decisionDate'], 'decisionDate'), 'covarianceModel')
    policy = c['jointPolicy']
    fields(policy, 'maxJointCandidates maxOneWayTurnover maxTradeShares minPostCostCashMinor', 'jointPolicy')
    ceiling = integer(policy['maxJointCandidates'], 1, MAX_JOINT_CANDIDATES, 'jointPolicy.maxJointCandidates')
    turnover_limit = decimal(policy['maxOneWayTurnover'], 'jointPolicy.maxOneWayTurnover')
    if turnover_limit < 0:
        raise NumericalError('NEGATIVE_DOMAIN', 'jointPolicy.maxOneWayTurnover')
    if not isinstance(policy['maxTradeShares'], dict) or set(policy['maxTradeShares']) != set(ids):
        raise NumericalError('JOINT_LIQUIDITY_KEYS', 'jointPolicy.maxTradeShares')
    limits = {a: amount(policy['maxTradeShares'][a], 'jointPolicy.maxTradeShares.' + a) for a in ids}
    if any(not 0 <= x <= MAX_ABS_SHARES for x in limits.values()):
        raise NumericalError('JOINT_LIQUIDITY_DOMAIN', 'jointPolicy.maxTradeShares')
    min_cash = amount(policy['minPostCostCashMinor'], 'jointPolicy.minPostCostCashMinor')
    statuses = {a: _status(v, a) for a in ids}
    common = {**meta, 'currency': construction['portfolio']['currency'], 'navMinor': ratio(nav),
              'executionStatus': 'proposal_only_no_orders', 'stageVersions': dict(STAGE_VERSIONS),
              'profile': 'one_to_three_assets_exact_tier_quadratic_full_covariance_hold_or_lot_grid',
              'certificateScope': 'declared_finite_grid_only_not_continuous_or_larger_universe',
              'signalEligibility': [{'assetId': a, 'status': statuses[a],
                                     'excludedPositionPolicy': 'freeze_current_no_trade' if statuses[a] != 'eligible' else None} for a in ids],
              'grossBudget': ratio(min(v['target_gross'], v['max_gross'])),
              'tieBreak': 'highest_net_objective_then_lowest_turnover_then_lexicographic_shares_in_sorted_asset_order',
              'riskModel': {'modelId': c['covarianceModel']['modelId'], 'version': c['covarianceModel']['version'],
                            'scope': 'riskAversion_times_annualised_full_covariance_variance_all_positions'},
              'limitations': ['Supplied scores, risk, costs and source rights are not authenticated or calibrated.',
                              'Excluded positions are frozen and still consume risk, cash and exposure limits.',
                              'TargetGross is a hard ceiling together with maxGross; no full-investment requirement is inferred.',
                              'Post-cost cash reserves exactly one fee charge; no execution, financing or future outcomes simulated.',
                              'Complete-workload proof unsupported; shared experiment and authorized service acceptance not established.']}
    domains = {a: _domain(v, a, statuses[a] == 'eligible', limits[a]) for a in ids}
    total = math.prod(d['count'] for d in domains.values())
    search = {'version': STAGE_VERSIONS['search'], 'candidateCount': str(total), 'maxJointCandidates': ceiling,
              'enumeratedCandidates': 0, 'feasibleCandidates': 0,
              'domainByAsset': [{'assetId': a, 'firstLot': None if domains[a]['firstLot'] is None else str(domains[a]['firstLot']),
                                'lastLot': None if domains[a]['lastLot'] is None else str(domains[a]['lastLot']),
                                'includeHeld': domains[a]['includeHeld'], 'count': str(domains[a]['count'])} for a in ids],
              'costChargedMinor': ratio(0), 'rejections': {k: 0 for k in ('gross', 'net', 'turnover', 'post_cost_cash')},
              'rejectionCountRule': 'exclusive_first_failed_constraint_in_declared_order'}
    def finish(status, reason, targets=None, objective=None, constraints=None, costs=None):
        return {**common, 'computationStatus': status, 'reason': reason, 'search': search,
                'targets': targets, 'objective': objective, 'constraints': constraints,
                'costs': costs or {'version': STAGE_VERSIONS['costs'], 'status': 'not_run', 'costChargedMinor': ratio(0), 'assets': None}}
    if not any(s == 'eligible' for s in statuses.values()):
        return finish('unavailable', 'NO_ELIGIBLE_SIGNAL')
    if total == 0:
        return finish('infeasible', 'NO_FEASIBLE_DECLARED_GRID_POINT',
                      constraints={'version': STAGE_VERSIONS['constraints'], 'certificate': 'finite_domain_exhausted',
                                   'costChargedMinor': ratio(0), 'residuals': None})
    if total > ceiling:
        return finish('unavailable', 'JOINT_CANDIDATE_LIMIT')
    for a, d in domains.items():
        if (d['firstLot'] is not None and d['firstLot'] <= d['lastLot']
                and max(abs(d['firstLot'] * v['lot'][a]), abs(d['lastLot'] * v['lot'][a])) > MAX_ABS_SHARES):
            return finish('unavailable', 'JOINT_TARGET_SHARE_DOMAIN')
    # No range allocation or cost evaluation occurs before total-work/profile checks.
    grids = {}
    tables = {}
    for a in ids:
        d = domains[a]
        grid = [] if d['firstLot'] is None else [k * v['lot'][a] for k in range(d['firstLot'], d['lastLot'] + 1)]
        if d['includeHeld']:
            grid.append(v['held'][a])
        grids[a] = sorted(grid); tables[a] = {}
        for shares in grids[a]:
            row, fee, lower_fee = _cost_row(a, v['held'][a], shares, v['price'][a], v['adv'][a], model)
            assert fee == lower_fee  # This profile admits exact quadratic impact only.
            weight = F(shares * v['price'][a], nav)
            alpha = v['alpha_scale'] * weight * v['signals'][a][0] if statuses[a] == 'eligible' else F(0)
            tables[a][shares] = (weight, alpha, fee, F(abs(shares - v['held'][a]) * v['price'][a], 2 * nav), row)
    best = None; best_key = None
    for shares in product(*(grids[a] for a in ids)):
        search['enumeratedCandidates'] += 1
        terms = [tables[a][s] for a, s in zip(ids, shares)]
        weights = [t[0] for t in terms]; gross = sum(map(abs, weights)); net = sum(weights)
        turnover = sum(t[3] for t in terms); fee = sum(t[2] for t in terms)
        cash = nav * (1 - net) - fee
        reason = ('gross' if gross > min(v['max_gross'], v['target_gross']) else
                  'net' if not v['min_net'] <= net <= v['max_net'] else
                  'turnover' if turnover > turnover_limit else
                  'post_cost_cash' if cash < min_cash else None)
        if reason:
            search['rejections'][reason] += 1
            continue
        search['feasibleCandidates'] += 1
        alpha = sum(t[1] for t in terms)
        variance = sum(weights[i] * weights[j] * sigma[a, b] for i, a in enumerate(ids) for j, b in enumerate(ids))
        risk = v['aversion'] * variance; objective = alpha - risk - fee / nav
        key = (objective, -turnover, tuple(-s for s in shares))
        if best_key is None or key > best_key:
            best_key = key
            best = shares, terms, gross, net, turnover, fee, cash, alpha, variance, risk, objective
    if best is None:
        return finish('infeasible', 'NO_FEASIBLE_DECLARED_GRID_POINT',
                      constraints={'version': STAGE_VERSIONS['constraints'], 'certificate': 'finite_domain_exhausted',
                                   'costChargedMinor': ratio(0), 'residuals': None})
    shares, terms, gross, net, turnover, fee, cash, alpha, variance, risk, objective = best
    residuals = {'grossSlack': ratio(min(v['max_gross'], v['target_gross']) - gross),
                 'netLowerSlack': ratio(net - v['min_net']), 'netUpperSlack': ratio(v['max_net'] - net),
                 'turnoverSlack': ratio(turnover_limit - turnover), 'postCostCashSlackMinor': ratio(cash - min_cash),
                 'budgetIdentityResidualMinor': ratio(nav * net + cash + fee - nav),
                 'byAsset': [{'assetId': a, 'lowerSlack': ratio(t[0] - v['lower'][a]),
                              'upperSlack': ratio(v['upper'][a] - t[0]),
                              'liquiditySlackShares': limits[a] - abs(s - v['held'][a])} for a, s, t in zip(ids, shares, terms)]}
    return finish('computed', None,
                  targets=[{'assetId': a, 'currentShares': v['held'][a], 'targetShares': s,
                            'tradeShares': s - v['held'][a], 'finalWeight': ratio(t[0]),
                            'targetExposureMinor': ratio(s * v['price'][a]),
                            'deltaFromCurrentWeight': ratio(F((s - v['held'][a]) * v['price'][a], nav))} for a, s, t in zip(ids, shares, terms)],
                  objective={'expectedAlpha': ratio(alpha), 'annualisedVariance': ratio(variance), 'riskTerm': ratio(risk),
                             'costTerm': ratio(fee / nav), 'net': ratio(objective), 'oneWayTurnover': ratio(turnover),
                             'preCostCashMinor': ratio(nav * (1 - net)), 'postCostCashMinor': ratio(cash),
                             'certificate': 'maximum_declared_objective_over_all_feasible_grid_points'},
                  constraints={'version': STAGE_VERSIONS['constraints'], 'certificate': 'all_declared_limits_checked',
                               'costChargedMinor': ratio(0), 'residuals': residuals},
                  costs={'version': STAGE_VERSIONS['costs'], 'status': 'computed', 'costChargedMinor': ratio(fee),
                         'assets': [t[4] for t in terms]})
