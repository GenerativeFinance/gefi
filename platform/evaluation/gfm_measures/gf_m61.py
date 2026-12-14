"""GF-M61 merger-arbitrage spread measures (protocol gfm_protocols/GF-M61.json).

Every execution is recomputed here from its input in exact rationals, from the declared conventions of
merger-arbitrage-spread-1.0.0: which terms are public at the information cutoff, the consideration per target share
(cash, fixed ratio, fixed-value collar), spread and simple ACT/365F annualisation, failure-scenario downside and the
breakeven completion level, point-in-time exclusion of later events and labels, and the suspension reasons. The engine's
output is compared against that recomputation, never trusted. The population is hand-built synthetic deal terms:
nothing here measures a deal outcome, a completion rate or a realised return.
"""
import copy
from datetime import date
from fractions import Fraction

from gfm_experiments import metric, unavailable, cases_of

RESOLVING = ('completion', 'withdrawal')


def computed(out):
    return out.get('signalStatus') == 'computed_provisional'


def number_matches(actual, expected):
    """An engine number {'exact': {numerator, denominator}, 'value'} equal to an exact Fraction (or both None)."""
    if expected is None or actual is None:
        return actual is None and expected is None
    try:
        exact = Fraction(int(actual['exact']['numerator']), int(actual['exact']['denominator']))
    except (KeyError, TypeError, ValueError, ZeroDivisionError):
        return False
    return exact == expected and actual.get('value') == float(expected)


def exact(value):
    return Fraction(int(value['exact']['numerator']), int(value['exact']['denominator']))


def day(text):
    return date.fromisoformat(text)


def expected_view(data):
    """Independent point-in-time view and, when no reason suspends it, the exact spread arithmetic."""
    cutoff = day(data['informationCutoff'])
    reasons = set()
    versions = []
    for t in data['termsVersions']:
        if t['sourceId'] is None:
            reasons.add('terms_source_missing:' + t['id'])
        else:
            versions.append(t)
    visible = sorted((t for t in versions if day(t['publishedDate']) <= cutoff), key=lambda t: day(t['effectiveDate']))
    active = visible[-1] if visible else None
    future_terms = [t['id'] for t in versions if day(t['publishedDate']) > cutoff]
    if active is None:
        reasons.add('no_public_terms_by_cutoff')
    elif (cutoff - day(active['publishedDate'])).days > data['maxTermsAgeDays']:
        reasons.add('terms_stale')
    market = data['market']
    if market['sourceId'] is None:
        reasons.add('market_source_missing')
    if (cutoff - day(market['quoteDate'])).days > data['maxQuoteAgeDays']:
        reasons.add('market_quote_stale')
    stock = active['stockConsideration'] if active else None
    if market['acquirerPrice'] is None and stock is not None:
        reasons.add('acquirer_price_missing_for_stock_consideration')
    events = [e for e in data['events'] if day(e['date']) <= cutoff]
    later = sorted(e['id'] for e in data['events'] if day(e['date']) > cutoff)
    events.sort(key=lambda e: (day(e['date']), e['id']))
    if any(e['kind'] in RESOLVING for e in events):
        reasons.add('deal_resolved_by_cutoff')
    label = data['outcome']['labelDate']
    visibility = 'pending' if label is None else 'known_at_cutoff' if day(label) <= cutoff else 'evaluation_only_after_cutoff'
    if visibility == 'known_at_cutoff':
        reasons.add('outcome_known_at_cutoff')
    view = {'activeTermsId': active['id'] if active else None, 'futureTermsExcluded': future_terms,
            'timeline': [{'date': e['date'], 'id': e['id'], 'kind': e['kind'], 'sourceId': e['sourceId']} for e in events],
            'eventsAfterCutoffExcluded': later,
            'outcome': {'status': data['outcome']['status'], 'labelDate': label, 'visibility': visibility, 'usedInSignal': False},
            'reasons': sorted(reasons)}
    if reasons:
        return view, None
    cash = Fraction(active['cashPerShare'])
    target = Fraction(market['targetPrice'])
    acquirer = None if market['acquirerPrice'] is None else Fraction(market['acquirerPrice'])
    if stock is None:
        shares, sensitivity, regime = Fraction(0), Fraction(0), 'cash_only'
    elif stock['type'] == 'fixed_ratio':
        shares = sensitivity = Fraction(stock['exchangeRatio'])
        regime = 'fixed_ratio'
    else:
        value, lower, upper = (Fraction(stock[k]) for k in ('stockValue', 'lowerAcquirerPrice', 'upperAcquirerPrice'))
        if acquirer < lower:
            shares, regime = value / lower, 'below_collar_fixed_ratio'
            sensitivity = shares
        elif acquirer > upper:
            shares, regime = value / upper, 'above_collar_fixed_ratio'
            sensitivity = shares
        else:
            shares, sensitivity, regime = value / acquirer, Fraction(0), 'inside_collar_fixed_value'
    consideration = cash + shares * (acquirer if stock is not None else 0)
    spread = consideration - target
    to_close = (day(data['expectedCloseDate']) - cutoff).days
    to_outside = (day(data['outsideDate']) - cutoff).days
    discount = Fraction(data['discountFactorToClose'])
    scenarios = []
    for s in data['failureScenarios']:
        failure = Fraction(s['targetFailurePrice'])
        breakeven = None if consideration == failure else (target / discount - failure) / (consideration - failure)
        scenarios.append({'id': s['id'], 'targetFailurePrice': failure, 'downsidePerShare': failure - target,
                          'downsidePercent': (failure - target) / target,
                          'upsideToDownsideRatio': spread / (target - failure) if target > failure else None,
                          'breakeven': breakeven, 'inside': breakeven is not None and 0 <= breakeven <= 1})
    spread_view = {'regime': regime, 'considerationPerShare': consideration, 'cashPerShare': cash,
                   'stockValuePerShare': consideration - cash, 'targetPrice': target, 'shares': shares,
                   'sensitivity': sensitivity, 'acquirerPriceUsed': acquirer, 'spreadPerShare': spread,
                   'spreadPercent': spread / target, 'daysToExpectedClose': to_close, 'daysToOutsideDate': to_outside,
                   'annualisedSpreadToExpectedClose': spread / target * Fraction(365, to_close),
                   'annualisedSpreadToOutsideDate': spread / target * Fraction(365, to_outside), 'scenarios': scenarios}
    return view, spread_view


