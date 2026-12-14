"""GF-M66 L2 replay, causal feature and Hawkes measures (protocol gfm_protocols/GF-M66.json).

Every execution is recomputed here from its input under the declared conventions of
l2-replay-imbalance-hawkes-1.0.0: a sequence-policy book replay with its diagnostics, sample status and exact book
features at each observation cutoff, labels, forecasts and mean squared errors, and the exponential Hawkes
log-likelihood by a direct double sum. The engine's output is compared against that recomputation, never trusted.
Causality is tested by removing every message after a row's cutoff and requiring the row to be unchanged. The
population is hand-built synthetic books: nothing here measures a market, a predictive edge, a latency or a
throughput.
"""
import copy
from fractions import Fraction
import math

from gfm_experiments import metric, unavailable, cases_of

FEATURES = ('bestBid', 'bestAsk', 'mid', 'spread', 'imbalance', 'microprice')
PRICE_LINEAR = ('bestBid', 'bestAsk', 'mid', 'spread', 'microprice')
DIAGNOSTICS = ('applied', 'duplicates', 'outOfOrder', 'gaps', 'missingMessages', 'snapshots')


def computed(out):
    return out.get('computationStatus') == 'computed_provisional'


def decimal_text(value):
    """A non-negative terminating Fraction as a decimal string of at most 12 places."""
    whole, frac = divmod(value, 1)
    if value < 0 or (frac * 10 ** 12).denominator != 1:
        raise RuntimeError('GF-M66: grid value is not a non-negative decimal with at most 12 places')
    digits = f'{int(frac * 10 ** 12):012d}'.rstrip('0')
    return f'{whole}.{digits}' if digits else f'{whole}'


def exact(entry):
    """The exact rational of a {'exact', 'value'} number; None when the entry is malformed."""
    try:
        return Fraction(int(entry['exact']['numerator']), int(entry['exact']['denominator']))
    except (KeyError, TypeError, ValueError, ZeroDivisionError):
        return None


def same_number(entry, expected):
    value = exact(entry) if isinstance(entry, dict) else None
    return value == expected and entry.get('value') == float(expected)


def book_at(messages, until=None):
    """Independent replay in arrival order: (book, reliable, counts)."""
    bids, asks = {}, {}
    seen, next_seq, reliable = set(), None, False
    counts = dict.fromkeys(DIAGNOSTICS, 0)
    for m in messages:
        if until is not None and m['timestampNs'] > until:
            continue
        seq = m['seq']
        if seq in seen:
            counts['duplicates'] += 1
            continue
        if m['type'] == 'snapshot':
            bids = {Fraction(level['price']): level['size'] for level in m['bids']}
            asks = {Fraction(level['price']): level['size'] for level in m['asks']}
            seen.add(seq)
            next_seq, reliable = seq + 1, True
            counts['snapshots'] += 1
            counts['applied'] += 1
            continue
        if next_seq is not None and seq < next_seq:
            counts['outOfOrder'] += 1
            reliable = False
            continue
        if next_seq is not None and seq > next_seq:
            counts['gaps'] += 1
            counts['missingMessages'] += seq - next_seq
            reliable = False
        if m['type'] == 'level':
            side = bids if m['side'] == 'bid' else asks
            price = Fraction(m['price'])
            if m['size'] == 0:
                side.pop(price, None)
            else:
                side[price] = m['size']
        seen.add(seq)
        next_seq = seq + 1
        counts['applied'] += 1
    return (bids, asks), reliable, counts


def crossed(book):
    bids, asks = book
    return bool(bids and asks and max(bids) >= min(asks))


def book_features(book, depth):
    bids = sorted(book[0].items(), reverse=True)[:depth]
    asks = sorted(book[1].items())[:depth]
    if not bids or not asks:
        return None
    bid_size, ask_size = sum(s for _, s in bids), sum(s for _, s in asks)
    (bb, bq), (ba, aq) = bids[0], asks[0]
    return {'bestBid': bb, 'bestAsk': ba, 'mid': (bb + ba) / 2, 'spread': ba - bb,
            'imbalance': Fraction(bid_size - ask_size, bid_size + ask_size), 'microprice': (bb * aq + ba * bq) / (aq + bq)}


