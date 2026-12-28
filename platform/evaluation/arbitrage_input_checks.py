"""Two checks on the inputs of GF-M62 and GF-M63 that their producers do not make. Refs #174, #175.

`rounding_check` asks whether a triangular edge survives every unrounded quote the displayed one could stand for.
`calendar_check` asks whether two option expiries admit a static calendar arbitrage. Both use exact fractions, read the
producers' own input shape and import nothing from `gefi_quant`. They label results and change none.
"""
from datetime import date
from fractions import Fraction as F
from itertools import permutations


def rounding_check(config, decimals):
    """Net basis points of each cycle as displayed and at the least favourable unrounded quotes.

    `decimals` gives the number of decimals to which each quote id was rounded. `None` means the displayed price is the
    price that trades, so nothing was lost. The count is declared because trailing zeros in a feed do not show it.
    """
    quotes = {quote['id']: quote for quote in config['quotes']}
    if set(decimals) != set(quotes):
        raise ValueError('decimals_for_every_quote')
    if any(d is not None and (type(d) is not int or not 0 <= d <= 12) for d in decimals.values()):
        raise ValueError('decimals_range')
    books = {frozenset((quote['base'], quote['quote'])): quote for quote in quotes.values()}
    start, threshold = config['startCurrency'], F(config['minNetBps'])
    others = sorted({quote[side] for quote in quotes.values() for side in ('base', 'quote')} - {start})
    rows = []
    for middle in permutations(others, 2):
        path = [start, *middle, start]
        legs = [(source, books.get(frozenset((source, target)))) for source, target in zip(path, path[1:])]
        if any(quote is None for _, quote in legs):
            continue
        shown = worst = F(1)
        for source, quote in legs:
            half = F(0) if decimals[quote['id']] is None else F(1, 2 * 10 ** decimals[quote['id']])
            kept = 1 - F(quote['feeBps']) / 10_000
            if source == quote['base']:
                shown, worst = shown * F(quote['bid']) * kept, worst * max(F(0), F(quote['bid']) - half) * kept
            else:
                shown, worst = shown / F(quote['ask']) * kept, worst / (F(quote['ask']) + half) * kept
        shown, worst = (shown - 1) * 10_000, (worst - 1) * 10_000
        status = 'below_threshold' if shown <= threshold else 'survives_rounding' if worst > threshold else 'within_rounding'
        rows.append({'path': path, 'netBps': shown, 'leastFavourableNetBps': worst, 'status': status})
    return rows


def calendar_check(config):
    """Forward variance from the supplied volatilities, and the same ordering read from the quoted prices.

    With strike over forward equal for both expiries, total variance and the price divided by discount and forward must
    not fall as expiry lengthens. With different moneyness neither comparison is an arbitrage condition.
    """
    valuation, near, far = date.fromisoformat(config['valuationDate']), config['near'], config['far']
    if config['contractType'] != 'option':
        raise ValueError('option_calendar_only')
    days = [(date.fromisoformat(leg['expiryDate']) - valuation).days for leg in (near, far)]
    if not 0 < days[0] < days[1]:
        raise ValueError('expiry_order')
    if near['strike'] != far['strike'] or near['optionType'] != far['optionType']:
        raise ValueError('strike_or_type')
    if F(near['forward']) != F(far['forward']):
        return {'status': 'not_comparable', 'reason': 'moneyness_differs', 'forwardVariance': None, 'quotedPriceGap': None}
    total = [F(leg['volatility']) ** 2 * F(count, 365) for leg, count in zip((near, far), days)]
    price = [F(leg['price']) / (F(leg['discountFactor']) * F(leg['forward'])) for leg in (near, far)]
    failed = [name for name, (first, second) in (('volatilities', total), ('quoted_prices', price)) if second < first]
    return {'status': 'calendar_arbitrage' if failed else 'consistent', 'reason': '_and_'.join(failed) or None,
            'forwardVariance': (total[1] - total[0]) / F(days[1] - days[0], 365), 'quotedPriceGap': price[1] - price[0]}
