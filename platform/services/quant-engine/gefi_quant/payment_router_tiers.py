"""GF-M14 route recommendation with a versioned per-hop fee-tier schedule (payment-router-fee-tiers-1.0.0).

A new producer beside `payment_router` (payment-router-1.0.0, unchanged). Configuration validation, the bounded
path search, ranking and the FX conversion rule are reused from that module. What changes is the fee. Each hop
declares a fee schedule: an identifier, a version, a source, an effective window and contiguous amount tiers. The
amount entering the hop selects its tier, and the fee is fixedFeeMinor + half-even(percentageFee x amountIn) in the
hop's fromCurrency minor units. Recommendation only: no payment is authorised, initiated or transmitted. The schedule
is caller-declared; no provider schedule is verified, approved or measured here.
"""
from copy import deepcopy
from datetime import datetime, timedelta
from fractions import Fraction as F
import math

from . import payment_router as base
from .cash import round_even
from .reference_common import NumericalError, blocked, decimal, fields, identity, metadata, nonnegative, ratio

VERSION = 'payment-router-fee-tiers-1.0.0'
MODEL = base.MODEL
MAX_TIERS = 32
HOP_FIELDS = ('hopId provider fromNode toNode fromCurrency toCurrency feeSchedule fxQuote cutoffTime '
              'settlementMinutes complianceEligible sanctionsCleared available maxAmountMinor')
SCHEDULE_FIELDS = 'scheduleId scheduleVersion sourceId effectiveFrom effectiveTo tiers'
TIER_FIELDS = 'lowerMinor upperMinor fixedFeeMinor percentageFee'
RULES = {**base.RULES,
         'fee': 'tier = the schedule tier whose [lowerMinor, upperMinor] (inclusive; upperMinor null = unbounded) contains '
                'amountIn; fee = fixedFeeMinor + half-even(percentageFee * amountIn); net = amountIn - fee; '
                'net <= 0 -> fees_exceed_amount',
         'feeSchedule': 'feeSchedule null -> no_fee_schedule; hop start outside [effectiveFrom, effectiveTo) -> '
                        'fee_schedule_not_effective; amountIn outside every tier -> amount_outside_fee_schedule; '
                        'any of these stops the amount, like a missing FX quote'}
UNITS = {**base.UNITS, 'fees': 'integer minor units of the hop fromCurrency; tier bounds in the same units'}
LIMITATIONS = [*base.LIMITATIONS,
               'Fee schedules, tiers and effective dates are caller-declared; no provider schedule is authenticated or approved.',
               'Tier choice depends only on the amount entering the hop; no volume aggregation across payments or periods.']


def _err(code, field):
    raise NumericalError(code, field)


def _schedule(s, f):
    if s is None:
        return None
    fields(s, SCHEDULE_FIELDS, f)
    start, end = base.instant(s['effectiveFrom'], f + '.effectiveFrom'), base.instant(s['effectiveTo'], f + '.effectiveTo')
    if end <= start:
        _err('SCHEDULE_WINDOW', f)
    tiers = s['tiers']
    if not isinstance(tiers, list) or not 1 <= len(tiers) <= MAX_TIERS:
        _err('TIER_COUNT', f + '.tiers')
    parsed, expected = [], 1
    for i, t in enumerate(tiers):
        g = f'{f}.tiers[{i}]'
        fields(t, TIER_FIELDS, g)
        lower = nonnegative(t['lowerMinor'], g + '.lowerMinor')
        upper = None if t['upperMinor'] is None else nonnegative(t['upperMinor'], g + '.upperMinor')
        if lower != expected:
            _err('TIER_CONTIGUITY', g + '.lowerMinor')
        if upper is not None and upper < lower:
            _err('TIER_BOUNDS', g + '.upperMinor')
        if upper is None and i != len(tiers) - 1:
            _err('TIER_CONTIGUITY', g + '.upperMinor')
        pct = decimal(t['percentageFee'], g + '.percentageFee')
        if not 0 <= pct < 1:
            _err('FEE_RANGE', g + '.percentageFee')
        parsed.append({'lower': lower, 'upper': upper, 'fixed': nonnegative(t['fixedFeeMinor'], g + '.fixedFeeMinor'),
                       'pct': pct, 'text': dict(t)})
        expected = None if upper is None else upper + 1
    return {'scheduleId': identity(s['scheduleId'], f + '.scheduleId'), 'scheduleVersion': identity(s['scheduleVersion'], f + '.scheduleVersion'),
            'sourceId': identity(s['sourceId'], f + '.sourceId'), 'from': start, 'to': end,
            'fromText': s['effectiveFrom'], 'toText': s['effectiveTo'], 'tiers': parsed}


def _config(c):
    fields(c, 'payment currencies hops search objective requestedAssurance', 'paymentRouterFeeTiers')
    if not isinstance(c['hops'], list):
        _err('HOP_COUNT', 'hops')
    schedules, plain = {}, []
    for i, h in enumerate(c['hops']):
        fields(h, HOP_FIELDS, f'hops[{i}]')
        hop_id = identity(h['hopId'], f'hops[{i}].hopId')
        schedules[hop_id] = _schedule(h['feeSchedule'], f'hops[{i}].feeSchedule')
        # The unchanged base validator sees a zero flat fee; the tiered fee is applied in _evaluate below.
        plain.append({**{k: v for k, v in h.items() if k != 'feeSchedule'}, 'fixedFeeMinor': '0', 'percentageFee': '0'})
    cfg = base._config({**c, 'hops': plain})
    for h in cfg['hops']:
        h['schedule'] = schedules[h['hopId']]
    return cfg