def expected_signal(data):
    """Per delay: rows (status, cutoff, features, label) and the aggregate errors, all exact."""
    depth, horizon = data['depthLevels'], data['labelHorizonNs']
    coefficient = Fraction(data['forecastCoefficient'])
    result = []
    for delay in data['observationDelaysNs']:
        rows, model_sq, zero_sq, labelled = [], Fraction(0), Fraction(0), 0
        for t in data['sampleTimesNs']:
            cutoff = t - delay
            if cutoff < 0:
                rows.append({'status': 'no_observation_before_delay', 'cutoff': None})
                continue
            book, reliable, _ = book_at(data['messages'], cutoff)
            f = book_features(book, depth)
            status = ('unreliable_book_awaiting_snapshot' if not reliable else 'crossed_book_suppressed' if crossed(book)
                      else 'one_sided_book' if f is None else 'emitted')
            row = {'status': status, 'cutoff': cutoff}
            if status == 'emitted':
                row['features'] = f
                later, later_ok, _ = book_at(data['messages'], t + horizon)
                lf = book_features(later, depth)
                if later_ok and not crossed(later) and lf is not None:
                    change, forecast = lf['mid'] - f['mid'], coefficient * f['imbalance']
                    row['label'] = (change, forecast)
                    model_sq += (change - forecast) ** 2
                    zero_sq += change ** 2
                    labelled += 1
                else:
                    row['label'] = None
            rows.append(row)
        result.append({'delay': delay, 'rows': rows, 'labelled': labelled,
                       'emitted': sum(r['status'] == 'emitted' for r in rows),
                       'mse': model_sq / labelled if labelled else None, 'zero': zero_sq / labelled if labelled else None})
    return result


def compare(data, out):
    """Mismatch counts (diagnostics, features, labels) of one computed execution against the recomputation."""
    counts = {'diagnostics': 0, 'features': 0, 'labels': 0}
    book, reliable, diag = book_at(data['messages'])
    reported = out.get('replayDiagnostics') or {}
    counts['diagnostics'] += sum(reported.get(k) != v for k, v in diag.items())
    counts['diagnostics'] += reported.get('finalBookReliable') != reliable
    counts['diagnostics'] += reported.get('finalBookCrossed') != crossed(book)
    counts['diagnostics'] += reported.get('messagesReceived') != len(data['messages'])
    expected = expected_signal(data)
    got = out.get('signalByDelay') or []
    if len(got) != len(expected):
        counts['features'] += 1 + abs(len(got) - len(expected))
    for e, g in zip(expected, got):
        counts['labels'] += g.get('observationDelayNs') != e['delay']
        counts['labels'] += g.get('emittedCount') != e['emitted']
        counts['labels'] += g.get('labelledCount') != e['labelled']
        for key, value in (('meanSquaredError', e['mse']), ('zeroForecastMeanSquaredError', e['zero'])):
            counts['labels'] += (g.get(key) is not None) if value is None else not same_number(g.get(key), value)
        rows = g.get('samples') or []
        if len(rows) != len(e['rows']):
            counts['features'] += 1 + abs(len(rows) - len(e['rows']))
        for t, er, gr in zip(data['sampleTimesNs'], e['rows'], rows):
            counts['features'] += gr.get('sampleTimeNs') != t
            counts['features'] += gr.get('status') != er['status']
            counts['features'] += gr.get('observationCutoffNs') != er['cutoff']
            if er['status'] != 'emitted':
                counts['features'] += any(k in gr for k in FEATURES + ('label',))
                continue
            counts['features'] += sum(not same_number(gr.get(k), v) for k, v in er['features'].items())
            label = gr.get('label')
            if er['label'] is None:
                counts['labels'] += label is not None
                continue
            if not isinstance(label, dict):
                counts['labels'] += 1
                continue
            counts['labels'] += label.get('horizonNs') != data['labelHorizonNs']
            counts['labels'] += not same_number(label.get('midChange'), er['label'][0])
            counts['labels'] += not same_number(label.get('forecast'), er['label'][1])
    return counts


def close(actual, expected, relative=1e-9):
    return type(actual) in (int, float) and math.isfinite(actual) and abs(actual - expected) <= relative * max(1.0, abs(expected))


