"""GF-M14 bounded cross-border payment route enumeration and ranking over a declared corridor graph.

Recommendation only: no payment is authorised, initiated or transmitted. Fees, FX quotes, cut-offs,
settlement latencies, liquidity limits and compliance/sanctions eligibility flags are caller-declared;
quote authenticity and settlement are not verified or guaranteed.
"""
from datetime import datetime, timedelta
from fractions import Fraction as F
import math
import re
from .reference_common import fields, decimal, identity, ratio, metadata, blocked, integer, nonnegative, NumericalError
from .cash import amount, format_money

VERSION = 'payment-router-1.0.0'
MODEL = 'GF-M14'
OBJECTIVES = ('min_cost', 'earliest_arrival')
BASELINES = ('cheapest_direct', 'fastest_direct')
MAX_HOPS = 6
HOP_FIELDS = ('hopId provider fromNode toNode fromCurrency toCurrency fixedFeeMinor percentageFee fxQuote cutoffTime '
              'settlementMinutes complianceEligible sanctionsCleared available maxAmountMinor')
UNITS = {'amounts': 'integer minor units of the stated currency', 'fees': 'integer minor units of the hop fromCurrency',
         'fxRate': 'quoteCurrency major units per 1 baseCurrency major unit (exact decimal)',
         'cost': 'destination-currency minor units, exact ratio: referenceLanded - landed',
         'times': 'UTC instants YYYY-MM-DDTHH:MM:SSZ; cut-offs HH:MM UTC', 'latency': 'integer minutes',
         'rates': 'exact {numerator, denominator} ratios'}
RULES = {
    'enumeration': 'depth-first over hops sorted by hopId from sourceNode; simple paths only (no repeated node); '
                   'hop.fromCurrency must equal the running currency (sourceCurrency first); a candidate ends at '
                   'destinationNode in destinationCurrency; at most maxHops hops; stop after maxPaths candidates '
                   '(searchExhaustive=false if more existed)',
    'fee': 'fee = fixedFeeMinor + ceil(percentageFee * amountIn); net = amountIn - fee; net <= 0 -> fees_exceed_amount',
    'conversion': 'same currency: out = net; otherwise effective = rate if baseCurrency == fromCurrency else 1/rate; '
                  'exact = net * effective * 10^(toDigits - fromDigits); out = floor(exact); residual = exact - out',
    'quoteValidity': 'quotes with quotedAt > requestTime are withheld (point in time); a quote is expired when '
                     'hop start time >= expiresAt',
    'timing': 'hop starts at the previous arrival (requestTime first); start later than that UTC day cut-off -> '
              'missed_cutoff (no next-day rollover); arrival = start + settlementMinutes',
    'eligibility': 'available=false -> hop_unavailable; complianceEligible=false -> ineligible_compliance; '
                   'sanctionsCleared=false -> ineligible_sanctions; amountIn > maxAmountMinor -> insufficient_liquidity',
    'deadline': 'final arrival > declared deadline -> misses_deadline',
    'feasibility': 'a route is feasible only with no rejection reason; all reasons on every hop are listed',
    'cost': 'referenceLanded = amountMinor * referenceRate * 10^(destDigits - sourceDigits); cost = referenceLanded - landed',
    'ranking': 'min_cost: (cost, arrival, hops, routeId); earliest_arrival: (arrival, cost, hops, routeId)',
    'noRoute': "no feasible candidate -> result 'no_feasible_route', recommendedRoute null"}
LIMITATIONS = ['Recommendation only: no payment is authorised, initiated or transmitted.',
               'Quotes, fees, liquidity, cut-offs and eligibility flags are caller-declared and not verified.',
               'No sanctions screening is performed; sanctionsCleared is an input flag.',
               'Missed cut-offs are rejected, not rolled to the next business day; no holiday calendars.',
               'Settlement latency is a declared constant per hop; no delay prediction or guarantee.']


def _err(code, field):
    raise NumericalError(code, field)


