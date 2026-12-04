"""Bounded helpers shared by the s09 GF-M01..M08 slices; model-local, not a shared contract.

Statistical outputs are exact rationals rendered as fixed 12-place half-even
decimal strings. Square roots use a 50-digit Decimal context.
"""
import calendar
import re
from datetime import date
from datetime import datetime, timezone
from decimal import Decimal, localcontext, ROUND_HALF_EVEN
from fractions import Fraction as F
from .cash import NumericalError

NUMBER = re.compile(r'-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,18})?')


def utc(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z', value):
        raise NumericalError('INVALID_TIMESTAMP', field)
    try:
        return datetime.strptime(value, '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc)
    except ValueError as error:
        raise NumericalError('INVALID_TIMESTAMP', field) from error


def number(value, field, lower=None, upper=None):
    """Decimal string -> exact Fraction, with optional inclusive bounds."""
    if not isinstance(value, str) or not NUMBER.fullmatch(value):
        raise NumericalError('INVALID_DECIMAL', field)
    result = F(value)
    if (lower is not None and result < lower) or (upper is not None and result > upper):
        raise NumericalError('DECIMAL_RANGE', field)
    return result


def rows(value, field, limit, minimum=0):
    if not isinstance(value, list) or not minimum <= len(value) <= limit:
        raise NumericalError('ROW_LIMIT', field)
    return value


def choice(value, allowed, field):
    if value not in allowed:
        raise NumericalError('UNSUPPORTED_OPTION', field)
    return value


def text(value, places=12):
    if value is None:
        return None
    value = F(value)
    scaled = value * 10 ** places
    q, r = divmod(scaled.numerator, scaled.denominator)
    twice = 2 * r
    if twice > scaled.denominator or (twice == scaled.denominator and q % 2):
        q += 1
    sign = '-' if q < 0 else ''
    digits = str(abs(q)).rjust(places + 1, '0')
    return sign + digits[:-places] + '.' + digits[-places:]


def sqrt_text(value, places=12):
    if value is None:
        return None
    value = F(value)
    if value < 0:
        raise NumericalError('NEGATIVE_DOMAIN', 'sqrt')
    with localcontext() as context:
        context.prec = 50
        root = (Decimal(value.numerator) / Decimal(value.denominator)).sqrt()
        return format(root.quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_EVEN), 'f')


def mean(values):
    values = list(values)
    return sum(values, F(0)) / len(values) if values else None


def errors(pairs):
    """(forecast, actual) Fraction pairs -> count, bias, MAE, MSE, RMSE."""
    pairs = list(pairs)
    if not pairs:
        return {'count': 0, 'bias': None, 'mae': None, 'mse': None, 'rmse': None}
    bias = mean(f - a for f, a in pairs)
    mae = mean(abs(f - a) for f, a in pairs)
    mse = mean((f - a) ** 2 for f, a in pairs)
    return {'count': len(pairs), 'bias': text(bias), 'mae': text(mae), 'mse': text(mse), 'rmse': sqrt_text(mse)}


def solve(matrix, vector, field='design'):
    """Exact Gauss-Jordan elimination; singular systems are rejected, never regularised."""
    n = len(vector)
    a = [list(row) + [vector[i]] for i, row in enumerate(matrix)]
    for col in range(n):
        pivot = next((r for r in range(col, n) if a[r][col] != 0), None)
        if pivot is None:
            raise NumericalError('SINGULAR_DESIGN', field)
        a[col], a[pivot] = a[pivot], a[col]
        p = a[col][col]
        a[col] = [x / p for x in a[col]]
        for r in range(n):
            if r != col and a[r][col] != 0:
                factor = a[r][col]
                a[r] = [x - factor * y for x, y in zip(a[r], a[col])]
    return [a[i][n] for i in range(n)]


def ols(xs, ys, field='design'):
    """Exact OLS with intercept: xs is a list of regressor rows."""
    design = [[F(1)] + list(x) for x in xs]
    k = len(design[0])
    xtx = [[sum(row[i] * row[j] for row in design) for j in range(k)] for i in range(k)]
    xty = [sum(row[i] * y for row, y in zip(design, ys)) for i in range(k)]
    return solve(xtx, xty, field)


def registration(reg, outcome_times, field='registration'):
    """A preregistration must exist and predate every holdout outcome it scores."""
    if not isinstance(reg, dict) or set(reg) != {'id', 'registeredAt', 'splitId', 'informationCutoff', 'baselineId', 'thresholds'}:
        raise NumericalError('REGISTRATION_REQUIRED', field)
    registered = utc(reg['registeredAt'], field + '.registeredAt')
    cutoff = utc(reg['informationCutoff'], field + '.informationCutoff')
    if not isinstance(reg['thresholds'], dict) or not reg['thresholds']:
        raise NumericalError('REGISTRATION_REQUIRED', field + '.thresholds')
    thresholds = {k: number(v, field + '.thresholds.' + k) for k, v in sorted(reg['thresholds'].items())}
    for when in outcome_times:
        if when <= registered:
            raise NumericalError('THRESHOLD_AFTER_OUTCOME', field + '.registeredAt')
    return {'registered': registered, 'cutoff': cutoff, 'thresholds': thresholds}


def evaluation_meta(model, version):
    return {'model': model, 'evaluationVersion': version, 'experimentStatus': 'not_run',
            'evidenceStatus': 'caller_supplied_rows_not_registered_dataset',
            'assurance': 'unsupported_complete_workload'}


def add_months(start, months):
    """Same day-of-month `months` later, clamped to month end (2024-01-31 + 1 -> 2024-02-29)."""
    year, m = divmod(start.year * 12 + start.month - 1 + months, 12)
    if not 1 <= year <= 9999:
        raise NumericalError('DATE_RANGE', 'months')
    return date(year, m + 1, min(start.day, calendar.monthrange(year, m + 1)[1]))
