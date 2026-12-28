"""Independent cash ledger for the GF-M60 two-bond trade. Refs #172.

It prices both bonds in 50-digit decimals from its own coupon dates and accrual counts, sizes the hedge, and follows the
cash: buy and repo the long bond, sell and reverse-repo the short one, pay interest and coupons, unwind. It imports
nothing from `gefi_quant`, so agreement with the producer's netted decomposition is evidence and not an identity.
"""
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_EVEN, localcontext

ZERO = Decimal(0)


def _coupon_dates(maturity, frequency, settle):
    """The last coupon date on or before settlement and every one after it, on the maturity's day of the month."""
    dates, year, month = [], maturity.year, maturity.month
    while True:
        first_of_next = date(year + month // 12, month % 12 + 1, 1)
        dates.insert(0, date(year, month, min(maturity.day, (first_of_next - timedelta(days=1)).day)))
        if dates[0] <= settle:
            return dates
        month -= 12 // frequency
        if month < 1:
            year, month = year - 1, month + 12


def _days(start, end, convention):
    if convention == 'ACT/ACT_ICMA':
        return (end - start).days
    first, last = min(start.day, 30), end.day
    return 360 * (end.year - start.year) + 30 * (end.month - start.month) + (30 if last == 31 and first == 30 else last) - first


def price(bond, settle, annual_yield):
    """Dirty price per 100 face from discounted cash flows."""
    dates = _coupon_dates(date.fromisoformat(bond['maturity']), bond['frequency'], settle)
    period = Decimal(_days(dates[0], dates[1], bond['dayCount']))
    ahead = (period - _days(dates[0], settle, bond['dayCount'])) / period
    coupon = Decimal(bond['couponRate']) * 100 / bond['frequency']
    growth = 1 + annual_yield / bond['frequency']
    return sum(((coupon + (100 if when == dates[-1] else 0)) / growth ** (ahead + i) for i, when in enumerate(dates[1:])), ZERO)


def _basis_point(bond, settle, annual_yield):
    step = Decimal('0.0001')
    return (price(bond, settle, annual_yield - step) - price(bond, settle, annual_yield + step)) / 2


def _coupons(bond, face, start, end):
    """Coupons a holder from `start` receives up to and including `end`: the one on `start` belongs to the seller."""
    dates = _coupon_dates(date.fromisoformat(bond['maturity']), bond['frequency'], start)
    return [(when, face * Decimal(bond['couponRate']) / bond['frequency']) for when in dates if start < when <= end]


def cash_ledger(config, path):
    """Every dated cash movement of one path, the sized short face, and the cash left after the unwind."""
    with localcontext() as context:
        context.prec = 50
        long, short, entry = config['long'], config['short'], config['entry']
        settle = date.fromisoformat(config['settlement'])
        long_yield, short_yield = Decimal(entry['longYield']), Decimal(entry['shortYield'])
        long_face, lot = Decimal(entry['longFace']), Decimal(config['hedgeLotFace'])
        wanted = long_face * _basis_point(long, settle, long_yield) / _basis_point(short, settle, short_yield)
        short_face = (wanted / lot).to_integral_value(ROUND_HALF_EVEN) * lot
        bought = long_face * price(long, settle, long_yield) / 100
        sold = short_face * price(short, settle, short_yield) / 100
        borrowed, lent = bought * (1 - Decimal(entry['longHaircut'])), sold
        rows = [(settle, 'long_purchase', -bought), (settle, 'repo_borrowed', borrowed),
                (settle, 'short_sale', sold), (settle, 'reverse_repo_lent', -lent),
                (settle, 'entry_cost', -(bought + sold) * Decimal(config['costs']['entryBpsOfPrice']) / 10_000)]
        repo, reverse, last = Decimal(entry['repoRate']), Decimal(entry['reverseRepoRate']), settle
        for mark in path['marks']:
            now = date.fromisoformat(mark['date'])
            term = Decimal((now - last).days) / 360
            rows += [(now, 'repo_interest', -borrowed * repo * term), (now, 'reverse_repo_interest', lent * reverse * term)]
            rows += [(when, 'long_coupon', cash) for when, cash in _coupons(long, long_face, last, now)]
            rows += [(when, 'short_coupon', -cash) for when, cash in _coupons(short, short_face, last, now)]
            repo, reverse, last = Decimal(mark['repoRate']), Decimal(mark['reverseRepoRate']), now
        final = path['marks'][-1]
        received = long_face * price(long, last, Decimal(final['longYield'])) / 100
        repaid = short_face * price(short, last, Decimal(final['shortYield'])) / 100
        rows += [(last, 'long_sale', received), (last, 'repo_repaid', -borrowed), (last, 'short_cover', -repaid),
                 (last, 'reverse_repo_returned', lent),
                 (last, 'exit_cost', -(received + repaid) * Decimal(config['costs']['exitBpsOfPrice']) / 10_000)]
        totals = {}
        for _, kind, cash in rows:
            totals[kind] = totals.get(kind, ZERO) + cash
        return {'rows': rows, 'totals': totals, 'shortFace': short_face, 'netCash': sum((cash for _, _, cash in rows), ZERO),
                'ownCash': bought - borrowed}
