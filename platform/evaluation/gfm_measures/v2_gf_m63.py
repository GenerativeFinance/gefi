"""GF-M63 measures of version 1.2.0 (protocol gfm_protocols/v2.GF-M63.json).

The amounts are checked by the code of v1. The age of a price, the variance rule and the reason for that rule are
recomputed here: days with a day number worked out from year, month and day, variances as exact rationals, and the two
options with the Black76 of v1.
"""
import copy
from fractions import Fraction
from itertools import product

from gfm_experiments import metric
from gfm_measures import gf_m63 as first

NEW_FIELDS = ('priceFreshness', 'warnings', 'input', 'configurationSha256')


def day_number(text):
    """Days since a fixed day, with March as the first month, so that a leap day is the last day of its year."""
    year, month, day = map(int, text.split('-'))
    year, month = (year, month - 3) if month > 2 else (year - 1, month + 9)
    return 365 * year + year // 4 - year // 100 + year // 400 + (153 * month + 2) // 5 + day


def ages(data):
    now = day_number(data['valuationDate'])
    return {leg: now - day_number(data['priceDates'][leg]) for leg in ('near', 'far')}


def freshness(data):
    limit = data['maxPriceAgeDays']
    legs = {leg: {'status': 'stale' if age > limit else 'fresh', 'priceDate': data['priceDates'][leg], 'ageDays': age}
            for leg, age in ages(data).items()}
    stale = any(leg['status'] == 'stale' for leg in legs.values())
    return ({'status': 'stale' if stale else 'fresh', 'maxPriceAgeDays': limit, 'legs': legs,
             'notMeasured': 'age_of_carry_forward_discount_and_volatility_assumptions'}, ['stale_source_observation'] if stale else [])


def total_variance(data):
    """Volatility squared times days of each leg, and the days."""
    now = day_number(data['valuationDate'])
    days = [day_number(data[leg]['expiryDate']) - now for leg in ('near', 'far')]
    return [Fraction(data[leg]['volatility']) ** 2 * n for leg, n in zip(('near', 'far'), days)], days


def variance_order(data):
    if data['contractType'] != 'option':
        return {'status': 'not_applicable', 'reason': 'futures_have_no_volatility', 'forwardVariance': None}
    if Fraction(data['near']['forward']) != Fraction(data['far']['forward']):
        return {'status': 'not_comparable', 'reason': 'forwards_differ', 'forwardVariance': None}
    (near, far), (soon, late) = total_variance(data)
    between = (far - near) / (late - soon)
    return {'status': 'consistent', 'reason': None, 'forwardVariance': {'numerator': str(between.numerator), 'denominator': str(between.denominator)}}


def measure(protocol, spec, run, observed, added=()):
    """`added` are inputs of a later version's grid, which every criterion has to cover too."""
    grid = protocol['population']['perturbationGrid']
    inputs = first.cases_of(spec, set(protocol['population']['caseIds']))
    counts = dict.fromkeys(('executions', 'age', 'variance', 'stale'), 0)

    def checked(data, out):
        if first.computed(out):
            counts['executions'] += 1
            counts['age'] += (out['priceFreshness'], out['warnings']) != freshness(data)
            counts['variance'] += out['varianceOrder'] != variance_order(data)
            counts['stale'] += out['priceFreshness']['status'] == 'stale'
        return out

    def execute(data):
        return checked(data, run(data))

    for name, out in observed.items():
        checked(inputs[name], out)
    own = {'price-dates-missing', 'age-limit-below-zero', 'no-such-price-date'}
    earlier = copy.deepcopy(protocol)
    earlier['population']['perturbationGrid']['refusals'] = [r for r in grid['refusals'] if r['id'] not in own]
    more = {}

    bases = {'futures': inputs[grid['futuresBase']], 'option': inputs[grid['optionBase']]}
    refused = [r for r in grid['refusals'] if r['id'] in own]
    wrong = 0
    for refusal in refused:
        data = copy.deepcopy(bases[refusal['base']])
        if refusal['id'] == 'price-dates-missing':
            del data['priceDates']
        elif refusal['id'] == 'age-limit-below-zero':
            data['maxPriceAgeDays'] = -1
        else:
            data['priceDates']['near'] = '2026-02-30'
        out = run(data)
        wrong += out.get('errorCode') != refusal['expectedErrorCode'] or first.computed(out)

    dates, moved = grid['priceAges'], 0
    combinations = list(product(bases.values(), dates['near'], dates['far'], dates['maxPriceAgeDays']))
    for base, near, far, limit in combinations:
        data = {**copy.deepcopy(base), 'priceDates': {'near': near, 'far': far}, 'maxPriceAgeDays': limit}
        out = execute(data)
        if min(ages(data).values()) < 0:
            counts['age'] += out.get('errorCode') != 'PRICE_AFTER_VALUATION'
            continue
        now = {**data, 'priceDates': dict.fromkeys(('near', 'far'), data['valuationDate'])}
        more[f'price-age-{len(more)}'] = (data, out)
        amounts = [{k: v for k, v in result.items() if k not in NEW_FIELDS} for result in (out, execute(now))]
        moved += not first.computed(out) or amounts[0] != amounts[1]

    pairs, arbitrage, falling, compared = grid['volatilityPairs'], 0, 0, 0
    for near, far, forward, expiry in product(pairs['near'], pairs['far'], pairs['farForward'], pairs['farExpiryDate']):
        data = copy.deepcopy(bases['option'])
        data['near']['volatility'] = near
        data['far'].update(volatility=far, forward=forward, expiryDate=expiry)
        out = execute(data)
        same = Fraction(data['near']['forward']) == Fraction(forward)
        before, after = total_variance(data)[0]
        refusal = out.get('errorCode') == 'TOTAL_VARIANCE_FALLS'
        falling += refusal
        more[f'volatility-{len(more)}'] = (data, out)
        counts['variance'] += refusal != (same and after < before) or not (refusal or first.computed(out))
        if same:
            compared += 1
            gain = first.black76(data['far'], first.years(data, data['far']))[0] - first.black76(data['near'], first.years(data, data['near']))[0]
            arbitrage += (gain < -1e-9 and not refusal) or (gain > 1e-9 and refusal)

    for data in added:
        more[f'added-{len(more)}'] = (data, execute(data))
    # The criteria of v1 hold for the new grid points too, so its code gets them as further cases.
    earlier['population']['caseIds'] = [*earlier['population']['caseIds'], *more]
    further = {**spec, 'cases': [*spec['cases'], *({'id': name, 'input': data} for name, (data, _) in more.items())]}
    results = {row['id']: row for row in first.measure(earlier, further, execute, {**observed, **{name: out for name, (_, out) in more.items()}})}
    row = results['controlled-refusal-mismatch-count']
    results[row['id']] = metric(row['id'], row['value'] + wrong, 'executions', row['denominator'] + len(refused))

    pair_count = len(pairs['near']) * len(pairs['far']) * len(pairs['farForward']) * len(pairs['farExpiryDate'])
    return [*results.values(),
            metric('price-age-mismatch-count', counts['age'], 'executions', counts['executions']),
            metric('price-age-changed-amount-count', moved, 'executions', len(combinations)),
            metric('variance-order-mismatch-count', counts['variance'], 'executions', counts['executions']),
            metric('calendar-arbitrage-count', arbitrage, 'executions', compared),
            metric('stale-price-result-count', counts['stale'], 'executions', counts['executions']),
            metric('falling-variance-refusal-count', falling, 'executions', pair_count)]
