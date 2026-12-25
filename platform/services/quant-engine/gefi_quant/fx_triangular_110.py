"""GF-M62 triangular cycles 1.1.0: an edge that quote rounding could explain is refused.

Each quote states the number of decimals to which its prices were rounded, or null when the displayed price is the
price that trades. A cycle is an opportunity only if it still beats `minNetBps` at the least favourable unrounded
prices: half a unit lower for a bid that is sold, half a unit higher for an ask that is paid.
"""
from copy import deepcopy
from fractions import Fraction

from .fx_triangular import BPS, _number, fx_triangular as _historical
from .reference_common import NumericalError, blocked, integer, metadata

VERSION = 'fx-triangular-cycle-1.1.0'


def _precision(quote):
    places = quote['roundedToDecimals']
    if places is None:
        return Fraction(0)
    integer(places, 0, 12, 'quotes.roundedToDecimals')
    unit = Fraction(1, 10 ** places)
    if any((Fraction(quote[side]) / unit).denominator != 1 for side in ('bid', 'ask')):
        raise NumericalError('PRICE_FINER_THAN_DECLARED', 'quotes.roundedToDecimals')
    return unit / 2


def fx_triangular(c):
    if not isinstance(c, dict):
        raise NumericalError('INPUT_FIELDS', 'fx_triangular')
    meta = metadata(c, 'GF-M62', VERSION)
    if c.get('requestedAssurance') == 'proof_required':
        return blocked(meta)
    if not isinstance(c.get('quotes'), list) or any(not isinstance(q, dict) or 'roundedToDecimals' not in q for q in c['quotes']):
        raise NumericalError('INPUT_FIELDS', 'quotes.roundedToDecimals')
    plain = {**c, 'quotes': [{k: v for k, v in q.items() if k != 'roundedToDecimals'} for q in c['quotes']]}
    result = _historical(plain)
    quotes = {q['id']: (q, _precision(q)) for q in c['quotes']}
    for cycle in result['cycles']:
        factor = Fraction(1)
        for leg in cycle['legs']:
            quote, half = quotes[leg['quoteId']]
            kept = 1 - Fraction(quote['feeBps']) / BPS
            if leg['side'] == 'sell_base_at_bid':
                factor *= max(Fraction(0), Fraction(quote['bid']) - half) * kept
            else:
                factor *= kept / (Fraction(quote['ask']) + half)
        worst = (factor - 1) * BPS
        cycle['leastFavourableNetBps'] = _number(worst)
        if cycle['status'] == 'opportunity' and worst <= Fraction(c['minNetBps']):
            cycle['status'] = 'rejected_within_rounding'
    status = [cycle['status'] for cycle in result['cycles']]
    return {**result, **meta, 'opportunityCount': status.count('opportunity'), 'roundingRejectionCount': status.count('rejected_within_rounding'),
            'limitations': [*result['limitations'], 'quote precision is declared by the caller and is not verified against the feed'],
            'input': deepcopy(c)}
