"""Equity from positions held as currency amounts, charging every trade (GF-M51 and GF-M52 1.1.0).

A target weight does not hold itself: prices move each position away from it, and a futures roll sells one contract to
buy another. Here the amount held in each name is carried forward at its own return, and cost applies to the difference
between that amount and the new target. Amounts are kept to 30 decimal places, rounded half to even.
"""
from fractions import Fraction

from .cash import NumericalError, round_even

GRID = 10 ** 30


def _fix(value):
    value = Fraction(value) * GRID
    return Fraction(round_even(value.numerator, value.denominator), GRID)


def _after_cost(equity, target, held, cost):
    """Equity once the trade to `target` weights of that same equity has been paid for.

    It solves S + cost * sum(|w * S - h|) = equity exactly. The left side is convex and starts below `equity` whenever
    everything held could be sold, so there is one positive answer. Otherwise the trade cannot be paid for.
    """
    names = target.keys() | held.keys()

    def used(size):
        return size + cost * sum((abs(target.get(a, 0) * size - held.get(a, 0)) for a in names), Fraction(0))
    low = Fraction(0)
    if used(low) >= equity:
        return low
    for size in sorted({held[a] / w for a, w in target.items() if w and held.get(a, 0) / w > 0}):
        if used(size) >= equity:
            break
        low = size
    else:
        size = low + equity  # beyond the last change of direction the slope is constant
    return low + (equity - used(low)) * (size - low) / (used(size) - used(low))


def run(steps, cost, borrow, *, size_after_cost):
    """One row per step. A step has `target` weights, `returns` to the next date, names that `end` there, and `date`.

    Turnover and cost are fractions of the equity before the trade. `size_after_cost` says whether the target is a share
    of equity after the cost is paid. Gross return and borrow fee are fractions of the equity the target applies to, so
    they do not depend on the cost unless a name is `blocked`. A blocked name cannot trade on that date: the amount held in
    it is kept whatever its target, and every other name still goes to its own target.
    """
    equity, held, rows, peak, drawdown = Fraction(1), {}, [], Fraction(1), Fraction(0)
    for step in steps:
        blocked = step.get('blocked', ())
        kept = {a: v for a, v in held.items() if a in blocked}
        target = {a: w for a, w in step['target'].items() if a not in blocked}
        held = {a: v for a, v in held.items() if a not in blocked}
        base = _after_cost(equity, target, held, cost) if size_after_cost else equity
        if base <= 0:
            raise NumericalError('RESEARCH_EQUITY_EXHAUSTED', step['date'])
        traded = sum((abs(target.get(a, 0) * base - held.get(a, 0)) for a in target.keys() | held.keys()), Fraction(0))
        charge = cost * traded
        held = {**kept, **{a: w * base for a, w in target.items() if w}}
        fee = borrow * -sum((v for v in held.values() if v < 0), Fraction(0))
        gain = sum((v * step['returns'][a] for a, v in held.items()), Fraction(0))
        after = _fix(equity - charge - fee + gain)
        if after <= 0:
            raise NumericalError('RESEARCH_EQUITY_EXHAUSTED', step['date'])
        peak = max(peak, after)
        drawdown = max(drawdown, 1 - after / peak)
        rows.append({'date': step['date'], 'trade': _fix(traded / equity), 'cost': _fix(charge / equity), 'fee': _fix(fee / base),
                     'gross': _fix(gain / base), 'net': _fix(after / equity - 1), 'equity': after,
                     'exposure': sum((v for a, v in held.items() if a not in step['end']), Fraction(0)) / base})
        held = {a: _fix(v * (1 + step['returns'][a])) for a, v in held.items() if a not in step['end']}
        equity = after
    return {'rows': rows, 'netReturn': equity - 1, 'maxDrawdown': drawdown, 'turnover': sum((r['trade'] for r in rows), Fraction(0))}


def between(rows, start, end):
    """Compounded net return over the rows dated in [start, end], and how many there are."""
    inside = [i for i, row in enumerate(rows) if start <= row['date'] <= end]
    if not inside:
        return None, 0
    opening = rows[inside[0] - 1]['equity'] if inside[0] else Fraction(1)
    return rows[inside[-1]]['equity'] / opening - 1, len(inside)