def _tier(schedule, amount):
    for i, t in enumerate(schedule['tiers']):
        if t['lower'] <= amount and (t['upper'] is None or amount <= t['upper']):
            return i, t
    return None, None


def _evaluate(cfg, path):
    """payment-router-1.0.0's evaluation with the tiered fee and schedule checks; every other rule is unchanged."""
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
               'fromCurrency': h['fromCurrency'], 'toCurrency': h['toCurrency'], 'startTime': base._text(t),
               'cutoffTime': h['cutoffText'], 'amountInMinor': None, 'feeMinor': None, 'netMinor': None,
               'amountOutMinor': None, 'fxRoundingResidualMinor': None, 'quote': None, 'feeTier': None}
        if h['quote']:
            q = h['quote']
            leg['quote'] = {'quoteId': q['quoteId'], 'baseCurrency': q['base'], 'quoteCurrency': q['quoteCurrency'],
                            'rate': q['rateText'], 'effectiveRate': ratio(q['effective']),
                            'quotedAt': base._text(q['quoted']), 'expiresAt': base._text(q['expires'])}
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
        s = h['schedule']
        fee_ok = False
        if s is None:
            rs.append('no_fee_schedule')
        elif not s['from'] <= t < s['to']:
            rs.append('fee_schedule_not_effective')
        else:
            fee_ok = True
        if a is not None:
            if h['max'] is not None and a > h['max']:
                rs.append('insufficient_liquidity')
            leg['amountInMinor'] = str(a)
            index, tier = _tier(s, a) if fee_ok else (None, None)
            if fee_ok and tier is None:
                rs.append('amount_outside_fee_schedule')
            if tier is None:
                a = None
            else:
                exact = tier['pct'] * a
                fee = tier['fixed'] + round_even(exact.numerator, exact.denominator)
                net = a - fee
                if fee + net != a:
                    _err('AMOUNT_CONSERVATION', h['hopId'])
                leg.update(feeMinor=str(fee), netMinor=str(net),
                           feeTier={'scheduleId': s['scheduleId'], 'scheduleVersion': s['scheduleVersion'], 'sourceId': s['sourceId'],
                                    'effectiveFrom': s['fromText'], 'effectiveTo': s['toText'], 'tierIndex': index,
                                    'lowerMinor': tier['text']['lowerMinor'], 'upperMinor': tier['text']['upperMinor'],
                                    'fixedFeeMinor': tier['text']['fixedFeeMinor'], 'percentageFee': tier['text']['percentageFee'],
                                    'percentageFeeExactMinor': ratio(exact)})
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
        leg['arrivalTime'] = base._text(t)
        leg['rejectionReasons'] = rs
        reasons += [{'hopId': h['hopId'], 'reason': r} for r in rs]
        legs.append(leg)
    if pay['deadline'] is not None and t > pay['deadline']:
        reasons.append({'hopId': None, 'reason': 'misses_deadline'})
    route = {'routeId': '>'.join(h['hopId'] for h in path), 'hopCount': len(path), 'hops': legs,
             'departureTime': base._text(pay['request']), 'arrivalTime': base._text(t),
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


def recommend_route(c):
    """Bounded route recommendation with per-hop fee-tier schedules; recommendation only."""
    fields(c, 'payment currencies hops search objective requestedAssurance', 'paymentRouterFeeTiers')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    cfg = _config(deepcopy(c))
    candidates, exhaustive = base._paths(cfg)
    feasible, rejected = [], []
    for path in candidates:
        r, ok = _evaluate(cfg, path)
        (feasible if ok else rejected).append(r)
    feasible.sort(key=base._key(cfg['objective']))
    for i, r in enumerate(feasible):
        r['rank'] = i + 1
    rejected.sort(key=lambda r: r['routeId'])
    withheld = sorted(h['quote']['quoteId'] for h in cfg['hops'] if h['withheld'])
    pay = cfg['payment']
    return {**meta, 'computationStatus': 'computed_provisional', 'paymentInitiation': 'not_supported_recommendation_only',
            'feeModel': 'versioned_tier_schedule_half_even', 'baseProducerVersion': base.VERSION,
            'units': dict(UNITS), 'rules': dict(RULES), 'paymentId': pay['paymentId'], 'objective': cfg['objective'],
            'sourceCurrency': pay['sourceCurrency'], 'destinationCurrency': pay['destinationCurrency'],
            'amountMinor': str(pay['amount']), 'requestTime': base._text(pay['request']),
            'deadline': base._text(pay['deadline']) if pay['deadline'] else None,
            'search': {**cfg['search'], 'candidatesEvaluated': len(candidates), 'searchExhaustive': exhaustive},
            'withheldQuotes': {'count': len(withheld), 'quoteIds': withheld},
            'result': 'route_recommended' if feasible else 'no_feasible_route',
            'recommendedRoute': base._clean(feasible[0]) if feasible else None,
            'feasibleRoutes': [base._clean(x) for x in feasible], 'rejectedRoutes': [base._clean(x) for x in rejected],
            'limitations': list(LIMITATIONS)}
