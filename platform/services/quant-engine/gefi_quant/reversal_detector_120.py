"""GF-M54 signal evaluation, version 1.2.0 (#166): 1.1.0 with five corrections.

- Whether a price moved far enough is decided with exact decimals. In binary, 110 * 1.1 is above 121, so a rise from 110
  to 121 was no 10 percent.
- The training base rate is given for tops and for bottoms. A signal names one of them, so its baseline is the rate of
  that direction. Both together made the baseline worse than it is.
- A training bar counts only when its outcome window ends inside its training partition. A later outcome counted as "no turn".
- The median of an even number of lead or lag values is the mean of the two middle ones.
- Trades are in the order of time. They were in the order of the supplied partitions, which changed the largest fall.

Validation, purging, features and bars without a full window are those of 1.1.0, which is called unchanged.
"""
from fractions import Fraction
from statistics import median

from .reference_common import blocked, metadata
from .reversal_detector import DIRECTIONS, purge, turning_points
from .reversal_detector_110 import reversal_detector as reversal_detector_110
from .strategy_common import cumulative, max_drawdown, mean_se

VERSION = 'reversal-detector-1.2.0'
PLACES = 10 ** 12


def _mean(values):
    return float(sum(values) / len(values)) if values else None


def _base_rate(c, parts, turns):
    """Share of training bars that are a top, and a bottom, among those whose outcome is known inside their partition."""
    ends = {p['id']: p['end'] for p in c['partitions']}
    bars = [t for p in parts if p['role'] == 'train' for t in p['bars']
            if t >= c['features']['lookbackBars'] and t + c['event']['horizonBars'] < ends[p['id']]]
    if not bars:
        return None
    return {'bars': len(bars), **{d: Fraction(sum((t, d) in turns for t in bars), len(bars)) for d in DIRECTIONS}}


def _shown(rate):
    return None if rate is None else {k: v if k == 'bars' else float(v) for k, v in rate.items()}


def reversal_detector(c):
    result = reversal_detector_110(c)  # also validates the whole request
    meta = metadata(c, 'GF-M54', VERSION)
    if result['computationStatus'] == 'blocked':
        return blocked(meta)
    if result['computationStatus'] not in ('computed_provisional', 'abstained_insufficient_data'):
        return {**result, **meta}
    event, n = c['event'], len(c['prices'])
    first, last = result['resolvedWindow']['firstBar'], result['resolvedWindow']['lastBar']
    # Decimals have at most 12 places, so whole numbers hold every price exactly.
    prices = [int(Fraction(p) * PLACES) for p in c['prices']]
    labels = turning_points(prices, Fraction(event['minimumMove']), event['priorBars'], event['horizonBars'])
    # The range of bars that 1.1.0 uses: those with a full window.
    clipped = [{**p, 'start': max(p['start'], first), 'end': min(p['end'], last + 1)} for p in c['partitions']]
    parts = purge([p for p in clipped if p['start'] < p['end']], n, event['priorBars'], event['horizonBars'], c['embargoBars'])
    turns = {(label['bar'], label['direction']) for label in labels}
    rate = _base_rate(c, parts, turns)
    if result['computationStatus'] == 'abstained_insufficient_data':
        return {**result, **meta, 'trainingBaseRate': _shown(rate)}
    test = sorted(t for p in parts if p['role'] == 'test' for t in p['bars'])
    return {**result, **meta, 'labels': labels, 'trainingBaseRate': _shown(rate), 'evaluation': _evaluation(c, prices, labels, turns, test, rate)}


def _evaluation(c, prices, labels, turns, test, rate):
    terms, regimes, n = c['evaluation'], c['regimes'], len(prices)
    threshold, cost = Fraction(terms['threshold']), Fraction(terms['costPerTrade'])
    tolerance, delay, bins = terms['matchToleranceBars'], terms['signalDelayBars'], terms['calibrationBins']
    signals = {t: (c['signals'][t]['direction'], Fraction(c['signals'][t]['probability'])) for t in test
               if c['signals'][t] is not None and t >= c['features']['lookbackBars']}
    came = {t: int((t, d) in turns) for t, (d, _) in signals.items()}
    calibration = []
    for b in range(bins):
        members = [t for t, (_, p) in signals.items() if min(int(p * bins), bins - 1) == b]
        calibration.append({'lower': b / bins, 'upper': (b + 1) / bins, 'count': len(members),
                            'meanProbability': _mean([signals[t][1] for t in members]), 'observedFrequency': _mean([Fraction(came[t]) for t in members])})

    inside = set(test)
    test_labels = [label for label in labels if label['bar'] in inside]
    found, matches, trades = set(), {}, []
    for s, (d, p) in signals.items():
        if p < threshold:
            continue
        near = [label['bar'] for label in test_labels if label['direction'] == d and abs(s - label['bar']) <= tolerance]
        matches[s] = min(near, key=lambda bar: (abs(s - bar), bar)) if near else None
        found |= {(matches[s], d)} if near else set()
        entry = s + delay
        leave = entry + c['event']['horizonBars']
        if leave >= n:
            trades.append({'signalBar': s, 'direction': d, 'status': 'incomplete_beyond_series', 'regime': regimes[s]})
            continue
        gross = (-1 if d == 'top' else 1) * Fraction(prices[leave] - prices[entry], prices[entry])
        trades.append({'signalBar': s, 'direction': d, 'status': 'complete', 'regime': regimes[s], 'entryBar': entry, 'exitBar': leave,
                       'matched': matches[s] is not None, 'grossReturn': float(gross), 'netReturn': float(gross - 2 * cost)})

    def summary(regime=None):
        events = [s for s in matches if regime in (None, regimes[s])]
        points = [label for label in test_labels if regime in (None, regimes[label['bar']])]
        hit = sum((label['bar'], label['direction']) in found for label in points)
        chosen = [t for t in trades if regime in (None, t['regime'])]
        net = [t['netReturn'] for t in chosen if t['status'] == 'complete']
        path = cumulative(net)
        return {'signals': len(events), 'turningPoints': len(points), 'precision': sum(matches[s] is not None for s in events) / len(events) if events else None,
                'recall': hit / len(points) if points else None, 'missedReversals': len(points) - hit, 'completeTrades': len(net),
                'incompleteTrades': len(chosen) - len(net), 'netReturn': mean_se(net), 'cumulativeNetReturn': path[-1] if path else 0, 'maxDrawdown': max_drawdown(path)}

    lags = sorted(s - bar for s, bar in matches.items() if bar is not None)
    return {'threshold': float(threshold), 'overall': summary(), 'byRegime': {regime: summary(regime) for regime in sorted({regimes[t] for t in test})},
            'brierScore': _mean([(p - came[t]) ** 2 for t, (_, p) in signals.items()]),
            'baselines': {'trainingBaseRateBrier': None if rate is None else _mean([(rate[d] - came[t]) ** 2 for t, (d, _) in signals.items()]),
                          'noSignal': {'signals': 0, 'recall': 0 if test_labels else None, 'missedReversals': len(test_labels), 'netReturn': 0}},
            'calibration': calibration,
            'leadLag': {'values': lags, 'median': median(lags) if lags else None, 'early': sum(v < 0 for v in lags), 'onTime': lags.count(0), 'late': sum(v > 0 for v in lags)},
            'trades': trades}