def hawkes_mismatches(data, out):
    h = data['hawkes']
    got = out.get('hawkes') or {}
    mu, alpha, beta = (float(Fraction(h[k])) for k in ('mu', 'alpha', 'beta'))
    start, end, unit = h['windowStartNs'], h['windowEndNs'], h['timeUnitNs']
    times = sorted((m['timestampNs'] - start) / unit for m in data['messages']
                   if m['type'] == 'trade' and start <= m['timestampNs'] <= end)
    length = (end - start) / unit
    log_sum = 0.0
    for i, t in enumerate(times):
        log_sum += math.log(mu + alpha * sum(math.exp(-beta * (t - s)) for s in times[:i]))
    loglik = log_sum - mu * length - alpha / beta * sum(1 - math.exp(-beta * (length - t)) for t in times)
    rate = len(times) / length
    poisson = len(times) * math.log(rate) - rate * length if times else 0.0
    samples = [(t, mu + alpha * sum(math.exp(-beta * ((t - start) / unit - s)) for s in times if s < (t - start) / unit))
               for t in data['sampleTimesNs'] if start <= t <= end]
    n = (got.get('eventCount') != len(times)) + (got.get('timeUnitNs') != unit)
    n += (got.get('stationary') is not (alpha / beta < 1)) + (got.get('parameterSource') != 'supplied_not_estimated')
    n += not close(got.get('branchingRatio'), alpha / beta)
    n += not close(got.get('logLikelihood'), loglik)
    n += not close(got.get('poissonMleRate'), rate)
    n += not close(got.get('poissonLogLikelihood'), poisson)
    reported = got.get('intensityAtSamples') or []
    n += [r.get('sampleTimeNs') for r in reported] != [t for t, _ in samples]
    n += sum(not close(r.get('intensity'), value) for r, (_, value) in zip(reported, samples))
    return n, (got.get('logLikelihood') or 0.0) - (got.get('poissonLogLikelihood') or 0.0)


def rewrite_messages(data, price=None, size=None, shift=0):
    data = copy.deepcopy(data)
    for m in data['messages']:
        m['timestampNs'] += shift
        levels = [m] if m['type'] == 'level' else (m['bids'] + m['asks']) if m['type'] == 'snapshot' else []
        for level in levels:
            if price is not None:
                level['price'] = decimal_text(Fraction(level['price']) * price)
            if size is not None:
                level['size'] = level['size'] * size
    if price is not None:
        data['forecastCoefficient'] = decimal_text(Fraction(data['forecastCoefficient']) * price)
    data['sampleTimesNs'] = [t + shift for t in data['sampleTimesNs']]
    return data


def arrival(data, name):
    data = copy.deepcopy(data)
    messages = data['messages']
    if name == 'duplicate-every-message':
        data['messages'] = [copy.deepcopy(m) for m in messages for _ in range(2)]
    elif name in ('drop-seq-3', 'late-recovery-snapshot'):
        data['messages'] = [m for m in messages if m['seq'] != 3]
        if name == 'late-recovery-snapshot':
            data['messages'].append({'seq': 10, 'timestampNs': 330, 'type': 'snapshot',
                                     'bids': [{'price': '100', 'size': 30}], 'asks': [{'price': '102', 'size': 10}]})
    elif name == 'swap-seq-3-and-4':
        i, j = next(i for i, m in enumerate(messages) if m['seq'] == 3), next(i for i, m in enumerate(messages) if m['seq'] == 4)
        messages[i], messages[j] = messages[j], messages[i]
    elif name == 'duplicate-snapshot':
        messages.append(copy.deepcopy(next(m for m in messages if m['seq'] == 1)))
    else:
        raise RuntimeError(f'GF-M66: undeclared arrival mutation {name}')
    return data


