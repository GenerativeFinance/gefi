"""GF-M75 deterministic staged strategy construction (model-local, synthetic conformance only).

Stages: signal validation -> risk scaling -> constraint projection -> lot sizing -> costs.
Each stage declares its own version and status. The constraint stage is a deterministic
projection heuristic (clip, then proportional gross scaling, then checks), NOT an optimiser:
'infeasible' means the heuristic produced no feasible point; only explanations flagged
provenInfeasible=True are structural impossibilities of the declared bounds.
"""
from decimal import Decimal, localcontext
from fractions import Fraction as F
import math
import re
from .reference_common import fields, identity, decimal, ratio, metadata, blocked, NumericalError, day, integer, amount

VERSION = 'strategy-construction-1.0.0'
STAGE_VERSIONS = {'signalValidation': 'signal-validation-1.0.0', 'riskScaling': 'risk-scaling-1.0.0',
                  'constraints': 'constraint-projection-1.0.0', 'sizing': 'lot-sizing-1.0.0',
                  'costs': 'cost-model-1.0.0'}
UNITS = {'weights': 'fraction_of_navMinor_signed', 'score': 'caller_signal_units',
         'annualisedVol': 'fraction_per_year', 'signalAge': 'calendar_days', 'horizon': 'calendar_days',
         'shares': 'shares_signed', 'priceMinor': 'minor_currency_units_per_share', 'money': 'minor_currency_units_exact_rational',
         'advShares': 'shares_per_day', 'proportionalRate': 'fraction_of_trade_notional',
         'impactCoefficient': 'fraction_of_trade_notional_at_participation_1; impact=k*price*|q|*sqrt(|q|/adv)',
         'turnover': 'one_way_fraction_of_navMinor', 'expectedAlpha': 'fraction_of_navMinor (sum w*score*alphaScale)',
         'riskTerm': 'riskAversion*sum((w*annualisedVol)^2), diagonal_only_ignores_correlation',
         'costTerm': 'fraction_of_navMinor', 'objective': 'dimensionless_declared_composite_not_a_forecast'}


def _r(value):
    return None if value is None else ratio(value)


def _positive(value, field):
    n = amount(value, field)
    if n <= 0:
        raise NumericalError('NONPOSITIVE_DOMAIN', field)
    return n


def _keyed(mapping, ids, field, parse, complete=True):
    if not isinstance(mapping, dict):
        raise NumericalError('INPUT_FIELDS', field)
    if set(mapping) - set(ids):
        raise NumericalError('UNKNOWN_ASSET', field)
    if complete and set(mapping) != set(ids):
        raise NumericalError('MISSING_ASSET', field)
    return {k: parse(v, f'{field}.{k}') for k, v in mapping.items()}


def _sqrt(x):
    """Exact rational square root when x is a rational square, else 50-significant-digit decimal."""
    rn, rd = math.isqrt(x.numerator), math.isqrt(x.denominator)
    if rn * rn == x.numerator and rd * rd == x.denominator:
        return F(rn, rd), 'exact_rational'
    with localcontext() as ctx:
        ctx.prec = 50
        return F((Decimal(x.numerator) / Decimal(x.denominator)).sqrt()), 'decimal_sqrt_50_significant_digits'


def _not_run(stage, reason):
    return {'version': STAGE_VERSIONS[stage], 'status': f'not_run_{reason}', 'costChargedMinor': ratio(0), 'assets': None}


