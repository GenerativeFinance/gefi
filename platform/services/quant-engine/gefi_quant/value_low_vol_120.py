"""GF-M69 value and low-volatility screens 1.2.0: the newest accounts, and no selection by name (#181).

1.0.0 and 1.1.0 used the accounts that were published last, so a late correction of an old period replaced a newer period.
Here the last period that ended is used, in its last publication.

Both gave equal values different places, by name, so a name could decide who was selected. Here equal values share a place.
Whoever has the same place as the last selected company is selected too, so more than the wanted number can be selected.

Movements were binary numbers, so companies with equal movements could differ in the last digits. Here they are worked out with
40 digits, reported with 12 decimal places and compared as reported. Book-to-price is an exact fraction.

What is dated after the date of the screen can no longer cause a refusal. A price that is too old is still used and marked
stale, as in 1.1.0 (owner decision of 24 December 2026). The comparison of screens over time stays in 1.1.0.
"""
from decimal import Decimal, localcontext
from fractions import Fraction
import math

from .cash import amount
from .directional_common import dec
from .reference_common import NumericalError, blocked, day, decimal, fields, identity, integer, metadata, ratio
from .value_low_vol import ANNUALISATION, MODEL, SOURCES, SPACING_DAYS, _currency, _positive

VERSION = 'value-low-vol-1.2.0'
WARNING = 'stale_source_observation'
POLICY = {
    'filingSelection': 'last_periodEnd_then_last_publishedOn_among_filings_published_by_asOf',
    'filingAgeBasis': 'asOf_minus_periodEnd_days',
    'shareAdjustment': 'multiply_by_splitRatio_for_effectiveDate_in_(sharesAsOf,asOf]',
    'priceAdjustment': 'as_traded_close_divided_by_splitRatio_for_effectiveDate_in_(closeDate,asOf]',
    'bookToPrice': 'bookEquityMinor/(adjustedShares*adjustedPriceMinor); nonpositive book excluded, never ranked',
    'realisedVolatility': 'sample_stdev_n_minus_1_of_log_returns_times_sqrt_annualisationPeriods',
    'ranking': 'value: highest_bookToPrice_first; lowVolatility: lowest_first; equal values share a place, 1 plus the number of better ones',
    'selection': 'every place up to ceil(selectionFraction*eligible), so equal values are selected together',
}
UNITS = {'bookToPrice': 'dimensionless exact ratio', 'adjustedShares': 'shares on asOf basis',
         'adjustedPriceMinor': 'currency minor units per asOf-basis share', 'marketCapMinor': 'currency minor units',
         'volatility': 'annualised decimal and percent'}


