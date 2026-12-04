"""GF-M54 reversal labelling, leakage-safe features, purged partitions and signal evaluation.

Bounded numerical slice. Turning-point labels are defined with future bars and
are only usable once confirmed; features read bars up to the decision bar only.
The module does not produce reversal predictions: it evaluates caller-supplied
probabilities against the declared event definition.
"""
from .reference_common import fields, identity, metadata, blocked, integer, NumericalError
from .strategy_common import series, bounded, index_range, mean_se, cumulative, max_drawdown

VERSION = 'reversal-detector-1.0.0'
DIRECTIONS = ('top', 'bottom')


def turning_points(prices, minimum_move, prior_bars, horizon):
    """Confirmed tops/bottoms under the declared event definition.

    A top at i is a strict new high over the prior `prior_bars` bars, followed
    within `horizon` bars by a close at or below prices[i]*(1-minimum_move)
    with no higher close before that confirmation. Bottoms are symmetric.
    Each label records the turning bar, the confirmation bar (first bar at
    which the label is knowable) and the full target window it reads.
    """
    labels = []
    n = len(prices)
    for i in range(prior_bars, n):
        before = prices[i - prior_bars:i]
        for direction in DIRECTIONS:
            if direction == 'top' and not prices[i] > max(before):
                continue
            if direction == 'bottom' and not prices[i] < min(before):
                continue
            for j in range(i + 1, min(n, i + horizon + 1)):
                p = prices[j]
                if direction == 'top':
                    if p > prices[i]:
                        break
                    if p <= prices[i] * (1 - minimum_move):
                        labels.append({'bar': i, 'direction': direction, 'confirmationBar': j,
                                       'targetWindow': [i - prior_bars, i + horizon]})
                        break
                else:
                    if p < prices[i]:
                        break
                    if p >= prices[i] * (1 + minimum_move):
                        labels.append({'bar': i, 'direction': direction, 'confirmationBar': j,
                                       'targetWindow': [i - prior_bars, i + horizon]})
                        break
    return labels


def features_at(prices, t, lookback):
    """Contemporaneous features from prices[t-lookback .. t] only; None = abstain."""
    if t < lookback:
        return None
    window = prices[t - lookback:t + 1]
    half = lookback // 2
    high, low = max(window), min(window)
    recent = prices[t] / prices[t - half] - 1 if half else 0.0
    earlier = prices[t - half] / prices[t - lookback] - 1 if half else 0.0
    return {'lookbackReturn': prices[t] / prices[t - lookback] - 1,
            'distanceFromHigh': prices[t] / high - 1,
            'distanceFromLow': prices[t] / low - 1,
            'momentumChange': recent - earlier}


def leakage_trap(prices, lookback):
    """Recompute every feature on the series truncated at its decision bar.

    Any feature that changes when future bars are removed reads future data.
    Returns the list of offending bars (empty when separation holds).
    """
    return [t for t in range(len(prices))
            if features_at(prices[:t + 1], t, lookback) != features_at(prices, t, lookback)]


def purge(partitions, n, prior_bars, horizon, embargo):
    """Chronological partitions with label-window purging and a post-test embargo.

    A bar's target window is [t-prior_bars, t+horizon]. Training bars whose
    target window intersects the target window of any test bar are purged;
    training bars within `embargo` bars after a test partition are embargoed.
    Overlapping partition ranges are rejected.
    """
    spans = []
    for p in partitions:
        if not isinstance(p, dict) or set(p) != {'id', 'role', 'start', 'end'} or p['role'] not in ('train', 'test'):
            raise NumericalError('INPUT_FIELDS', 'partitions')
        start, end = index_range(p, n, 'partitions')
        spans.append((identity(p['id'], 'partitions.id'), p['role'], start, end))
    if len({s[0] for s in spans}) != len(spans):
        raise NumericalError('DUPLICATE_ID', 'partitions.id')
    ordered = sorted(spans, key=lambda s: s[2])
    for a, b in zip(ordered, ordered[1:]):
        if b[2] < a[3]:
            raise NumericalError('PARTITION_OVERLAP', 'partitions')
    if not any(s[1] == 'test' for s in spans) or not any(s[1] == 'train' for s in spans):
        raise NumericalError('PARTITION_ROLES', 'partitions')
    tests = [(s[2], s[3]) for s in spans if s[1] == 'test']
    result = []
    for pid, role, start, end in spans:
        kept, purged, embargoed = [], [], []
        for t in range(start, end):
            if role == 'train':
                lo, hi = t - prior_bars, t + horizon
                if any(hi >= ts - prior_bars and lo <= te - 1 + horizon for ts, te in tests):
                    purged.append(t)
                    continue
                if any(te <= t < te + embargo for ts, te in tests):
                    embargoed.append(t)
                    continue
            kept.append(t)
        result.append({'id': pid, 'role': role, 'start': start, 'end': end, 'bars': kept,
                       'purgedBars': len(purged), 'embargoedBars': len(embargoed)})
    return result


