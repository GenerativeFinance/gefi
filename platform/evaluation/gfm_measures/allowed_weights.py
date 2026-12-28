"""The set of portfolio weights that limits allow, its corners, and an exact test of optimality on it.

Shared by GF-M02 and GF-M70. No engine module is imported.
"""
from fractions import Fraction as F
from functools import lru_cache
from itertools import combinations, product


def exact(row):
    return F(int(row['numerator']), int(row['denominator']))


def dot(a, b):
    return sum((x * y for x, y in zip(a, b)), F(0))


def reduced(rows):
    """Reduced row echelon form of augmented rows, or None when they contradict each other."""
    rows, found, column = [list(r) for r in rows], [], 0
    width = len(rows[0]) - 1
    for column in range(width):
        pivot = next((r for r in rows if r[column]), None)
        if pivot is None:
            continue
        rows.remove(pivot)
        pivot = [v / pivot[column] for v in pivot]
        rows = [[v - r[column] * p for v, p in zip(r, pivot)] for r in rows]
        found = [[v - r[column] * p for v, p in zip(r, pivot)] for r in found] + [pivot]
    return None if any(r[-1] for r in rows) else found


def corners(equalities, limits):
    """Every corner of {w : a.w = b for the equalities, a.w <= b for the limits}. Each row is (*a, b)."""
    fixed = reduced(equalities)
    if fixed is None:
        return []
    n, found = len(equalities[0]) - 1, set()
    for tight in combinations(dict.fromkeys(limits), n - len(fixed)):
        point = reduced(fixed + list(tight))
        if point is not None and len(point) == n:
            w = tuple(next(r[-1] for r in point if r[i] == 1 and not any(r[j] for j in range(n) if j != i)) for i in range(n))
            if all(dot(row, w) <= row[-1] for row in limits):
                found.add(w)
    return sorted(found)


def limit_rows(limits, ids):
    """Every limit as id -> (*a, b), in the order in which the engines list them."""
    n, unit = len(ids), lambda i, v: [F(v) if i == j else F(0) for j in range(len(ids))]
    rows = {f'lower:{name}': (*unit(i, -1), -F(limits['lower'][i])) for i, name in enumerate(ids)}
    rows |= {f'upper:{name}': (*unit(i, 1), F(limits['upper'][i])) for i, name in enumerate(ids)}
    rows |= {f"group:{g['id']}": (*(F(name in g['assetIds']) for name in ids), F(g['maxWeight'])) for g in limits['groups']}
    if limits['maxTurnover'] is not None:
        # The sum of |w - c| is the largest of the sums with every choice of signs.
        for signs in product((-1, 1), repeat=n):
            bound = 2 * F(limits['maxTurnover']) + sum(s * F(c) for s, c in zip(signs, limits['currentWeights']))
            rows['turnover:' + ''.join('+' if s > 0 else '-' for s in signs)] = (*map(F, signs), bound)
    return rows


@lru_cache(maxsize=None)
def allowed_corners(rows):
    return corners([(F(1),) * len(rows[0])], rows)


def whole_set(rows):
    return allowed_corners(tuple(rows.values()))


def slope(w, covariance, aversion, returns):
    """Slope at w of aversion / 2 * w'Qw - returns.w"""
    return [aversion * dot(row, w) - r for row, r in zip(covariance, returns)]


def largest_fall(w, covariance, aversion, returns, points):
    """How far the slope falls from w towards any corner. Zero means that w is optimal, because the objective is convex."""
    g = slope(w, covariance, aversion, returns)
    return max([F(0), *(dot(g, w) - dot(g, corner) for corner in points)])


def all_optima(w, covariance, returns, rows):
    """The corners of the set of all optima, given one optimum. Optima share Qw and the return, and nothing else is needed."""
    same = [(F(1),) * (len(w) + 1), *((*row, dot(row, w)) for row in covariance), (*returns, dot(returns, w))]
    return corners(same, tuple(rows.values()))


def matrix(market, ridge=True):
    extra = F(market['ridge']) if ridge else 0
    return [[F(v) + (extra if i == j else 0) for j, v in enumerate(row)] for i, row in enumerate(market['covariance'])]


def quadratic(w, covariance):
    return dot(w, [dot(row, w) for row in covariance])


def turnover(w, limits):
    return None if limits['currentWeights'] is None else sum(abs(a - F(c)) for a, c in zip(w, limits['currentWeights'])) / 2


def reversed_assets(config):
    """The same request with the list of assets in reverse order."""
    m, limits = config['market'], config['limits']
    flipped = {key: m[key][::-1] for key in ('assetIds', 'covarianceAssetIds', 'assetCurrencies', 'expectedReturns')}
    bounds = {key: limits[key] and limits[key][::-1] for key in ('lower', 'upper', 'currentWeights')}
    return {**config, 'market': {**m, **flipped, 'covariance': [row[::-1] for row in m['covariance'][::-1]]}, 'limits': {**limits, **bounds}}


def plain(value):
    """An exact decimal text of a fraction with a finite decimal expansion."""
    text = format(value.numerator * 10**12 // value.denominator, 'd')
    assert F(int(text), 10**12) == value
    sign, digits = ('-', text[1:]) if text[0] == '-' else ('', text)
    digits = digits.zfill(13)
    return f'{sign}{digits[:-12]}.{digits[-12:]}'


def scaled_covariance(market, k):
    return {**market, 'covariance': [[plain(F(v) * k) for v in row] for row in market['covariance']], 'ridge': plain(F(market['ridge']) * k)}


def market_of(base, structure):
    """The market of the base case with the assets of one grid structure, named a, b, c and d."""
    n = len(structure['covariance'])
    ids = list('abcd'[:n])
    return {**base['market'], 'assetIds': ids, 'covarianceAssetIds': ids, 'assetCurrencies': [base['market']['currency']] * n,
            'expectedReturns': structure.get('expectedReturns', ['0'] * n), 'covariance': structure['covariance'], 'ridge': structure['ridge']}


def refusal_input(base, row):
    return {**base, **row.get('change', {}), **{key: {**base[key], **row.get(key, {})} for key in ('market', 'limits')}}
