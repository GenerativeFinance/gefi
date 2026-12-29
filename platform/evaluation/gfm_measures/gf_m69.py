"""GF-M69 (#181): two screens of companies, by value and by movement, recomputed from the declared rules.

The accounts of a company come from a search through all filings, and every price is divided by the product of the later splits.
The variance comes from the sums of the changes and of their squares, and a place from counting the better companies. Numbers
are exact up to the logarithms and the root, which have 50 digits. No engine module is imported.
"""
import copy
from datetime import date
from decimal import ROUND_HALF_EVEN, Decimal, localcontext
from fractions import Fraction as F
from itertools import combinations, product

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('status', 'accounts', 'price', 'value', 'movement', 'place', 'selection')
NEAR = F(1, 10 ** 12)
# The days between two closes that fit a frequency, and the fields of a screen for each kind of comparison.
GAPS = {'daily': range(1, 6), 'weekly': range(5, 11), 'monthly': range(26, 36)}
SCREENS = {'value': ('valueRank', 'valueSelected', 'valueStatus'), 'lowVolatility': ('lowVolRank', 'lowVolSelected', 'lowVolStatus')}


def twelve(value):
    """an exact number or one with 50 digits, as it is reported"""
    with localcontext() as context:
        context.prec = 50
        value = Decimal(value.numerator) / Decimal(value.denominator) if isinstance(value, F) else Decimal(value)
        return format(value.quantize(Decimal(1).scaleb(-12), ROUND_HALF_EVEN) + 0, 'f')


def exact(value):
    return {'numerator': str(value.numerator), 'denominator': str(value.denominator)}


def days(later, earlier):
    return (date.fromisoformat(later) - date.fromisoformat(earlier)).days


def grown(splits, after, until):
    """how many shares one share became by the splits after one day and up to another"""
    result = F(1)
    for split in splits:
        if after < split['effectiveDate'] <= until:
            result *= F(split['splitRatio'])
    return result


def accounts(company, data, last):
    """the accounts that count, what they say, and book value against market value if there is one"""
    seen = [f for f in company['filings'] if f['publishedOn'] <= data['asOf']]
    newest = [f for f in seen if all((f['periodEnd'], f['publishedOn']) >= (g['periodEnd'], g['publishedOn']) for g in seen)]
    ignored = {'filingsIgnoredPublishedAfterAsOf': len(company['filings']) - len(seen)}
    if not newest:
        return {**ignored, 'filing': None, 'shareAdjustmentFactor': None, 'adjustedShares': None, 'bookEquityMinor': None, 'valueStatus': 'no_published_filing'}, None, None
    used, = newest
    factor = grown(company['corporateActions'], used['sharesAsOf'], data['asOf'])
    shares, book, age = int(used['sharesOutstanding']) * factor, int(used['bookEquityMinor']), days(data['asOf'], used['periodEnd'])
    market = None if last is None else shares * last
    reason = [why for why, wrong in (('stale_filing', age > data['maxFilingAgeDays']), ('fx_required', used['currency'] != data['currency']),
                                     ('missing_price', last is None), ('nonpositive_book_equity', book <= 0)) if wrong]
    row = {**ignored, 'filing': {**{key: used[key] for key in ('publishedOn', 'periodEnd', 'sharesAsOf')}, 'ageDays': age},
           'shareAdjustmentFactor': exact(factor), 'adjustedShares': exact(shares), 'bookEquityMinor': str(book), 'valueStatus': reason[0] if reason else 'eligible'}
    return row, market, None if reason else book / market


def realised(prices, data):
    """the yearly movement of the last closes: status, movement and first day"""
    wanted = data['lookbackReturns'] + 1
    if len(prices) < wanted:
        return 'insufficient_price_history', None, None
    used = prices[len(prices) - wanted:]
    if any(days(b, a) not in GAPS[data['returnFrequency']] for (a, _), (b, _) in zip(used, used[1:])):
        return 'price_spacing_inconsistent_with_frequency', None, None
    with localcontext() as context:
        context.prec = 50
        level = [Decimal(price.numerator).ln() - Decimal(price.denominator).ln() for _, price in used]
        change = [b - a for a, b in zip(level, level[1:])]
        n = len(change)
        # The sum of the changes is the distance between the last and the first price.
        spread = max(Decimal(0), n * sum(x * x for x in change) - (level[-1] - level[0]) ** 2)
        return 'computed', (spread * data['annualisationPeriods'] / (n * (n - 1))).sqrt(), used[0][0]


