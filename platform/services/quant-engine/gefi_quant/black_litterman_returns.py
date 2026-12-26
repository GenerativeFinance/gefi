"""GF-M02 black-litterman-returns-1.0.0: combine an equilibrium prior with investor views into expected returns.

Black and Litterman (1992). This constructs expected returns; it does not choose weights. The unchanged
portfolio-optimiser-1.0.0 can read `optimiserExpectedReturns`. All arithmetic is exact rational:

    prior      pi = d S w
    posterior  m  = pi + tS P' (P tS P' + O)^-1 (Q - P pi)
"""
from fractions import Fraction as F
from itertools import combinations

from .portfolio_math import NumericalError, determinant, dot, market, solve
from .reference_common import blocked, day, decimal, fields, identity, metadata, ratio

VERSION = 'black-litterman-returns-1.0.0'
PLACES = 10 ** 12


def _decimal_string(value):
    """Half-even at 12 places, the most portfolio-optimiser-1.0.0 accepts."""
    units = round(value * PLACES)
    whole, part = divmod(abs(units), PLACES)
    return f"{'-' if units < 0 else ''}{whole}.{part:012d}"


def _views(c, n, when):
    fields(c, 'items covariance', 'views')
    items = c['items']
    if not isinstance(items, list) or len(items) > 4:
        raise NumericalError('VIEW_LIMIT', 'views.items')
    names, p, q = [], [], []
    for view in items:
        fields(view, 'id asOfDate exposures excessReturn', 'view')
        names.append(identity(view['id'], 'view.id'))
        if day(view['asOfDate'], 'view.asOfDate') > when:
            raise NumericalError('FUTURE_VIEW', 'view.asOfDate')
        if not isinstance(view['exposures'], list) or len(view['exposures']) != n:
            raise NumericalError('VIEW_DIMENSION', 'view.exposures')
        row = [decimal(x, 'view.exposures') for x in view['exposures']]
        if not any(row):
            raise NumericalError('VIEW_WITHOUT_EXPOSURE', 'view.exposures')
        p.append(row)
        q.append(decimal(view['excessReturn'], 'view.excessReturn'))
    k = len(items)
    if len(set(names)) != k:
        raise NumericalError('VIEW_ID', 'view.id')
    raw = c['covariance']
    if not isinstance(raw, list) or len(raw) != k or any(not isinstance(r, list) or len(r) != k for r in raw):
        raise NumericalError('VIEW_COVARIANCE_DIMENSION', 'views.covariance')
    omega = [[decimal(x, 'views.covariance') for x in row] for row in raw]
    if any(omega[i][j] != omega[j][i] for i in range(k) for j in range(k)):
        raise NumericalError('VIEW_COVARIANCE_ASYMMETRIC', 'views.covariance')
    for size in range(1, k + 1):
        for s in combinations(range(k), size):
            if determinant([[omega[i][j] for j in s] for i in s]) < 0:
                raise NumericalError('VIEW_COVARIANCE_NOT_PSD', 'views.covariance')
    return names, p, q, omega


def _posterior(prior, ts, p, q, omega):
    """Posterior mean, per-view changes, and covariance of the mean estimate."""
    n, k = len(prior), len(p)
    if not k:
        return list(prior), [], [list(row) for row in ts]
    loads = [[dot(row, view) for row in ts] for view in p]  # loads[v][i] = (tS P')[i][v]
    system = [[dot(p[a], loads[b]) + omega[a][b] for b in range(k)] for a in range(k)]
    pull = solve(system, [q[a] - dot(p[a], prior) for a in range(k)])
    if pull is None:
        raise NumericalError('VIEW_SYSTEM_SINGULAR', 'views')
    changes = [[loads[v][i] * pull[v] for i in range(n)] for v in range(k)]
    gains = [solve(system, [loads[v][j] for v in range(k)]) for j in range(n)]
    covariance = [[ts[i][j] - sum(loads[v][i] * gains[j][v] for v in range(k)) for j in range(n)] for i in range(n)]
    return [prior[i] + sum(change[i] for change in changes) for i in range(n)], changes, covariance


