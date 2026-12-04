"""GF-M59 convertible bond valuation (Tsiveriotis-Fernandes CRR tree) and hedged scenario P&L.

Bounded numerical slice. The equity component is discounted at the risk-free
rate and the debt component at risk-free plus credit spread. Node value is
max(conversion, min(continuation, call), put) with components reassigned to
whichever exercise applies. Limiting cases (no conversion -> straight bond,
deep in-the-money -> parity), payoff continuity and tree-vs-finite-difference
sensitivities are checked. Scenario P&L telescopes exactly into time, equity
(hedge error), credit and cost terms.
"""
import math
from .reference_common import fields, identity, metadata, blocked, integer, NumericalError
from .strategy_common import bounded

VERSION = 'convertible-arb-1.0.0'


def _terms(c):
    fields(c, 'face conversionRatio coupons maturityYears call put', 'bond')
    t = {'face': bounded(c['face'], 'bond.face', 0, 1e6, open_lower=True),
         'ratio': bounded(c['conversionRatio'], 'bond.conversionRatio', 0, 1e4),
         'maturity': bounded(c['maturityYears'], 'bond.maturityYears', 0, 50, open_lower=True)}
    if not isinstance(c['coupons'], list) or len(c['coupons']) > 400:
        raise NumericalError('COUPON_COUNT', 'bond.coupons')
    coupons = []
    for k in c['coupons']:
        fields(k, 'timeYears amount', 'bond.coupons')
        tt = bounded(k['timeYears'], 'bond.coupons.timeYears', 0, t['maturity'], open_lower=True)
        coupons.append((tt, bounded(k['amount'], 'bond.coupons.amount', 0, 1e6)))
    t['coupons'] = coupons
    for side in ('call', 'put'):
        if c[side] is None:
            t[side] = None
            continue
        fields(c[side], 'price fromYears', 'bond.' + side)
        t[side] = (bounded(c[side]['price'], f'bond.{side}.price', 0, 1e6, open_lower=True),
                   bounded(c[side]['fromYears'], f'bond.{side}.fromYears', 0, t['maturity']))
    return t


def price(terms, spot, vol, rate, spread, dividend, steps, elapsed=0.0):
    """Tree value and components at the root plus the first two levels (for tree delta/gamma)."""
    T = terms['maturity'] - elapsed
    if T <= 0:
        raise NumericalError('ELAPSED_BEYOND_MATURITY', 'elapsedYears')
    dt = T / steps
    u = math.exp(vol * math.sqrt(dt))
    d = 1 / u
    p = (math.exp((rate - dividend) * dt) - d) / (u - d)
    if not 0 < p < 1:
        raise NumericalError('TREE_PROBABILITY', 'steps')
    disc_e, disc_d = math.exp(-rate * dt), math.exp(-(rate + spread) * dt)
    pay = {}
    for tt, amount in terms['coupons']:
        remaining = tt - elapsed
        if remaining <= 1e-12:
            continue
        # Paid at the preceding tree step, discounted at r + spread from its exact date.
        k = min(steps, math.floor(remaining / dt + 1e-9))
        pay[k] = pay.get(k, 0.0) + amount * math.exp(-(rate + spread) * (remaining - k * dt))
    cr, face = terms['ratio'], terms['face']

    def exercise(i, s, e, b):
        v = e + b
        t_now = elapsed + i * dt
        call, put = terms['call'], terms['put']
        if call is not None and t_now >= call[1] - 1e-12 and v > call[0]:
            e, b, v = 0.0, call[0], call[0]
        if put is not None and t_now >= put[1] - 1e-12 and put[0] > v:
            e, b, v = 0.0, put[0], put[0]
        if cr * s >= v and cr > 0:
            e, b = cr * s, 0.0
        return e, b

    equity, debt = [], []
    for j in range(steps + 1):
        s = spot * u ** j * d ** (steps - j)
        b = face + pay.get(steps, 0.0)
        equity.append(cr * s if cr * s >= b and cr > 0 else 0.0)
        debt.append(0.0 if cr * s >= b and cr > 0 else b)
    levels = {}
    for i in range(steps - 1, -1, -1):
        ne, nd = [], []
        for j in range(i + 1):
            s = spot * u ** j * d ** (i - j)
            e = disc_e * (p * equity[j + 1] + (1 - p) * equity[j])
            b = disc_d * (p * debt[j + 1] + (1 - p) * debt[j]) + pay.get(i, 0.0)
            e, b = exercise(i, s, e, b)
            ne.append(e)
            nd.append(b)
        equity, debt = ne, nd
        if i <= 2:
            levels[i] = [(spot * u ** j * d ** (i - j), equity[j] + debt[j]) for j in range(i + 1)]
    root = levels[0][0][1]
    delta = gamma = None
    if 1 in levels:
        (sd, vd), (su, vu) = levels[1]
        delta = (vu - vd) / (su - sd)
    if 2 in levels:
        (s0, v0), (s1, v1), (s2, v2) = levels[2]
        gamma = ((v2 - v1) / (s2 - s1) - (v1 - v0) / (s1 - s0)) / ((s2 - s0) / 2)
    return {'value': root, 'equityComponent': equity[0], 'debtComponent': debt[0], 'treeDelta': delta, 'treeGamma': gamma,
            'couponSteps': sorted(pay)}


