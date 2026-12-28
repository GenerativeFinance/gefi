"""GF-M63 calendar spreads 1.1.0: option volatilities whose total variance falls with expiry are refused.

With the same strike and equal forwards, total variance (volatility squared times time) cannot fall as expiry lengthens
without a static arbitrage, so the volatilities contradict each other. When the forwards differ the two options have
different moneyness, the comparison does not apply, and the result says so. Everything else is 1.0.1.
"""
from fractions import Fraction

from .cash import NumericalError
from .calendar_spread import calendar_spread as _historical
from .reference_common import blocked, day, metadata, ratio

VERSION = 'calendar-spread-1.1.0'


def _variance_order(c):
    near, far = c['near'], c['far']
    if c['contractType'] != 'option':
        return {'status': 'not_applicable', 'reason': 'futures_have_no_volatility', 'forwardVariance': None}
    if Fraction(near['forward']) != Fraction(far['forward']):
        return {'status': 'not_comparable', 'reason': 'forwards_differ', 'forwardVariance': None}
    start = day(c['valuationDate'], 'valuationDate')
    years = [Fraction((day(leg['expiryDate'], 'legs.expiryDate') - start).days, 365) for leg in (near, far)]
    total = [Fraction(leg['volatility']) ** 2 * t for leg, t in zip((near, far), years)]
    if total[1] < total[0]:
        raise NumericalError('TOTAL_VARIANCE_FALLS', 'near/far.volatility')
    return {'status': 'consistent', 'reason': None, 'forwardVariance': ratio((total[1] - total[0]) / (years[1] - years[0]))}


def calendar_spread(c):
    result = _historical(c)  # also validates every field
    meta = metadata(c, 'GF-M63', VERSION)
    if result['computationStatus'] == 'blocked':
        return blocked(meta)
    return {**result, **meta, 'varianceOrder': _variance_order(c)}