def _security(s, currency, as_of):
    """Check one security. Filings, splits and closes after the date of the screen are counted, but they have no effect."""
    fields(s, 'id currency filings corporateActions closes impliedVolatility', 'security')
    name = identity(s['id'], 'security.id')
    if _currency(s['currency'], name) != currency:
        raise NumericalError('CURRENCY_MISMATCH', name)
    if any(not isinstance(s[key], list) or len(s[key]) > 5000 for key in ('filings', 'corporateActions', 'closes')):
        raise NumericalError('INVALID_LIST', name)
    filings, splits, closes, later = {}, {}, [], 0
    for f in s['filings']:
        fields(f, 'publishedOn periodEnd currency bookEquityMinor sharesOutstanding sharesAsOf', 'filing')
        published, period, counted = (day(f[key], key) for key in ('publishedOn', 'periodEnd', 'sharesAsOf'))
        row = {'filed': f, 'currency': _currency(f['currency'], 'filing.currency'), 'sharesAsOf': counted,
               'book': amount(f['bookEquityMinor'], 'bookEquityMinor'), 'shares': amount(f['sharesOutstanding'], 'sharesOutstanding')}
        if period > published or counted > published:
            raise NumericalError('FILING_DATES', name)
        if row['shares'] <= 0:
            raise NumericalError('NONPOSITIVE_SHARES', name)
        if published > as_of:
            later += 1
        elif (period, published) in filings:
            raise NumericalError('AMBIGUOUS_FILING', name)
        else:
            filings[period, published] = row
    for a in s['corporateActions']:
        fields(a, 'effectiveDate splitRatio', 'corporateAction')
        effective, split = day(a['effectiveDate'], 'effectiveDate'), _positive(a['splitRatio'], 'splitRatio', 'INVALID_SPLIT_RATIO')
        if effective <= as_of:
            if effective in splits:
                raise NumericalError('DUPLICATE_CORPORATE_ACTION', name)
            splits[effective] = split
    for p in s['closes']:
        fields(p, 'date priceMinor', 'close')
        closes.append((day(p['date'], 'close.date'), _positive(p['priceMinor'], 'priceMinor', 'NONPOSITIVE_PRICE')))
    if any(a[0] >= b[0] for a, b in zip(closes, closes[1:])):
        raise NumericalError('PRICE_DATES_ORDER', name)
    quote = s['impliedVolatility']
    if quote is not None:
        fields(quote, 'observedOn tenorDays annualisedVol', 'impliedVolatility')
        quote = (day(quote['observedOn'], 'observedOn'), integer(quote['tenorDays'], 1, 3650, 'tenorDays'),
                 _positive(quote['annualisedVol'], 'annualisedVol', 'INVALID_VOLATILITY'))
    return name, filings, splits, [close for close in closes if close[0] <= as_of], later, quote


def _restated(closes, splits):
    """Closes on the share basis of the date of the screen: each is divided by the splits that came after it."""
    out, factor, left = [], Fraction(1), sorted(splits.items())
    for date, price in reversed(closes):
        while left and left[-1][0] > date:
            factor *= left.pop()[1]
        out.append((date, price / factor))
    return out[::-1]


def _movement(prices, periods):
    """Sample standard deviation of the logarithmic price changes for a year, with 40 digits."""
    with localcontext() as context:
        context.prec = 40
        changes = [after / before for before, after in zip(prices, prices[1:])]
        logs = [(Decimal(change.numerator) / Decimal(change.denominator)).ln() for change in changes]
        mean = sum(logs) / len(logs)
        return Fraction((sum((x - mean) ** 2 for x in logs) / (len(logs) - 1) * periods).sqrt())


def _shown(value):
    return {'decimal': None, 'percent': None} if value is None else {'decimal': dec(value), 'percent': dec(100 * value)}


def _value(filings, splits, last, as_of, p):
    """The newest accounts against the last price: the reported fields, and book-to-price if there is one."""
    row = dict.fromkeys(('filing', 'shareAdjustmentFactor', 'adjustedShares', 'marketCapMinor', 'bookEquityMinor', 'bookToPrice', 'bookToPriceDecimal'))
    if not filings:
        return {**row, 'valueStatus': 'no_published_filing'}, None
    period, _ = newest = max(filings)
    filing, age = filings[newest], (as_of - period).days
    factor = math.prod((split for date, split in splits.items() if date > filing['sharesAsOf']), start=Fraction(1))
    shares = filing['shares'] * factor
    row.update(filing={**{key: filing['filed'][key] for key in ('publishedOn', 'periodEnd', 'sharesAsOf')}, 'ageDays': age},
               shareAdjustmentFactor=ratio(factor), adjustedShares=ratio(shares), bookEquityMinor=str(filing['book']))
    if last is not None:
        row['marketCapMinor'] = ratio(shares * last)
    status = ('stale_filing' if age > p['maxFilingAge'] else 'fx_required' if filing['currency'] != p['currency'] else 'missing_price' if last is None
              else 'nonpositive_book_equity' if filing['book'] <= 0 else 'eligible')
    if status != 'eligible':
        return {**row, 'valueStatus': status}, None
    found = Fraction(filing['book']) / (shares * last)
    return {**row, 'valueStatus': status, 'bookToPrice': ratio(found), 'bookToPriceDecimal': dec(found)}, found


