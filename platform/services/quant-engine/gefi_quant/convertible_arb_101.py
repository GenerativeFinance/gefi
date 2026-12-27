"""GF-M59 with one rule for equal amounts, the hedge in shares, and a size that a project run can finish.

Version 1.0.0 multiplies its way to each stock price of the tree. When conversion is worth exactly the redemption amount,
or exactly the call price, the last binary digit then decides whether that amount is discounted as equity or as debt.
Here the stock price of a node comes from its distance to the start, and amounts that agree to EQUAL are equal: a holder
then converts, an issuer does not call and a holder does not put.

A call, a put and a conversion take place before the coupon of the same tree step is paid, as in 1.0.0.
"""
import math

from .convertible_arb import _terms as terms_of, straight_bond
from .reference_common import fields, identity, metadata, blocked, integer, NumericalError
from .strategy_common import bounded

VERSION = 'convertible-arb-1.0.1'
EQUAL = 1e-12
NOISE = 1e-9  # a share of the bond value: smaller differences in a slope are rounding, not inconsistency
MAX_STEPS = 300


def price(terms, spot, vol, rate, spread, dividend, steps, elapsed=0.0):
    """Value and parts at the start, with delta and gamma from the first two steps of the tree."""
    life = terms['maturity'] - elapsed
    if life <= 0:
        raise NumericalError('ELAPSED_BEYOND_MATURITY', 'elapsedYears')
    dt = life / steps
    move = vol * math.sqrt(dt)
    up, down = math.exp(move), math.exp(-move)
    p = (math.exp((rate - dividend) * dt) - down) / (up - down)
    if not 0 < p < 1:
        raise NumericalError('TREE_PROBABILITY', 'steps')
    q = 1 - p
    keep_equity, keep_debt = math.exp(-rate * dt), math.exp(-(rate + spread) * dt)
    coupons = {}
    for when, amount in terms['coupons']:
        remaining = when - elapsed
        if remaining > 1e-12:
            step = min(steps, math.floor(remaining / dt + 1e-9))
            coupons[step] = coupons.get(step, 0.0) + amount * math.exp(-(rate + spread) * (remaining - step * dt))
    stock = [spot * math.exp(k * move) for k in range(-steps, steps + 1)]  # stock[steps] is the spot itself
    ratio, call, put = terms['ratio'], terms['call'], terms['put']
    converts, above = 1 - EQUAL, 1 + EQUAL

    due = terms['face'] + coupons.get(steps, 0.0)
    equity, debt = [], []
    for j in range(steps + 1):
        shares = ratio * stock[2 * j]
        to_stock = shares > 0 and shares >= due * converts
        equity.append(shares if to_stock else 0.0)
        debt.append(0.0 if to_stock else due)
    first = {}
    for i in range(steps - 1, -1, -1):
        now, coupon = elapsed + i * dt, coupons.get(i, 0.0)
        call_price = call[0] if call is not None and now >= call[1] - 1e-12 else None
        put_price = put[0] if put is not None and now >= put[1] - 1e-12 else None
        next_equity, next_debt = [], []
        for j in range(i + 1):
            e = keep_equity * (p * equity[j + 1] + q * equity[j])
            b = keep_debt * (p * debt[j + 1] + q * debt[j]) + coupon
            if call_price is not None and e + b > call_price * above:
                e, b = 0.0, call_price
            if put_price is not None and put_price > (e + b) * above:
                e, b = 0.0, put_price
            shares = ratio * stock[steps + 2 * j - i]
            if shares > 0 and shares >= (e + b) * converts:
                e, b = shares, 0.0
            next_equity.append(e)
            next_debt.append(b)
        equity, debt = next_equity, next_debt
        if i <= 2:
            first[i] = [(stock[steps + 2 * j - i], equity[j] + debt[j]) for j in range(i + 1)]
    (low, value_low), (high, value_high) = first[1]
    (s0, v0), (s1, v1), (s2, v2) = first[2]
    return {'value': first[0][0][1], 'equityComponent': equity[0], 'debtComponent': debt[0], 'treeDelta': (value_high - value_low) / (high - low),
            'treeGamma': ((v2 - v1) / (s2 - s1) - (v1 - v0) / (s1 - s0)) / ((s2 - s0) / 2)}