def compare(data, out):
    """Mismatch counts: consideration, spread, scenario, point-in-time fields and a suspension mismatch flag."""
    view, exp = expected_view(data)
    counts = {'consideration': 0, 'spread': 0, 'scenario': 0, 'pit': 0, 'suspension': 0}
    pit = counts
    pit['pit'] += out.get('activeTermsId') != view['activeTermsId']
    pit['pit'] += out.get('futureTermsExcluded') != view['futureTermsExcluded']
    pit['pit'] += out.get('timeline') != view['timeline']
    pit['pit'] += any(day(e['date']) > day(data['informationCutoff']) for e in out.get('timeline') or [])
    pit['pit'] += out.get('eventsAfterCutoffExcluded') != view['eventsAfterCutoffExcluded']
    pit['pit'] += out.get('outcome') != view['outcome']
    if exp is None:
        counts['suspension'] += (out.get('signalStatus') != 'suspended' or out.get('suspensionReasons') != view['reasons']
                                 or out.get('spread') is not None or out.get('acquirerExposure') is not None or out.get('scenarios') != [])
        return counts, view, exp
    if not computed(out) or out.get('suspensionReasons') != []:
        counts['suspension'] += 1
        return counts, view, exp
    spread, exposure = out['spread'], out['acquirerExposure']
    counts['consideration'] += out.get('considerationRegime') != exp['regime']
    for key in ('considerationPerShare', 'cashPerShare', 'stockValuePerShare'):
        counts['consideration'] += not number_matches(spread.get(key), exp[key])
    counts['consideration'] += not number_matches(exposure.get('acquirerSharesPerTargetShare'), exp['shares'])
    counts['consideration'] += not number_matches(exposure.get('considerationSensitivityPerAcquirerPriceUnit'), exp['sensitivity'])
    counts['consideration'] += not number_matches(exposure.get('acquirerPriceUsed'), exp['acquirerPriceUsed'])
    for key in ('targetPrice', 'spreadPerShare', 'spreadPercent', 'annualisedSpreadToExpectedClose', 'annualisedSpreadToOutsideDate'):
        counts['spread'] += not number_matches(spread.get(key), exp[key])
    for key in ('daysToExpectedClose', 'daysToOutsideDate'):
        counts['spread'] += spread.get(key) != exp[key]
    rows = out.get('scenarios') or []
    counts['scenario'] += [r.get('id') for r in rows] != [s['id'] for s in exp['scenarios']]
    for row, s in zip(rows, exp['scenarios']):
        counts['scenario'] += not number_matches(row.get('targetFailurePrice'), s['targetFailurePrice'])
        counts['scenario'] += not number_matches(row.get('downsidePerShare'), s['downsidePerShare'])
        counts['scenario'] += not number_matches(row.get('downsidePercent'), s['downsidePercent'])
        counts['scenario'] += not number_matches(row.get('upsideToDownsideRatio'), s['upsideToDownsideRatio'])
        counts['scenario'] += not number_matches(row.get('breakevenCompletionLevel'), s['breakeven'])
        counts['scenario'] += row.get('breakevenInsideUnitInterval') is not s['inside']
    return counts, view, exp