def _realised(closes, p):
    window, (low, high) = closes[-(p['lookback'] + 1):], SPACING_DAYS[p['frequency']]
    if len(window) <= p['lookback']:
        return 'insufficient_price_history', None, None
    if any(not low <= (b[0] - a[0]).days <= high for a, b in zip(window, window[1:])):
        return 'price_spacing_inconsistent_with_frequency', None, None
    return 'computed', _movement([price for _, price in window], p['periods']), window[0][0].isoformat()


def _implied(quote, as_of, p):
    if quote is None:
        return 'missing_implied_volatility', None
    observed, tenor, found = quote
    status = ('implied_quote_after_as_of' if observed > as_of else 'stale_implied_volatility' if (as_of - observed).days > p['quoteAge']
              else 'implied_tenor_mismatch' if abs(tenor - p['tenor']) > p['tolerance'] else 'computed')
    return status, found if status == 'computed' else None


def _evaluate(security, as_of, p):
    name, filings, splits, closes, later, quote = security
    closes = _restated(closes, splits)
    date, last = closes[-1] if closes else (None, None)
    value, found = _value(filings, splits, last, as_of, p)
    r_status, realised, start = _realised(closes, p)
    i_status, implied = _implied(quote, as_of, p)
    status, used = (r_status, realised) if p['source'] == 'realised' else (i_status, implied)
    age = None if date is None else (as_of - date).days
    row = {'id': name, **value, 'filingsIgnoredPublishedAfterAsOf': later, 'adjustedPriceMinor': None if last is None else ratio(last),
           'priceFreshness': {'status': 'no_price' if age is None else 'stale' if age > p['maxPriceAge'] else 'fresh',
                              'newestPrice': None if date is None else date.isoformat(), 'ageDays': age},
           'realisedVolatility': {'status': r_status, **_shown(realised), 'returns': None if realised is None else p['lookback'], 'windowStart': start},
           'impliedVolatility': {'status': i_status, **_shown(implied), 'observedOn': None if quote is None else quote[0].isoformat(),
                                 'tenorDays': None if quote is None else quote[1]},
           'screenVolatility': None if used is None else _shown(used), 'lowVolStatus': 'eligible' if used is not None else status}
    # Movements are compared as they are reported. The highest number is the best one in both screens.
    return row, {'value': found, 'lowVol': None if used is None else -Fraction(dec(used))}


def _screen(rows, scores, prefix, fraction):
    """Places and selection of one screen, written into the rows, and its summary."""
    found = {name: score[prefix] for name, score in scores.items() if score[prefix] is not None}
    ordered, places, equal = sorted(found.values(), reverse=True), {}, {}
    for place, score in enumerate(ordered, 1):
        places.setdefault(score, place)
    wanted, reasons = math.ceil(fraction * len(found)), {}
    for row in rows:
        place = places[found[row['id']]] if row['id'] in found else None
        row[prefix + 'Rank'], row[prefix + 'Selected'] = place, place is not None and place <= wanted
        if place is None:
            reasons[row[prefix + 'Status']] = reasons.get(row[prefix + 'Status'], 0) + 1
        else:
            equal.setdefault(place, []).append(row['id'])
    return {'status': 'ranked' if found else 'unavailable_no_eligible_securities', 'eligible': len(found), 'wanted': wanted,
            'selected': sum(row[prefix + 'Selected'] for row in rows), 'tieGroups': [sorted(names) for _, names in sorted(equal.items()) if len(names) > 1],
            'excluded': len(rows) - len(found), 'exclusionReasons': dict(sorted(reasons.items()))}


