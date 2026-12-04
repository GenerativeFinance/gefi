"""GF-M58 two-asset spread replay with strictly-prior rolling hedge fits and delayed fills.

Bounded numerical slice. At decision bar t the hedge ratio, intercept and
residual scale are fitted on bars [t-L, t-1] only; the current close enters
only the z-score being decided on, and fills occur `fillDelayBars` (>= 1) later.
A formation-window Engle-Granger residual Dickey-Fuller statistic is reported
against a caller-declared critical value; the same diagnostic on unrelated
control pairs gives a false-discovery indicator. No critical value is invented.
"""
import math
from .reference_common import fields, identity, metadata, blocked, integer, NumericalError
from .strategy_common import series, bounded, index_range, ols, mean_se, cumulative, max_drawdown

VERSION = 'pairs-trading-1.0.0'


def rolling_fit(y, x, t, lookback):
    """OLS y = a + b x on bars [t-lookback, t-1]; residual sample std. None if degenerate."""
    if t < lookback:
        return None
    ys, xs = y[t - lookback:t], x[t - lookback:t]
    fit = ols(xs, ys)
    if fit is None:
        return None
    resid = [v - fit['intercept'] - fit['slope'] * u for u, v in zip(xs, ys)]
    sd = math.sqrt(sum(e * e for e in resid) / (lookback - 2)) if lookback > 2 else 0.0
    if sd <= 1e-12:
        return None
    return {'intercept': fit['intercept'], 'beta': fit['slope'], 'residualStd': sd}


def zscore(y, x, t, fit):
    return (y[t] - fit['intercept'] - fit['beta'] * x[t]) / fit['residualStd']


def dickey_fuller(residuals):
    """No-constant DF regression d e_t = g e_{t-1}; returns the t-statistic of g."""
    lag, diff = residuals[:-1], [b - a for a, b in zip(residuals, residuals[1:])]
    sxx = sum(v * v for v in lag)
    if len(lag) < 3 or sxx <= 1e-300:
        return None
    g = sum(a * b for a, b in zip(lag, diff)) / sxx
    s2 = sum((b - g * a) ** 2 for a, b in zip(lag, diff)) / (len(lag) - 1)
    if s2 <= 0:
        return None
    return g / math.sqrt(s2 / sxx)


def engle_granger(y, x, start, end):
    fit = ols(x[start:end], y[start:end])
    if fit is None:
        return None, None
    resid = [y[i] - fit['intercept'] - fit['slope'] * x[i] for i in range(start, end)]
    return fit, dickey_fuller(resid)


def replay(y, x, lookback, start, end, entry, exit_, stop, delay, cost):
    """Decisions on bars [start, end-delay); positions force-closed at end-1."""
    position, locked, entry_fill = 0, None, None
    trades, bar_pnl, betas, held = [], [0.0] * (end - start), [], 0
    pending = []  # (fill_bar, target_position, beta_at_decision, reason)
    stopped = False
    for t in range(start, end):
        # Mark the open position over (t-1, t] before any fill at t changes it.
        if t > start and position != 0 and entry_fill is not None and t > entry_fill:
            bar_pnl[t - start] += position * ((y[t] - y[t - 1]) - locked * (x[t] - x[t - 1]))
        # Execute fills due at this bar (decided `delay` bars earlier).
        for fill in [p for p in pending if p[0] == t]:
            pending.remove(fill)
            _, target, beta, reason = fill
            if position != 0 and target != position:
                gross = abs(y[t]) + abs(locked * x[t])
                trades[-1].update(exitBar=t, exitReason=reason, exitCost=cost * gross)
                bar_pnl[t - start] -= cost * gross
                position, locked = 0, None
            if target != 0 and position == 0:
                gross = abs(y[t]) + abs(beta * x[t])
                position, locked, entry_fill = target, beta, t
                trades.append({'decisionBar': t - delay, 'entryBar': t, 'direction': 'long_spread' if target > 0 else 'short_spread',
                               'hedgeRatio': beta, 'entryGrossNotional': gross, 'entryCost': cost * gross})
                bar_pnl[t - start] -= cost * gross
        if position != 0:
            held += 1
        if t >= end - delay or any(True for _ in pending):
            continue
        fit = rolling_fit(y, x, t, lookback)
        if fit is None:
            continue
        betas.append(fit['beta'])
        z = zscore(y, x, t, fit)
        if position == 0:
            if stopped and abs(z) >= entry:
                continue
            stopped = False
            if z >= entry and abs(z) < stop:
                pending.append((t + delay, -1, fit['beta'], 'entry'))
            elif z <= -entry and abs(z) < stop:
                pending.append((t + delay, 1, fit['beta'], 'entry'))
        elif abs(z) >= stop:
            pending.append((t + delay, 0, fit['beta'], 'stop'))
            stopped = True
        elif abs(z) <= exit_:
            pending.append((t + delay, 0, fit['beta'], 'exit'))
    if position != 0:
        t = end - 1
        gross = abs(y[t]) + abs(locked * x[t])
        trades[-1].update(exitBar=t, exitReason='forced_end_of_evaluation', exitCost=cost * gross)
        bar_pnl[-1] -= cost * gross
    for tr in trades:
        lo, hi = tr['entryBar'], tr['exitBar']
        sign = 1 if tr['direction'] == 'long_spread' else -1
        gross = sign * ((y[hi] - y[lo]) - tr['hedgeRatio'] * (x[hi] - x[lo]))
        tr['grossPnl'] = gross
        tr['netPnl'] = gross - tr['entryCost'] - tr['exitCost']
        tr['netReturnOnEntryGross'] = tr['netPnl'] / tr['entryGrossNotional']
        tr['barsHeld'] = hi - lo
    return trades, bar_pnl, betas, held


