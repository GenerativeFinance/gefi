"""GF-M63 Futures and Option Calendar Spread measures (protocol gfm_protocols/GF-M63.json).

Every execution is recomputed here from its input: futures economics and roll dates with exact rationals, carry
exponentials in closed form, and option legs with a Black76 written here from math.erf (independent of
gefi_quant.quote_iv). The engine's outputs are compared against that recomputation, never trusted. The population is
hand-built synthetic contracts and supplied carry or volatility assumptions: nothing here measures a market.
"""
import copy
import datetime
import math
from fractions import Fraction
from itertools import product

from gfm_experiments import metric, unavailable, cases_of


def exact(value):
    """An engine number {'exact': {'numerator', 'denominator'}} as a Fraction."""
    return Fraction(int(value['exact']['numerator']), int(value['exact']['denominator']))


def close(actual, expected, relative):
    return type(actual) in (int, float) and math.isfinite(actual) and abs(actual - expected) <= relative * max(1.0, abs(expected))


def computed(out):
    return out.get('computationStatus') == 'computed_provisional'


def date(text):
    return datetime.date.fromisoformat(text)


def years(data, leg):
    return Fraction((date(leg['expiryDate']) - date(data['valuationDate'])).days, 365)


def roll(data):
    near = data['near']
    futures = data['contractType'] == 'futures'
    anchor = date(near['deliveryStart'] if futures else near['expiryDate'])
    when = anchor - datetime.timedelta(days=data['rollDaysBeforeDelivery'])
    valuation = date(data['valuationDate'])
    return {'rollDate': when.isoformat(), 'anchor': 'near_delivery_start' if futures else 'near_expiry',
            'status': 'roll_window_passed' if when < valuation else 'scheduled', 'daysUntilRoll': (when - valuation).days}


def size(leg):
    return int(leg['quantity']) * Fraction(leg['multiplier'])


def expected_futures(data):
    near, far, carry = data['near'], data['far'], data['carry']
    spot = Fraction(carry['spotPrice'])
    net = Fraction(carry['financingRate']) + Fraction(carry['storageCostRate']) - Fraction(carry['convenienceYield'])
    season = {k: Fraction(v) for k, v in carry['seasonalAdjustments'].items()}
    t = {'near': years(data, near), 'far': years(data, far)}
    forward = {k: float(spot) * math.exp(float(net) * float(t[k])) for k in t}
    fair = {k: forward[k] + float(season[k]) for k in t}
    spread = Fraction(far['price']) - Fraction(near['price'])
    legs = {'near': near, 'far': far}
    exacts = {
        'spreadPerUnit': spread, 'spreadUnits': abs(size(far)),
        'positionValue': sum(size(leg) * Fraction(leg['price']) for leg in legs.values()),
        'netCarryRate': net, 'seasonalAdjustmentSpread': season['far'] - season['near'],
        'scenarios': [(s['id'], sum(size(legs[k]) * Fraction(s[k + 'PriceChange']) for k in legs),
                       Fraction(s['farPriceChange']) - Fraction(s['nearPriceChange'])) for s in data['scenarios']],
        'contracts': {'near': int(near['quantity']), 'far': int(far['quantity'])}}
    floats = {
        'fairNearPrice': fair['near'], 'fairFarPrice': fair['far'], 'fairSpreadPerUnit': fair['far'] - fair['near'],
        'observedMinusFairSpreadPerUnit': float(spread) - (fair['far'] - fair['near']),
        'impliedCarryRateBetweenExpiries': math.log(float(Fraction(far['price'])) / float(Fraction(near['price'])))
        / float(t['far'] - t['near']),
        'spotDeltaCurrencyPerSpotUnit': sum(float(size(legs[k])) * forward[k] / float(spot) for k in legs),
        'carryRateDeltaCurrencyPerUnitRate': sum(float(size(legs[k])) * forward[k] * float(t[k]) for k in legs)}
    return exacts, floats


