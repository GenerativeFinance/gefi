"""GF-M62 FX Triangular Arbitrage Scanner measures (protocol gfm_protocols/GF-M62.json).

Every cycle is recomputed here from the quotes with exact rationals, from the declared conventions of
fx-triangular-cycle-1.0.0; the engine's amounts, factors, limits and statuses are compared against that
recomputation, never trusted. The population is hand-built synthetic quotes: nothing here measures a market.
"""
import copy
from fractions import Fraction
from itertools import permutations

from gfm_experiments import metric, unavailable, cases_of

BPS = Fraction(10000)


def exact(value):
    """An engine number {'exact': {'numerator', 'denominator'}} as a Fraction."""
    return Fraction(int(value['exact']['numerator']), int(value['exact']['denominator']))


def computed(out):
    return 'cycles' in out


def quotes_by_pair(data):
    return {frozenset((q['base'], q['quote'])): q for q in data['quotes']}


def expected_scan(data):
    """Independent recomputation of every cycle the declared conventions define."""
    pairs = quotes_by_pair(data)
    start_ccy, start = data['startCurrency'], Fraction(data['startAmount'])
    now, latency, max_age = data['asOfTimestampMs'], data['latencyMs'], data['maxQuoteAgeMs']
    threshold = Fraction(data['minNetBps'])
    currencies = sorted({c for q in data['quotes'] for c in (q['base'], q['quote'])})
    cycles = {}
    for a, b in permutations([c for c in currencies if c != start_ccy], 2):
        path = (start_ccy, a, b, start_ccy)
        if any(frozenset(path[i:i + 2]) not in pairs for i in range(3)):
            continue
        legs = []
        for source, target in zip(path, path[1:]):
            q = pairs[frozenset((source, target))]
            fee = Fraction(q['feeBps']) / BPS
            if q['base'] == source:  # sell base at bid; bid size bounds the base sold (this leg's input)
                legs.append({'q': q, 'from': source, 'to': target, 'rate': Fraction(q['bid']) * (1 - fee),
                             'inputBound': Fraction(q['bidSize'])})
            else:  # buy base at ask; ask size bounds the base bought before the fee, i.e. input askSize * ask
                legs.append({'q': q, 'from': source, 'to': target, 'rate': (1 - fee) / Fraction(q['ask']),
                             'inputBound': Fraction(q['askSize']) * Fraction(q['ask'])})
        gross, to_start, limit = Fraction(1), Fraction(1), None
        for item in legs:
            bound = item['inputBound'] / to_start  # this leg's bound expressed in start currency
            limit = bound if limit is None else min(limit, bound)
            to_start *= item['rate']
            gross *= item['rate']
        executed = min(start, limit)
        ages = [now + latency - item['q']['timestampMs'] for item in legs]
        stale = [item['q']['id'] for item, age in zip(legs, ages) if age > max_age]
        net = (gross - 1) * BPS
        status = 'rejected_stale_quote' if stale else 'opportunity' if net > threshold and executed > 0 else 'no_opportunity'

        def chain(amount, fills=(1, 1, 1)):
            rows, residual = [], {}
            for item, fill in zip(legs, fills):
                used = amount * Fraction(fill)
                if used != amount:
                    residual[item['from']] = residual.get(item['from'], 0) + amount - used
                rows.append((item['from'], item['to'], item['q']['id'], used, used * item['rate']))
                amount = used * item['rate']
            return amount, rows, residual

        final, rows, _ = chain(executed)
        partials = []
        for scenario in data['partialFillScenarios']:
            value, _, residual = chain(executed, [Fraction(f) for f in scenario['legFillFractions']])
            partials.append({'id': scenario['id'], 'final': value, 'residual': residual, 'pnl': value - executed})
        sensitivity = [{'latencyMs': extra, 'staleQuoteIds': [item['q']['id'] for item in legs
                                                               if now + extra - item['q']['timestampMs'] > max_age]}
                       for extra in data['latencyScenariosMs']]
        cycles[path] = {'rows': rows, 'gross': gross, 'net': net, 'limit': limit, 'executed': executed, 'final': final,
                        'pnl': final - executed, 'ages': ages, 'stale': stale, 'status': status, 'partials': partials,
                        'sensitivity': sensitivity}
    return cycles


def compare(data, out):
    """(economics mismatches, enumeration mismatch, classification mismatches, leg-chain violations)."""
    want = expected_scan(data)
    got = {tuple(c['path']): c for c in out['cycles']}
    enumeration = int(set(got) != set(want) or len(got) != len(out['cycles']))
    economics = classification = chain = 0
    for path in set(got) & set(want):
        c, e = got[path], want[path]
        economics += sum(exact(c[k]) != e[v] for k, v in (('grossFactorAfterFees', 'gross'), ('netBps', 'net'),
                                                          ('limitingStartNotional', 'limit'), ('executedStartNotional', 'executed'),
                                                          ('finalAmount', 'final'), ('netPnLStartCurrency', 'pnl')))
        for leg, (src, dst, quote_id, used, output) in zip(c['legs'], e['rows']):
            economics += (exact(leg['inputAmount']) != used) + (exact(leg['outputAmount']) != output)
            classification += leg['quoteId'] != quote_id
        economics += len(c['legs']) != len(e['rows'])
        if [p['id'] for p in c['partialFills']] != [p['id'] for p in e['partials']]:
            economics += 1
        for p, q in zip(c['partialFills'], e['partials']):
            economics += (exact(p['finalStartCurrencyAmount']) != q['final'])
            economics += (exact(p['startCurrencyPnLExcludingResidual']) != q['pnl'])
            economics += ({k: exact(v) for k, v in p['residualInventory'].items()} != q['residual'])
        classification += (c['quoteAgesMs'] != e['ages'] or c['staleQuoteIds'] != e['stale'] or c['status'] != e['status']
                           or c['maxQuoteAgeMs'] != max(e['ages'])
                           or [{'latencyMs': s['latencyMs'], 'staleQuoteIds': s['staleQuoteIds']} for s in c['latencySensitivity']]
                           != e['sensitivity']
                           or any(s['eligible'] != (not s['staleQuoteIds']) for s in c['latencySensitivity']))
        expected_amount = exact(c['executedStartNotional'])
        for i, leg in enumerate(c['legs']):
            chain += (leg['from'], leg['to']) != (path[i], path[i + 1])
            chain += exact(leg['inputAmount']) != expected_amount
            expected_amount = exact(leg['outputAmount'])
        chain += bool(c['legs']) and exact(c['legs'][-1]['outputAmount']) != exact(c['finalAmount'])
    statuses = [e['status'] for e in want.values()]
    classification += (out['opportunityCount'] != statuses.count('opportunity')
                       or out['staleRejectionCount'] != statuses.count('rejected_stale_quote'))
    return economics, enumeration, classification, chain