def straight_bond(terms, rate, spread, elapsed=0.0):
    """Closed-form PV of remaining coupons and face at r + spread (continuous compounding)."""
    T = terms['maturity'] - elapsed
    pv = terms['face'] * math.exp(-(rate + spread) * T)
    return pv + sum(a * math.exp(-(rate + spread) * (t - elapsed)) for t, a in terms['coupons'] if t - elapsed > 1e-12)


def convertible_arb(c):
    fields(c, 'bond market model hedge scenarios tolerances requestedAssurance', 'convertibleArb')
    meta = metadata(c, 'GF-M59', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    terms = _terms(c['bond'])
    m = c['market']
    fields(m, 'spot volatility riskFreeRate creditSpread dividendYield marketPrice', 'market')
    spot = bounded(m['spot'], 'market.spot', 0, 1e6, open_lower=True)
    vol = bounded(m['volatility'], 'market.volatility', 0, 3, open_lower=True)
    rate = bounded(m['riskFreeRate'], 'market.riskFreeRate', -0.05, 0.5)
    spread = bounded(m['creditSpread'], 'market.creditSpread', 0, 0.5)
    div = bounded(m['dividendYield'], 'market.dividendYield', 0, 0.5)
    market_price = None if m['marketPrice'] is None else bounded(m['marketPrice'], 'market.marketPrice', 0, 1e6, open_lower=True)
    fields(c['model'], 'steps finiteDifferenceBump', 'model')
    steps = integer(c['model']['steps'], 3, 1000, 'model.steps')
    bump = bounded(c['model']['finiteDifferenceBump'], 'model.finiteDifferenceBump', 0, 0.2, open_lower=True)
    fields(c['hedge'], 'stockCostBps convertibleCostBps', 'hedge')
    stock_bps = bounded(c['hedge']['stockCostBps'], 'hedge.stockCostBps', 0, 500)
    cb_bps = bounded(c['hedge']['convertibleCostBps'], 'hedge.convertibleCostBps', 0, 500)
    fields(c['tolerances'], 'deltaRelative gammaRelative continuitySlack', 'tolerances')
    tol_d = bounded(c['tolerances']['deltaRelative'], 'tolerances.deltaRelative', 0, 1, open_lower=True)
    tol_g = bounded(c['tolerances']['gammaRelative'], 'tolerances.gammaRelative', 0, 1, open_lower=True)
    slack = bounded(c['tolerances']['continuitySlack'], 'tolerances.continuitySlack', 0, 1)

    def value(s=spot, cs=spread, elapsed=0.0):
        # Odd/even smoothing: average the N- and (N+1)-step lattices, whose errors oscillate in sign.
        a = price(terms, s, vol, rate, cs, div, steps, elapsed)
        b = price(terms, s, vol, rate, cs, div, steps + 1, elapsed)
        return {k: (a[k] + b[k]) / 2 if isinstance(a[k], float) else a[k] for k in a}

    base = value()
    # The lattice value is piecewise linear in spot between node crossings, so finite differences use a
    # node-scale bump; gamma is checked as the finite difference of the tree delta.
    h = spot * bump
    up, dn = value(spot + h), value(spot - h)
    fd_delta = (up['value'] - dn['value']) / (2 * h)
    fd_gamma = (up['treeDelta'] - dn['treeDelta']) / (2 * h)
    # Continuity: value slope over a spot grid never exceeds the conversion ratio plus slack per unit spot.
    grid = [spot * (0.25 + 0.1 * k) for k in range(18)]
    values = [value(s)['value'] for s in grid]
    slopes = [(b - a) / (sb - sa) for a, b, sa, sb in zip(values, values[1:], grid, grid[1:])]
    bond_floor = straight_bond(terms, rate, spread)
    parity = terms['ratio'] * spot
    common = {**meta, 'units': {'prices': 'currency_per_bond', 'spot': 'currency_per_share', 'rates': 'continuous_annual',
                                'time': 'years', 'delta': 'bond_value_per_unit_spot'},
              'method': 'tsiveriotis_fernandes_crr_odd_even_averaged', 'steps': [steps, steps + 1],
              'finiteDifference': {'bumpFraction': bump, 'delta': 'central_difference_of_value',
                                   'gamma': 'central_difference_of_tree_delta'},
              'roundingPolicy': 'coupons_discounted_at_r_plus_spread_to_preceding_tree_step; unrounded_float_outputs',
              'missingValuePolicy': 'null_market_price_omits_pricing_residual; null_call_put_means_absent',
              'permittedUse': 'research_valuation_and_hedge_analysis_not_execution'}
    checks = {'bondFloor': bond_floor, 'parity': parity,
              'valueAtLeastParity': base['value'] >= parity - 1e-9,
              'treeDelta': base['treeDelta'], 'finiteDifferenceDelta': fd_delta,
              'deltaConsistent': abs(base['treeDelta'] - fd_delta) <= tol_d * max(abs(fd_delta), 1e-12),
              'treeGamma': base['treeGamma'], 'finiteDifferenceGamma': fd_gamma,
              'gammaConsistent': abs(base['treeGamma'] - fd_gamma) <= tol_g * max(abs(fd_gamma), 1e-12),
              'maxSlope': max(slopes), 'minSlope': min(slopes),
              'continuity': max(slopes) <= terms['ratio'] + slack and min(slopes) >= -slack}

    if not isinstance(c['scenarios'], list) or not 1 <= len(c['scenarios']) <= 20:
        raise NumericalError('SCENARIO_COUNT', 'scenarios')
    delta = base['treeDelta']
    scenarios = []
    for sc in c['scenarios']:
        fields(sc, 'id stockMove spreadShiftBps elapsedYears', 'scenarios')
        move = bounded(sc['stockMove'], 'scenarios.stockMove', -0.99, 10)
        cs1 = spread + bounded(sc['spreadShiftBps'], 'scenarios.spreadShiftBps', -5000, 5000) / 10000
        if cs1 < 0:
            raise NumericalError('VALUE_RANGE', 'scenarios.spreadShiftBps')
        el = bounded(sc['elapsedYears'], 'scenarios.elapsedYears', 0, terms['maturity'])
        s1 = spot * (1 + move)
        v_time = value(spot, spread, el)['value']
        v_equity = value(s1, spread, el)['value']
        v_end = value(s1, cs1, el)['value']
        coupons = sum(a for t, a in terms['coupons'] if 0 < t <= el + 1e-12)
        time = v_time - base['value'] + coupons
        equity = v_equity - v_time - delta * (s1 - spot)
        credit = v_end - v_equity
        costs = base['value'] * cb_bps / 10000 + abs(delta) * spot * stock_bps / 10000
        hedged = v_end + coupons - base['value'] - delta * (s1 - spot)
        scenarios.append({'id': identity(sc['id'], 'scenarios.id'), 'stock': s1, 'creditSpread': cs1, 'elapsedYears': el,
                          'convertibleValue': v_end, 'stockHedgePnl': -delta * (s1 - spot),
                          'decomposition': {'timeAndCoupon': time, 'equityHedgeError': equity, 'credit': credit,
                                            'transactionCosts': -costs},
                          'hedgedPnlBeforeCosts': hedged, 'hedgedPnlAfterCosts': hedged - costs,
                          'decompositionResidual': hedged - (time + equity + credit)})
    return {**common, 'computationStatus': 'computed_provisional', 'value': base['value'],
            'equityComponent': base['equityComponent'], 'debtComponent': base['debtComponent'],
            'pricingResidual': None if market_price is None else market_price - base['value'],
            'hedgeRatioShares': delta / terms['ratio'] if terms['ratio'] else None,
            'checks': checks, 'scenarios': scenarios,
            'limitations': ['Constant volatility, rate and spread; no stochastic credit, default jump to recovery or dilution',
                            'No accrued-interest, soft-call trigger or call-notice modelling',
                            'Full GF-M59 experiment not_run; complete-workload proof unsupported']}