def _parse(c):
    decision = day(c['decisionDate'], 'decisionDate')
    p = c['portfolio']
    fields(p, 'currency navMinor positions', 'portfolio')
    if not isinstance(p['currency'], str) or not re.fullmatch('[A-Z]{3}', p['currency']):
        raise NumericalError('INVALID_CURRENCY', 'portfolio.currency')
    nav = _positive(p['navMinor'], 'portfolio.navMinor')
    if not isinstance(p['positions'], list) or not 1 <= len(p['positions']) <= 500:
        raise NumericalError('INPUT_FIELDS', 'portfolio.positions')
    ids, price, lot, held = [], {}, {}, {}
    for row in p['positions']:
        fields(row, 'assetId priceMinor lotSize currentShares', 'portfolio.positions')
        a = identity(row['assetId'], 'portfolio.positions.assetId')
        if a in price:
            raise NumericalError('DUPLICATE_ASSET', 'portfolio.positions')
        ids.append(a)
        price[a] = _positive(row['priceMinor'], 'priceMinor')
        lot[a] = integer(row['lotSize'], 1, 1_000_000_000, 'lotSize')
        held[a] = amount(row['currentShares'], 'currentShares')
    policy = c['signalPolicy']
    fields(policy, 'horizonDays maxSignalAgeDays', 'signalPolicy')
    horizon = integer(policy['horizonDays'], 1, 3660, 'signalPolicy.horizonDays')
    max_age = integer(policy['maxSignalAgeDays'], 0, 3660, 'signalPolicy.maxSignalAgeDays')
    if not isinstance(c['signals'], list) or len(c['signals']) > 500:
        raise NumericalError('INPUT_FIELDS', 'signals')
    signals = {}
    for s in c['signals']:
        fields(s, 'assetId score asOf horizonDays', 'signals')
        a = identity(s['assetId'], 'signals.assetId')
        if a not in price:
            raise NumericalError('UNKNOWN_ASSET', 'signals.assetId')
        if a in signals:
            raise NumericalError('DUPLICATE_SIGNAL', 'signals.assetId')
        as_of = day(s['asOf'], 'signals.asOf')
        if as_of > decision:
            raise NumericalError('LOOK_AHEAD', 'signals.asOf')
        signals[a] = (decimal(s['score'], 'signals.score'), (decision - as_of).days,
                      integer(s['horizonDays'], 1, 3660, 'signals.horizonDays'))
    rm = c['riskModel']
    fields(rm, 'modelId version annualisedVol', 'riskModel')
    vol = _keyed(rm['annualisedVol'], ids, 'riskModel.annualisedVol', decimal, complete=False)
    if any(v <= 0 for v in vol.values()):
        raise NumericalError('NONPOSITIVE_VOLATILITY', 'riskModel.annualisedVol')
    target_gross = decimal(c['targetGross'], 'targetGross')
    k = c['constraints']
    fields(k, 'lower upper maxGross minNet maxNet', 'constraints')
    lower = _keyed(k['lower'], ids, 'constraints.lower', decimal)
    upper = _keyed(k['upper'], ids, 'constraints.upper', decimal)
    max_gross, min_net, max_net = (decimal(k[n], f'constraints.{n}') for n in ('maxGross', 'minNet', 'maxNet'))
    if target_gross <= 0 or max_gross <= 0:
        raise NumericalError('GROSS_DOMAIN', 'targetGross/maxGross')
    if any(lower[a] > upper[a] for a in ids):
        raise NumericalError('BOUNDS_ORDER', 'constraints.lower/upper')
    if min_net > max_net:
        raise NumericalError('NET_BAND_ORDER', 'constraints.minNet/maxNet')
    cm = c['costModel']
    fields(cm, 'modelId version proportionalRate impactCoefficient advShares', 'costModel')
    rate, impact = decimal(cm['proportionalRate'], 'proportionalRate'), decimal(cm['impactCoefficient'], 'impactCoefficient')
    if rate < 0 or impact < 0:
        raise NumericalError('NEGATIVE_DOMAIN', 'costModel')
    adv = _keyed(cm['advShares'], ids, 'costModel.advShares', _positive)
    ob = c['objective']
    fields(ob, 'alphaScale riskAversion', 'objective')
    alpha_scale, aversion = decimal(ob['alphaScale'], 'alphaScale'), decimal(ob['riskAversion'], 'riskAversion')
    if alpha_scale < 0 or aversion < 0:
        raise NumericalError('NEGATIVE_DOMAIN', 'objective')
    for model, field in ((rm, 'riskModel'), (cm, 'costModel')):
        identity(model['modelId'], f'{field}.modelId')
        identity(model['version'], f'{field}.version')
    return dict(ids=ids, nav=nav, price=price, lot=lot, held=held, horizon=horizon, max_age=max_age, signals=signals,
                vol=vol, target_gross=target_gross, lower=lower, upper=upper, max_gross=max_gross, min_net=min_net,
                max_net=max_net, rate=rate, impact=impact, adv=adv, alpha_scale=alpha_scale, aversion=aversion)


