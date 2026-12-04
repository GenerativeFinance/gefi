"""GF-M69 point-in-time value (book-to-price) and low-volatility screens, and a
time-ordered comparison of value-only, low-vol-only and intersection rules.

Model-local numerical slice; not a shared schema, not a portfolio recommendation."""
from fractions import Fraction as F
import math
import re
from .reference_common import fields, identity, decimal, ratio, metadata, blocked, NumericalError, day, integer
from .cash import amount

MODEL, VERSION = 'GF-M69', 'value-low-vol-1.0.0'
ANNUALISATION = {'daily': (252, 260, 365), 'weekly': (52,), 'monthly': (12,)}
SPACING_DAYS = {'daily': (1, 5), 'weekly': (5, 10), 'monthly': (26, 35)}
SOURCES = ('realised', 'implied_if_available_else_unavailable')
RULES = ('value', 'lowVolatility', 'intersection')
POLICY = {
    'filingSelection': 'latest_publishedOn_lte_asOf_never_periodEnd',
    'filingAgeBasis': 'asOf_minus_periodEnd_days',
    'shareAdjustment': 'multiply_by_splitRatio_for_effectiveDate_in_(sharesAsOf,asOf]',
    'priceAdjustment': 'as_traded_close_divided_by_splitRatio_for_effectiveDate_in_(closeDate,asOf]',
    'bookToPrice': 'bookEquityMinor/(adjustedShares*adjustedPriceMinor); nonpositive book excluded, never ranked',
    'realisedVolatility': 'sample_stdev_n_minus_1_of_log_returns_times_sqrt_annualisationPeriods',
    'ranking': 'value: highest_bookToPrice_first; lowVolatility: lowest_first; ties by id ascending',
    'selection': 'top ceil(selectionFraction*eligible) per screen',
}
UNITS = {'bookToPrice': 'dimensionless exact ratio', 'adjustedShares': 'shares on asOf basis',
         'adjustedPriceMinor': 'currency minor units per asOf-basis share', 'marketCapMinor': 'currency minor units',
         'volatility': 'annualised decimal and percent', 'returns': 'simple period return, exact ratio',
         'turnover': 'one-way fraction of portfolio, equal weights', 'rankStability': 'Spearman rho, exact ratio'}


def _positive(value, field, code):
    result = decimal(value, field)
    if result <= 0:
        raise NumericalError(code, field)
    return result


def _currency(value, field):
    if not isinstance(value, str) or not re.fullmatch('[A-Z]{3}', value):
        raise NumericalError('INVALID_CURRENCY', field)
    return value


def _security(s, currency):
    """Validate one security and return parsed (id, filings, actions, closes, quote)."""
    fields(s, 'id currency filings corporateActions closes impliedVolatility', 'security')
    sid = identity(s['id'], 'security.id')
    if _currency(s['currency'], sid) != currency:
        raise NumericalError('CURRENCY_MISMATCH', sid)
    for name in ('filings', 'corporateActions', 'closes'):
        if not isinstance(s[name], list) or len(s[name]) > 5000:
            raise NumericalError('INVALID_LIST', f'{sid}.{name}')
    filings = []
    for f in s['filings']:
        fields(f, 'publishedOn periodEnd currency bookEquityMinor sharesOutstanding sharesAsOf', 'filing')
        row = {'publishedOn': day(f['publishedOn'], 'publishedOn'), 'periodEnd': day(f['periodEnd'], 'periodEnd'),
               'sharesAsOf': day(f['sharesAsOf'], 'sharesAsOf'), 'currency': _currency(f['currency'], 'filing.currency'),
               'book': amount(f['bookEquityMinor'], 'bookEquityMinor'),
               'shares': amount(f['sharesOutstanding'], 'sharesOutstanding')}
        if row['periodEnd'] > row['publishedOn'] or row['sharesAsOf'] > row['publishedOn']:
            raise NumericalError('FILING_DATES', sid)
        if row['shares'] <= 0:
            raise NumericalError('NONPOSITIVE_SHARES', sid)
        filings.append(row)
    if len({f['publishedOn'] for f in filings}) != len(filings):
        raise NumericalError('DUPLICATE_FILING_PUBLICATION', sid)
    actions = []
    for a in s['corporateActions']:
        fields(a, 'effectiveDate splitRatio', 'corporateAction')
        actions.append((day(a['effectiveDate'], 'effectiveDate'), _positive(a['splitRatio'], 'splitRatio', 'INVALID_SPLIT_RATIO')))
    if len({d for d, _ in actions}) != len(actions):
        raise NumericalError('DUPLICATE_CORPORATE_ACTION', sid)
    closes = []
    for p in s['closes']:
        fields(p, 'date priceMinor', 'close')
        closes.append((day(p['date'], 'close.date'), _positive(p['priceMinor'], 'priceMinor', 'NONPOSITIVE_PRICE')))
    if any(a[0] >= b[0] for a, b in zip(closes, closes[1:])):
        raise NumericalError('PRICE_DATES_ORDER', sid)
    quote = s['impliedVolatility']
    if quote is not None:
        fields(quote, 'observedOn tenorDays annualisedVol', 'impliedVolatility')
        quote = (day(quote['observedOn'], 'observedOn'), integer(quote['tenorDays'], 1, 3650, 'tenorDays'),
                 _positive(quote['annualisedVol'], 'annualisedVol', 'INVALID_VOLATILITY'))
    return sid, filings, actions, closes, quote