def futures_mismatches(data, out):
    """(exact-field mismatches, closed-form carry mismatches)."""
    exacts, floats = expected_futures(data)
    exact_miss = sum(exact(out[k]) != exacts[k] for k in ('spreadPerUnit', 'spreadUnits', 'positionValue'))
    exact_miss += exact(out['carry']['netCarryRate']) != exacts['netCarryRate']
    exact_miss += exact(out['carry']['seasonalAdjustmentSpread']) != exacts['seasonalAdjustmentSpread']
    exact_miss += out['contracts'] != exacts['contracts']
    exact_miss += [s['id'] for s in out['scenarios']] != [s[0] for s in exacts['scenarios']]
    for row, (_, pnl, change) in zip(out['scenarios'], exacts['scenarios']):
        exact_miss += (exact(row['pnl']) != pnl) + (exact(row['spreadChangePerUnit']) != change)
    sources = {**out['carry'], **out['sensitivities']}
    carry_miss = sum(not close(sources[k], v, 1e-12) for k, v in floats.items())
    return exact_miss, carry_miss


def normal(x):
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def black76(leg, t, forward_shift=0.0, vol_shift=0.0, days=0):
    """Value, analytic forward-delta (dV/dF times F) and vega (dV/dsigma) per underlying unit."""
    forward = float(Fraction(leg['forward'])) * (1 + forward_shift)
    strike, df = float(Fraction(leg['strike'])), float(Fraction(leg['discountFactor']))
    tau = max(float(t) - days / 365, 0.0)
    vol = max(float(Fraction(leg['volatility'])) + vol_shift, 0.0)
    call = leg['optionType'] == 'call'
    if tau == 0 or vol == 0:
        return df * max(forward - strike if call else strike - forward, 0.0), None, None
    sd = vol * math.sqrt(tau)
    d1 = math.log(forward / strike) / sd + sd / 2
    d2 = d1 - sd
    if call:
        value, delta = df * (forward * normal(d1) - strike * normal(d2)), df * forward * normal(d1)
    else:
        value, delta = df * (strike * normal(-d2) - forward * normal(-d1)), -df * forward * normal(-d1)
    vega = df * forward * math.exp(-d1 * d1 / 2) / math.sqrt(2 * math.pi) * math.sqrt(tau)
    return value, delta, vega


def option_mismatches(data, out):
    """(valuation mismatches, sensitivity mismatches)."""
    legs = {k: (data[k], years(data, data[k])) for k in ('near', 'far')}

    def position(**kw):
        return sum(size(leg) * Fraction(black76(leg, t, **kw)[0]) for leg, t in legs.values())
    unit = {k: black76(leg, t)[0] for k, (leg, t) in legs.items()}
    value = float(position())
    observed = float(sum(size(leg) * Fraction(leg['price']) for leg, _ in legs.values()))
    near_days = (date(data['near']['expiryDate']) - date(data['valuationDate'])).days
    miss = sum(not close(out['modelLegValuesPerUnit'][k], unit[k], 1e-9) for k in unit)
    miss += not close(out['modelPositionValue'], value, 1e-9)
    miss += not close(out['observedMinusModelPositionValue'], observed - value, 1e-9)
    miss += not close(out['sensitivities']['thetaPerCalendarDay'], float(position(days=1)) - value, 1e-9)
    miss += [s['id'] for s in out['scenarios']] != [s['id'] for s in data['scenarios']]
    for row, s in zip(out['scenarios'], data['scenarios']):
        shifted = float(position(forward_shift=float(Fraction(s['forwardShift'])), vol_shift=float(Fraction(s['volShift'])),
                                 days=s['daysForward']))
        miss += not close(row['pnl'], shifted - value, 1e-9)
        miss += row['nearExpired'] != (s['daysForward'] >= near_days)
    delta = sum(float(size(leg)) * black76(leg, t)[1] for leg, t in legs.values())
    vega = sum(float(size(leg)) * black76(leg, t)[2] for leg, t in legs.values()) / 100
    sens = (not close(out['sensitivities']['deltaPerUnitRelativeForward'], delta, 1e-6)) \
        + (not close(out['sensitivities']['vegaPerVolPoint'], vega, 1e-6))
    return miss, sens