def implied(quote, data):
    if quote is None:
        return 'missing_implied_volatility', None
    wanted = data['impliedVolatility']
    if quote['observedOn'] > data['asOf']:
        return 'implied_quote_after_as_of', None
    if days(data['asOf'], quote['observedOn']) > wanted['maxQuoteAgeDays']:
        return 'stale_implied_volatility', None
    if not wanted['targetTenorDays'] - wanted['tenorToleranceDays'] <= quote['tenorDays'] <= wanted['targetTenorDays'] + wanted['tenorToleranceDays']:
        return 'implied_tenor_mismatch', None
    return 'computed', Decimal(quote['annualisedVol'])


def shown(value):
    return {'decimal': twelve(value), 'percent': twelve(100 * value)} if value is not None else {'decimal': None, 'percent': None}


def screened(better, reasons, part):
    """places, selection and counts of one screen. better[name] says how many companies are better, or None."""
    placed = {name: count + 1 for name, count in better.items() if count is not None}
    share = F(part) * len(placed)
    wanted = int(share) + (share != int(share))
    chosen = {name: name in placed and placed[name] <= wanted for name in better}
    groups = [sorted(name for name in placed if placed[name] == place) for place in sorted(set(placed.values()))]
    out = [reasons[name] for name in better if name not in placed]
    return ({name: placed.get(name) for name in better}, [group for group in groups if len(group) > 1], chosen,
            {'status': 'ranked' if placed else 'unavailable_no_eligible_securities', 'eligible': len(placed), 'wanted': wanted, 'selected': sum(chosen.values()),
             'excluded': len(out), 'exclusionReasons': {reason: out.count(reason) for reason in set(out)}})


def recomputed(data):
    today = data['asOf']
    parts = {group: {} for group in ('accounts', 'price', 'value', 'movement')}
    value, movement = {}, {}
    for company in data['securities']:
        name = company['id']
        prices = [(close['date'], F(close['priceMinor']) / grown(company['corporateActions'], close['date'], today)) for close in company['closes'] if close['date'] <= today]
        last = prices[-1][1] if prices else None
        parts['accounts'][name], market, value[name] = accounts(company, data, last)
        age = days(today, prices[-1][0]) if prices else None
        parts['price'][name] = {
            'adjustedPriceMinor': None if last is None else exact(last), 'marketCapMinor': None if market is None else exact(market),
            'priceFreshness': {'status': 'no_price' if age is None else 'fresh' if age <= data['maxPriceAgeDays'] else 'stale', 'newestPrice': prices[-1][0] if prices else None, 'ageDays': age}}
        parts['value'][name] = {'bookToPrice': None if value[name] is None else exact(value[name]), 'bookToPriceDecimal': None if value[name] is None else twelve(value[name])}
        (r_status, own, start), quote = realised(prices, data), company['impliedVolatility']
        i_status, quoted = implied(quote, data)
        status, used = (r_status, own) if data['volatilitySource'] == 'realised' else (i_status, quoted)
        movement[name] = None if used is None else F(twelve(used))
        parts['movement'][name] = {
            'realisedVolatility': {'status': r_status, **shown(own), 'returns': data['lookbackReturns'] if own is not None else None, 'windowStart': start},
            'impliedVolatility': {'status': i_status, **shown(quoted), 'observedOn': quote and quote['observedOn'], 'tenorDays': quote and quote['tenorDays']},
            'screenVolatility': None if used is None else shown(used), 'lowVolStatus': 'eligible' if used is not None else status}
    more = lambda values, is_better: {name: None if own is None else sum(is_better(other, own) for other in values.values() if other is not None) for name, own in values.items()}
    by_value = screened(more(value, lambda a, b: a > b), {name: row['valueStatus'] for name, row in parts['accounts'].items()}, data['selectionFraction'])
    by_movement = screened(more(movement, lambda a, b: a < b), {name: row['lowVolStatus'] for name, row in parts['movement'].items()}, data['selectionFraction'])
    word = {(True, True): 'both', (True, False): 'value_only', (False, True): 'low_vol_only', (False, False): 'neither'}
    agreement = {name: 'not_comparable' if value[name] is None or movement[name] is None else word[by_value[2][name], by_movement[2][name]] for name in value}
    parts['price'].update({'stale companies': sorted(name for name, row in parts['price'].items() if row['priceFreshness']['status'] == 'stale')})
    parts['price']['warnings'] = ['stale_source_observation'] if parts['price']['stale companies'] else []
    return {'status': 'computed_provisional', **parts,
            'place': {'value': by_value[:2], 'lowVolatility': by_movement[:2]},
            'selection': {'value': by_value[2:], 'lowVolatility': by_movement[2:], 'agreement': agreement, 'comparable': sum(word != 'not_comparable' for word in agreement.values())}}