def scale_prices(data, k):
    """Multiply every price-denominated input by k (exact decimal strings)."""
    data = copy.deepcopy(data)

    def times(text):
        value = Fraction(text) * k
        if value.denominator != 1 and (10 ** 12 * value).denominator != 1:
            raise RuntimeError('GF-M61: price scale leaves a non-terminating decimal')
        whole = f'{value.numerator // value.denominator}'
        frac = value - value.numerator // value.denominator
        if not frac:
            return whole
        digits = f'{frac.numerator * 10 ** 12 // frac.denominator:012d}'.rstrip('0')
        return f'{whole}.{digits}'
    for t in data['termsVersions']:
        t['cashPerShare'] = times(t['cashPerShare'])
        stock = t['stockConsideration']
        if stock and stock['type'] == 'fixed_value_collar':
            for key in ('stockValue', 'lowerAcquirerPrice', 'upperAcquirerPrice'):
                stock[key] = times(stock[key])
    data['market']['targetPrice'] = times(data['market']['targetPrice'])
    if data['market']['acquirerPrice'] is not None:
        data['market']['acquirerPrice'] = times(data['market']['acquirerPrice'])
    for s in data['failureScenarios']:
        s['targetFailurePrice'] = times(s['targetFailurePrice'])
    return data


def cutoff_mutation(data, name):
    data = copy.deepcopy(data)
    late_terms = {'id': 'v-late', 'effectiveDate': '2027-03-02', 'publishedDate': '2027-03-02', 'sourceId': '8-K-2027-03-02',
                  'cashPerShare': '30', 'stockConsideration': {'type': 'fixed_ratio', 'exchangeRatio': '0.6'}}
    steps = {'future-terms-version': lambda: data['termsVersions'].append(late_terms),
             'future-completion-event': lambda: data['events'].append({'id': 'late-close', 'date': '2027-03-05', 'kind': 'completion', 'sourceId': 'close-8-K'}),
             'future-withdrawal-event': lambda: data['events'].append({'id': 'late-withdrawal', 'date': '2027-03-05', 'kind': 'withdrawal', 'sourceId': 'withdrawal-8-K'}),
             'future-outcome-label': lambda: data.update(outcome={'status': 'completed', 'labelDate': '2027-06-30', 'sourceId': 'completion-8-K'})}
    for step in (steps if name == 'all-future-information' else [name]):
        if step not in steps:
            raise RuntimeError(f'GF-M61: undeclared cutoff mutation {name}')
        steps[step]()
    return data


def suspension_mutation(data, name):
    data = copy.deepcopy(data)
    if name == 'terms-stale':
        data['maxTermsAgeDays'] = 1
    elif name == 'market-source-missing':
        data['market']['sourceId'] = None
    elif name == 'acquirer-price-missing':
        data['market']['acquirerPrice'] = None
    elif name == 'resolved-by-cutoff':
        data['events'].append({'id': 'early-close', 'date': '2027-02-28', 'kind': 'completion', 'sourceId': 'close-8-K'})
    elif name == 'no-public-terms':
        data['termsVersions'][0].update(effectiveDate='2027-03-02', publishedDate='2027-03-02')
    elif name == 'stale-and-missing-source':
        data['market'].update(quoteDate='2027-02-20', sourceId=None)
    else:
        raise RuntimeError(f'GF-M61: undeclared suspension {name}')
    return data