def _constrain(ids, raw, lower, upper, max_gross, min_net, max_net):
    """Clip eligible weights to bounds, scale gross down proportionally, then check every limit."""
    clipped = {a: (min(max(raw[a], lower[a]), upper[a]) if a in raw else F(0)) for a in ids}
    gross = sum(abs(v) for v in clipped.values())
    factor = max_gross / gross if gross > max_gross else F(1)
    final = {a: v * factor for a, v in clipped.items()}
    net, final_gross = sum(final.values()), sum(abs(v) for v in final.values())
    eligible = [a for a in ids if a in raw]
    explanations = []
    min_gross = sum(max(lower[a], 0) + max(-upper[a], 0) for a in eligible)
    if min_gross > max_gross:
        explanations.append({'code': 'bounds_imply_gross_above_max', 'provenInfeasible': True,
                             'minimumGrossFromBounds': ratio(min_gross), 'maxGross': ratio(max_gross)})
    lo_net, hi_net = sum(lower[a] for a in eligible), sum(upper[a] for a in eligible)
    if lo_net > max_net or hi_net < min_net:
        explanations.append({'code': 'bounds_force_net_outside_band', 'provenInfeasible': True,
                             'netRangeFromBounds': [ratio(lo_net), ratio(hi_net)], 'netBand': [ratio(min_net), ratio(max_net)]})
    for a in ids:
        if a not in raw and not lower[a] <= 0 <= upper[a]:
            explanations.append({'code': 'excluded_asset_bound_excludes_zero', 'provenInfeasible': True, 'assetId': a,
                                 'lower': ratio(lower[a]), 'upper': ratio(upper[a])})
        elif a in raw and not lower[a] <= final[a] <= upper[a]:
            explanations.append({'code': 'bound_violated_after_gross_scaling', 'provenInfeasible': False, 'assetId': a,
                                 'weight': ratio(final[a]), 'lower': ratio(lower[a]), 'upper': ratio(upper[a])})
    if not min_net <= net <= max_net:
        explanations.append({'code': 'net_exposure_outside_band', 'provenInfeasible': False, 'net': ratio(net),
                             'netBand': [ratio(min_net), ratio(max_net)]})
    return clipped, factor, final, explanations, {
        'grossSlack': ratio(max_gross - final_gross), 'netLowerSlack': ratio(net - min_net), 'netUpperSlack': ratio(max_net - net),
        'gross': ratio(final_gross), 'net': ratio(net)}


