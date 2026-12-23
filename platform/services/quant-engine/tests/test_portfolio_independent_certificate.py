"""GF-M02 (#115): an independent exact optimality certificate for portfolio-optimiser-1.0.0.

The pinned producer solves by enumerating active faces. This module does not reuse its constraint builder, its linear
solver or its candidate search. For seeded synthetic configurations that mix lower and upper bounds, group caps, an
L1 turnover cap around current weights, singular (rank-deficient) PSD covariance, an explicit ridge and both objectives,
it checks the returned weights against definitions written out again here:

1. feasibility from the definitions: sum w = 1, lower <= w <= upper, each group sum <= cap and
   sum |w - current| / 2 <= maxTurnover, all in exact rationals;
2. the reported objective, variance and effective variance equal the definitions;
3. the convex first-order condition: with g the exact gradient at w, min over the feasible polytope of g . v equals
   g . w. The minimum is found by enumerating the polytope's vertices with this module's own elimination;
4. no point on a rational simplex grid that is feasible by the definitions has a lower objective than the result;
5. the producer reports `infeasible` exactly when the independent vertex enumeration finds no feasible point, and
   never when a grid point is feasible.

The configurations are synthetic test inputs, not market data. Nothing here changes the producer, its declaration or
any retained attempt, and a pass is arithmetic conformance, not evidence of investment utility.
"""
from fractions import Fraction as F
from itertools import combinations, product
import copy
import random
import unittest

from gefi_quant.portfolio_optimiser import portfolio_optimiser
from test_portfolio_optimiser import base