def reported(out):
    """the result of the engine in the groups of the recomputation"""
    rows = {row['id']: row for row in out['securities']}
    if len(rows) != len(out['securities']):
        return dict.fromkeys(GROUPS[1:], 'a company twice')
    pick = lambda *keys: {name: {key: row[key] for key in keys} for name, row in rows.items()}
    screens = out['screens']
    return {'accounts': pick('filingsIgnoredPublishedAfterAsOf', 'filing', 'shareAdjustmentFactor', 'adjustedShares', 'bookEquityMinor', 'valueStatus'),
            'price': {**pick('adjustedPriceMinor', 'marketCapMinor', 'priceFreshness'), 'stale companies': out['staleSecurities'], 'warnings': out['warnings']},
            'value': pick('bookToPrice', 'bookToPriceDecimal'), 'movement': pick('realisedVolatility', 'impliedVolatility', 'screenVolatility', 'lowVolStatus'),
            'place': {key: ({name: row[place] for name, row in rows.items()}, screens[key]['tieGroups']) for key, (place, _, _) in SCREENS.items()},
            'selection': {**{key: ({name: row[chosen] for name, row in rows.items()}, {k: v for k, v in screens[key].items() if k != 'tieGroups'}) for key, (_, chosen, _) in SCREENS.items()},
                          'agreement': {name: row['agreement'] for name, row in rows.items()}, 'comparable': out['comparable']}}


def leaves(value, path=()):
    if isinstance(value, (dict, list, tuple)):
        items = value.items() if isinstance(value, dict) else enumerate(value)
        return {k: v for key, item in items for k, v in leaves(item, (*path, key)).items()} or {path: 'empty'}
    return {path: value}


def equal(found, own):
    """numbers with 12 decimal places may differ by the last one; everything else must be equal"""
    if isinstance(found, str) and isinstance(own, str) and found[-13:-12] == own[-13:-12] == '.':
        return abs(F(found) - F(own)) <= NEAR
    return type(found) is type(own) and found == own


def differences(found, own):
    """differing and compared values. A value that only one side has differs."""
    found, own = leaves(found), leaves(own)
    names = found.keys() | own.keys()
    return sum(k not in found or k not in own or not equal(found[k], own[k]) for k in names), len(names)


def grid_inputs(base, grid):
    # No two companies share a record, so that a change of one leaves the others alone.
    result = []
    for prices, filed, splits, source, part, ages in product(grid['prices'], grid['accounts'], grid['splits'], grid['volatilitySource'], grid['selectionFraction'], grid['ages']):
        companies = []
        for name, book, shares in zip(grid['names'], filed['book'].split(), filed['shares'].split(), strict=True):
            usual = {'publishedOn': '2027-02-10', 'periodEnd': '2026-12-31', 'currency': 'USD', 'bookEquityMinor': book, 'sharesOutstanding': shares, 'sharesAsOf': '2026-12-31'}
            closes = [{'date': day, 'priceMinor': price} for day, price in zip(prices['days'], prices['closes'][name].split(), strict=True) if price != '-']
            companies.append({'id': name, 'currency': 'USD', 'filings': [usual] * (name not in filed['leaveOut']) + filed['extra'].get(name, []),
                              'corporateActions': splits['of'].get(name, []), 'closes': [*closes, dict(grid['laterClose'])], 'impliedVolatility': grid['quotes'][name]})
        result.append(copy.deepcopy({**base, **{key: prices[key] for key in ('returnFrequency', 'annualisationPeriods', 'lookbackReturns')}, **ages, 'volatilitySource': source,
                                     'selectionFraction': part, 'impliedVolatility': grid['impliedVolatility'], 'securities': companies}))
    return result


def later_knowledge(data, grid):
    data, rule = copy.deepcopy(data), grid['laterKnowledge']
    for company in data['securities']:
        quote = company['impliedVolatility']
        for rows, day, field in ((company['filings'], 'publishedOn', 'bookEquityMinor'), (company['closes'], 'date', 'priceMinor'),
                                 (company['corporateActions'], 'effectiveDate', 'splitRatio'), ([quote] if quote else [], 'observedOn', 'annualisedVol')):
            for row in rows:
                if row[day] > data['asOf']:
                    row[field] = rule[field]
    return data


def turned(data):
    return {**data, 'securities': [{**company, 'filings': company['filings'][::-1], 'corporateActions': company['corporateActions'][::-1]} for company in data['securities'][::-1]]}


def renamed(data, grid):
    return {**data, 'securities': [{**company, 'id': grid['otherNames'][company['id']]} for company in data['securities']]}


