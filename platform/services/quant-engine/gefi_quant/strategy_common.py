"""Model-local helpers shared by the Session 07 directional/arbitrage producers.

These are bounded numerical primitives (validated series, drawdown, simple
regression, summary statistics). They are not a shared application schema and
do not replace the #81/#73 contracts.
"""
import math
import re
from fractions import Fraction
from .reference_common import decimal, NumericalError, integer


def series(values, field, positive=False, minimum=2, maximum=20000):
    if not isinstance(values, list) or not minimum <= len(values) <= maximum:
        raise NumericalError('SERIES_LENGTH', field)
    result = [float(decimal(v, field)) for v in values]
    if positive and min(result) <= 0:
        raise NumericalError('NONPOSITIVE_PRICE', field)
    return result


def bounded(value, field, lower, upper, open_lower=False):
    result = float(decimal(value, field))
    if result < lower or result > upper or open_lower and result == lower:
        raise NumericalError('VALUE_RANGE', field)
    return result


def index_range(c, length, field):
    """Half-open [start, end) bar range inside a series of the given length."""
    if not isinstance(c, dict) or not {'start', 'end'} <= set(c):
        raise NumericalError('INPUT_FIELDS', field)
    start = integer(c['start'], 0, length, field + '.start')
    end = integer(c['end'], 0, length, field + '.end')
    if end <= start:
        raise NumericalError('EMPTY_RANGE', field)
    return start, end


def max_drawdown(equity):
    """Largest peak-to-trough decline of a cumulative P&L path (same units)."""
    peak, worst = 0.0, 0.0
    for value in equity:
        peak = max(peak, value)
        worst = max(worst, peak - value)
    return worst


def cumulative(values):
    total, path = 0.0, []
    for value in values:
        total += value
        path.append(total)
    return path


def mean_se(values):
    """Sample mean and standard error; None where undefined."""
    n = len(values)
    if n == 0:
        return {'count': 0, 'mean': None, 'standardError': None}
    m = sum(values) / n
    if n < 2:
        return {'count': n, 'mean': m, 'standardError': None}
    var = sum((v - m) ** 2 for v in values) / (n - 1)
    return {'count': n, 'mean': m, 'standardError': math.sqrt(var / n)}


def ols(xs, ys):
    """Intercept/slope least squares; None when x has no variation."""
    n = len(xs)
    if n < 2 or n != len(ys):
        return None
    mx, my = sum(xs) / n, sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    if sxx <= 1e-300:
        return None
    slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
    return {'intercept': my - slope * mx, 'slope': slope}


def ranks(values):
    """Average ranks (1-based) with ties sharing the mean rank."""
    order = sorted(range(len(values)), key=lambda i: values[i])
    result = [0.0] * len(values)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and values[order[j + 1]] == values[order[i]]:
            j += 1
        for k in range(i, j + 1):
            result[order[k]] = (i + j) / 2 + 1
        i = j + 1
    return result


def correlation(xs, ys):
    n = len(xs)
    if n < 2:
        return None
    mx, my = sum(xs) / n, sum(ys) / n
    sx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    sy = math.sqrt(sum((y - my) ** 2 for y in ys))
    if sx <= 1e-300 or sy <= 1e-300:
        return None
    return sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / (sx * sy)


def spearman(xs, ys):
    return correlation(ranks(xs), ranks(ys))


def notional(value, field):
    """Positive decimal amount up to 1e15 major units (notionals, capital); exact Fraction."""
    if not isinstance(value, str) or not re.fullmatch(r'(?:0|[1-9][0-9]{0,15})(?:\.[0-9]{1,6})?', value):
        raise NumericalError('INVALID_AMOUNT', field)
    result = Fraction(value)
    if not 0 < result <= 10 ** 15:
        raise NumericalError('AMOUNT_RANGE', field)
    return result
