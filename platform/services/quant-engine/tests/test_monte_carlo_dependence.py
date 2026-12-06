"""GF-M88 (#200): realized cross-state dependence matches the declared correlation.

The moment, zero-volatility and covariance-validity checks are all per-state or about rejecting bad
matrices. None of them would catch an engine that validates a correlation matrix and then applies
it wrongly, for example by indexing the Cholesky factor transposed. Each state's marginal
distribution would still be correct, so every per-state check would still pass.

This test is black-box. Each engine call uses paths=1 and steps=1, so terminalMean is exactly one
joint draw. Distinct seeds give independent draws. Over one 365-day step, the log return of state j
is log_mu_j*dt + sigma_j*sqrt(dt)*(L z)_j, so the correlation of log returns equals the declared
correlation, whatever the drift convention.

The tolerance was fixed before any observation: for each pair,
|atanh(r_hat) - atanh(rho)| * sqrt(N - 3) <= 4.0, with N = 1500. Under the declared process that
statistic is approximately standard normal. The false-alarm probability is about 6.3e-5 per pair,
or under 2e-4 for the three pairs. The draws are seeded, so the test is deterministic.
"""
import copy, math, statistics
import unittest
from unittest import mock

import gefi_quant.monte_carlo as mc
from gefi_quant.monte_carlo import monte_carlo

N = 1500
Z_LIMIT = 4.0
RHO = [[1, 0.6, -0.3], [0.6, 1, 0.2], [-0.3, 0.2, 1]]
LEVELS = (100, 50, 200)
BASE = dict(
    process="correlated_geometric_index", currency=None, stateUnit="dimensionless_index_level",
    timeBasis="ACT/365F", startDate="2026-01-01", stepDays=365, steps=1, paths=1,
    rng="pcg32-xsh-rr-64-32-box-muller-v1", seed="0", stream="54",
    driftConvention="log_return_mean",
    states=[dict(id=f"s{j}", initialLevel=LEVELS[j], annualDriftPpm=30000 * j,
                 annualVolatilityPpm=(150000, 250000, 400000)[j]) for j in range(3)],
    correlation=RHO, samplePaths=0,
)


def draws():
    out = []
    for i in range(N):
        c = copy.deepcopy(BASE)
        c["seed"] = str(1000 + i)
        terminal = monte_carlo(c)["terminal"]
        out.append([math.log(terminal[j]["terminalMean"] / LEVELS[j]) for j in range(3)])
    return out


def pair_statistics(samples):
    stats = {}
    for a in range(3):
        for b in range(a + 1, 3):
            r = statistics.correlation([s[a] for s in samples], [s[b] for s in samples])
            stats[(a, b)] = (r, abs(math.atanh(r) - math.atanh(RHO[a][b])) * math.sqrt(N - 3))
    return stats


class RealizedDependenceTests(unittest.TestCase):
    def test_realized_log_return_correlation_matches_declared_matrix(self):
        stats = pair_statistics(draws())
        for pair, (r, z) in stats.items():
            with self.subTest(pair=pair, r=r, z=z):
                self.assertLessEqual(z, Z_LIMIT)

    def test_check_detects_a_transposed_cholesky_factor(self):
        # Mutation control: the same validated matrix applied through L^T instead of L. This
        # changes only the dependence. The check above must reject it.
        original = mc._cholesky

        def transposed(correlation, n):
            lower = original(correlation, n)
            return [[lower[k][j] for k in range(n)] for j in range(n)]

        with mock.patch.object(mc, "_cholesky", transposed):
            stats = pair_statistics(draws())
        self.assertGreater(max(z for _, z in stats.values()), Z_LIMIT)

    def test_marginal_volatility_unchanged_by_correlation(self):
        # The correlation must not distort the marginals: each state's log-return standard
        # deviation stays within the chi-square bound of its declared sigma: |s/sigma - 1| <= 4 * sqrt(1 / (2(N-1))).
        samples = draws()
        bound = Z_LIMIT * math.sqrt(1 / (2 * (N - 1)))
        for j, sigma in enumerate((0.15, 0.25, 0.4)):
            s = statistics.stdev(x[j] for x in samples)
            with self.subTest(state=j, s=s):
                self.assertLessEqual(abs(s / sigma - 1), bound)


if __name__ == "__main__":
    unittest.main()