def refusal_mutation(data, collar, name):
    data = copy.deepcopy(collar if name == 'collar-bounds-inverted' else data)
    terms = data['termsVersions'][0]
    if name == 'quote-after-cutoff':
        data['market']['quoteDate'] = '2027-03-02'
    elif name == 'close-after-outside':
        data['expectedCloseDate'] = '2028-01-01'
    elif name == 'discount-zero':
        data['discountFactorToClose'] = '0'
    elif name == 'discount-above-one':
        data['discountFactorToClose'] = '1.01'
    elif name == 'collar-bounds-inverted':
        terms['stockConsideration'].update(lowerAcquirerPrice='70', upperAcquirerPrice='50')
    elif name == 'ambiguous-terms-version':
        data['termsVersions'].append({**copy.deepcopy(terms), 'id': 'v2'})
    elif name == 'published-before-effective':
        terms['publishedDate'] = '2027-01-09'
    elif name == 'pending-with-label-date':
        data['outcome'] = {'status': 'pending', 'labelDate': '2027-05-01', 'sourceId': None}
    elif name == 'unsupported-consideration':
        terms['stockConsideration'] = {'type': 'contingent_value_right', 'exchangeRatio': '0.5'}
    elif name == 'unknown-event-kind':
        next(e for e in data['events'] if e['id'] == 'hsr')['kind'] = 'rumour'
    elif name == 'duplicate-scenario-id':
        data['failureScenarios'].append(copy.deepcopy(data['failureScenarios'][0]))
    elif name == 'negative-target-price':
        data['market']['targetPrice'] = '-48'
    elif name == 'proof-required':
        data['requestedAssurance'] = 'proof_required'
    else:
        raise RuntimeError(f'GF-M61: undeclared refusal {name}')
    return data