def construct_strategy(c):
    fields(c, 'decisionDate signalPolicy signals portfolio riskModel targetGross constraints costModel objective requestedAssurance', 'strategyConstruction')
    meta = metadata(c, 'GF-M75', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    v = _parse(c)
    ids, nav, price = v['ids'], v['nav'], v['price']
    # Stage 1: signal validation (look-ahead already rejected as an input error).
    status = {}
    for a in ids:
        s = v['signals'].get(a)
        status[a] = ('missing_signal' if s is None else 'incompatible_horizon' if s[2] != v['horizon']
                     else 'stale_signal' if s[1] > v['max_age'] else 'valid')
    stage1 = {'version': STAGE_VERSIONS['signalValidation'], 'status': 'computed', 'costChargedMinor': ratio(0),
              'portfolioHorizonDays': v['horizon'], 'maxSignalAgeDays': v['max_age'],
              'assets': [{'assetId': a, 'status': status[a], 'score': _r(v['signals'][a][0]) if a in v['signals'] else None,
                          'ageDays': v['signals'][a][1] if a in v['signals'] else None,
                          'signalHorizonDays': v['signals'][a][2] if a in v['signals'] else None} for a in ids]}
    # Stage 2: risk scaling, w = (score/vol) scaled so that sum|w| = targetGross exactly.
    rstatus = {a: ('excluded_' + status[a] if status[a] != 'valid' else 'missing_risk_estimate' if a not in v['vol'] else 'eligible') for a in ids}
    signal = {a: v['signals'][a][0] / v['vol'][a] for a in ids if rstatus[a] == 'eligible'}
    denominator = sum(abs(x) for x in signal.values())
    common = {**meta, 'currency': c['portfolio']['currency'], 'navMinor': ratio(nav), 'units': UNITS,
              'stageVersions': dict(STAGE_VERSIONS),
              'riskModel': {'modelId': c['riskModel']['modelId'], 'version': c['riskModel']['version']},
              'costModel': {'modelId': c['costModel']['modelId'], 'version': c['costModel']['version']},
              'constraintMethod': 'deterministic_projection_heuristic_clip_then_proportional_gross_scale_not_optimiser',
              'executionStatus': 'not_executed_separate_authorised_system'}
    if denominator == 0:
        stage2 = {'version': STAGE_VERSIONS['riskScaling'], 'status': 'unavailable_no_eligible_signal_exposure',
                  'costChargedMinor': ratio(0), 'assets': [{'assetId': a, 'status': rstatus[a], 'rawWeight': None} for a in ids]}
        return {**common, 'computationStatus': 'unavailable_no_eligible_signal', 'targets': None,
                'stages': {'signalValidation': stage1, 'riskScaling': stage2, 'constraints': _not_run('constraints', 'no_signal'),
                           'sizing': _not_run('sizing', 'no_signal'), 'costs': _not_run('costs', 'no_signal')},
                'positionChanges': None, 'objective': None, 'oneWayTurnover': None}
    raw = {a: x * v['target_gross'] / denominator for a, x in signal.items()}
    stage2 = {'version': STAGE_VERSIONS['riskScaling'], 'status': 'computed', 'costChargedMinor': ratio(0),
              'targetGross': ratio(v['target_gross']),
              'assets': [{'assetId': a, 'status': rstatus[a], 'annualisedVol': _r(v['vol'].get(a)),
                          'scoreOverVol': _r(signal.get(a)), 'rawWeight': _r(raw.get(a))} for a in ids]}
    # Stage 3: constraint projection.
    clipped, factor, constrained, explanations, residuals = _constrain(
        ids, raw, v['lower'], v['upper'], v['max_gross'], v['min_net'], v['max_net'])
    stage3 = {'version': STAGE_VERSIONS['constraints'], 'status': 'infeasible' if explanations else 'feasible',
              'costChargedMinor': ratio(0), 'grossScaleFactor': ratio(factor), 'explanations': explanations,
              'residuals': residuals, 'maxGross': ratio(v['max_gross']), 'netBand': [ratio(v['min_net']), ratio(v['max_net'])],
              'assets': [{'assetId': a, 'fixedAtZeroByExclusion': a not in raw, 'lower': ratio(v['lower'][a]),
                          'upper': ratio(v['upper'][a]), 'clippedWeight': ratio(clipped[a]),
                          'constrainedWeight': ratio(constrained[a])} for a in ids]}
    stages = {'signalValidation': stage1, 'riskScaling': stage2, 'constraints': stage3}
    if explanations:
        stages.update(sizing=_not_run('sizing', 'infeasible_constraints'), costs=_not_run('costs', 'infeasible_constraints'))
        return {**common, 'computationStatus': 'infeasible_constraints', 'targets': None, 'stages': stages,
                'positionChanges': None, 'objective': None, 'oneWayTurnover': None}
    # Stage 4: lot sizing, shares = trunc(w*NAV/price/lot)*lot; residual cash keeps the budget identity exact.
    shares = {a: math.trunc(constrained[a] * nav / price[a] / v['lot'][a]) * v['lot'][a] for a in ids}
    exposure = {a: shares[a] * price[a] for a in ids}
    cash = nav - sum(exposure.values())
    final = {a: F(exposure[a], nav) for a in ids}
    breaches = [a for a in raw if not v['lower'][a] <= final[a] <= v['upper'][a]]
    net, gross = sum(final.values()), sum(abs(x) for x in final.values())
    if not v['min_net'] <= net <= v['max_net']:
        breaches.append('netExposure')
    stages['sizing'] = {'version': STAGE_VERSIONS['sizing'], 'status': 'computed_rounding_breach' if breaches else 'computed',
                        'costChargedMinor': ratio(0), 'rounding': 'toward_zero_whole_lots', 'roundingBreaches': breaches,
                        'residualCashMinor': ratio(cash), 'budgetIdentityResidualMinor': ratio(sum(exposure.values()) + cash - nav),
                        'finalGross': ratio(gross), 'finalNet': ratio(net), 'grossWithinMax': gross <= v['max_gross'],
                        'assets': [{'assetId': a, 'lotSize': v['lot'][a], 'targetShares': shares[a],
                                    'targetExposureMinor': ratio(exposure[a]), 'finalWeight': ratio(final[a])} for a in ids]}
    # Stage 5: costs on the final trade list only, charged exactly once here.
    cost_rows, total, traded = [], F(0), F(0)
    for a in ids:
        q = abs(shares[a] - v['held'][a])
        root, exactness = _sqrt(F(q, v['adv'][a]))
        proportional = q * price[a] * v['rate']
        impact = v['impact'] * price[a] * q * root
        total += proportional + impact
        traded += q * price[a]
        cost_rows.append({'assetId': a, 'currentShares': v['held'][a], 'tradeShares': shares[a] - v['held'][a],
                          'tradeNotionalMinor': ratio(q * price[a]), 'proportionalCostMinor': ratio(proportional),
                          'impactCostMinor': ratio(impact), 'costMinor': ratio(proportional + impact), 'sqrtExactness': exactness})
    stages['costs'] = {'version': STAGE_VERSIONS['costs'], 'status': 'computed', 'costChargedMinor': ratio(total),
                       'totalCostMinor': ratio(total), 'formula': 'abs(q)*price*proportionalRate + impactCoefficient*price*abs(q)*sqrt(abs(q)/advShares)',
                       'assets': cost_rows}
    alpha = v['alpha_scale'] * sum(final[a] * v['signals'][a][0] for a in raw)
    risk = v['aversion'] * sum((final[a] * v['vol'][a]) ** 2 for a in raw)
    cost_term = total / nav
    changes = [{'assetId': a, 'rawWeight': _r(raw.get(a)), 'clipDelta': _r(clipped[a] - raw[a]) if a in raw else None,
                'grossScaleDelta': ratio(constrained[a] - clipped[a]), 'lotRoundingDelta': ratio(final[a] - constrained[a]),
                'finalWeight': ratio(final[a]), 'rawToFinalDelta': _r(final[a] - raw[a]) if a in raw else None,
                'reason': rstatus[a]} for a in ids]
    return {**common, 'computationStatus': 'computed_provisional_rounding_breach' if breaches else 'computed_provisional',
            'stages': stages, 'positionChanges': changes,
            'targets': [{'assetId': a, 'targetShares': shares[a], 'targetExposureMinor': ratio(exposure[a])} for a in ids],
            'residualCashMinor': ratio(cash),
            'objective': {'expectedAlpha': ratio(alpha), 'riskTerm': ratio(risk), 'costTerm': ratio(cost_term),
                          'net': ratio(alpha - risk - cost_term), 'riskModelScope': 'diagonal_volatility_only',
                          'weightsUsed': 'final_post_lot_rounding'},
            'oneWayTurnover': ratio(traded / nav / 2)}