def refusal(base, name):
    data = copy.deepcopy(base)
    level = next(m for m in data['messages'] if m['seq'] == 2)
    window = {'mu': '1', 'alpha': '0.5', 'beta': '1', 'windowStartNs': 0, 'windowEndNs': 1000, 'timeUnitNs': 100}
    if name == 'empty-messages':
        data['messages'] = []
    elif name == 'unknown-book-side':
        level['side'] = 'mid'
    elif name == 'zero-level-price':
        level['price'] = '0'
    elif name == 'duplicate-snapshot-price':
        snapshot = next(m for m in data['messages'] if m['type'] == 'snapshot')
        snapshot['bids'] = snapshot['bids'] + [copy.deepcopy(snapshot['bids'][0])]
    elif name == 'unknown-message-type':
        next(m for m in data['messages'] if m['seq'] == 5)['type'] = 'cancel'
    elif name == 'repeated-sample-time':
        data['sampleTimesNs'] = [250, 250]
    elif name == 'too-many-delays':
        data['observationDelaysNs'] = [0] * 17
    elif name == 'no-sample-times':
        data['sampleTimesNs'] = []
    elif name == 'zero-depth':
        data['depthLevels'] = 0
    elif name == 'exponent-coefficient':
        data['forecastCoefficient'] = '1e3'
    elif name == 'negative-hawkes-alpha':
        data['hawkes'] = {**window, 'alpha': '-0.5'}
    elif name == 'empty-hawkes-window':
        data['hawkes'] = {**window, 'windowStartNs': 500, 'windowEndNs': 500}
    elif name == 'extra-field':
        data['latencyBudgetNs'] = 1000
    elif name == 'unknown-assurance':
        data['requestedAssurance'] = 'best_effort'
    elif name == 'proof-required':
        data['requestedAssurance'] = 'proof_required'
    else:
        raise RuntimeError(f'GF-M66: undeclared refusal {name}')
    return data


def rows_of(out):
    return [row for block in out['signalByDelay'] for row in block['samples']]


