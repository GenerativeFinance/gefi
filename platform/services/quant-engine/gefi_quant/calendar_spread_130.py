"""GF-M63 calendar spreads 1.3.0: 1.2.0, and the sensitivities of options come from the formula (#175).

Up to 1.2.0 delta and vega were differences of two prices, with a step of 0.0001. At a low volatility the vega was off by
more than one millionth of its size, and at a volatility below the step it was plainly wrong. Here both are the exact
derivatives of the Black76 price that values the options:

    delta = units x discount x forward x N(d1), or N(d1) - 1 for a put
    vega  = units x discount x forward x n(d1) x root of time, for one point of volatility (0.01)

Theta stays the change of value after one day. Everything else is 1.2.0, which is called unchanged.
"""
from datetime import date
from fractions import Fraction
import math

from .calendar_spread_120 import calendar_spread as calendar_spread_120
from .reference_common import metadata

VERSION = 'calendar-spread-1.3.0'
METHOD = 'closed_form_delta_and_vega_one_day_revaluation_theta'


def _leg(leg, valuation):
    """Delta for a relative move of the forward, and vega for one point of volatility, of a whole leg."""
    forward, strike, discount, volatility = (float(Fraction(leg[key])) for key in ('forward', 'strike', 'discountFactor', 'volatility'))
    root = math.sqrt((date.fromisoformat(leg['expiryDate']) - valuation).days / 365)
    deviation = volatility * root
    d1 = math.log(forward / strike) / deviation + deviation / 2
    worth = float(leg['quantity'] * Fraction(leg['multiplier'])) * discount * forward
    share = math.erfc(-d1 / math.sqrt(2)) / 2 if leg['optionType'] == 'call' else -math.erfc(d1 / math.sqrt(2)) / 2
    return worth * share, worth * root * math.exp(-d1 * d1 / 2) / math.sqrt(2 * math.pi) / 100


def calendar_spread(c):
    result = calendar_spread_120(c)  # also validates every field
    result = {**result, **metadata(c, 'GF-M63', VERSION)}
    if result['computationStatus'] == 'blocked' or c['contractType'] != 'option':
        return result
    valuation = date.fromisoformat(c['valuationDate'])
    delta, vega = (sum(values) for values in zip(*(_leg(c[name], valuation) for name in ('near', 'far'))))
    return {**result, 'sensitivities': {**result['sensitivities'], 'deltaPerUnitRelativeForward': delta, 'vegaPerVolPoint': vega, 'method': METHOD}}