def pairs_trading(c):
    fields(c, 'y x formation evaluation lookbackBars thresholds fillDelayBars costPerUnitGross adfCriticalValue controlPairs requestedAssurance', 'pairsTrading')
    meta = metadata(c, 'GF-M58', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    y = series(c['y'], 'y', positive=True, minimum=10)
    x = series(c['x'], 'x', positive=True, minimum=10)
    n = len(y)
    if len(x) != n:
        raise NumericalError('SERIES_DIMENSION', 'x')
    f0, f1 = index_range(c['formation'], n, 'formation')
    e0, e1 = index_range(c['evaluation'], n, 'evaluation')
    if e0 < f1:
        raise NumericalError('EVALUATION_BEFORE_FORMATION_END', 'evaluation')
    lookback = integer(c['lookbackBars'], 5, 1000, 'lookbackBars')
    if e0 < lookback:
        raise NumericalError('INSUFFICIENT_HISTORY', 'evaluation.start')
    fields(c['thresholds'], 'entryZ exitZ stopZ', 'thresholds')
    entry = bounded(c['thresholds']['entryZ'], 'thresholds.entryZ', 0, 20, open_lower=True)
    exit_ = bounded(c['thresholds']['exitZ'], 'thresholds.exitZ', 0, 20)
    stop = bounded(c['thresholds']['stopZ'], 'thresholds.stopZ', 0, 100, open_lower=True)
    if not exit_ < entry < stop:
        raise NumericalError('THRESHOLD_ORDER', 'thresholds')
    delay = integer(c['fillDelayBars'], 1, 20, 'fillDelayBars')
    cost = bounded(c['costPerUnitGross'], 'costPerUnitGross', 0, 0.1)
    critical = bounded(c['adfCriticalValue'], 'adfCriticalValue', -20, 0)
    if e1 - e0 <= delay + 1:
        raise NumericalError('EVALUATION_TOO_SHORT', 'evaluation')

    fit, adf = engle_granger(y, x, f0, f1)
    trades, pnl, betas, held = replay(y, x, lookback, e0, e1, entry, exit_, stop, delay, cost)
    reconciled = sum(t['netPnl'] for t in trades)
    assert abs(reconciled - sum(pnl)) <= 1e-9 * max(1.0, abs(reconciled)), 'trade and bar P&L must reconcile'
    controls = []
    if not isinstance(c['controlPairs'], list) or len(c['controlPairs']) > 100:
        raise NumericalError('CONTROL_COUNT', 'controlPairs')
    for cp in c['controlPairs']:
        fields(cp, 'id y x', 'controlPairs')
        cy, cx = series(cp['y'], 'controlPairs.y', positive=True, minimum=10), series(cp['x'], 'controlPairs.x', positive=True, minimum=10)
        if len(cy) != len(cx):
            raise NumericalError('SERIES_DIMENSION', 'controlPairs')
        _, stat = engle_granger(cy, cx, 0, len(cy))
        controls.append({'id': identity(cp['id'], 'controlPairs.id'), 'adfStatistic': stat,
                         'rejectsUnitRoot': stat is not None and stat < critical})
    beta_stats = mean_se(betas)
    return {**meta, 'computationStatus': 'computed_provisional',
            'units': {'pnl': 'price_units_per_one_unit_of_y', 'returns': 'fraction_of_entry_gross_notional', 'bars': 'index'},
            'timing': {'hedgeFitWindow': '[t-lookbackBars, t-1]', 'decisionClose': 't', 'fill': 't+fillDelayBars'},
            'missingValuePolicy': 'degenerate_rolling_fit_skips_decision',
            'permittedUse': 'research_replay_only_not_execution',
            'formation': {'intercept': fit and fit['intercept'], 'hedgeRatio': fit and fit['slope'], 'adfStatistic': adf,
                          'declaredCriticalValue': critical, 'rejectsUnitRoot': adf is not None and adf < critical,
                          'statistic': 'engle_granger_residual_dickey_fuller_no_constant_lag0'},
            'relationshipStability': {'decisions': len(betas), 'meanHedgeRatio': beta_stats['mean'],
                                      'hedgeRatioStd': None if beta_stats['standardError'] is None else beta_stats['standardError'] * math.sqrt(len(betas)),
                                      'minHedgeRatio': min(betas) if betas else None, 'maxHedgeRatio': max(betas) if betas else None},
            'heldOut': {'bars': e1 - e0, 'timeInPosition': held / (e1 - e0), 'trades': trades,
                        'costs': sum(t['entryCost'] + t['exitCost'] for t in trades),
                        'netPnl': reconciled, 'perBarNetPnl': mean_se(pnl), 'maxDrawdown': max_drawdown(cumulative(pnl))},
            'falseDiscovery': {'controls': controls, 'controlRejectionRate':
                               sum(cp['rejectsUnitRoot'] for cp in controls) / len(controls) if controls else None},
            'limitations': ['DF statistic is diagnostic against a caller-declared critical value; no multiple-testing correction across pairs',
                            'Close-price fills with declared delay; no queue, borrow or market-impact model',
                            'Full GF-M58 experiment not_run; complete-workload proof unsupported']}