def opportunity_cycle(out):
    return next((c for c in out.get('cycles', []) if c['status'] == 'opportunity'), None)


def mutate(base, mutation):
    data = copy.deepcopy(base)
    quote = {q['id']: q for q in data['quotes']}
    if mutation == 'fee-at-100-percent':
        quote['eurusd']['feeBps'] = '10000'
    elif mutation == 'non-positive-bid':
        quote['gbpusd']['bid'] = '0'
    elif mutation == 'crossed-quote':
        quote['eurgbp']['bid'] = '0.77'
    elif mutation == 'start-currency-not-quoted':
        data['startCurrency'] = 'CHF'
    else:
        raise RuntimeError(f'GF-M62: undeclared refusal {mutation}')
    return data


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    inputs = cases_of(spec, set(protocol['population']['caseIds']))
    base = inputs[grid['base']]
    executions = [(inputs[name], observed[name]) for name in protocol['population']['caseIds'] if computed(observed[name])]
    reference = list(executions)

    def execute(data):
        out = run(data)
        if computed(out):
            executions.append((data, out))
        return out

    for latency in grid['latencyMs']:
        data = copy.deepcopy(base)
        data['latencyMs'] = latency
        execute(data)
    fee_runs = []
    for fee in grid['uniformFeeBps']:
        data = copy.deepcopy(base)
        for q in data['quotes']:
            q['feeBps'] = fee
        fee_runs.append((fee, execute(data)))
    for value in grid['minNetBpsValues']:
        data = copy.deepcopy(base)
        data['minNetBps'] = value
        execute(data)
    data = copy.deepcopy(base)
    data['latencyScenariosMs'] = grid['latencyScenariosMs']
    data['partialFillScenarios'] = grid['partialFillScenarios']
    execute(data)

    refusals = 0
    no_inverse = observed['no-inverse-synthesis']
    refusals += no_inverse.get('errorCode') != 'NO_SUPPORTED_CYCLE' or computed(no_inverse)
    for refusal in grid['refusals']:
        out = run(mutate(base, refusal['id']))
        refusals += out.get('errorCode') != refusal['expectedErrorCode'] or computed(out)

    economics = enumeration = classification = chain = 0
    for data, out in executions:
        e, n, c, l = compare(data, out)
        economics, enumeration, classification, chain = economics + e, enumeration + n, classification + c, chain + l

    path = ('USD', 'EUR', 'GBP', 'USD')
    monotonicity = 0
    for (_, low), (_, high) in zip(fee_runs, fee_runs[1:]):
        low_c = next(c for c in low['cycles'] if tuple(c['path']) == path)
        high_c = next(c for c in high['cycles'] if tuple(c['path']) == path)
        monotonicity += exact(high_c['netBps']) >= exact(low_c['netBps'])
        monotonicity += high_c['status'] == 'opportunity' and low_c['status'] != 'opportunity'
    breakeven = max((Fraction(fee) for fee, out in fee_runs
                     if any(tuple(c['path']) == path and c['status'] == 'opportunity' for c in out['cycles'])), default=None)

    opportunities = [c for _, out in reference for c in out['cycles'] if c['status'] == 'opportunity']
    headroom_cycle = opportunity_cycle(observed[grid['base']])
    legs = sum(len(c['legs']) for _, out in executions for c in out['cycles'])
    cycles = sum(len(out['cycles']) for _, out in executions)
    return [
        metric('cycle-economics-mismatch-count', economics, 'fields', cycles),
        metric('cycle-enumeration-mismatch-count', enumeration, 'executions', len(executions)),
        metric('classification-mismatch-count', classification, 'cycles', cycles),
        metric('leg-chain-violation-count', chain, 'legs', legs),
        metric('fee-monotonicity-violation-count', monotonicity, 'grid steps', len(fee_runs) - 1),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals']) + 1),
        metric('reference-opportunity-count', sum(out['opportunityCount'] for _, out in reference), 'cycles', len(reference)),
        metric('reference-max-net-bps', float(max(exact(c['netBps']) for c in opportunities)), 'basis points', len(opportunities)),
        metric('opportunity-latency-headroom', base['maxQuoteAgeMs'] - headroom_cycle['maxQuoteAgeMs'], 'milliseconds'),
        metric('opportunity-breakeven-fee-grid-bps', float(breakeven), 'basis points', len(fee_runs)),
        unavailable('market-opportunity-rate', 'ratio'),
        unavailable('market-net-after-cost-margin', 'basis points'),
        unavailable('market-delay-sensitivity', 'milliseconds'),
    ]
