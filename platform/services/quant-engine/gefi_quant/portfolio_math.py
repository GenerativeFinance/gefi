"""Exact rational covariance and bounded linear-constraint utilities (1–4 assets)."""
from fractions import Fraction as F
from itertools import combinations, product
from .reference_common import NumericalError, fields, identity, decimal, day, format_money, ratio


def solve(matrix, rhs):
    """Exact full-rank Gaussian elimination. Singular systems remain singular."""
    n = len(rhs)
    a = [[F(v) for v in row] + [F(b)] for row, b in zip(matrix, rhs)]
    for j in range(n):
        k = next((k for k in range(j, n) if a[k][j]), None)
        if k is None:
            return None
        a[j], a[k] = a[k], a[j]
        pivot = a[j][j]
        a[j] = [v / pivot for v in a[j]]
        for k in range(n):
            if k != j:
                factor = a[k][j]
                a[k] = [v - factor * x for v, x in zip(a[k], a[j])]
    return [row[-1] for row in a]


def determinant(matrix):
    a = [list(row) for row in matrix]
    result = F(1)
    for j in range(len(a)):
        k = next((k for k in range(j, len(a)) if a[k][j]), None)
        if k is None:
            return F(0)
        if k != j:
            a[j], a[k] = a[k], a[j]
            result = -result
        pivot = a[j][j]
        result *= pivot
        for k in range(j + 1, len(a)):
            factor = a[k][j] / pivot
            a[k] = [v - factor * x for v, x in zip(a[k], a[j])]
    return result


def dot(a, b):
    return sum((x * y for x, y in zip(a, b)), F(0))


def variance(w, q):
    return dot(w, [dot(row, w) for row in q])


def market(c):
    fields(c, 'currency minorDigits asOfDate period covarianceAsOfDate covariancePeriod returnUnit covarianceUnit assetIds assetCurrencies expectedReturns covarianceAssetIds covariance expectedReturnsSourceId covarianceSourceId ridge', 'market')
    format_money('0', c['currency'], c['minorDigits'])
    when = day(c['asOfDate'], 'asOfDate')
    fields(c['period'], 'start endExclusive returnType', 'period')
    if not when <= day(c['period']['start'], 'period.start') < day(c['period']['endExclusive'], 'period.endExclusive'):
        raise NumericalError('PERIOD_CONTEXT', 'period')
    if c['period']['returnType'] != 'simple' or c['covariancePeriod'] != c['period']:
        raise NumericalError('PERIOD_CONTEXT', 'covariancePeriod')
    if day(c['covarianceAsOfDate'], 'covarianceAsOfDate') > when:
        raise NumericalError('FUTURE_COVARIANCE', 'covarianceAsOfDate')
    if c['returnUnit'] != 'decimal_return' or c['covarianceUnit'] != 'decimal_return_squared':
        raise NumericalError('RETURN_UNITS', 'market')
    ids = c['assetIds']
    if not isinstance(ids, list) or not 1 <= len(ids) <= 4:
        raise NumericalError('ASSET_LIMIT', 'assetIds')
    for x in ids:
        identity(x, 'assetIds')
    n = len(ids)
    if len(set(ids)) != n or c['covarianceAssetIds'] != ids:
        raise NumericalError('ASSET_ALIGNMENT', 'covarianceAssetIds')
    if c['assetCurrencies'] != [c['currency']] * n:
        raise NumericalError('CURRENCY_MISMATCH', 'assetCurrencies')
    if not isinstance(c['expectedReturns'], list) or len(c['expectedReturns']) != n:
        raise NumericalError('RETURN_DIMENSION', 'expectedReturns')
    mu = [decimal(v, 'expectedReturns') for v in c['expectedReturns']]
    if min(mu) < -1:
        raise NumericalError('SIMPLE_RETURN_RANGE', 'expectedReturns')
    raw = c['covariance']
    if not isinstance(raw, list) or len(raw) != n or any(not isinstance(r, list) or len(r) != n for r in raw):
        raise NumericalError('COVARIANCE_DIMENSION', 'covariance')
    q = [[decimal(v, 'covariance') for v in row] for row in raw]
    if any(q[i][j] != q[j][i] for i in range(n) for j in range(n)):
        raise NumericalError('COVARIANCE_ASYMMETRIC', 'covariance')
    # A symmetric matrix is PSD iff every principal minor is nonnegative.
    # Decimal inputs are exact: tolerance 0, no implicit PSD projection.
    for k in range(1, n + 1):
        for subset in combinations(range(n), k):
            if determinant([[q[i][j] for j in subset] for i in subset]) < 0:
                raise NumericalError('COVARIANCE_NOT_PSD', 'covariance')
    ridge = decimal(c['ridge'], 'ridge')
    if ridge < 0:
        raise NumericalError('NEGATIVE_DOMAIN', 'ridge')
    identity(c['expectedReturnsSourceId'], 'expectedReturnsSourceId')
    identity(c['covarianceSourceId'], 'covarianceSourceId')
    effective = [[q[i][j] + (ridge if i == j else 0) for j in range(n)] for i in range(n)]
    return ids, mu, q, effective


