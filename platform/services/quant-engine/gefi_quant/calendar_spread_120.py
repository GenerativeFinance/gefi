"""GF-M63 calendar spreads 1.2.0: 1.1.0, and it says when a price is old (#1238, owner decision of 24 December 2026).

The caller gives the date of each contract price and a maximum age. An older price is still used, and the leg and the
result are marked stale. All amounts are those of 1.1.0, which is called unchanged.

Age is counted in calendar days up to the valuation date. Only the two contract prices have a date here: the age of the
carry, forward, discount and volatility assumptions is not known, and the result says so.
"""
from .calendar_spread_110 import calendar_spread as calendar_spread_110
from .cash import NumericalError, day, integer
from .reference_common import blocked, fields, metadata

VERSION = 'calendar-spread-1.2.0'
MAX_AGE_DAYS = 3660
LEGS = ('near', 'far')


def calendar_spread(c):
    if not isinstance(c, dict):
        raise NumericalError('INPUT_FIELDS', 'calendar_spread')
    base = {key: value for key, value in c.items() if key not in ('priceDates', 'maxPriceAgeDays')}
    result = calendar_spread_110(base)  # also validates every other field
    meta = metadata(c, 'GF-M63', VERSION)
    if result['computationStatus'] == 'blocked':
        return blocked(meta)
    fields(c, ' '.join(base) + ' priceDates maxPriceAgeDays', 'calendar_spread')
    fields(c['priceDates'], ' '.join(LEGS), 'priceDates')
    limit = integer(c['maxPriceAgeDays'], 0, MAX_AGE_DAYS, 'maxPriceAgeDays')
    valuation, legs = day(c['valuationDate'], 'valuationDate'), {}
    for leg in LEGS:
        age = (valuation - day(c['priceDates'][leg], f'priceDates.{leg}')).days
        if age < 0:
            raise NumericalError('PRICE_AFTER_VALUATION', f'priceDates.{leg}')
        legs[leg] = {'status': 'stale' if age > limit else 'fresh', 'priceDate': c['priceDates'][leg], 'ageDays': age}
    stale = any(leg['status'] == 'stale' for leg in legs.values())
    return {**result, **meta,
            'priceFreshness': {'status': 'stale' if stale else 'fresh', 'maxPriceAgeDays': limit, 'legs': legs,
                               'notMeasured': 'age_of_carry_forward_discount_and_volatility_assumptions'},
            'warnings': ['stale_source_observation'] if stale else []}
