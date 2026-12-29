"""Yearly returns of dated amounts, checked without the engine's solvers. No engine module is imported.

A return is judged by the net present value it gives. Several returns are counted from the signature of a matrix of
power sums (Hermite), which needs neither a root nor a Sturm sequence.
"""
from decimal import Decimal as D, localcontext
from fractions import Fraction as F
from functools import lru_cache, reduce
from math import gcd

DIGITS = 120
TINY = D('1e-30')
STEPS = 12
LOG_BOUND = 32


def exact(value):
    return None if value is None else F(int(value['numerator']), int(value['denominator']))


def flows(dated):
    """The amounts that are not zero, as (days since the first of them, amount)."""
    rows = sorted((when, amount) for when, amount in dated.items() if amount)
    return [((when - rows[0][0]).days, amount) for when, amount in rows]


def changes(rows):
    return sum((a > 0) != (b > 0) for (_, a), (_, b) in zip(rows, rows[1:]))


def worth(rows, growth):
    """Net present value at a yearly growth (1 + r)."""
    with localcontext() as context:
        context.prec = DIGITS
        step = growth.ln() / 365
        return sum((amount * (-step * days).exp() for days, amount in rows), D(0))


def worth_at(rows, rate):
    """Net present value at a yearly rate given as text. The growth is added up with all digits."""
    with localcontext() as context:
        context.prec = DIGITS
        return worth(rows, 1 + D(rate))


def sign(value, tiny=0):
    return 0 if abs(value) <= tiny else 1 if value > 0 else -1


def outside_bounds(rows):
    """True when the one return lies outside growth of e^-32 to e^32 a year."""
    ends = [sign(worth(rows, D(e).exp())) for e in (-LOG_BOUND, LOG_BOUND)]
    return ends[0] * ends[1] > 0


def bracket_is_wrong(rows, low, high):
    """The interval (as text) must be at most 1e-12 wide and hold a change of sign."""
    with localcontext() as context:
        context.prec = DIGITS
        low, high = D(low), D(high)
        return not 0 <= high - low <= D('1e-12') or low <= -1 or sign(worth(rows, 1 + low), TINY) * sign(worth(rows, 1 + high), TINY) > 0


def grid(rows):
    """(days in a step, amounts by step) or None when the dates need more than twelve equal steps."""
    step = reduce(gcd, (days for days, _ in rows))
    if rows[-1][0] // step > STEPS:
        return None
    amounts = [0] * (rows[-1][0] // step + 1)
    for days, amount in rows:
        amounts[days // step] = amount
    return step, tuple(amounts)


def signature(matrix):
    """Positive less negative eigenvalues of a symmetric matrix of fractions.

    Every root of the characteristic polynomial is real, so Descartes' rule counts them exactly.
    """
    size = len(matrix)
    power, found = [[F(i == j) for j in range(size)] for i in range(size)], [F(1)]
    for k in range(1, size + 1):
        product = [[sum(a * b for a, b in zip(row, column)) for column in zip(*power)] for row in matrix]
        found.append(-sum(product[i][i] for i in range(size)) / k)
        power = [[product[i][j] + (found[-1] if i == j else 0) for j in range(size)] for i in range(size)]
    def variations(values):
        kept = [v > 0 for v in values if v]
        return sum(a != b for a, b in zip(kept, kept[1:]))
    return variations(found) - variations([v * (-1) ** (size - k) for k, v in enumerate(found)])


@lru_cache(maxsize=None)
def power_sums(amounts):
    """Sums of the powers 0 .. 2n + 2 of all roots of the polynomial with these coefficients, from Newton's identities."""
    top = amounts[-1]
    size = len(amounts) - 1
    e = [F((-1) ** k * amounts[size - k], top) for k in range(size + 1)]
    sums = [F(size)]
    for k in range(1, 2 * size + 3):
        value = sum((-1) ** (i - 1) * e[i] * sums[k - i] for i in range(1, min(k - 1, size) + 1))
        sums.append(value + ((-1) ** (k - 1) * k * e[k] if k <= size else 0))
    return sums


def tarski(amounts, weight):
    """Distinct real roots where the weight is positive less those where it is negative."""
    size, sums = len(amounts) - 1, power_sums(amounts)
    shift = [sum(c * sums[n + k] for k, c in enumerate(weight)) for n in range(2 * size - 1)]
    return signature([[shift[i + j] for j in range(size)] for i in range(size)])


@lru_cache(maxsize=None)
def count_positive(amounts):
    """Distinct discount factors above zero. The first and last amount are not zero, so zero is no root."""
    return (tarski(amounts, (0, 0, 1)) + tarski(amounts, (0, 1))) // 2


def value_at(amounts, x):
    return sum(c * x ** k for k, c in enumerate(amounts))


def count_between(amounts, low, high):
    """Distinct discount factors in the closed interval, whose ends may be roots themselves."""
    ends = sum(value_at(amounts, x) == 0 for x in {low, high})
    if low == high:
        return ends
    inside_less_outside = tarski(amounts, (-low * high, low + high, F(-1)))
    # Distinct real roots = inside + ends + outside.
    return (tarski(amounts, (F(1),)) - ends + inside_less_outside) // 2 + ends


def due_state(rows):
    """(state, number of returns or None) that the dated amounts give."""
    turns = changes(rows)
    if turns == 0:
        return 'undefined', None
    if turns == 1:
        return ('inconclusive', None) if outside_bounds(rows) else ('unique', 1)
    fitted = grid(rows)
    if fitted is None:
        return 'unavailable', None
    count = count_positive(fitted[1])
    return ('none' if count == 0 else 'unique' if count == 1 else 'multiple'), count


def display_is_wrong(shown, low, high):
    """A displayed number must lie in its interval, with an allowance of 1e-12 of the growth."""
    with localcontext() as context:
        context.prec = DIGITS
        shown, room = D(shown), D('1e-12') * (1 + D(high))
        return not D(low) - room <= shown <= D(high) + room


def several_are_wrong(rows, reported):
    """Per root of a grid result: True when its interval, its yearly ends or its displayed rate is wrong."""
    step, amounts = grid(rows)
    wrong = []
    for root in reported:
        low, high = exact(root['gridRateLowerExact']), exact(root['gridRateUpperExact'])
        bad = not -1 < low <= high or count_between(amounts, 1 / (1 + high), 1 / (1 + low)) != 1
        with localcontext() as context:
            context.prec = DIGITS
            for rate, text in ((low, root['annualLowerApproxDecimal']), (high, root['annualUpperApproxDecimal'])):
                if not bad:
                    growth = ((D(rate.numerator + rate.denominator) / rate.denominator).ln() * 365 / step).exp()
                    bad = abs(D(text) + 1 - growth) > TINY * growth
        for shown in (root['annualRate'], root['annualRateApproxDecimal']):
            bad = bad or (shown is not None and display_is_wrong(shown, root['annualLowerApproxDecimal'], root['annualUpperApproxDecimal']))
        wrong.append(bad or root['annualRateApproxDecimal'] is None)
    return wrong