def _settings(c):
    if c['priceBasis'] != 'as_traded':
        raise NumericalError('PRICE_BASIS', 'priceBasis')
    if c['returnFrequency'] not in ANNUALISATION:
        raise NumericalError('INVALID_FREQUENCY', 'returnFrequency')
    periods = integer(c['annualisationPeriods'], 1, 366, 'annualisationPeriods')
    if periods not in ANNUALISATION[c['returnFrequency']]:
        raise NumericalError('ANNUALISATION_MISMATCH', 'annualisationPeriods')
    if c['volatilitySource'] not in SOURCES:
        raise NumericalError('VOLATILITY_SOURCE', 'volatilitySource')
    implied, fraction = c['impliedVolatility'], decimal(c['selectionFraction'], 'selectionFraction')
    fields(implied, 'targetTenorDays tenorToleranceDays maxQuoteAgeDays', 'impliedVolatility')
    if not 0 < fraction <= 1:
        raise NumericalError('SELECTION_FRACTION', 'selectionFraction')
    return {'currency': _currency(c['currency'], 'currency'), 'maxFilingAge': integer(c['maxFilingAgeDays'], 1, 3650, 'maxFilingAgeDays'),
            'maxPriceAge': integer(c['maxPriceAgeDays'], 0, 3660, 'maxPriceAgeDays'), 'frequency': c['returnFrequency'], 'periods': periods,
            'source': c['volatilitySource'], 'lookback': integer(c['lookbackReturns'], 2, 2000, 'lookbackReturns'),
            'tenor': integer(implied['targetTenorDays'], 1, 3650, 'targetTenorDays'), 'tolerance': integer(implied['tenorToleranceDays'], 0, 365, 'tenorToleranceDays'),
            'quoteAge': integer(implied['maxQuoteAgeDays'], 0, 30, 'maxQuoteAgeDays'), 'fraction': fraction}


def value_low_vol_screen(c):
    if not isinstance(c, dict):
        raise NumericalError('INPUT_FIELDS', 'valueLowVol')
    meta = metadata(c, MODEL, VERSION)
    if c.get('requestedAssurance') == 'proof_required':
        return blocked(meta)
    fields(c, 'asOf currency priceBasis maxFilingAgeDays maxPriceAgeDays returnFrequency annualisationPeriods lookbackReturns volatilitySource '
              'impliedVolatility selectionFraction securities requestedAssurance', 'valueLowVol')
    as_of, p = day(c['asOf'], 'asOf'), _settings(c)
    if not isinstance(c['securities'], list) or not 1 <= len(c['securities']) <= 1000:
        raise NumericalError('SECURITIES', 'securities')
    parsed = [_security(s, p['currency'], as_of) for s in c['securities']]
    if len({security[0] for security in parsed}) != len(parsed):
        raise NumericalError('DUPLICATE_ID', 'securities')
    found = [_evaluate(security, as_of, p) for security in parsed]
    rows, scores = [row for row, _ in found], {row['id']: score for row, score in found}
    screens = {'value': _screen(rows, scores, 'value', p['fraction']), 'lowVolatility': _screen(rows, scores, 'lowVol', p['fraction'])}
    for row in rows:
        row['agreement'] = 'not_comparable' if None in (row['valueRank'], row['lowVolRank']) else {
            (True, True): 'both', (True, False): 'value_only', (False, True): 'low_vol_only', (False, False): 'neither'}[row['valueSelected'], row['lowVolSelected']]
    stale = sorted(row['id'] for row in rows if row['priceFreshness']['status'] == 'stale')
    return {**meta, 'computationStatus': 'computed_provisional', 'asOf': c['asOf'], 'currency': p['currency'],
            'policy': {**POLICY, 'volatilitySource': p['source'], 'returnFrequency': p['frequency'], 'annualisationPeriods': p['periods'],
                       'lookbackReturns': p['lookback'], 'selectionFraction': c['selectionFraction'], 'maxFilingAgeDays': p['maxFilingAge'], 'maxPriceAgeDays': p['maxPriceAge']},
            'units': UNITS, 'screens': screens, 'comparable': sum(row['agreement'] != 'not_comparable' for row in rows), 'securities': rows,
            'staleSecurities': stale, 'warnings': [WARNING] if stale else []}