def constraints(c, ids):
    fields(c, 'lower upper groups currentWeights maxTurnover', 'limits')
    n = len(ids)
    result = []
    for key, sign in [('lower', -1), ('upper', 1)]:
        if not isinstance(c[key], list) or len(c[key]) != n:
            raise NumericalError('BOUND_DIMENSION', key)
        for i, value in enumerate(c[key]):
            v = decimal(value, key)
            if not 0 <= v <= 1:
                raise NumericalError('WEIGHT_RANGE', key)
            result.append((tuple(F(sign if i == j else 0) for j in range(n)), sign * v, key + ':' + ids[i]))
    if not isinstance(c['groups'], list) or len(c['groups']) > 2:
        raise NumericalError('GROUP_LIMIT', 'groups')
    seen = set()
    for g in c['groups']:
        fields(g, 'id assetIds maxWeight', 'groups')
        name = identity(g['id'])
        if name in seen or not isinstance(g['assetIds'], list) or not g['assetIds']:
            raise NumericalError('GROUP_ID', 'groups')
        seen.add(name)
        if any(not isinstance(x, str) or x not in ids for x in g['assetIds']) or len(set(g['assetIds'])) != len(g['assetIds']):
            raise NumericalError('GROUP_ASSETS', 'groups')
        cap = decimal(g['maxWeight'], 'maxWeight')
        if not 0 <= cap <= 1:
            raise NumericalError('WEIGHT_RANGE', 'maxWeight')
        result.append((tuple(F(x in g['assetIds']) for x in ids), cap, 'group:' + name))
    current = c['currentWeights']
    if current is not None:
        if not isinstance(current, list) or len(current) != n:
            raise NumericalError('CURRENT_DIMENSION', 'currentWeights')
        current = [decimal(v, 'currentWeights') for v in current]
        if min(current) < 0 or sum(current) != 1:
            raise NumericalError('CURRENT_BUDGET', 'currentWeights')
    if c['maxTurnover'] is not None:
        cap = decimal(c['maxTurnover'], 'maxTurnover')
        if current is None or not 0 <= cap <= 1:
            raise NumericalError('TURNOVER_CONTEXT', 'maxTurnover')
        for signs in product((-1, 1), repeat=n):
            result.append((tuple(map(F, signs)), 2 * cap + dot(signs, current), 'turnover:' + ''.join('+' if s > 0 else '-' for s in signs)))
    return result, current


def residuals(w, rows):
    return [{'id': name, 'lhs': ratio(dot(a, w)), 'upper': ratio(b), 'slack': ratio(b - dot(a, w)), 'binding': dot(a, w) == b} for a, b, name in rows]