def _factor(actions, after, through):
    """Product of split ratios with effectiveDate in (after, through]."""
    return math.prod((r for d, r in actions if after < d <= through), start=F(1))


def _vol(value):
    return None if value is None else {'decimal': value, 'percent': 100 * value}


def _evaluate(parsed, as_of, p):
    sid, filings, actions, closes, quote = parsed
    known = [f for f in filings if f['publishedOn'] <= as_of]
    filing = max(known, key=lambda f: f['publishedOn']) if known else None
    # As-traded closes restated onto the asOf share basis (actions after asOf are not known yet).
    adjusted = [(d, price / _factor(actions, d, as_of)) for d, price in closes if d <= as_of]
    row = {'id': sid, 'filing': None, 'filingsIgnoredPublishedAfterAsOf': len(filings) - len(known),
           'shareAdjustmentFactor': None, 'adjustedShares': None, 'priceDate': None, 'adjustedPriceMinor': None,
           'marketCapMinor': None, 'bookEquityMinor': None, 'bookToPrice': None, 'bookToPriceDecimal': None}
    bp = None
    if filing is None:
        row['valueStatus'] = 'no_published_filing'
    else:
        age = (as_of - filing['periodEnd']).days
        factor = _factor(actions, filing['sharesAsOf'], as_of)
        row.update(filing={'publishedOn': filing['publishedOn'].isoformat(), 'periodEnd': filing['periodEnd'].isoformat(),
                           'sharesAsOf': filing['sharesAsOf'].isoformat(), 'ageDays': age},
                   shareAdjustmentFactor=ratio(factor), adjustedShares=ratio(filing['shares'] * factor),
                   bookEquityMinor=str(filing['book']))
        if adjusted:
            cap = filing['shares'] * factor * adjusted[-1][1]
            row.update(priceDate=adjusted[-1][0].isoformat(), adjustedPriceMinor=ratio(adjusted[-1][1]), marketCapMinor=ratio(cap))
        if age > p['maxAge']:
            row['valueStatus'] = 'stale_filing'
        elif filing['currency'] != p['currency']:
            row['valueStatus'] = 'fx_required'
        elif not adjusted:
            row['valueStatus'] = 'missing_price'
        elif filing['book'] <= 0:
            row['valueStatus'] = 'nonpositive_book_equity'
        else:
            bp = F(filing['book']) / cap
            row.update(valueStatus='eligible', bookToPrice=ratio(bp), bookToPriceDecimal=float(bp))
    realised, r_status = None, 'computed'
    window = adjusted[-(p['lookback'] + 1):]
    low, high = SPACING_DAYS[p['frequency']]
    if len(window) < p['lookback'] + 1:
        r_status = 'insufficient_price_history'
    elif any(not low <= (b[0] - a[0]).days <= high for a, b in zip(window, window[1:])):
        r_status = 'price_spacing_inconsistent_with_frequency'
    else:
        rets = [math.log(float(b[1] / a[1])) for a, b in zip(window, window[1:])]
        mean = sum(rets) / len(rets)
        variance = sum((x - mean) ** 2 for x in rets) / (len(rets) - 1)
        realised = math.sqrt(variance * p['periods'])
    row['realisedVolatility'] = {'status': r_status, **(_vol(realised) or {'decimal': None, 'percent': None}),
                                 'returns': p['lookback'] if realised is not None else None,
                                 'windowStart': window[0][0].isoformat() if realised is not None else None}
    implied, i_status = None, 'computed'
    if quote is None:
        i_status = 'missing_implied_volatility'
    elif quote[0] > as_of:
        i_status = 'implied_quote_after_as_of'
    elif (as_of - quote[0]).days > p['quoteAge']:
        i_status = 'stale_implied_volatility'
    elif abs(quote[1] - p['tenor']) > p['tolerance']:
        i_status = 'implied_tenor_mismatch'
    else:
        implied = float(quote[2])
    row['impliedVolatility'] = {'status': i_status, **(_vol(implied) or {'decimal': None, 'percent': None}),
                                'observedOn': quote[0].isoformat() if quote else None, 'tenorDays': quote[1] if quote else None}
    vol, v_status = (realised, r_status) if p['source'] == 'realised' else (implied, i_status)
    row.update(screenVolatility=_vol(vol), lowVolStatus='eligible' if vol is not None else v_status)
    return row, bp, vol