def other_unit(data, grid):
    data, factor = copy.deepcopy(data), int(grid['otherUnit']['factor'])
    for company in data['securities']:
        for close in company['closes']:
            close['priceMinor'] = format(Decimal(close['priceMinor']) * factor, 'f')
        for filed in company['filings']:
            filed['bookEquityMinor'] = str(int(filed['bookEquityMinor']) * factor)
    return data


def old_names(out, grid):
    """the result with the first names again, and lists of names in their order"""
    if 'errorCode' in out:
        return out
    back = {new: old for old, new in grid['otherNames'].items() if old != 'note'}
    names = lambda some: sorted(back[name] for name in some)
    return {**out, 'securities': [{**row, 'id': back[row['id']]} for row in out['securities']], 'staleSecurities': names(out['staleSecurities']),
            'screens': {key: {**screen, 'tieGroups': [names(group) for group in screen['tieGroups']]} for key, screen in out['screens'].items()}}


def refusal_input(base, row):
    data = copy.deepcopy(base)

    def parent(path):
        at = data
        for step in path[:-1]:
            at = at[step]
        return at
    for path, value in row['set']:
        parent(path)[path[-1]] = copy.deepcopy(value)
    for path in row['remove']:
        del parent(path)[path[-1]]
    return data


def status(out):
    return out.get('errorCode') or out['computationStatus']


def same(out, other, *groups):
    """whether two results have the same status and exactly the same values in these groups"""
    if status(out) != status(other):
        return False
    return 'errorCode' in out or all(reported(out)[group] == reported(other)[group] for group in groups)


def unequal_treatment(out):
    """pairs of companies with equal values whose places or selection differ, and all pairs with equal values"""
    found = pairs = 0
    seen = {'value': lambda row: row['bookToPrice'], 'lowVolatility': lambda row: row['screenVolatility']}
    for key, (place, chosen, _) in SCREENS.items():
        for one, two in combinations([row for row in out['securities'] if seen[key](row) is not None], 2):
            if seen[key](one) == seen[key](two):
                pairs += 1
                found += (one[place], one[chosen]) != (two[place], two[chosen])
    return found, pairs


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    # Study cases about a refusal or a blocked request are reference checks only.
    executions = [(case['input'], observed[case['id']]) for case in spec['cases'] if observed[case['id']].get('computationStatus') == 'computed_provisional']
    ahead = order = name = unit = refused = 0
    inputs = grid_inputs(base, grid)
    for data in inputs:
        out = run(data)
        executions.append((data, out))
        refused += 'errorCode' in out
        ahead += not same(out, run(later_knowledge(data, grid)), *GROUPS[1:])
        order += not same(out, run(turned(data)), *GROUPS[1:])
        name += not same(out, old_names(run(renamed(data, grid)), grid), *GROUPS[1:])
        unit += not same(out, run(other_unit(data, grid)), 'value', 'movement', 'place', 'selection')
    codes = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0)
    counts = dict.fromkeys(('computed', 'equal', 'extra', 'value', 'lowVolatility'), 0)
    unfair = pairs = 0
    for data, out in executions:
        own = recomputed(data)
        compared['status'] += 1
        if status(out) != own['status']:
            wrong['status'] += 1
            continue
        counts['computed'] += 1
        more = unequal_treatment(out)
        unfair, pairs = unfair + more[0], pairs + more[1]
        for key in SCREENS:
            summary = own['selection'][key][1]
            counts['equal'] += sum(map(len, own['place'][key][1]))
            counts['extra'] += summary['selected'] - summary['wanted']
            counts[key] += summary['excluded']
        for group, found in reported(out).items():
            bad, count = differences(found, own[group])
            wrong[group] += bad
            compared[group] += count
    named = lambda group, unit='fields': metric(f'{group}-mismatch-count', wrong[group], unit, compared[group])
    return [
        named('status', 'executions'), *[named(group) for group in GROUPS[1:]],
        metric('unequal-treatment-count', unfair, 'pairs', pairs),
        metric('look-ahead-count', ahead, 'executions', len(inputs)),
        metric('list-order-dependence-count', order, 'executions', len(inputs)),
        metric('name-dependence-count', name, 'executions', len(inputs)),
        metric('unit-dependence-count', unit, 'executions', len(inputs)),
        metric('controlled-refusal-mismatch-count', codes, 'executions', len(grid['refusals'])),
        metric('computed-executions', counts['computed'], 'executions'),
        metric('refused-executions', refused, 'executions'),
        metric('equal-company-count', counts['equal'], 'companies'),
        metric('extra-selected-count', counts['extra'], 'companies'),
        metric('company-without-value-count', counts['value'], 'companies'),
        metric('company-without-movement-count', counts['lowVolatility'], 'companies'),
        unavailable('later-return-of-selected', 'ratio'),
        unavailable('turnover-between-dates', 'ratio'),
    ]
