"""GF-M58 pair replay with financing 1.1.0: every decision and every amount is exact.

Version 1.0.0 fits the hedge in binary floating point. A leg whose price never moves then looks as if it moved by a
rounding error, and the replay trades on a hedge ratio made of that error. Here the prices stay the decimals that the
caller supplied: a fit without price movement, or without residuals, is recognised exactly and its bar makes no decision.
The schedule rules, the financing rules and the refusals are those of 1.0.0.
"""
import math
import re
from fractions import Fraction

from .reference_common import NumericalError, blocked, decimal, fields, identity, integer, metadata
from .strategy_common import index_range, notional

VERSION = 'pairs-financing-ledger-1.1.0'
SCALE = 10 ** 12  # supplied prices have at most 12 decimals; the locked hedge is rounded to the same step
MAX_BARS, MAX_EVALUATION_BARS, MAX_CONTROL_VALUES = 10_000, 2_000, 200_000
LEGS = ('y', 'x')
COSTS = ('transactionCost', 'slippageCost', 'borrowCost', 'fundingCost')


def text(value):
    """A terminating decimal, written out in full."""
    value = Fraction(value)
    twos = fives = 0
    rest = value.denominator
    while rest % 2 == 0:
        rest, twos = rest // 2, twos + 1
    while rest % 5 == 0:
        rest, fives = rest // 5, fives + 1
    if rest != 1:
        raise NumericalError('NON_TERMINATING_AMOUNT', 'amount')
    places = max(twos, fives)
    digits = str(abs(value.numerator) * 10 ** places // value.denominator).rjust(places + 1, '0')
    return ('-' if value < 0 else '') + (digits[:-places] + '.' + digits[-places:] if places else digits)


def bounded(value, field, lower, upper, open_lower=False):
    result = decimal(value, field)
    if result < lower or result > upper or open_lower and result == lower:
        raise NumericalError('VALUE_RANGE', field)
    return result


def prices(values, field, maximum=MAX_BARS):
    if not isinstance(values, list) or not 10 <= len(values) <= maximum:
        raise NumericalError('SERIES_LENGTH', field)
    result = [int(decimal(v, field) * SCALE) for v in values]
    if min(result) <= 0:
        raise NumericalError('NONPOSITIVE_PRICE', field)
    return result


class Sums:
    """Running integer sums, so that a window of any length costs the same."""

    def __init__(self, y, x):
        self.y, self.x = y, x
        self.rows = [(0, 0, 0, 0, 0)]
        for b, a in zip(y, x):
            last = self.rows[-1]
            self.rows.append((last[0] + b, last[1] + a, last[2] + b * b, last[3] + a * a, last[4] + a * b))

    def fit(self, start, end):
        """Least squares y = a + b x on [start, end); None when x does not move."""
        n = end - start
        sy, sx, syy, sxx, sxy = (hi - lo for hi, lo in zip(self.rows[end], self.rows[start]))
        vx, vy, cov = n * sxx - sx * sx, n * syy - sy * sy, n * sxy - sx * sy
        return None if vx == 0 else {'n': n, 'sy': sy, 'sx': sx, 'vx': vx, 'cov': cov, 'unexplained': vy * vx - cov * cov}

    def residual(self, fit, t):
        """The residual at bar t, times n * vx."""
        return (fit['n'] * self.y[t] - fit['sy']) * fit['vx'] - fit['cov'] * (fit['n'] * self.x[t] - fit['sx'])


def signed_root(sign, square):
    return math.copysign(math.sqrt(square), sign) if square else 0.0


def dickey_fuller(e):
    """The no-constant regression d e_t = g e_{t-1}: the sign and the exact square of the t statistic of g."""
    lag, diff = e[:-1], [b - a for a, b in zip(e, e[1:])]
    if len(lag) < 3:
        return None
    level, cross, move = sum(v * v for v in lag), sum(a * b for a, b in zip(lag, diff)), sum(v * v for v in diff)
    spread = level * move - cross * cross
    if spread == 0:
        return None
    return cross, Fraction(cross * cross * (len(lag) - 1), spread)


def engle_granger(sums, start, end, critical):
    fit = sums.fit(start, end)
    stat = fit and dickey_fuller([sums.residual(fit, t) for t in range(start, end)])
    slope = fit and Fraction(fit['cov'], fit['vx'])
    return {'intercept': float(Fraction(fit['sy'], fit['n'] * SCALE) - slope * Fraction(fit['sx'], fit['n'] * SCALE)) if fit else None,
            'hedgeRatio': float(slope) if fit else None,
            'adfStatistic': signed_root(*stat) if stat else None,
            'rejectsUnitRoot': bool(stat) and stat[0] < 0 and stat[1] > critical * critical}


def rounded_hedge(fit):
    """The slope at 12 decimals, half to even."""
    return Fraction(round(Fraction(fit['cov'] * SCALE, fit['vx'])), SCALE)


def decide(sums, start, end, lookback, entry, exit_, stop, delay):
    """The schedule of 1.0.0: one pending fill at a time, a locked hedge, and no entry after a stop until |z| < entryZ."""
    decisions, schedule = [], []
    position, stopped, pending = 0, False, None
    for t in range(start, end):
        if pending and pending['bar'] == t:
            if pending['target']:
                schedule.append({'decisionBar': t - delay, 'entryBar': t, 'sign': pending['target'], 'hedge': pending['hedge']})
            else:
                schedule[-1].update(exitBar=t, exitReason=pending['reason'])
            position, pending = pending['target'], None
        if t >= end - delay or pending:
            continue
        fit = sums.fit(t - lookback, t)
        if fit is None or fit['unexplained'] == 0:
            decisions.append({'bar': t, 'zScore': None, 'hedgeRatio': None,
                              'action': 'no_fit_x_constant' if fit is None else 'no_fit_no_residual'})
            continue
        gap = sums.residual(fit, t)
        square = Fraction(gap * gap * (lookback - 2), lookback * fit['vx'] * fit['unexplained'])
        hedge = rounded_hedge(fit)
        action, target, reason = 'none', None, None
        if position == 0:
            if stopped and square >= entry * entry:
                action = 'wait_after_stop'
            else:
                stopped = False
                if entry * entry <= square < stop * stop:
                    target = -1 if gap > 0 else 1
                    action = 'enter_short_spread' if gap > 0 else 'enter_long_spread'
        elif square >= stop * stop:
            action, target, reason, stopped = 'stop', 0, 'stop', True
        elif square <= exit_ * exit_:
            action, target, reason = 'exit', 0, 'exit'
        if target is not None:
            pending = {'bar': t + delay, 'target': target, 'hedge': hedge, 'reason': reason}
        decisions.append({'bar': t, 'zScore': signed_root(gap, square), 'hedgeRatio': text(hedge), 'action': action})
    if position:
        schedule[-1].update(exitBar=end - 1, exitReason='forced_end_of_evaluation')
    return decisions, schedule


def finance(price, schedule, terms, start, end, fee, slippage, max_gross):
    """The ledger of 1.0.0. One unit of y and the locked quantity of x; rates of bar t accrue over (t, t+1]."""
    rows = [dict.fromkeys(('grossPnl', *COSTS, 'turnover'), Fraction(0)) for _ in range(start, end)]
    trades = []
    for plan in schedule:
        lo, hi, reason, sign = plan['entryBar'], plan['exitBar'], plan['exitReason'], plan['sign']
        quantity = {'y': Fraction(sign), 'x': -sign * plan['hedge']}
        short = [k for k in LEGS if quantity[k] < 0]
        gross = lambda t: sum(abs(quantity[k]) * price[k][t] for k in LEGS)
        missing = lambda t: [k for k in short if not terms[k]['borrowAvailable'][t]]
        unavailable, entry_gross = missing(lo), gross(lo)
        base = {'decisionBar': plan['decisionBar'], 'entryBar': lo, 'hedgeRatio': text(plan['hedge']),
                'direction': 'long_spread' if sign > 0 else 'short_spread', 'scheduledExitBar': hi, 'scheduledExitReason': reason,
                'quantities': {k: text(quantity[k]) for k in LEGS}, 'entryGrossNotional': text(entry_gross),
                'unavailableBorrowLegs': unavailable}
        if unavailable or entry_gross > max_gross:
            trades.append({**base, 'status': 'refused_borrow' if unavailable else 'refused_exposure'})
            continue
        recalled = []
        for t in range(lo + 1, hi):
            recalled = missing(t)
            if recalled:
                hi, reason = t, 'borrow_recalled'
                break
        exit_gross = gross(hi)
        for t, notional_ in ((lo, entry_gross), (hi, exit_gross)):
            row = rows[t - start]
            row['transactionCost'] += fee * notional_
            row['slippageCost'] += slippage * notional_
            row['turnover'] += notional_
        pnl = borrow = funding = Fraction(0)
        for t in range(lo, hi):
            move = sum(quantity[k] * (price[k][t + 1] - price[k][t]) for k in LEGS)
            lent = sum(-quantity[k] * price[k][t] * terms[k]['borrowPerBar'][t] for k in short)
            funded = sum(quantity[k] * price[k][t] * terms[k]['fundingPerBar'][t] for k in LEGS if quantity[k] > 0)
            row = rows[t + 1 - start]
            row['grossPnl'] += move
            row['borrowCost'] += lent
            row['fundingCost'] += funded
            pnl, borrow, funding = pnl + move, borrow + lent, funding + funded
        net = pnl - (fee + slippage) * (entry_gross + exit_gross) - borrow - funding
        trades.append({**base, 'status': 'simulated_closed', 'exitBar': hi, 'exitReason': reason, 'recalledLegs': recalled,
                       'barsHeld': hi - lo, 'exitGrossNotional': text(exit_gross), 'entryCost': text(fee * entry_gross),
                       'exitCost': text(fee * exit_gross), 'entrySlippage': text(slippage * entry_gross),
                       'exitSlippage': text(slippage * exit_gross), 'grossPnl': text(pnl), 'borrowCost': text(borrow),
                       'fundingCost': text(funding), 'netPnl': text(net), 'netReturnOnEntryGross': float(net / entry_gross)})
    for row in rows:
        row['netPnl'] = row['grossPnl'] - sum(row[k] for k in COSTS)
    if sum(Fraction(t['netPnl']) for t in trades if t['status'] == 'simulated_closed') != sum(r['netPnl'] for r in rows):
        raise NumericalError('TRADE_BAR_RECONCILIATION', 'schedule')
    return trades, rows


def spread_of(values):
    """Exact mean and sample variance."""
    n = len(values)
    if n == 0:
        return None, None
    mean = sum(values) / n
    return mean, sum((v - mean) ** 2 for v in values) / (n - 1) if n > 1 else None


def pairs_financing(c):
    fields(c, 'currency priceConvention signal terms maxEntryGrossNotional slippageBps requestedAssurance', 'pairsFinancing')
    meta = metadata(c, 'GF-M58', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if not isinstance(c['currency'], str) or not re.fullmatch('[A-Z]{3}', c['currency']):
        raise NumericalError('INVALID_CURRENCY', 'currency')
    if c['priceConvention'] != 'caller_supplied_adjusted_prices_same_currency':
        raise NumericalError('PRICE_CONVENTION', 'priceConvention')
    s = c['signal']
    fields(s, 'y x formation evaluation lookbackBars thresholds fillDelayBars costPerUnitGross adfCriticalValue controlPairs requestedAssurance', 'signal')
    if s['requestedAssurance'] != 'none':
        raise NumericalError('SIGNAL_ASSURANCE', 'signal.requestedAssurance')
    y, x = prices(s['y'], 'signal.y'), prices(s['x'], 'signal.x')
    n = len(y)
    if len(x) != n:
        raise NumericalError('SERIES_DIMENSION', 'signal.x')
    for key in ('formation', 'evaluation'):
        fields(s[key], 'start end', 'signal.' + key)
    f0, f1 = index_range(s['formation'], n, 'signal.formation')
    start, end = index_range(s['evaluation'], n, 'signal.evaluation')
    if start < f1:
        raise NumericalError('EVALUATION_BEFORE_FORMATION_END', 'signal.evaluation')
    if end - start > MAX_EVALUATION_BARS:
        raise NumericalError('EVALUATION_TOO_LONG', 'signal.evaluation')
    lookback = integer(s['lookbackBars'], 5, 1000, 'signal.lookbackBars')
    if start < lookback:
        raise NumericalError('INSUFFICIENT_HISTORY', 'signal.evaluation.start')
    fields(s['thresholds'], 'entryZ exitZ stopZ', 'signal.thresholds')
    entry = bounded(s['thresholds']['entryZ'], 'signal.thresholds.entryZ', 0, 20, open_lower=True)
    exit_ = bounded(s['thresholds']['exitZ'], 'signal.thresholds.exitZ', 0, 20)
    stop = bounded(s['thresholds']['stopZ'], 'signal.thresholds.stopZ', 0, 100, open_lower=True)
    if not exit_ < entry < stop:
        raise NumericalError('THRESHOLD_ORDER', 'signal.thresholds')
    delay = integer(s['fillDelayBars'], 1, 20, 'signal.fillDelayBars')
    fee = bounded(s['costPerUnitGross'], 'signal.costPerUnitGross', 0, Fraction(1, 10))
    critical = bounded(s['adfCriticalValue'], 'signal.adfCriticalValue', -20, 0)
    if end - start <= delay + 1:
        raise NumericalError('EVALUATION_TOO_SHORT', 'signal.evaluation')
    if not isinstance(s['controlPairs'], list) or len(s['controlPairs']) > 100:
        raise NumericalError('CONTROL_COUNT', 'signal.controlPairs')
    controls, seen, values = [], set(), 0
    for pair in s['controlPairs']:
        fields(pair, 'id y x', 'signal.controlPairs')
        name = identity(pair['id'], 'signal.controlPairs.id')
        if name in seen:
            raise NumericalError('DUPLICATE_CONTROL_ID', 'signal.controlPairs.id')
        seen.add(name)
        cy, cx = prices(pair['y'], 'signal.controlPairs.y'), prices(pair['x'], 'signal.controlPairs.x')
        if len(cy) != len(cx):
            raise NumericalError('SERIES_DIMENSION', 'signal.controlPairs')
        values += 2 * len(cy)
        if values > MAX_CONTROL_VALUES:
            raise NumericalError('REPLAY_WORK_BOUND', 'signal.controlPairs')
        fit = engle_granger(Sums(cy, cx), 0, len(cy), critical)
        controls.append({'id': name, 'adfStatistic': fit['adfStatistic'], 'rejectsUnitRoot': fit['rejectsUnitRoot']})
    fields(c['terms'], 'y x', 'terms')
    terms = {}
    for leg in LEGS:
        t = c['terms'][leg]
        fields(t, 'borrowAvailable borrowPerBar fundingPerBar', f'terms.{leg}')
        flags = t['borrowAvailable']
        if not isinstance(flags, list) or len(flags) != n or any(type(v) is not bool for v in flags):
            raise NumericalError('BORROW_AVAILABILITY', f'terms.{leg}.borrowAvailable')
        terms[leg] = {'borrowAvailable': flags}
        for rate in ('borrowPerBar', 'fundingPerBar'):
            if not isinstance(t[rate], list) or len(t[rate]) != n:
                raise NumericalError('RATE_DIMENSION', f'terms.{leg}.{rate}')
            terms[leg][rate] = [bounded(v, f'terms.{leg}.{rate}', 0, Fraction(1, 10)) for v in t[rate]]
    max_gross = notional(c['maxEntryGrossNotional'], 'maxEntryGrossNotional')
    slippage = bounded(c['slippageBps'], 'slippageBps', 0, 1000) / 10_000

    sums = Sums(y, x)
    decisions, schedule = decide(sums, start, end, lookback, entry, exit_, stop, delay)
    price = {k: [Fraction(v, SCALE) for v in values_] for k, values_ in (('y', y), ('x', x))}
    trades, rows = finance(price, schedule, terms, start, end, fee, slippage, max_gross)
    closed = [t for t in trades if t['status'] == 'simulated_closed']
    hedges = [Fraction(d['hedgeRatio']) for d in decisions if d['hedgeRatio'] is not None]
    hedge_mean, hedge_variance = spread_of(hedges)
    mean, variance = spread_of([r['netPnl'] for r in rows])
    total = peak = worst = Fraction(0)
    for row in rows:
        total += row['netPnl']
        peak = max(peak, total)
        worst = max(worst, peak - total)
    return {**meta, 'computationStatus': 'computed_provisional', 'executionStatus': 'simulated_only', 'currency': c['currency'],
            'schedulePolicy': 'frozen_schedule_no_replacement_after_refusal_or_recall',
            'formation': {**engle_granger(sums, f0, f1, critical), 'declaredCriticalValue': text(critical),
                          'statistic': 'engle_granger_residual_dickey_fuller_no_constant_lag0'},
            'relationshipStability': {
                'decisions': len(decisions), 'decisionsWithoutFit': len(decisions) - len(hedges),
                'meanHedgeRatio': None if hedge_mean is None else float(hedge_mean),
                'hedgeRatioStd': None if hedge_variance is None else math.sqrt(hedge_variance),
                'minHedgeRatio': text(min(hedges)) if hedges else None, 'maxHedgeRatio': text(max(hedges)) if hedges else None},
            'falseDiscovery': {'controls': controls, 'controlRejectionRate':
                               sum(p['rejectsUnitRoot'] for p in controls) / len(controls) if controls else None},
            'decisions': decisions, 'trades': trades,
            'rows': [{'bar': start + i, **{k: text(v) for k, v in row.items()}} for i, row in enumerate(rows)],
            'summary': {'scheduledTrades': len(trades), 'acceptedTrades': len(closed), 'refusedTrades': len(trades) - len(closed),
                        'recalledTrades': sum(t['exitReason'] == 'borrow_recalled' for t in closed),
                        **{k: text(sum(r[k] for r in rows)) for k in ('grossPnl', *COSTS, 'netPnl', 'turnover')},
                        'barsInPosition': sum(t['barsHeld'] for t in closed),
                        'perBarNetPnl': {'count': len(rows), 'mean': float(mean), 'standardError': math.sqrt(variance / len(rows))},
                        'maxDrawdown': text(worst)}}