def _rank(items, key_index, descending, fraction, prefix):
    """Rank eligible items (1 = most attractive), select top ceil(fraction*n), summarise coverage."""
    eligible = [x for x in items if x[key_index] is not None]
    eligible.sort(key=lambda x: (-x[key_index] if descending else x[key_index], x[0]['id']))
    count = math.ceil(fraction * len(eligible))
    for position, x in enumerate(eligible, 1):
        x[0][prefix + 'Rank'], x[0][prefix + 'Selected'] = position, position <= count
    reasons = {}
    for x in items:
        if x[key_index] is None:
            x[0][prefix + 'Rank'], x[0][prefix + 'Selected'] = None, False
            reason = x[0][prefix + 'Status']
            reasons[reason] = reasons.get(reason, 0) + 1
    return {'status': 'ranked' if eligible else 'unavailable_no_eligible_securities', 'eligible': len(eligible),
            'selected': count, 'excluded': len(items) - len(eligible), 'exclusionReasons': dict(sorted(reasons.items()))}


def value_low_vol_screen(c):
    """Point-in-time book-to-price and low-volatility screens with agreement flags at c['asOf']."""
    fields(c, 'asOf currency priceBasis maxFilingAgeDays returnFrequency annualisationPeriods lookbackReturns '
              'volatilitySource impliedVolatility selectionFraction securities requestedAssurance', 'valueLowVol')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    as_of = day(c['asOf'], 'asOf')
    if c['priceBasis'] != 'as_traded':
        raise NumericalError('PRICE_BASIS', 'priceBasis')
    if c['returnFrequency'] not in ANNUALISATION:
        raise NumericalError('INVALID_FREQUENCY', 'returnFrequency')
    periods = integer(c['annualisationPeriods'], 1, 366, 'annualisationPeriods')
    if periods not in ANNUALISATION[c['returnFrequency']]:
        raise NumericalError('ANNUALISATION_MISMATCH', 'annualisationPeriods')
    if c['volatilitySource'] not in SOURCES:
        raise NumericalError('VOLATILITY_SOURCE', 'volatilitySource')
    iv = c['impliedVolatility']
    fields(iv, 'targetTenorDays tenorToleranceDays maxQuoteAgeDays', 'impliedVolatility')
    fraction = decimal(c['selectionFraction'], 'selectionFraction')
    if not 0 < fraction <= 1:
        raise NumericalError('SELECTION_FRACTION', 'selectionFraction')
    p = {'currency': _currency(c['currency'], 'currency'), 'maxAge': integer(c['maxFilingAgeDays'], 1, 3650, 'maxFilingAgeDays'),
         'frequency': c['returnFrequency'], 'periods': periods, 'source': c['volatilitySource'],
         'lookback': integer(c['lookbackReturns'], 2, 2000, 'lookbackReturns'),
         'tenor': integer(iv['targetTenorDays'], 1, 3650, 'targetTenorDays'),
         'tolerance': integer(iv['tenorToleranceDays'], 0, 365, 'tenorToleranceDays'),
         'quoteAge': integer(iv['maxQuoteAgeDays'], 0, 30, 'maxQuoteAgeDays')}
    if not isinstance(c['securities'], list) or not 1 <= len(c['securities']) <= 1000:
        raise NumericalError('SECURITIES', 'securities')
    parsed = [_security(s, p['currency']) for s in c['securities']]
    if len({x[0] for x in parsed}) != len(parsed):
        raise NumericalError('DUPLICATE_ID', 'securities')
    items = [_evaluate(x, as_of, p) for x in parsed]
    value = _rank(items, 1, True, fraction, 'value')
    low = _rank(items, 2, False, fraction, 'lowVol')
    for row, bp, vol in items:
        row['agreement'] = ('not_comparable' if bp is None or vol is None else
                            {(True, True): 'both', (True, False): 'value_only', (False, True): 'low_vol_only',
                             (False, False): 'neither'}[(row['valueSelected'], row['lowVolSelected'])])
    rows = [x[0] for x in items]
    return {**meta, 'computationStatus': 'computed_provisional', 'asOf': c['asOf'], 'currency': p['currency'],
            'policy': {**POLICY, 'volatilitySource': p['source'], 'returnFrequency': p['frequency'],
                       'annualisationPeriods': periods, 'lookbackReturns': p['lookback'],
                       'selectionFraction': c['selectionFraction'], 'maxFilingAgeDays': p['maxAge']},
            'units': UNITS, 'screens': {'value': value, 'lowVolatility': low},
            'comparable': sum(r['agreement'] != 'not_comparable' for r in rows), 'securities': rows}