def instant(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z', value):
        _err('INVALID_TIMESTAMP', field)
    try:
        return datetime.strptime(value, '%Y-%m-%dT%H:%M:%SZ')
    except ValueError as error:
        raise NumericalError('INVALID_TIMESTAMP', field) from error


def _text(t):
    return t.strftime('%Y-%m-%dT%H:%M:%SZ')


def _bool(value, field):
    if type(value) is not bool:
        _err('INVALID_FLAG', field)
    return value


def _currency(code, table, field):
    if code not in table:
        _err('UNDECLARED_CURRENCY', field)
    return code


def _hop(h, i, table, request):
    f = f'hops[{i}]'
    fields(h, HOP_FIELDS, f)
    out = {'hopId': identity(h['hopId'], f + '.hopId'), 'provider': identity(h['provider'], f + '.provider'),
           'from': identity(h['fromNode'], f + '.fromNode'), 'to': identity(h['toNode'], f + '.toNode'),
           'fromCurrency': _currency(h['fromCurrency'], table, f + '.fromCurrency'),
           'toCurrency': _currency(h['toCurrency'], table, f + '.toCurrency'),
           'fixed': nonnegative(h['fixedFeeMinor'], f + '.fixedFeeMinor'),
           'pct': decimal(h['percentageFee'], f + '.percentageFee'),
           'settlement': integer(h['settlementMinutes'], 0, 43200, f + '.settlementMinutes'),
           'compliance': _bool(h['complianceEligible'], f + '.complianceEligible'),
           'sanctions': _bool(h['sanctionsCleared'], f + '.sanctionsCleared'),
           'available': _bool(h['available'], f + '.available'),
           'max': None if h['maxAmountMinor'] is None else nonnegative(h['maxAmountMinor'], f + '.maxAmountMinor')}
    if out['from'] == out['to']:
        _err('SELF_LOOP', f)
    if not 0 <= out['pct'] < 1:
        _err('FEE_RANGE', f + '.percentageFee')
    if not isinstance(h['cutoffTime'], str) or not re.fullmatch(r'([01][0-9]|2[0-3]):[0-5][0-9]', h['cutoffTime']):
        _err('INVALID_TIME', f + '.cutoffTime')
    out['cutoff'] = (int(h['cutoffTime'][:2]), int(h['cutoffTime'][3:]))
    out['cutoffText'] = h['cutoffTime']
    q = h['fxQuote']
    out['quote'], out['withheld'] = None, False
    if out['fromCurrency'] == out['toCurrency']:
        if q is not None:
            _err('FX_QUOTE_NOT_ALLOWED', f + '.fxQuote')
    elif q is not None:
        g = f + '.fxQuote'
        fields(q, 'quoteId baseCurrency quoteCurrency rate quotedAt expiresAt', g)
        pair = (q['baseCurrency'], q['quoteCurrency'])
        if pair not in ((out['fromCurrency'], out['toCurrency']), (out['toCurrency'], out['fromCurrency'])):
            _err('QUOTE_CURRENCY_MISMATCH', g)
        rate = decimal(q['rate'], g + '.rate')
        if rate <= 0:
            _err('NONPOSITIVE_RATE', g + '.rate')
        quoted, expires = instant(q['quotedAt'], g + '.quotedAt'), instant(q['expiresAt'], g + '.expiresAt')
        if expires <= quoted:
            _err('QUOTE_WINDOW', g)
        out['quote'] = {'quoteId': identity(q['quoteId'], g + '.quoteId'), 'base': q['baseCurrency'],
                        'quoteCurrency': q['quoteCurrency'], 'rateText': q['rate'],
                        'effective': rate if q['baseCurrency'] == out['fromCurrency'] else 1 / rate,
                        'quoted': quoted, 'expires': expires}
        out['withheld'] = quoted > request
    return out


def _config(c):
    fields(c, 'payment currencies hops search objective requestedAssurance', 'paymentRouter')
    table = c['currencies']
    if not isinstance(table, dict) or not 1 <= len(table) <= 50:
        _err('CURRENCY_TABLE', 'currencies')
    for k, v in table.items():
        format_money('0', k, v)
    p = c['payment']
    fields(p, 'paymentId sourceNode destinationNode sourceCurrency destinationCurrency amountMinor referenceRate '
              'requestTime deadline', 'payment')
    request = instant(p['requestTime'], 'payment.requestTime')
    pay = {'paymentId': identity(p['paymentId'], 'payment.paymentId'),
           'source': identity(p['sourceNode'], 'payment.sourceNode'),
           'destination': identity(p['destinationNode'], 'payment.destinationNode'),
           'sourceCurrency': _currency(p['sourceCurrency'], table, 'payment.sourceCurrency'),
           'destinationCurrency': _currency(p['destinationCurrency'], table, 'payment.destinationCurrency'),
           'amount': amount(p['amountMinor'], 'payment.amountMinor'), 'request': request,
           'reference': decimal(p['referenceRate'], 'payment.referenceRate'),
           'deadline': None if p['deadline'] is None else instant(p['deadline'], 'payment.deadline')}
    if pay['amount'] <= 0:
        _err('NONPOSITIVE_AMOUNT', 'payment.amountMinor')
    if pay['source'] == pay['destination']:
        _err('SAME_ENDPOINT', 'payment.destinationNode')
    if pay['reference'] <= 0 or (pay['sourceCurrency'] == pay['destinationCurrency'] and pay['reference'] != 1):
        _err('REFERENCE_RATE_POLICY', 'payment.referenceRate')
    if pay['deadline'] is not None and pay['deadline'] < request:
        _err('DEADLINE_BEFORE_REQUEST', 'payment.deadline')
    s = c['search']
    fields(s, 'maxHops maxPaths', 'search')
    search = {'maxHops': integer(s['maxHops'], 1, MAX_HOPS, 'search.maxHops'),
              'maxPaths': integer(s['maxPaths'], 1, 10000, 'search.maxPaths')}
    if c['objective'] not in OBJECTIVES:
        _err('INVALID_OBJECTIVE', 'objective')
    if not isinstance(c['hops'], list) or not 1 <= len(c['hops']) <= 500:
        _err('HOP_COUNT', 'hops')
    hops = sorted((_hop(h, i, table, request) for i, h in enumerate(c['hops'])), key=lambda h: h['hopId'])
    if len({h['hopId'] for h in hops}) != len(hops):
        _err('DUPLICATE_HOP_ID', 'hops.hopId')
    return {'payment': pay, 'digits': dict(table), 'hops': hops, 'search': search, 'objective': c['objective']}


def _paths(cfg):
    """Deterministic bounded DFS; returns (candidates, exhaustive)."""
    pay, limit, depth = cfg['payment'], cfg['search']['maxPaths'], cfg['search']['maxHops']
    out = []

    def walk(node, currency, path, seen):
        for h in cfg['hops']:
            if h['from'] != node or h['fromCurrency'] != currency or h['to'] in seen:
                continue
            if h['to'] == pay['destination']:
                if h['toCurrency'] == pay['destinationCurrency']:
                    out.append(path + [h])
                    if len(out) > limit:
                        return True
            elif len(path) + 1 < depth and walk(h['to'], h['toCurrency'], path + [h], seen | {h['to']}):
                return True
        return False

    truncated = walk(pay['source'], pay['sourceCurrency'], [], {pay['source']})
    return out[:limit], not truncated


def _evaluate(cfg, path):
    pay, digits = cfg['payment'], cfg['digits']
    t, a, reasons, legs = pay['request'], pay['amount'], [], []
    for h in path:
        rs = []
        if not h['available']:
            rs.append('hop_unavailable')
        if not h['compliance']:
            rs.append('ineligible_compliance')
        if not h['sanctions']:
            rs.append('ineligible_sanctions')
        if t > datetime(t.year, t.month, t.day, *h['cutoff']):
            rs.append('missed_cutoff')
        leg = {'hopId': h['hopId'], 'provider': h['provider'], 'fromNode': h['from'], 'toNode': h['to'],
               'fromCurrency': h['fromCurrency'], 'toCurrency': h['toCurrency'], 'startTime': _text(t),
               'cutoffTime': h['cutoffText'], 'amountInMinor': None, 'feeMinor': None, 'netMinor': None,
               'amountOutMinor': None, 'fxRoundingResidualMinor': None, 'quote': None}
        if h['quote']:
            q = h['quote']
            leg['quote'] = {'quoteId': q['quoteId'], 'baseCurrency': q['base'], 'quoteCurrency': q['quoteCurrency'],
                            'rate': q['rateText'], 'effectiveRate': ratio(q['effective']),
                            'quotedAt': _text(q['quoted']), 'expiresAt': _text(q['expires'])}
        fx_ok = h['fromCurrency'] == h['toCurrency']
        if not fx_ok:
            if h['quote'] is None:
                rs.append('no_quote')
            elif h['withheld']:
                rs.append('quote_withheld_after_request')
            elif t >= h['quote']['expires']:
                rs.append('expired_quote')
            else:
                fx_ok = True
        if a is not None:
            if h['max'] is not None and a > h['max']:
                rs.append('insufficient_liquidity')
            fee = h['fixed'] + math.ceil(h['pct'] * a)
            net = a - fee
            if fee + net != a:
                _err('AMOUNT_CONSERVATION', h['hopId'])
            leg.update(amountInMinor=str(a), feeMinor=str(fee), netMinor=str(net))
            if net <= 0:
                rs.append('fees_exceed_amount')
                a = None
            elif not fx_ok:
                a = None
            else:
                rate = F(1) if h['fromCurrency'] == h['toCurrency'] else h['quote']['effective']
                exact = net * rate * F(10) ** (digits[h['toCurrency']] - digits[h['fromCurrency']])
                out = math.floor(exact)
                if out + (exact - out) != exact or not 0 <= exact - out < 1:
                    _err('AMOUNT_CONSERVATION', h['hopId'])
                leg.update(amountOutMinor=str(out), fxRoundingResidualMinor=ratio(exact - out))
                a = out
        t = t + timedelta(minutes=h['settlement'])
        leg['arrivalTime'] = _text(t)
        leg['rejectionReasons'] = rs
        reasons += [{'hopId': h['hopId'], 'reason': r} for r in rs]
        legs.append(leg)
    if pay['deadline'] is not None and t > pay['deadline']:
        reasons.append({'hopId': None, 'reason': 'misses_deadline'})
    route = {'routeId': '>'.join(h['hopId'] for h in path), 'hopCount': len(path), 'hops': legs,
             'departureTime': _text(pay['request']), 'arrivalTime': _text(t),
             'elapsedMinutes': int((t - pay['request']).total_seconds() // 60), '_t': t}
    if reasons:
        return {**route, 'rejectionReasons': reasons}, False
    ref = pay['amount'] * pay['reference'] * F(10) ** (digits[pay['destinationCurrency']] - digits[pay['sourceCurrency']])
    fees = {}
    for leg in legs:
        fees[leg['fromCurrency']] = fees.get(leg['fromCurrency'], 0) + int(leg['feeMinor'])
    expiries = [(leg['quote']['expiresAt'], leg['hopId'], leg['quote']['quoteId']) for leg in legs if leg['quote']]
    return {**route, 'landedAmountMinor': str(a), 'referenceLandedMinor': ratio(ref),
            'totalCostDestinationMinor': ratio(ref - a), 'feesByCurrency': {k: str(fees[k]) for k in sorted(fees)},
            'quoteExpiries': [{'hopId': h, 'quoteId': q, 'expiresAt': e} for e, h, q in sorted(expiries)],
            'earliestQuoteExpiry': min(expiries)[0] if expiries else None, '_cost': ref - a}, True


def _key(objective):
    if objective == 'min_cost':
        return lambda r: (r['_cost'], r['_t'], r['hopCount'], r['routeId'])
    return lambda r: (r['_t'], r['_cost'], r['hopCount'], r['routeId'])


def _route(cfg):
    candidates, exhaustive = _paths(cfg)
    feasible, rejected = [], []
    for path in candidates:
        r, ok = _evaluate(cfg, path)
        (feasible if ok else rejected).append(r)
    feasible.sort(key=_key(cfg['objective']))
    for i, r in enumerate(feasible):
        r['rank'] = i + 1
    rejected.sort(key=lambda r: r['routeId'])
    withheld = sorted(h['quote']['quoteId'] for h in cfg['hops'] if h['withheld'])
    return {'candidates': len(candidates), 'exhaustive': exhaustive, 'feasible': feasible, 'rejected': rejected,
            'withheld': withheld}


def _clean(r):
    return None if r is None else {k: v for k, v in r.items() if not k.startswith('_')}


def recommend_route(c):
    """Enumerate bounded candidate routes, reject infeasible ones with reasons and rank the rest."""
    fields(c, 'payment currencies hops search objective requestedAssurance', 'paymentRouter')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    cfg = _config(c)
    r = _route(cfg)
    pay = cfg['payment']
    return {**meta, 'computationStatus': 'computed_provisional', 'paymentInitiation': 'not_supported_recommendation_only',
            'units': dict(UNITS), 'rules': dict(RULES), 'paymentId': pay['paymentId'], 'objective': cfg['objective'],
            'sourceCurrency': pay['sourceCurrency'], 'destinationCurrency': pay['destinationCurrency'],
            'amountMinor': str(pay['amount']), 'requestTime': _text(pay['request']),
            'deadline': _text(pay['deadline']) if pay['deadline'] else None,
            'search': {**cfg['search'], 'candidatesEvaluated': r['candidates'], 'searchExhaustive': r['exhaustive']},
            'withheldQuotes': {'count': len(r['withheld']), 'quoteIds': r['withheld']},
            'result': 'route_recommended' if r['feasible'] else 'no_feasible_route',
            'recommendedRoute': _clean(r['feasible'][0]) if r['feasible'] else None,
            'feasibleRoutes': [_clean(x) for x in r['feasible']], 'rejectedRoutes': [_clean(x) for x in r['rejected']],
            'limitations': list(LIMITATIONS)}


def _mean(values):
    return ratio(sum(values, F(0)) / len(values)) if values else None


def evaluate_routes(c):
    """Replay fixtures: chosen route vs a declared direct-route baseline, plus realised landed/settlement errors."""
    fields(c, 'cases baseline requestedAssurance', 'evaluateRoutes')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if c['baseline'] not in BASELINES:
        _err('BASELINE_POLICY', 'baseline')
    if not isinstance(c['cases'], list) or not 1 <= len(c['cases']) <= 200:
        _err('CASE_COUNT', 'cases')
    base_key = _key('min_cost' if c['baseline'] == 'cheapest_direct' else 'earliest_arrival')
    rows, ids, groups = [], [], {}
    for i, case in enumerate(c['cases']):
        f = f'cases[{i}]'
        fields(case, 'caseId router observed', f)
        ids.append(identity(case['caseId'], f + '.caseId'))
        if not isinstance(case['router'], dict) or case['router'].get('requestedAssurance') != 'none':
            _err('ASSURANCE_POLICY', f + '.router.requestedAssurance')
        cfg = _config(case['router'])
        r = _route(cfg)
        chosen = r['feasible'][0] if r['feasible'] else None
        direct = sorted((x for x in r['feasible'] if x['hopCount'] == 1), key=base_key)
        base = direct[0] if direct else None
        row = {'caseId': ids[-1], 'destinationCurrency': cfg['payment']['destinationCurrency'],
               'chosenRouteId': chosen['routeId'] if chosen else None, 'baselineRouteId': base['routeId'] if base else None,
               'savingsDestinationMinor': None, 'arrivalAdvanceMinutes': None, 'observation': 'none',
               'landedErrorMinor': None, 'settlementErrorMinutes': None}
        if chosen and base:
            row['savingsDestinationMinor'] = str(int(chosen['landedAmountMinor']) - int(base['landedAmountMinor']))
            row['arrivalAdvanceMinutes'] = int((base['_t'] - chosen['_t']).total_seconds() // 60)
        o = case['observed']
        if o is not None:
            fields(o, 'routeId landedAmountMinor arrivedAt', f + '.observed')
            landed = nonnegative(o['landedAmountMinor'], f + '.observed.landedAmountMinor')
            arrived = instant(o['arrivedAt'], f + '.observed.arrivedAt')
            if chosen is None or o['routeId'] != chosen['routeId']:
                row['observation'] = 'observation_route_mismatch_excluded'
            else:
                row['observation'] = 'matched'
                row['landedErrorMinor'] = str(int(chosen['landedAmountMinor']) - landed)
                row['settlementErrorMinutes'] = int((arrived - chosen['_t']).total_seconds() // 60)
        rows.append(row)
        groups.setdefault(row['destinationCurrency'], []).append(row)
    if len(set(ids)) != len(ids):
        _err('DUPLICATE_CASE_ID', 'cases.caseId')
    summary = {}
    for ccy in sorted(groups):
        g = groups[ccy]
        sav = [int(x['savingsDestinationMinor']) for x in g if x['savingsDestinationMinor'] is not None]
        err = [int(x['landedErrorMinor']) for x in g if x['landedErrorMinor'] is not None]
        late = [x['settlementErrorMinutes'] for x in g if x['settlementErrorMinutes'] is not None]
        summary[ccy] = {'cases': len(g), 'routeAvailability': ratio(F(sum(x['chosenRouteId'] is not None for x in g), len(g))),
                        'baselineAvailability': ratio(F(sum(x['baselineRouteId'] is not None for x in g), len(g))),
                        'comparableCases': len(sav), 'meanSavingsDestinationMinor': _mean(sav),
                        'casesChosenBetter': sum(s > 0 for s in sav), 'casesEqual': sum(s == 0 for s in sav),
                        'casesChosenWorse': sum(s < 0 for s in sav), 'observedCases': len(err),
                        'meanLandedErrorMinor': _mean(err), 'meanAbsoluteLandedErrorMinor': _mean([abs(e) for e in err]),
                        'settlementOnOrBeforePredictedRate': ratio(F(sum(m <= 0 for m in late), len(late))) if late else None,
                        'meanLatenessMinutes': _mean([max(0, m) for m in late])}
    adv = [x['arrivalAdvanceMinutes'] for x in rows if x['arrivalAdvanceMinutes'] is not None]
    return {**meta, 'computationStatus': 'computed_provisional', 'paymentInitiation': 'not_supported_recommendation_only',
            'units': dict(UNITS), 'rules': dict(RULES),
            'baselineRule': f"{c['baseline']}: best feasible single-hop route under "
                            f"{'min_cost' if c['baseline'] == 'cheapest_direct' else 'earliest_arrival'} ordering",
            'metricRules': {'savingsDestinationMinor': 'chosen landed - baseline landed (positive = chosen delivers more)',
                            'arrivalAdvanceMinutes': 'baseline arrival - chosen arrival (positive = chosen earlier)',
                            'landedErrorMinor': 'predicted landed - observed landed for the chosen route',
                            'settlementErrorMinutes': 'observed arrival - predicted arrival (positive = late)',
                            'routeAvailability': 'cases with a feasible chosen route / cases (per destination currency)',
                            'aggregation': 'money metrics only within one destination currency; no FX across cases',
                            'selectionLatency': 'not_measured'},
            'caseIds': ids, 'cases': rows, 'byDestinationCurrency': summary,
            'meanArrivalAdvanceMinutes': _mean(adv), 'selectionLatency': 'not_measured',
            'thresholds': 'none_declared: metrics are descriptive only',
            'limitations': list(LIMITATIONS) + ['Replay fixtures are caller-supplied; no predictive or savings claim beyond them.']}
