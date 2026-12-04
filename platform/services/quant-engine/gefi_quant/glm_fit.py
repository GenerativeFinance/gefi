"""Deterministic ridge-penalised multinomial-logit fitting (binary logistic is K=1).

Newton-Raphson with step halving on the penalised log-likelihood. Features
are standardised on the training rows only; the ridge penalty applies on that
standardised scale and never to intercepts. Coefficients and their
covariance (inverse penalised observed information) are mapped back to the
raw feature scale. Non-convergence, divergence and separation (singular information) are
reported, never hidden. Floating-point
(IEEE double, `math.fsum`) results are deterministic for a given input order.
"""
import math
from .cash import NumericalError


def _solve(a, b):
    """Dense Gaussian elimination with partial pivoting; returns x with a x = b (b: list of columns)."""
    n = len(a)
    m = [row[:] + [col[i] for col in b] for i, row in enumerate(a)]
    width = n + len(b)
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(m[r][c]))
        if abs(m[p][c]) < 1e-12:
            raise NumericalError('SINGULAR_INFORMATION', 'design')
        m[c], m[p] = m[p], m[c]
        piv = m[c][c]
        m[c] = [x / piv for x in m[c]]
        for r in range(n):
            if r != c and m[r][c] != 0.0:
                f = m[r][c]
                m[r] = [x - f * y for x, y in zip(m[r], m[c])]
    return [[m[i][n + j] for i in range(n)] for j in range(width - n)]


def _probabilities(beta, x):
    """Class 0 is the reference; returns [p0, p1..pK] with a max-shifted softmax."""
    z = [0.0] + [math.fsum(b * v for b, v in zip(row, x)) for row in beta]
    top = max(z)
    e = [math.exp(v - top) for v in z]
    s = math.fsum(e)
    return [v / s for v in e]


def _loglik(beta, xs, ys, ridge):
    ll = math.fsum(math.log(max(_probabilities(beta, x)[y], 1e-300)) for x, y in zip(xs, ys))
    return ll - 0.5 * ridge * math.fsum(b * b for row in beta for b in row[1:])


def fit_multinomial(raw, ys, classes, ridge, max_iterations, tolerance):
    """raw: rows of feature values (no intercept); ys: 0..classes outcome codes (0 = reference)."""
    n, p = len(raw), len(raw[0]) if raw else 0
    if n < 2 or any(len(r) != p for r in raw):
        raise NumericalError('INSUFFICIENT_TRAINING', 'rows')
    if any(type(y) is not int or not 0 <= y <= classes for y in ys) or len(set(ys)) < 2:
        raise NumericalError('OUTCOME_VARIATION', 'rows')
    means = [math.fsum(r[j] for r in raw) / n for j in range(p)]
    sds = [math.sqrt(math.fsum((r[j] - means[j]) ** 2 for r in raw) / n) for j in range(p)]
    if any(s == 0 for s in sds):
        raise NumericalError('CONSTANT_FEATURE', 'features')
    xs = [[1.0] + [(r[j] - means[j]) / sds[j] for j in range(p)] for r in raw]
    q = p + 1
    beta = [[0.0] * q for _ in range(classes)]
    size = classes * q
    status, iterations, ll = 'not_converged', 0, _loglik(beta, xs, ys, ridge)

    def derivatives(beta):
        grad = [0.0] * size
        info = [[0.0] * size for _ in range(size)]
        for x, y in zip(xs, ys):
            pr = _probabilities(beta, x)
            for k in range(classes):
                resid = (1.0 if y == k + 1 else 0.0) - pr[k + 1]
                for j in range(q):
                    grad[k * q + j] += resid * x[j]
                for l in range(classes):
                    w = pr[k + 1] * ((1.0 if k == l else 0.0) - pr[l + 1])
                    if w == 0.0:
                        continue
                    for j in range(q):
                        for m_ in range(q):
                            info[k * q + j][l * q + m_] += w * x[j] * x[m_]
        for k in range(classes):
            for j in range(1, q):
                grad[k * q + j] -= ridge * beta[k][j]
                info[k * q + j][k * q + j] += ridge
        return grad, info

    for iterations in range(1, max_iterations + 1):
        grad, info = derivatives(beta)
        try:
            step = _solve(info, [grad])[0]
        except NumericalError:
            status = 'separation_or_singular'
            break
        t = 1.0
        while True:
            trial = [[beta[k][j] + t * step[k * q + j] for j in range(q)] for k in range(classes)]
            trial_ll = _loglik(trial, xs, ys, ridge)
            if trial_ll >= ll - 1e-12 or t < 1e-6:
                break
            t /= 2
        beta, ll = trial, trial_ll
        if max(abs(t * s) for s in step) < tolerance:
            status = 'converged'
            break
        if max(abs(b) for row in beta for b in row) > 1e6:
            status = 'diverged'
            break
    _, info = derivatives(beta)
    try:
        cov_std = _solve(info, [[1.0 if i == j else 0.0 for i in range(size)] for j in range(size)])
    except NumericalError:
        cov_std = None
    # raw = T std per class: intercept_raw = b0 - sum(b_j m_j / s_j); b_raw_j = b_j / s_j
    t_row = [[1.0] + [-means[j] / sds[j] for j in range(p)]] + [[0.0] * (j + 1) + [1.0 / sds[j]] + [0.0] * (p - j - 1) for j in range(p)]
    coefficients, errors = [], []
    for k in range(classes):
        b = beta[k]
        coefficients.append([math.fsum(t_row[i][j] * b[j] for j in range(q)) for i in range(q)])
        if cov_std is None:
            errors.append(None)
            continue
        block = [[cov_std[k * q + j][k * q + m_] for m_ in range(q)] for j in range(q)]
        errors.append([math.sqrt(max(0.0, math.fsum(t_row[i][j] * block[j][m_] * t_row[i][m_] for j in range(q) for m_ in range(q))))
                       for i in range(q)])
    return {'status': status, 'iterations': iterations, 'penalisedLogLikelihood': ll,
            'logLikelihood': math.fsum(math.log(max(_probabilities(beta, x)[y], 1e-300)) for x, y in zip(xs, ys)),
            'coefficients': coefficients, 'standardErrors': errors, 'means': means, 'scales': sds, 'n': n}