def convertible_arb(c):
    fields(c, 'bond market model hedge scenarios tolerances requestedAssurance', 'convertibleArb')
    meta = metadata(c, 'GF-M59', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    terms = terms_of(c['bond'])
    market = c['market']
    fields(market, 'spot volatility riskFreeRate creditSpread dividendYield marketPrice', 'market')
    spot = bounded(market['spot'], 'market.spot', 0, 1e6, open_lower=True)
    vol = bounded(market['volatility'], 'market.volatility', 0, 3, open_lower=True)
    rate = bounded(market['riskFreeRate'], 'market.riskFreeRate', -0.05, 0.5)
    spread = bounded(market['creditSpread'], 'market.creditSpread', 0, 0.5)
    dividend = bounded(market['dividendYield'], 'market.dividendYield', 0, 0.5)
    quoted = None if market['marketPrice'] is None else bounded(market['marketPrice'], 'market.marketPrice', 0, 1e6, open_lower=True)
    fields(c['model'], 'steps finiteDifferenceBump', 'model')
    steps = integer(c['model']['steps'], 3, MAX_STEPS, 'model.steps')
    bump = bounded(c['model']['finiteDifferenceBump'], 'model.finiteDifferenceBump', 0, 0.2, open_lower=True)
    fields(c['hedge'], 'stockCostBps convertibleCostBps', 'hedge')
    stock_bps = bounded(c['hedge']['stockCostBps'], 'hedge.stockCostBps', 0, 500)
    bond_bps = bounded(c['hedge']['convertibleCostBps'], 'hedge.convertibleCostBps', 0, 500)
    fields(c['tolerances'], 'deltaRelative gammaRelative continuitySlack', 'tolerances')
    delta_limit = bounded(c['tolerances']['deltaRelative'], 'tolerances.deltaRelative', 0, 1, open_lower=True)
    gamma_limit = bounded(c['tolerances']['gammaRelative'], 'tolerances.gammaRelative', 0, 1, open_lower=True)
    slack = bounded(c['tolerances']['continuitySlack'], 'tolerances.continuitySlack', 0, 1)
    if not isinstance(c['scenarios'], list) or not 1 <= len(c['scenarios']) <= 20:
        raise NumericalError('SCENARIO_COUNT', 'scenarios')
    changes = []
    for row in c['scenarios']:
        fields(row, 'id stockMove spreadShiftBps elapsedYears', 'scenarios')
        move = bounded(row['stockMove'], 'scenarios.stockMove', -0.99, 10)
        later_spread = spread + bounded(row['spreadShiftBps'], 'scenarios.spreadShiftBps', -5000, 5000) / 10000
        if later_spread < 0:
            raise NumericalError('VALUE_RANGE', 'scenarios.spreadShiftBps')
        elapsed = bounded(row['elapsedYears'], 'scenarios.elapsedYears', 0, terms['maturity'])
        if elapsed >= terms['maturity']:
            raise NumericalError('ELAPSED_BEYOND_MATURITY', 'elapsedYears')
        changes.append((identity(row['id'], 'scenarios.id'), move, later_spread, elapsed))
    if len({change[0] for change in changes}) != len(changes):
        raise NumericalError('DUPLICATE_SCENARIO_ID', 'scenarios.id')

    known = {}

    def value(s=spot, cs=spread, elapsed=0.0):
        """The average of two trees, of N and N + 1 steps, whose errors have opposite signs."""
        if (s, cs, elapsed) not in known:
            a, b = (price(terms, s, vol, rate, cs, dividend, n, elapsed) for n in (steps, steps + 1))
            known[s, cs, elapsed] = {k: (a[k] + b[k]) / 2 for k in a}
        return known[s, cs, elapsed]

    base = value()
    delta, gamma = base['treeDelta'], base['treeGamma']
    h = spot * bump
    higher, lower = value(spot + h), value(spot - h)
    fd_delta = (higher['value'] - lower['value']) / (2 * h)
    fd_gamma = (higher['treeDelta'] - lower['treeDelta']) / (2 * h)
    grid = [spot * (0.25 + 0.1 * k) for k in range(18)]
    values = [value(s)['value'] for s in grid]
    slopes = [(b - a) / (t - s) for a, b, s, t in zip(values, values[1:], grid, grid[1:])]
    parity = terms['ratio'] * spot
    delta_noise, gamma_noise = NOISE * base['value'] / spot, NOISE * base['value'] / spot ** 2
    checks = {'bondFloor': straight_bond(terms, rate, spread), 'parity': parity, 'valueAtLeastParity': base['value'] >= parity * (1 - EQUAL),
              'treeDelta': delta, 'finiteDifferenceDelta': fd_delta, 'deltaConsistent': abs(delta - fd_delta) <= delta_limit * abs(fd_delta) + delta_noise,
              'treeGamma': gamma, 'finiteDifferenceGamma': fd_gamma, 'gammaConsistent': abs(gamma - fd_gamma) <= gamma_limit * abs(fd_gamma) + gamma_noise,
              'maxSlope': max(slopes), 'minSlope': min(slopes), 'continuity': max(slopes) <= terms['ratio'] + slack + delta_noise and min(slopes) >= -slack - delta_noise}

    costs = base['value'] * bond_bps / 10000 + abs(delta) * spot * stock_bps / 10000
    scenarios = []
    for name, move, later_spread, elapsed in changes:
        stock = spot * (1 + move)
        after_time = value(spot, spread, elapsed)['value']
        after_stock = value(stock, spread, elapsed)['value']
        end = value(stock, later_spread, elapsed)['value']
        coupons = sum(amount for when, amount in terms['coupons'] if when <= elapsed + 1e-12)
        time, hedge = after_time - base['value'] + coupons, -delta * (stock - spot)
        equity, credit = after_stock - after_time + hedge, end - after_stock
        total = end + coupons - base['value'] + hedge
        scenarios.append({'id': name, 'stock': stock, 'creditSpread': later_spread, 'elapsedYears': elapsed, 'convertibleValue': end, 'stockHedgePnl': hedge,
                          'decomposition': {'timeAndCoupon': time, 'equityHedgeError': equity, 'credit': credit, 'transactionCosts': -costs},
                          'hedgedPnlBeforeCosts': total, 'hedgedPnlAfterCosts': total - costs, 'decompositionResidual': total - (time + equity + credit)})
    return {**meta, 'units': {'prices': 'currency_per_bond', 'spot': 'currency_per_share', 'rates': 'continuous_annual', 'time': 'years', 'delta': 'shares_per_bond'},
            'method': 'tsiveriotis_fernandes_crr_odd_even_averaged', 'steps': [steps, steps + 1],
            'finiteDifference': {'bumpFraction': bump, 'delta': 'central_difference_of_value', 'gamma': 'central_difference_of_tree_delta'},
            'roundingPolicy': 'coupons_discounted_at_r_plus_spread_to_preceding_tree_step; amounts_equal_to_1e-12_convert; unrounded_float_outputs',
            'exerciseTiming': 'call_put_and_conversion_before_the_coupon_of_the_same_tree_step_is_paid; no_call_or_put_at_maturity',
            'missingValuePolicy': 'null_market_price_omits_pricing_residual; null_call_put_means_absent', 'permittedUse': 'research_valuation_and_hedge_analysis_not_execution',
            'computationStatus': 'computed_provisional', 'value': base['value'], 'equityComponent': base['equityComponent'], 'debtComponent': base['debtComponent'],
            'pricingResidual': None if quoted is None else quoted - base['value'], 'hedgeSharesPerBond': delta, 'checks': checks, 'scenarios': scenarios,
            'limitations': ['Constant volatility, rate and spread; no stochastic credit, default jump to recovery or dilution',
                            'No accrued-interest, soft-call trigger or call-notice modelling',
                            'Near a conversion value equal to the redemption or call amount, the value still moves in steps that shrink as the tree grows',
                            'Full GF-M59 experiment not_run; complete-workload proof unsupported']}