def overlapping_target_windows(parts, prior_bars, horizon):
    """Count retained training bars whose target window intersects a test bar's window (must be 0)."""
    unions = [(min(p['bars']) - prior_bars, max(p['bars']) + horizon) for p in parts if p['role'] == 'test' and p['bars']]
    return sum(1 for p in parts if p['role'] == 'train' for t in p['bars']
               if any(t + horizon >= lo and t - prior_bars <= hi for lo, hi in unions))


def _signals(raw, n):
    if not isinstance(raw, list) or len(raw) != n:
        raise NumericalError('SIGNAL_DIMENSION', 'signals')
    out = []
    for value in raw:
        if value is None:
            out.append(None)
            continue
        fields(value, 'direction probability', 'signals')
        if value['direction'] not in DIRECTIONS:
            raise NumericalError('SIGNAL_DIRECTION', 'signals.direction')
        out.append((value['direction'], bounded(value['probability'], 'signals.probability', 0, 1)))
    return out


def reversal_detector(c):
    fields(c, 'prices regimes event features partitions embargoBars signals evaluation requestedAssurance', 'reversalDetector')
    meta = metadata(c, 'GF-M54', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    prices = series(c['prices'], 'prices', positive=True, minimum=8)
    n = len(prices)
    if not isinstance(c['regimes'], list) or len(c['regimes']) != n:
        raise NumericalError('REGIME_DIMENSION', 'regimes')
    regimes = [identity(r, 'regimes') for r in c['regimes']]
    fields(c['event'], 'minimumMove priorBars horizonBars', 'event')
    move = bounded(c['event']['minimumMove'], 'event.minimumMove', 0, 0.9, open_lower=True)
    prior = integer(c['event']['priorBars'], 1, 500, 'event.priorBars')
    horizon = integer(c['event']['horizonBars'], 1, 500, 'event.horizonBars')
    fields(c['features'], 'lookbackBars', 'features')
    lookback = integer(c['features']['lookbackBars'], 2, 500, 'features.lookbackBars')
    embargo = integer(c['embargoBars'], 0, 500, 'embargoBars')
    fields(c['evaluation'], 'threshold matchToleranceBars signalDelayBars costPerTrade calibrationBins', 'evaluation')
    ev = c['evaluation']
    threshold = bounded(ev['threshold'], 'evaluation.threshold', 0, 1, open_lower=True)
    tolerance = integer(ev['matchToleranceBars'], 0, 100, 'evaluation.matchToleranceBars')
    delay = integer(ev['signalDelayBars'], 0, 100, 'evaluation.signalDelayBars')
    cost = bounded(ev['costPerTrade'], 'evaluation.costPerTrade', 0, 0.1)
    bins = integer(ev['calibrationBins'], 2, 50, 'evaluation.calibrationBins')
    signals = _signals(c['signals'], n)
    if not isinstance(c['partitions'], list) or not 2 <= len(c['partitions']) <= 50:
        raise NumericalError('PARTITION_COUNT', 'partitions')

    labels = turning_points(prices, move, prior, horizon)
    by_bar = {(l['bar'], l['direction']): l for l in labels}
    feats = [features_at(prices, t, lookback) for t in range(n)]
    leaks = leakage_trap(prices, lookback)
    parts = purge(c['partitions'], n, prior, horizon, embargo)
    overlaps = overlapping_target_windows(parts, prior, horizon)
    common = {**meta, 'units': {'prices': 'caller_declared_price_units', 'bars': 'index', 'returns': 'fraction',
                                'probability': 'unitless_0_1', 'leadLag': 'bars_signal_minus_turning_point'},
              'eventDefinition': {'minimumMove': move, 'priorBars': prior, 'horizonBars': horizon,
                                  'labelUsableFrom': 'confirmationBar', 'targetWindow': '[t-priorBars, t+horizonBars]'},
              'missingValuePolicy': 'null_signal_is_abstention; bars_before_lookback_abstain',
              'permittedUse': 'research_evaluation_of_supplied_signals_only_not_a_trading_instruction',
              'separation': {'featureLeakageBars': leaks, 'overlappingTargetWindows': overlaps,
                             'labelFeatureSeparation': 'passed' if not leaks and not overlaps else 'failed'}}
    if leaks or overlaps:
        return {**common, 'computationStatus': 'failed_separation', 'evaluation': None}

    # Training base rate uses only labels confirmed inside their own training partition.
    train_bars = [(t, p['end']) for p in parts if p['role'] == 'train' for t in p['bars'] if feats[t] is not None]
    train_pos = sum(1 for t, end in train_bars for d in DIRECTIONS
                    if (t, d) in by_bar and by_bar[(t, d)]['confirmationBar'] < end)
    base_rate = train_pos / len(train_bars) if train_bars else None

    test = [t for p in parts if p['role'] == 'test' for t in p['bars']]
    test_set = set(test)
    abstained = [t for t in test if feats[t] is None or signals[t] is None]
    scored = [t for t in test if feats[t] is not None and signals[t] is not None]
    if not scored:
        return {**common, 'computationStatus': 'abstained_insufficient_data', 'abstainedBars': len(abstained),
                'trainingBaseRate': base_rate, 'evaluation': None}

    def target(t, d):
        return 1 if (t, d) in by_bar else 0

    brier = sum((signals[t][1] - target(t, signals[t][0])) ** 2 for t in scored) / len(scored)
    baseline_brier = None if base_rate is None else sum((base_rate - target(t, signals[t][0])) ** 2 for t in scored) / len(scored)
    calibration = []
    for b in range(bins):
        lo, hi = b / bins, (b + 1) / bins
        members = [t for t in scored if lo <= signals[t][1] < hi or b == bins - 1 and signals[t][1] == 1]
        calibration.append({'lower': lo, 'upper': hi, 'count': len(members),
                            'meanProbability': sum(signals[t][1] for t in members) / len(members) if members else None,
                            'observedFrequency': sum(target(t, signals[t][0]) for t in members) / len(members) if members else None})

    events = [t for t in scored if signals[t][1] >= threshold]
    test_labels = [l for l in labels if l['bar'] in test_set]
    matched_labels, lead_lag, trades = set(), [], []
    for s in events:
        d = signals[s][0]
        candidates = [l for l in test_labels if l['direction'] == d and abs(s - l['bar']) <= tolerance]
        match = min(candidates, key=lambda l: (abs(s - l['bar']), l['bar'])) if candidates else None
        if match:
            matched_labels.add((match['bar'], d))
            lead_lag.append(s - match['bar'])
        entry, exit_ = s + delay, s + delay + horizon
        if exit_ >= n:
            trades.append({'signalBar': s, 'direction': d, 'status': 'incomplete_beyond_series', 'regime': regimes[s]})
            continue
        sign = -1 if d == 'top' else 1
        gross = sign * (prices[exit_] / prices[entry] - 1)
        trades.append({'signalBar': s, 'direction': d, 'status': 'complete', 'regime': regimes[s], 'entryBar': entry,
                       'exitBar': exit_, 'matched': match is not None, 'grossReturn': gross, 'netReturn': gross - 2 * cost})

    def summary(selected_events, selected_labels, selected_trades):
        hits = sum(1 for s in selected_events if any(abs(s - b) <= tolerance and d == signals[s][0]
                                                       for b, d in matched_labels))
        found = sum(1 for l in selected_labels if (l['bar'], l['direction']) in matched_labels)
        complete = [t['netReturn'] for t in selected_trades if t['status'] == 'complete']
        return {'signals': len(selected_events), 'turningPoints': len(selected_labels),
                'precision': hits / len(selected_events) if selected_events else None,
                'recall': found / len(selected_labels) if selected_labels else None,
                'missedReversals': len(selected_labels) - found,
                'completeTrades': len(complete), 'incompleteTrades': sum(1 for t in selected_trades if t['status'] != 'complete'),
                'netReturn': mean_se(complete), 'cumulativeNetReturn': sum(complete),
                'maxDrawdown': max_drawdown(cumulative(complete))}

    by_regime = {}
    for regime in sorted({regimes[t] for t in test}):
        by_regime[regime] = summary([s for s in events if regimes[s] == regime],
                                    [l for l in test_labels if regimes[l['bar']] == regime],
                                    [t for t in trades if t['regime'] == regime])
    lags = sorted(lead_lag)
    return {**common, 'computationStatus': 'computed_provisional', 'labels': labels,
            'partitions': [{k: v for k, v in p.items() if k != 'bars'} | {'usableBars': len(p['bars'])} for p in parts],
            'trainingBaseRate': base_rate, 'abstainedBars': len(abstained), 'scoredBars': len(scored),
            'evaluation': {'threshold': threshold, 'overall': summary(events, test_labels, trades), 'byRegime': by_regime,
                           'brierScore': brier, 'baselines': {'trainingBaseRateBrier': baseline_brier,
                                                              'noSignal': {'signals': 0, 'recall': 0 if test_labels else None,
                                                                           'missedReversals': len(test_labels), 'netReturn': 0}},
                           'calibration': calibration,
                           'leadLag': {'values': lags, 'median': lags[len(lags) // 2] if lags else None,
                                       'early': sum(1 for v in lags if v < 0), 'onTime': sum(1 for v in lags if v == 0),
                                       'late': sum(1 for v in lags if v > 0)},
                           'trades': trades},
            'limitations': ['Evaluates supplied probabilities; no predictive model or market utility is claimed',
                            'Synthetic/caller data only; regime labels are caller-declared',
                            'Full GF-M54 experiment not_run; complete-workload proof unsupported']}