def black_litterman_returns(c):
    fields(c, 'market equilibrium views viewCovarianceScales requestedAssurance', 'blackLitterman')
    meta = metadata(c, 'GF-M02', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    m = c['market']
    fields(m, 'currency minorDigits asOfDate period covarianceAsOfDate covariancePeriod returnUnit covarianceUnit assetIds '
              'assetCurrencies covarianceAssetIds covariance covarianceSourceId', 'market')
    # Reuse the optimiser's market validation; it needs return and ridge fields that this model derives or does not use.
    size = len(m['assetIds']) if isinstance(m['assetIds'], list) else 0
    ids, _, sigma, _ = market({**m, 'expectedReturns': ['0'] * size, 'expectedReturnsSourceId': 'derived', 'ridge': '0'})
    n, when = len(ids), day(m['asOfDate'], 'asOfDate')

    e = c['equilibrium']
    fields(e, 'weights weightsAsOfDate weightsSourceId riskAversion priorScale riskFreeReturn', 'equilibrium')
    identity(e['weightsSourceId'], 'weightsSourceId')
    if day(e['weightsAsOfDate'], 'weightsAsOfDate') > when:
        raise NumericalError('FUTURE_EQUILIBRIUM', 'weightsAsOfDate')
    if not isinstance(e['weights'], list) or len(e['weights']) != n:
        raise NumericalError('EQUILIBRIUM_DIMENSION', 'equilibrium.weights')
    weights = [decimal(x, 'equilibrium.weights') for x in e['weights']]
    if min(weights) < 0 or sum(weights) != 1:
        raise NumericalError('EQUILIBRIUM_BUDGET', 'equilibrium.weights')
    aversion, scale, free = (decimal(e[key], key) for key in ('riskAversion', 'priorScale', 'riskFreeReturn'))
    if aversion <= 0:
        raise NumericalError('EQUILIBRIUM_RISK_AVERSION', 'riskAversion')
    if not 0 < scale <= 1:
        raise NumericalError('PRIOR_SCALE_RANGE', 'priorScale')

    names, p, q, omega = _views(c['views'], n, when)
    scales = c['viewCovarianceScales']
    if not isinstance(scales, list) or len(scales) > 8:
        raise NumericalError('VIEW_SCALE_LIMIT', 'viewCovarianceScales')
    factors = [decimal(x, 'viewCovarianceScales') for x in scales]
    if any(x <= 0 for x in factors) or factors != sorted(set(factors)) or (factors and not names):
        raise NumericalError('VIEW_SCALE_ORDER', 'viewCovarianceScales')

    prior = [aversion * dot(row, weights) for row in sigma]
    ts = [[scale * x for x in row] for row in sigma]
    mean, changes, covariance = _posterior(prior, ts, p, q, omega)
    total = [free + x for x in mean]
    if min(total) < -1:
        raise NumericalError('SIMPLE_RETURN_RANGE', 'posteriorTotalReturn')
    if max(total) >= 10 ** 6:
        raise NumericalError('POSTERIOR_RETURN_RANGE', 'posteriorTotalReturn')
    sensitivity = []
    for text, factor in zip(scales, factors):
        scaled = _posterior(prior, ts, p, q, [[factor * x for x in row] for row in omega])[0]
        sensitivity.append({'scale': text, 'posteriorExcessReturns': [ratio(x) for x in scaled]})
    return {**meta, 'currency': m['currency'], 'period': dict(m['period']), 'computationStatus': 'computed',
            'assets': [{'assetId': ids[i], 'equilibriumWeight': ratio(weights[i]), 'priorExcessReturn': ratio(prior[i]),
                        'posteriorExcessReturn': ratio(mean[i]), 'posteriorTotalReturn': ratio(total[i]),
                        'changeByView': [{'viewId': name, 'change': ratio(change[i])} for name, change in zip(names, changes)]}
                       for i in range(n)],
            'views': [{'viewId': name, 'viewExcessReturn': ratio(q[v]), 'priorExcessReturn': ratio(dot(p[v], prior)),
                       'posteriorExcessReturn': ratio(dot(p[v], mean))} for v, name in enumerate(names)],
            'meanEstimateCovariance': [[ratio(x) for x in row] for row in covariance],
            'viewCovarianceSensitivity': sensitivity,
            'optimiserExpectedReturns': [_decimal_string(x) for x in total],
            'viewStatus': 'caller_supplied_not_validated_forecasts'}