SEEDS = range(60)


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def text(x):
    """Exact decimal string for a rational whose denominator divides a power of ten."""
    x = F(x)
    scale = 1
    while (x * scale).denominator != 1:
        scale *= 10
        if scale > 10 ** 12:
            raise ValueError('not a terminating decimal: %s' % x)
    whole, digits = abs(x.numerator * scale // x.denominator), len(str(scale)) - 1
    sign = '-' if x < 0 else ''
    if digits == 0:
        return sign + str(whole)
    return sign + '%d.%0*d' % (whole // scale, digits, whole % scale)


def composition(rng, n, units):
    cuts = sorted(rng.randint(0, units) for _ in range(n - 1))
    parts = [b - a for a, b in zip([0] + cuts, cuts + [units])]
    return [F(p, units) for p in parts]


def synthetic(seed):
    """A seeded configuration covering bounds, groups, turnover, singular covariance and both objectives."""
    rng = random.Random(seed)
    n = rng.choice([2, 3, 3, 4])
    ids = ['x%d' % i for i in range(n)]
    rank = rng.randint(1, n)
    factor = [[F(rng.randint(-3, 3), 10) for _ in range(rank)] for _ in range(n)]
    cov = [[sum((factor[i][k] * factor[j][k] for k in range(rank)), F(0)) for j in range(n)] for i in range(n)]
    c = base()
    m = c['market']
    m.update(assetIds=ids, covarianceAssetIds=ids, assetCurrencies=['USD'] * n,
             expectedReturns=[text(F(rng.randint(-20, 30), 100)) for _ in range(n)],
             covariance=[[text(v) for v in row] for row in cov],
             ridge=rng.choice(['0', '0', '0.01']))
    c['objective'] = rng.choice(['minimum_variance', 'mean_variance'])
    c['riskAversion'] = rng.choice(['0.5', '2', '7'])
    lower = [rng.choice([F(0), F(0), F(0), F(1, 10)]) for _ in range(n)]
    upper = [rng.choice([F(1), F(1), F(1), F(3, 5), F(1, 2)]) for _ in range(n)]
    groups = []
    for g in range(rng.choice([0, 0, 1, 2])):
        members = rng.sample(ids, rng.randint(1, n))
        groups.append({'id': 'g%d' % g, 'assetIds': members, 'maxWeight': text(rng.choice([F(3, 10), F(1, 2), F(7, 10)]))})
    current, turnover = None, None
    if rng.random() < 0.5:
        current = composition(rng, n, 20)
        turnover = rng.choice([F(0), F(1, 20), F(1, 5), F(1, 2)])
    c['limits'] = {'lower': [text(v) for v in lower], 'upper': [text(v) for v in upper], 'groups': groups,
                   'currentWeights': None if current is None else [text(v) for v in current],
                   'maxTurnover': None if turnover is None else text(turnover)}
    return c


class Problem:
    """The configuration re-read from its strings; no producer helper is used."""

    def __init__(self, c):
        m, lim = c['market'], c['limits']
        self.ids = m['assetIds']
        self.n = len(self.ids)
        self.mu = [F(v) for v in m['expectedReturns']]
        self.q = [[F(v) for v in row] for row in m['covariance']]
        ridge = F(m['ridge'])
        self.qe = [[self.q[i][j] + (ridge if i == j else 0) for j in range(self.n)] for i in range(self.n)]
        self.lower = [F(v) for v in lim['lower']]
        self.upper = [F(v) for v in lim['upper']]
        self.groups = [([self.ids.index(a) for a in g['assetIds']], F(g['maxWeight'])) for g in lim['groups']]
        self.current = None if lim['currentWeights'] is None else [F(v) for v in lim['currentWeights']]
        self.turnover = None if lim['maxTurnover'] is None else F(lim['maxTurnover'])
        self.minimum_variance = c['objective'] == 'minimum_variance'
        self.alpha = F(2) if self.minimum_variance else F(c['riskAversion'])

    def quad(self, w, q):
        return sum((w[i] * q[i][j] * w[j] for i in range(self.n) for j in range(self.n)), F(0))

    def objective(self, w):
        linear = F(0) if self.minimum_variance else sum((a * b for a, b in zip(self.mu, w)), F(0))
        return self.alpha / 2 * self.quad(w, self.qe) - linear

    def gradient(self, w):
        g = [self.alpha * sum((self.qe[i][j] * w[j] for j in range(self.n)), F(0)) for i in range(self.n)]
        return g if self.minimum_variance else [x - y for x, y in zip(g, self.mu)]

    def feasible(self, w):
        """Feasibility straight from the definitions (budget, bounds, groups, one-way turnover)."""
        if sum(w) != 1 or any(not lo <= x <= up for x, lo, up in zip(w, self.lower, self.upper)):
            return False
        if any(sum(w[i] for i in members) > cap for members, cap in self.groups):
            return False
        if self.turnover is not None and sum(abs(x - y) for x, y in zip(w, self.current)) / 2 > self.turnover:
            return False
        return True

    def halfspaces(self):
        """The feasible set as a . w <= b rows (budget handled separately). The L1 ball is the intersection over sign
        vectors s of s . (w - current) <= 2 * turnover."""
        rows = []
        for i in range(self.n):
            unit = [F(int(i == j)) for j in range(self.n)]
            rows.append((unit, self.upper[i]))
            rows.append(([-x for x in unit], -self.lower[i]))
        for members, cap in self.groups:
            rows.append(([F(int(j in members)) for j in range(self.n)], cap))
        if self.turnover is not None:
            for signs in product((1, -1), repeat=self.n):
                rows.append(([F(s) for s in signs], 2 * self.turnover + sum(s * x for s, x in zip(signs, self.current))))
        return rows

    def vertices(self):
        """Every vertex of {sum w = 1} intersected with the halfspaces, by exact Gauss-Jordan elimination."""
        found = set()
        rows = self.halfspaces()
        for chosen in combinations(rows, self.n - 1):
            system = [[F(1)] * self.n + [F(1)]] + [list(a) + [b] for a, b in chosen]
            w = eliminate(system, self.n)
            if w is not None and self.feasible(w):
                found.add(tuple(w))
        return found

    def grid(self, steps):
        for cuts in combinations(range(steps + self.n - 1), self.n - 1):
            edges = (-1,) + cuts + (steps + self.n - 1,)
            w = [F(edges[k + 1] - edges[k] - 1, steps) for k in range(self.n)]
            if self.feasible(w):
                yield w


def eliminate(system, n):
    a = [list(row) for row in system]
    for col in range(n):
        pivot = next((r for r in range(col, n) if a[r][col] != 0), None)
        if pivot is None:
            return None
        a[col], a[pivot] = a[pivot], a[col]
        p = a[col][col]
        a[col] = [v / p for v in a[col]]
        for r in range(n):
            if r != col and a[r][col] != 0:
                k = a[r][col]
                a[r] = [v - k * x for v, x in zip(a[r], a[col])]
    return [a[r][n] for r in range(n)]


def rank(matrix):
    a = [list(row) for row in matrix]
    r = 0
    for col in range(len(a[0])):
        pivot = next((k for k in range(r, len(a)) if a[k][col] != 0), None)
        if pivot is None:
            continue
        a[r], a[pivot] = a[pivot], a[r]
        for k in range(r + 1, len(a)):
            f = a[k][col] / a[r][col]
            a[k] = [v - f * x for v, x in zip(a[k], a[r])]
        r += 1
    return r


def certificate_failures(c, result):
    """Return the list of failed independent checks for one producer result (empty when it is certified)."""
    p = Problem(c)
    vertices = p.vertices()
    steps = 20 if p.n == 4 else 40
    grid = list(p.grid(steps))
    if result['computationStatus'] == 'infeasible':
        bad = []
        if vertices:
            bad.append('reported_infeasible_but_vertex_exists')
        if grid:
            bad.append('reported_infeasible_but_grid_point_feasible')
        return bad
    bad = []
    if result['computationStatus'] != 'optimal':
        return ['unexpected_status:%s' % result['computationStatus']]
    w = [fr(x['weight']) for x in result['weights']]
    if [x['assetId'] for x in result['weights']] != p.ids:
        bad.append('asset_order')
    if not p.feasible(w):
        bad.append('infeasible_weights')
    if fr(result['objective']) != p.objective(w):
        bad.append('objective_identity')
    if fr(result['variance']) != p.quad(w, p.q) or fr(result['effectiveVariance']) != p.quad(w, p.qe):
        bad.append('variance_identity')
    if not vertices:
        bad.append('optimal_but_no_vertex')
    else:
        g = p.gradient(w)
        here = sum((a * b for a, b in zip(g, w)), F(0))
        if min(sum((a * b for a, b in zip(g, v)), F(0)) for v in vertices) != here:
            bad.append('first_order_condition')
    best = p.objective(w)
    if any(p.objective(v) < best for v in grid):
        bad.append('grid_point_beats_result')
    if any(p.objective(list(v)) < best for v in vertices):
        bad.append('vertex_beats_result')
    if p.current is not None:
        expected = sum(abs(x - y) for x, y in zip(w, p.current)) / 2
        if result['oneWayTurnover'] is None or fr(result['oneWayTurnover']) != expected:
            bad.append('turnover_identity')
    elif result['oneWayTurnover'] is not None:
        bad.append('turnover_without_current')
    return bad


class PortfolioIndependentCertificateTests(unittest.TestCase):
    def test_hand_case_has_a_known_certificate(self):
        # Diagonal 2-asset minimum variance (9/13, 4/13) with a turnover cap of 1/10 from (1/2, 1/2): the cap binds at
        # (3/5, 2/5); the gradient 2*diag(0.04, 0.09)*(3/5, 2/5) = (6/125, 9/125) is minimised over the feasible segment
        # [(2/5, 3/5), (3/5, 2/5)] at (3/5, 2/5).
        c = base()
        c['limits'].update(currentWeights=['0.5', '0.5'], maxTurnover='0.1')
        result = portfolio_optimiser(c)
        self.assertEqual([fr(x['weight']) for x in result['weights']], [F(3, 5), F(2, 5)])
        self.assertEqual(Problem(c).vertices(), {(F(2, 5), F(3, 5)), (F(3, 5), F(2, 5))})
        self.assertEqual(certificate_failures(c, result), [])

    def test_certificate_rejects_a_suboptimal_or_infeasible_answer(self):
        # The checker is not vacuous: a feasible but suboptimal answer, an infeasible answer and a false infeasibility
        # report are each caught.
        c = base()
        good = portfolio_optimiser(c)
        worse = copy.deepcopy(good)
        worse['weights'][0]['weight'] = {'numerator': '1', 'denominator': '2'}
        worse['weights'][1]['weight'] = {'numerator': '1', 'denominator': '2'}
        p = Problem(c)
        half = [F(1, 2), F(1, 2)]
        worse['objective'] = {'numerator': str(p.objective(half).numerator), 'denominator': str(p.objective(half).denominator)}
        v = p.quad(half, p.q)
        worse['variance'] = worse['effectiveVariance'] = {'numerator': str(v.numerator), 'denominator': str(v.denominator)}
        self.assertIn('first_order_condition', certificate_failures(c, worse))
        self.assertIn('grid_point_beats_result', certificate_failures(c, worse))
        capped = copy.deepcopy(c)
        capped['limits']['upper'][0] = '0.6'
        self.assertIn('infeasible_weights', certificate_failures(capped, good))
        self.assertIn('reported_infeasible_but_vertex_exists',
                      certificate_failures(c, {**good, 'computationStatus': 'infeasible', 'weights': None}))

    def test_seeded_constrained_cases_are_independently_certified(self):
        statuses = {'optimal': 0, 'infeasible': 0}
        covered = set()
        for seed in SEEDS:
            c = synthetic(seed)
            with self.subTest(seed=seed):
                result = portfolio_optimiser(copy.deepcopy(c))
                self.assertEqual(certificate_failures(c, result), [])
                statuses[result['computationStatus']] += 1
                p = Problem(c)
                covered.add(('n', p.n))
                covered.add(('objective', c['objective']))
                if p.groups:
                    covered.add('groups')
                if p.turnover is not None:
                    covered.add('turnover')
                if any(lo > 0 for lo in p.lower):
                    covered.add('lower')
                if c['market']['ridge'] != '0':
                    covered.add('ridge')
                if rank(p.q) < p.n:
                    covered.add('singular')
                if result['computationStatus'] == 'optimal' and any(r['binding'] and r['id'].startswith('turnover')
                                                                    for r in result['constraintReport']):
                    covered.add('binding_turnover')
                if result['computationStatus'] == 'optimal' and any(r['binding'] and r['id'].startswith('group')
                                                                    for r in result['constraintReport']):
                    covered.add('binding_group')
        # The seeded population must exercise every constraint family and both outcomes, so a pass is not vacuous.
        self.assertGreater(statuses['optimal'], 0)
        self.assertGreater(statuses['infeasible'], 0)
        for needed in [('n', 2), ('n', 3), ('n', 4), ('objective', 'minimum_variance'), ('objective', 'mean_variance'),
                       'groups', 'turnover', 'lower', 'ridge', 'singular', 'binding_turnover', 'binding_group']:
            self.assertIn(needed, covered)

    def test_permuting_assets_permutes_the_certified_optimum_value(self):
        # The optimum value is order-independent even when ties make the weights non-unique.
        for seed in range(0, 60, 12):
            c = synthetic(seed)
            result = portfolio_optimiser(copy.deepcopy(c))
            n = len(c['market']['assetIds'])
            order = list(reversed(range(n)))
            d = copy.deepcopy(c)
            m, lim = d['market'], d['limits']
            for key in ['assetIds', 'assetCurrencies', 'expectedReturns', 'covarianceAssetIds']:
                m[key] = [c['market'][key][i] for i in order]
            m['covariance'] = [[c['market']['covariance'][i][j] for j in order] for i in order]
            for key in ['lower', 'upper']:
                lim[key] = [c['limits'][key][i] for i in order]
            if lim['currentWeights'] is not None:
                lim['currentWeights'] = [c['limits']['currentWeights'][i] for i in order]
            permuted = portfolio_optimiser(d)
            with self.subTest(seed=seed):
                self.assertEqual(permuted['computationStatus'], result['computationStatus'])
                self.assertEqual(certificate_failures(d, permuted), [])
                if result['computationStatus'] == 'optimal':
                    self.assertEqual(permuted['objective'], result['objective'])


if __name__ == '__main__':
    unittest.main()