SIGNAL = ('spread', 'acquirerExposure', 'scenarios', 'activeTermsId', 'signalStatus', 'considerationRegime')


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    inputs = cases_of(spec, set(protocol['population']['caseIds']))
    base, collar, cash_only = inputs[grid['base']], inputs[grid['collarBase']], inputs[grid['cashBase']]
    executions = [(inputs[name], observed[name]) for name in protocol['population']['caseIds'] if 'errorCode' not in observed[name]]

    def execute(data):
        out = run(data)
        if 'errorCode' not in out and out.get('computationStatus') != 'blocked':
            executions.append((data, out))
        return out

    def with_acquirer(data, price):
        data = copy.deepcopy(data)
        data['market']['acquirerPrice'] = price
        return data
    collar_runs = [execute(with_acquirer(collar, p)) for p in grid['collarAcquirerPrices']]
    for p in grid['collarAcquirerPrices']:
        execute(with_acquirer(base, p))
    failure_runs = []
    for price in grid['failurePrices']:
        data = copy.deepcopy(base)
        data['failureScenarios'] = [{'id': f'failure-{price}', 'targetFailurePrice': price, 'sourceId': 'grid'}]
        failure_runs.append(execute(data))
    discount_runs = {}
    for name, start in (('base', base), ('collar', collar)):
        discount_runs[name] = [execute({**copy.deepcopy(start), 'discountFactorToClose': d}) for d in grid['discountFactors']]
    scaled = []
    for start in (base, collar, cash_only):
        reference = run(start)
        for k in grid['priceScales']:
            scaled.append((reference, execute(scale_prices(start, Fraction(k))), Fraction(k)))
    reference = observed[grid['base']]
    invariance = 0
    for mutation in grid['cutoffInvariance']:
        out = execute(cutoff_mutation(base, mutation['id']))
        invariance += any(out.get(key) != reference.get(key) for key in SIGNAL)
    for mutation in grid['suspensions']:
        execute(suspension_mutation(base, mutation['id']))

    refusals = 0
    for refusal in grid['refusals']:
        out = run(refusal_mutation(base, collar, refusal['id']))
        if refusal['id'] == 'proof-required':
            refusals += out.get('computationStatus') != 'blocked' or out.get('code') != refusal['expectedErrorCode']
        else:
            refusals += out.get('errorCode') != refusal['expectedErrorCode']

    totals = {'consideration': 0, 'spread': 0, 'scenario': 0, 'pit': 0, 'suspension': 0}
    suspended = 0
    for data, out in executions:
        counts, _, _ = compare(data, out)
        totals = {k: totals[k] + counts[k] for k in totals}
        suspended += out.get('signalStatus') == 'suspended'

    # Collar shape over the acquirer-price sweep.
    stock = collar['termsVersions'][0]['stockConsideration']
    lower, upper = Fraction(stock['lowerAcquirerPrice']), Fraction(stock['upperAcquirerPrice'])
    cap = Fraction(collar['termsVersions'][0]['cashPerShare']) + Fraction(stock['stockValue'])
    shape = 0
    previous = None
    for price, out in zip(grid['collarAcquirerPrices'], collar_runs):
        if not computed(out):
            shape += 1
            continue
        p, value = Fraction(price), exact(out['spread']['considerationPerShare'])
        regime = 'below_collar_fixed_ratio' if p < lower else 'above_collar_fixed_ratio' if p > upper else 'inside_collar_fixed_value'
        shape += out.get('considerationRegime') != regime
        sensitivity = exact(out['acquirerExposure']['considerationSensitivityPerAcquirerPriceUnit'])
        shape += regime == 'inside_collar_fixed_value' and sensitivity != 0
        shape += p in (lower, upper) and value != cap
        shape += previous is not None and value < previous
        previous = value

    monotonicity = 0
    for runs in discount_runs.values():
        for low, high in zip(runs, runs[1:]):
            if not (computed(low) and computed(high)):
                monotonicity += 1
                continue
            monotonicity += low['spread'] != high['spread']
            for a, b in zip(low['scenarios'], high['scenarios']):
                if a['breakevenCompletionLevel'] is None or b['breakevenCompletionLevel'] is None:
                    continue
                if exact(low['spread']['considerationPerShare']) > exact(a['targetFailurePrice']):
                    monotonicity += exact(b['breakevenCompletionLevel']) > exact(a['breakevenCompletionLevel'])

    homogeneity = 0
    per_share = ('considerationPerShare', 'cashPerShare', 'stockValuePerShare', 'targetPrice', 'spreadPerShare')
    unchanged = ('spreadPercent', 'annualisedSpreadToExpectedClose', 'annualisedSpreadToOutsideDate')
    for ref, out, k in scaled:
        if not (computed(ref) and computed(out)):
            homogeneity += 1
            continue
        homogeneity += out.get('considerationRegime') != ref.get('considerationRegime')
        homogeneity += sum(exact(out['spread'][key]) != k * exact(ref['spread'][key]) for key in per_share)
        homogeneity += sum(exact(out['spread'][key]) != exact(ref['spread'][key]) for key in unchanged)
        homogeneity += exact(out['acquirerExposure']['acquirerSharesPerTargetShare']) != exact(ref['acquirerExposure']['acquirerSharesPerTargetShare'])
        for a, b in zip(ref['scenarios'], out['scenarios']):
            homogeneity += (a['breakevenCompletionLevel'] is None) != (b['breakevenCompletionLevel'] is None)
            if a['breakevenCompletionLevel'] is not None and b['breakevenCompletionLevel'] is not None:
                homogeneity += exact(a['breakevenCompletionLevel']) != exact(b['breakevenCompletionLevel'])
            homogeneity += exact(b['downsidePerShare']) != k * exact(a['downsidePerShare'])

    outside = sum(1 for out in failure_runs if computed(out) for row in out['scenarios'] if not row['breakevenInsideUnitInterval'])
    computed_runs = sum(computed(out) for _, out in executions)
    reference_spread = reference['spread']
    return [
        metric('consideration-mismatch-count', totals['consideration'], 'fields', computed_runs),
        metric('spread-mismatch-count', totals['spread'], 'fields', computed_runs),
        metric('scenario-mismatch-count', totals['scenario'], 'fields', computed_runs),
        metric('point-in-time-violation-count', totals['pit'], 'fields', len(executions)),
        metric('suspension-mismatch-count', totals['suspension'], 'executions', len(executions)),
        metric('collar-shape-violation-count', shape, 'grid steps', len(collar_runs)),
        metric('discount-monotonicity-violation-count', monotonicity, 'grid steps', sum(len(r) - 1 for r in discount_runs.values())),
        metric('cutoff-invariance-mismatch-count', invariance, 'executions', len(grid['cutoffInvariance'])),
        metric('price-homogeneity-mismatch-count', homogeneity, 'fields', len(scaled)),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('reference-spread-percent', float(exact(reference_spread['spreadPercent'])), 'fraction'),
        metric('reference-annualised-spread', float(exact(reference_spread['annualisedSpreadToExpectedClose'])), 'fraction per year'),
        metric('reference-breakeven-completion-level', float(exact(reference['scenarios'][0]['breakevenCompletionLevel'])), 'fraction'),
        metric('failure-grid-breakevens-outside-unit-interval', outside, 'scenarios', len(failure_runs)),
        metric('suspended-executions', suspended, 'executions', len(executions)),
        unavailable('market-deal-completion-rate', 'ratio'),
        unavailable('realised-spread-return', 'fraction'),
        unavailable('calibrated-completion-probability', 'probability'),
    ]