def invariance(reference, out, price=Fraction(1), shift=0):
    """Mismatches of a scaled, shifted or duplicated execution against the dense execution."""
    if not (computed(reference) and computed(out)):
        return 1
    n = 0
    for a_block, b_block in zip(reference['signalByDelay'], out['signalByDelay']):
        for key, power in (('meanSquaredError', 2), ('zeroForecastMeanSquaredError', 2)):
            a, b = a_block.get(key), b_block.get(key)
            n += (a is None) != (b is None) or (a is not None and exact(b) != exact(a) * price ** power)
        n += (a_block['emittedCount'], a_block['labelledCount']) != (b_block['emittedCount'], b_block['labelledCount'])
    for a, b in zip(rows_of(reference), rows_of(out)):
        n += b['sampleTimeNs'] != a['sampleTimeNs'] + shift
        if shift and a['status'] == 'no_observation_before_delay':
            n += b['status'] != 'unreliable_book_awaiting_snapshot' or any(k in b for k in FEATURES)
            continue
        n += b['status'] != a['status']
        n += b.get('observationCutoffNs') != (None if a.get('observationCutoffNs') is None else a['observationCutoffNs'] + shift)
        if a['status'] != 'emitted' or b['status'] != 'emitted':
            continue
        n += exact(b['imbalance']) != exact(a['imbalance'])
        n += sum(exact(b[k]) != exact(a[k]) * price for k in PRICE_LINEAR)
        if (a.get('label') is None) != (b.get('label') is None):
            n += 1
        elif a.get('label') is not None:
            n += sum(exact(b['label'][k]) != exact(a['label'][k]) * price for k in ('midChange', 'forecast'))
    n += len(rows_of(reference)) != len(rows_of(out))
    return n


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    inputs = cases_of(spec, set(protocol['population']['caseIds']))
    executions = [(inputs[name], observed[name]) for name in protocol['population']['caseIds'] if computed(observed[name])]
    base = inputs[grid['base']]

    def execute(data):
        out = run(data)
        if computed(out):
            executions.append((data, out))
        return out

    dense_input = {**copy.deepcopy(base), 'observationDelaysNs': list(grid['dense']['observationDelaysNs']),
                   'sampleTimesNs': list(grid['dense']['sampleTimesNs'])}
    dense = execute(dense_input)
    for depth in grid['deepSnapshot']['depthLevels']:
        data = copy.deepcopy(dense_input)
        snapshot = next(m for m in data['messages'] if m['seq'] == 1)
        snapshot.update(bids=copy.deepcopy(grid['deepSnapshot']['bids']), asks=copy.deepcopy(grid['deepSnapshot']['asks']))
        data['depthLevels'] = depth
        execute(data)
    unreliable_rows, invariant, invariance_runs = 0, 0, 0
    for item in grid['arrivalMutations']:
        out = execute(arrival(dense_input, item['id']))
        if computed(out):
            unreliable_rows += sum(r['status'] == 'unreliable_book_awaiting_snapshot' for r in rows_of(out))
        if item['id'].startswith('duplicate-'):
            invariant += invariance(dense, out)
            invariance_runs += 1
    for k in grid['priceScales']:
        invariant += invariance(dense, execute(rewrite_messages(dense_input, price=Fraction(k))), price=Fraction(k))
        invariance_runs += 1
    for k in grid['sizeScales']:
        invariant += invariance(dense, execute(rewrite_messages(dense_input, size=k)))
        invariance_runs += 1
    for s in grid['timeShifts']:
        invariant += invariance(dense, execute(rewrite_messages(dense_input, shift=s)), shift=s)
        invariance_runs += 1

    spec_h = grid['hawkes']
    trades = [{'seq': 6 + i, 'timestampNs': t, 'type': 'trade'} for i, t in enumerate(spec_h['appendedTrades'])]
    hawkes_mismatch, hawkes_gap = 0, None
    for params in spec_h['parameters']:
        data = {**copy.deepcopy(base), 'messages': copy.deepcopy(base['messages']) + copy.deepcopy(trades),
                'sampleTimesNs': list(spec_h['sampleTimesNs']),
                'hawkes': {**params, 'windowStartNs': spec_h['windowStartNs'], 'windowEndNs': spec_h['windowEndNs'],
                           'timeUnitNs': spec_h['timeUnitNs']}}
        out = execute(data)
        if not computed(out):
            hawkes_mismatch += 1
            continue
        n, gap = hawkes_mismatches(data, out)
        hawkes_mismatch += n
        hawkes_gap = gap if hawkes_gap is None else hawkes_gap

    refusals = 0
    for item in grid['refusals']:
        out = run(refusal(base, item['id']))
        if item['id'] == 'proof-required':
            refusals += out.get('computationStatus') != 'blocked' or out.get('code') != item['expectedErrorCode']
        else:
            refusals += out.get('errorCode') != item['expectedErrorCode']

    totals, rows, causal, emitted_rows = {'diagnostics': 0, 'features': 0, 'labels': 0}, 0, 0, 0
    for data, out in list(executions):
        for key, value in compare(data, out).items():
            totals[key] += value
        rows += len(rows_of(out))
        for block in out['signalByDelay']:
            for row in block['samples']:
                if row.get('status') != 'emitted':
                    continue
                emitted_rows += 1
                cutoff = row['observationCutoffNs']
                truncated = {**copy.deepcopy(data), 'messages': [m for m in data['messages'] if m['timestampNs'] <= cutoff],
                             'sampleTimesNs': [row['sampleTimeNs']], 'observationDelaysNs': [block['observationDelayNs']],
                             'hawkes': None}
                again = run(truncated)
                if not computed(again):
                    causal += 1
                    continue
                twin = again['signalByDelay'][0]['samples'][0]
                causal += twin.get('status') != 'emitted' or any(twin.get(k) != row.get(k) for k in FEATURES)

    reference = observed[grid['base']]
    return [
        metric('replay-diagnostic-mismatch-count', totals['diagnostics'], 'fields', len(executions)),
        metric('feature-mismatch-count', totals['features'], 'fields', rows),
        metric('label-mismatch-count', totals['labels'], 'fields', rows),
        metric('causal-window-mismatch-count', causal, 'rows', emitted_rows),
        metric('hawkes-mismatch-count', hawkes_mismatch, 'fields', len(spec_h['parameters'])),
        metric('invariance-mismatch-count', invariant, 'fields', invariance_runs),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('dense-emitted-rows', sum(r['status'] == 'emitted' for r in rows_of(dense)) if computed(dense) else 0, 'rows'),
        metric('arrival-mutation-unreliable-rows', unreliable_rows, 'rows'),
        metric('reference-mse-delay-100', reference['signalByDelay'][1]['meanSquaredError']['value'], 'currency squared'),
        metric('hawkes-minus-poisson-log-likelihood', hawkes_gap if hawkes_gap is not None else 0.0, 'nats'),
        unavailable('market-predictive-loss', 'currency squared'),
        unavailable('market-signal-calibration', 'ratio'),
        unavailable('market-signal-decay-by-latency', 'currency squared'),
        unavailable('throughput-and-resource-use', 'events per second'),
        unavailable('queue-and-fill-model-uncertainty', 'ratio'),
    ]