def _spearman(prev, cur):
    """Spearman rho between two rank maps on their common names, re-ranked 1..m (no ties)."""
    common = set(prev) & set(cur)
    m = len(common)
    if m < 2:
        return None
    rp = {i: k for k, i in enumerate(sorted(common, key=prev.get), 1)}
    rc = {i: k for k, i in enumerate(sorted(common, key=cur.get), 1)}
    return 1 - F(6 * sum((rp[i] - rc[i]) ** 2 for i in common), m * (m * m - 1))


def _rule(screen, rule):
    """(coverage, selected ids, rank map or None) for one rule on one screen."""
    rows = screen['securities']
    if rule == 'intersection':
        return (sum(r['agreement'] != 'not_comparable' for r in rows),
                sorted(r['id'] for r in rows if r['valueSelected'] and r['lowVolSelected']), None)
    key = 'value' if rule == 'value' else 'lowVol'
    ranks = {r['id']: r[key + 'Rank'] for r in rows if r[key + 'Rank'] is not None}
    return len(ranks), sorted(r['id'] for r in rows if r[key + 'Selected']), ranks


def _mean(values):
    values = [v for v in values if v is not None]
    return ratio(sum(values, F(0)) / len(values)) if values else None


def compare_screen_history(c):
    """Time-ordered comparison of value-only, low-vol-only and intersection selections."""
    fields(c, 'screens forwardReturns costRate requestedAssurance', 'screenHistory')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    cost = decimal(c['costRate'], 'costRate')
    if not 0 <= cost < 1:
        raise NumericalError('COST_RATE', 'costRate')
    screens, forwards = c['screens'], c['forwardReturns']
    if not isinstance(screens, list) or not 1 <= len(screens) <= 600:
        raise NumericalError('SCREENS', 'screens')
    if not isinstance(forwards, list) or len(forwards) != len(screens):
        raise NumericalError('FORWARD_RETURN_ALIGNMENT', 'forwardReturns')
    dates = []
    for s in screens:
        if not isinstance(s, dict) or (s.get('model'), s.get('modelVersion'), s.get('computationStatus')) != (MODEL, VERSION, 'computed_provisional'):
            raise NumericalError('SCREEN_RESULT', 'screens')
        dates.append(day(s['asOf'], 'screens.asOf'))
    if any(a >= b for a, b in zip(dates, dates[1:])):
        raise NumericalError('SCREEN_DATES_ORDER', 'screens')
    periods, previous = [], {rule: ({}, None) for rule in RULES}
    for k, (screen, fwd, as_of) in enumerate(zip(screens, forwards, dates)):
        fields(fwd, 'screenAsOf startDate endDate returns', 'forwardReturns')
        start, end = day(fwd['startDate'], 'startDate'), day(fwd['endDate'], 'endDate')
        if day(fwd['screenAsOf'], 'screenAsOf') != as_of:
            raise NumericalError('FORWARD_RETURN_ALIGNMENT', 'screenAsOf')
        if start < as_of or end <= as_of:
            raise NumericalError('LOOK_AHEAD', 'forwardReturns')
        if end <= start:
            raise NumericalError('INVALID_PERIOD', 'forwardReturns')
        if k + 1 < len(dates) and end > dates[k + 1]:
            raise NumericalError('OVERLAPPING_PERIODS', 'forwardReturns')
        if not isinstance(fwd['returns'], dict):
            raise NumericalError('INVALID_RETURNS', 'returns')
        returns = {identity(i, 'returns.id'): decimal(v, 'returns') for i, v in fwd['returns'].items()}
        if any(v < -1 for v in returns.values()):
            raise NumericalError('RETURN_DOMAIN', 'returns')
        out = {}
        for rule in RULES:
            coverage, chosen, ranks = _rule(screen, rule)
            weights = {i: F(1, len(chosen)) for i in chosen}
            old, old_ranks = previous[rule]
            traded = sum(abs(weights.get(i, 0) - old.get(i, 0)) for i in set(weights) | set(old))
            if k == 0:
                turnover, t_status = None, 'not_applicable_first_date'
            elif not chosen or not old:
                turnover, t_status = None, 'unavailable_empty_selection'
            else:
                turnover, t_status = traded / 2, 'computed'
            missing = [i for i in chosen if i not in returns]
            if not chosen:
                gross, r_status = None, 'unavailable_empty_selection'
            elif missing:
                gross, r_status = None, 'unavailable_missing_forward_return'
            else:
                gross, r_status = sum(returns[i] for i in chosen) / len(chosen), 'computed'
            net = None if gross is None else gross - cost * traded
            if ranks is None:
                rho, s_status = None, 'not_applicable_no_rank'
            elif old_ranks is None:
                rho, s_status = None, 'not_applicable_first_date'
            else:
                rho = _spearman(old_ranks, ranks)
                s_status = 'computed' if rho is not None else 'insufficient_common_names'
            out[rule] = {'coverage': coverage, 'selectedCount': len(chosen), 'selected': chosen,
                         'tradedFraction': ratio(traded), 'oneWayTurnover': None if turnover is None else ratio(turnover),
                         'turnoverStatus': t_status, 'rankStability': None if rho is None else ratio(rho),
                         'rankStabilityStatus': s_status, 'grossReturn': None if gross is None else ratio(gross),
                         'costAdjustedReturn': None if net is None else ratio(net), 'returnStatus': r_status,
                         'missingForwardReturns': missing, '_v': (turnover, rho, gross, net)}
            previous[rule] = (weights, ranks if ranks is not None else {})
        periods.append({'asOf': screen['asOf'], 'startDate': fwd['startDate'], 'endDate': fwd['endDate'], 'rules': out})
    aggregate = {}
    for rule in RULES:
        values = [p['rules'][rule].pop('_v') for p in periods]
        complete = all(v[2] is not None for v in values)
        aggregate[rule] = {
            'periods': len(values), 'periodsWithReturn': sum(v[2] is not None for v in values),
            'cumulativeGrossReturn': ratio(math.prod((1 + v[2] for v in values), start=F(1)) - 1) if complete else None,
            'cumulativeCostAdjustedReturn': ratio(math.prod((1 + v[3] for v in values), start=F(1)) - 1) if complete else None,
            'cumulativeStatus': 'computed' if complete else 'unavailable_incomplete_periods',
            'meanOneWayTurnover': _mean(v[0] for v in values), 'meanRankStability': _mean(v[1] for v in values),
            'meanCoverage': ratio(F(sum(p['rules'][rule]['coverage'] for p in periods), len(periods))),
            'meanSelectedCount': ratio(F(sum(p['rules'][rule]['selectedCount'] for p in periods), len(periods)))}
    return {**meta, 'computationStatus': 'computed_provisional', 'costRate': c['costRate'],
            'policy': {'weights': 'equal_within_rule', 'initialState': 'cash',
                       'cost': 'costRate*sum|w_t-w_prev| deducted from period gross return (initial build charged)',
                       'cumulative': 'compounded over all periods; null if any period return unavailable',
                       'forwardReturns': 'startDate>=screen asOf, endDate<=next screen asOf'},
            'units': UNITS, 'periods': periods, 'aggregate': aggregate}