def mutate(futures, option, refusal):
    data = copy.deepcopy(futures if refusal['base'] == 'futures' else option)
    name = refusal['id']
    if name == 'valuation-on-near-expiry':
        data['valuationDate'] = data['near']['expiryDate']
    elif name == 'duplicate-contract-id':
        data['far']['contractId'] = data['near']['contractId']
    elif name == 'delivery-before-expiry':
        data['near']['deliveryStart'] = '2027-03-14'
    elif name == 'zero-futures-price':
        data['near']['price'] = '0'
    elif name == 'carry-rate-out-of-domain':
        data['carry']['financingRate'] = '1.5'
    elif name == 'option-with-carry':
        data['carry'] = copy.deepcopy(futures['carry'])
    elif name == 'zero-volatility':
        data['near']['volatility'] = '0'
    elif name == 'forward-shift-minus-one':
        data['scenarios'][0]['forwardShift'] = '-1'
    elif name == 'proof-required':
        data['requestedAssurance'] = 'proof_required'
    else:
        raise RuntimeError(f'GF-M63: undeclared refusal {name}')
    return data


REFUSAL_CASES = {'contract-size-mismatch': 'UNIT_MISMATCH', 'expiry-order': 'EXPIRY_ORDER',
                 'delivery-overlap': 'DELIVERY_WINDOW_OVERLAP', 'continuous-series-rejected': 'CONTINUOUS_SERIES_NOT_TRADABLE',
                 'option-strike-mismatch': 'CALENDAR_STRIKE_OR_TYPE_MISMATCH'}


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    inputs = cases_of(spec, set(protocol['population']['caseIds']))
    futures_base, option_base = inputs[grid['futuresBase']], inputs[grid['optionBase']]
    reference = [(inputs[name], observed[name]) for name in protocol['population']['caseIds'] if computed(observed[name])]
    futures_runs = [(d, o) for d, o in reference if d['contractType'] == 'futures']
    option_runs = [(d, o) for d, o in reference if d['contractType'] == 'option']

    def futures(change):
        data = copy.deepcopy(futures_base)
        change(data)
        data['scenarios'] = copy.deepcopy(grid['futuresScenarios'])
        out = run(data)
        if computed(out):
            futures_runs.append((data, out))
        return out

    for value in grid['valuationDates']:
        futures(lambda d: d.update(valuationDate=value))
    for value in grid['rollDaysBeforeDelivery']:
        futures(lambda d: d.update(rollDaysBeforeDelivery=value))
    carry_runs = [futures(lambda d: d['carry'].update(financingRate=value)) for value in grid['financingRates']]

    def scaled(k):
        def change(d):
            for leg in ('near', 'far'):
                d[leg]['quantity'] *= k
        return change
    scale_runs = [(k, futures(scaled(k))) for k in grid['quantityScales']]

    def option(change):
        data = copy.deepcopy(option_base)
        change(data)
        out = run(data)
        if computed(out):
            option_runs.append((data, out))
        return out

    axes = grid['optionScenarioAxes']
    rows = [{'id': f'f{f}-v{v}-d{d}', 'forwardShift': f, 'volShift': v, 'daysForward': d}
            for f, v, d in product(axes['forwardShift'], axes['volShift'], axes['daysForward'])]
    option(lambda d: d.update(scenarios=rows))
    parity = 0
    parity_legs = 0
    for strike in grid['parityStrikes']:
        def kind(option_type):
            def change(d):
                for leg in ('near', 'far'):
                    d[leg].update(strike=strike, optionType=option_type)
            return change
        call, put = option(kind('call')), option(kind('put'))
        for leg in ('near', 'far'):
            parity_legs += 1
            spec_leg = option_base[leg]
            forward, df = float(Fraction(spec_leg['forward'])), float(Fraction(spec_leg['discountFactor']))
            if not (computed(call) and computed(put)):
                parity += 1
                continue
            difference = call['modelLegValuesPerUnit'][leg] - put['modelLegValuesPerUnit'][leg]
            parity += abs(difference - df * (forward - float(Fraction(strike)))) > 1e-9 * max(1.0, forward)

    refusals = 0
    for name, code in REFUSAL_CASES.items():
        refusals += observed[name].get('errorCode') != code or computed(observed[name])
    for refusal in grid['refusals']:
        out = run(mutate(futures_base, option_base, refusal))
        got = out.get('code') if refusal['id'] == 'proof-required' else out.get('errorCode')
        refusals += got != refusal['expectedErrorCode'] or computed(out) \
            or (refusal['id'] == 'proof-required' and out.get('computationStatus') != 'blocked')

    exact_miss = carry_miss = roll_miss = option_miss = sensitivity_miss = 0
    for data, out in futures_runs + option_runs:
        roll_miss += out['rollSchedule'] != roll(data)
    for data, out in futures_runs:
        e, c = futures_mismatches(data, out)
        exact_miss, carry_miss = exact_miss + e, carry_miss + c
    for data, out in option_runs:
        v, s = option_mismatches(data, out)
        option_miss, sensitivity_miss = option_miss + v, sensitivity_miss + s

    monotonicity = 0
    for low, high in zip(carry_runs, carry_runs[1:]):
        if not (computed(low) and computed(high)):
            monotonicity += 1
            continue
        monotonicity += high['carry']['fairSpreadPerUnit'] <= low['carry']['fairSpreadPerUnit']
        monotonicity += high['sensitivities']['carryRateDeltaCurrencyPerUnitRate'] <= low['sensitivities']['carryRateDeltaCurrencyPerUnitRate']
        monotonicity += high['carry']['impliedCarryRateBetweenExpiries'] != low['carry']['impliedCarryRateBetweenExpiries']
        monotonicity += exact(high['spreadPerUnit']) != exact(low['spreadPerUnit'])

    parallel_ids = {s['id'] for s in grid['futuresScenarios'] if s['nearPriceChange'] == s['farPriceChange']}
    parallel = parallel_rows = 0
    for data, out in futures_runs:
        for row in out['scenarios']:
            if row['id'] in parallel_ids:
                parallel_rows += 1
                parallel += exact(row['pnl']) != 0

    homogeneity = 0
    unit_run = dict(scale_runs)[1]
    for k, out in scale_runs:
        if not computed(out):
            homogeneity += 1
            continue
        homogeneity += exact(out['positionValue']) != k * exact(unit_run['positionValue'])
        homogeneity += sum(exact(a['pnl']) != k * exact(b['pnl']) for a, b in zip(out['scenarios'], unit_run['scenarios']))
        for name in ('spotDeltaCurrencyPerSpotUnit', 'carryRateDeltaCurrencyPerUnitRate'):
            homogeneity += not close(out['sensitivities'][name], k * unit_run['sensitivities'][name], 1e-12)

    executions = len(futures_runs) + len(option_runs)
    futures_ref = observed[grid['futuresBase']]
    option_ref = observed[grid['optionBase']]
    return [
        metric('futures-exact-mismatch-count', exact_miss, 'fields', len(futures_runs)),
        metric('futures-carry-mismatch-count', carry_miss, 'fields', 7 * len(futures_runs)),
        metric('roll-schedule-mismatch-count', roll_miss, 'executions', executions),
        metric('option-valuation-mismatch-count', option_miss, 'fields', len(option_runs)),
        metric('option-sensitivity-mismatch-count', sensitivity_miss, 'fields', 2 * len(option_runs)),
        metric('put-call-parity-violation-count', parity, 'legs', parity_legs),
        metric('carry-monotonicity-violation-count', monotonicity, 'grid steps', len(carry_runs) - 1),
        metric('parallel-shift-pnl-violation-count', parallel, 'scenarios', parallel_rows),
        metric('position-homogeneity-violation-count', homogeneity, 'fields', len(scale_runs)),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(REFUSAL_CASES) + len(grid['refusals'])),
        metric('reference-observed-minus-fair-spread', futures_ref['carry']['observedMinusFairSpreadPerUnit'], 'price per underlying unit'),
        metric('reference-option-observed-minus-model', option_ref['observedMinusModelPositionValue'], 'currency per spread position'),
        metric('carry-grid-fair-spread-range', carry_runs[-1]['carry']['fairSpreadPerUnit'] - carry_runs[0]['carry']['fairSpreadPerUnit'],
               'price per underlying unit', len(carry_runs)),
        metric('reference-option-position-vega', option_ref['sensitivities']['vegaPerVolPoint'], 'currency per vol point'),
        unavailable('market-fair-spread-error', 'price per underlying unit'),
        unavailable('market-roll-pnl', 'currency'),
        unavailable('out-of-sample-spread-stability', 'ratio'),
    ]
