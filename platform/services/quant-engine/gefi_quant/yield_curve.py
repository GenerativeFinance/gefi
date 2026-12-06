"""GF-M04 yield-curve conventions, forward-implied comparison curves and rolling-origin factor forecasts.

Supported subset: zero-rate curves quoted in percent or basis points on
strictly increasing month tenors (t = months/12 year fraction), annual,
semiannual, continuous or simple compounding, log-discount-factor
interpolation without extrapolation, a fixed-lambda Nelson-Siegel fit and a
direct h-step AR(1) on its three factors (random walk when under-identified).
No positive-yield assumption; non-positive discount bases are rejected.
Decimal arithmetic uses a 40-digit context.
"""
import math
import re
from decimal import Decimal, localcontext
from fractions import Fraction as F
from .cash import NumericalError
from .reference_common import fields, identity, metadata, blocked, integer
from .forecast_common import number, rows, choice, text, sqrt_text, mean, ols, registration, evaluation_meta, utc

VERSION = 'yield-curve-1.0.0'
EVALUATION_VERSION = 'yield-curve-evaluation-1.1.0'
COMPOUNDING = ('annual', 'semiannual', 'continuous', 'simple')
PREC = 40


def D(x):
    return Decimal(x.numerator) / Decimal(x.denominator) if isinstance(x, F) else Decimal(x)


def discount(rate, months, compounding):
    """rate is a decimal fraction (0.05 = 5%)."""
    with localcontext() as ctx:
        ctx.prec = PREC
        t, r = D(F(months, 12)), D(rate)
        if compounding == 'continuous':
            return (-r * t).exp()
        if compounding == 'simple':
            base = 1 + r * t
            if base <= 0:
                raise NumericalError('NONPOSITIVE_DISCOUNT_BASE', 'rate')
            return 1 / base
        m = 1 if compounding == 'annual' else 2
        base = 1 + r / m
        if base <= 0:
            raise NumericalError('NONPOSITIVE_DISCOUNT_BASE', 'rate')
        return (-(m * t) * base.ln()).exp()


def rate_from_discount(df, months, compounding):
    with localcontext() as ctx:
        ctx.prec = PREC
        df, t = D(df), D(F(months, 12))
        if df <= 0:
            raise NumericalError('NONPOSITIVE_DISCOUNT_FACTOR', 'discountFactor')
        if compounding == 'continuous':
            return -df.ln() / t
        if compounding == 'simple':
            return (1 / df - 1) / t
        m = 1 if compounding == 'annual' else 2
        return m * ((-df.ln() / (m * t)).exp() - 1)


def parse_curve(c, field='curve'):
    fields(c, 'curveId geography asOf period constructionVersion compounding unit regime points', field)
    for k in ('curveId', 'geography', 'constructionVersion'):
        identity(c[k], f'{field}.{k}')
    as_of = utc(c['asOf'], f'{field}.asOf')
    if not isinstance(c['period'], str) or not re.fullmatch(r'[0-9]{4}-(0[1-9]|1[0-2])', c['period']):
        raise NumericalError('INVALID_PERIOD', f'{field}.period')
    choice(c['compounding'], COMPOUNDING, f'{field}.compounding')
    unit = choice(c['unit'], ('percent', 'bp'), f'{field}.unit')
    choice(c['regime'], ('calm', 'stressed', 'unlabelled'), f'{field}.regime')
    scale = 100 if unit == 'percent' else 10000
    points, last = [], 0
    for i, p in enumerate(rows(c['points'], f'{field}.points', 60, 2)):
        fields(p, 'tenorMonths rate', f'{field}.points.{i}')
        months = integer(p['tenorMonths'], 1, 600, f'{field}.points.{i}.tenorMonths')
        if months <= last:
            raise NumericalError('TENOR_ORDER', f'{field}.points.{i}.tenorMonths')
        last = months
        r = number(p['rate'], f'{field}.points.{i}.rate', -20 * scale // 100, 100 * scale // 100) / scale
        points.append((months, r))
    dfs = []
    for months, r in points:
        df = discount(r, months, c['compounding'])
        back = F(rate_from_discount(df, months, c['compounding']))
        if abs(back - r) > F(1, 10 ** 25):
            raise NumericalError('ROUND_TRIP', f'{field}.points')
        dfs.append(df)
    return {'compounding': c['compounding'], 'points': points, 'dfs': dfs, 'period': c['period'], 'asOf': as_of, 'regime': c['regime'],
            'curveId': c['curveId'], 'geography': c['geography'], 'constructionVersion': c['constructionVersion']}


def interpolated_df(curve, months):
    knots = curve['points']
    if 0 < months < knots[0][0]:  # declared short-end convention: first knot's zero rate held flat
        return discount(knots[0][1], months, curve['compounding'])
    if not knots[0][0] <= months <= knots[-1][0]:
        return None
    for (m0, _), (m1, _), d0, d1 in zip(knots, knots[1:], curve['dfs'], curve['dfs'][1:]):
        if m0 <= months <= m1:
            with localcontext() as ctx:
                ctx.prec = PREC
                w = D(F(months - m0, m1 - m0))
                return ((1 - w) * d0.ln() + w * d1.ln()).exp()
    return curve['dfs'][0]


def forward_implied(curve, horizon, tenors):
    """Zero rates for each tenor starting `horizon` months ahead implied by today's curve."""
    out = {}
    start = Decimal(1) if horizon == 0 else interpolated_df(curve, horizon)
    for months in tenors:
        end = interpolated_df(curve, horizon + months)
        if start is None or end is None:
            out[months] = None
            continue
        with localcontext() as ctx:
            ctx.prec = PREC
            out[months] = F(rate_from_discount(end / start, months, curve['compounding']))
    return out


def loadings(months, lam):
    with localcontext() as ctx:
        ctx.prec = PREC
        x = D(lam) * months
        e = (-x).exp()
        slope = (1 - e) / x
        return [F(slope), F(slope - e)]


def ns_fit(curve, lam):
    if len(curve['points']) < 4:
        raise NumericalError('INSUFFICIENT_TENORS', 'points')
    xs = [loadings(m, lam) for m, _ in curve['points']]
    beta = ols(xs, [r for _, r in curve['points']], 'nelsonSiegel')
    return beta


def ns_rate(beta, months, lam):
    l1, l2 = loadings(months, lam)
    return beta[0] + beta[1] * l1 + beta[2] * l2


def _bp(x):
    return x * 10000


def curve_snapshot(c):
    fields(c, 'curve horizonMonths lambdaPerMonth requestedAssurance', 'yieldCurve')
    meta = metadata(c, 'GF-M04', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    curve = parse_curve(c['curve'])
    h = integer(c['horizonMonths'], 0, 120, 'horizonMonths')
    lam = number(c['lambdaPerMonth'], 'lambdaPerMonth', F(1, 1000), F(1))
    tenors = [m for m, _ in curve['points']]
    beta = ns_fit(curve, lam)
    fwd = forward_implied(curve, h, tenors)
    return {**meta, 'computationStatus': 'completed', 'curveId': curve['curveId'], 'constructionVersion': curve['constructionVersion'],
            'dayCount': 'months/12', 'compounding': curve['compounding'],
            'points': [{'tenorMonths': m, 'ratePercent': text(r * 100), 'discountFactor': text(F(df), 18)}
                       for (m, r), df in zip(curve['points'], curve['dfs'])],
            'nelsonSiegel': {'lambdaPerMonth': text(lam), 'level': text(beta[0] * 100), 'slope': text(beta[1] * 100), 'curvature': text(beta[2] * 100),
                             'fitRmseBp': sqrt_text(mean((_bp(ns_rate(beta, m, lam) - r)) ** 2 for m, r in curve['points']))},
            'forwardImplied': {'label': 'forward_implied_comparison_not_a_forecast', 'horizonMonths': h,
                               'ratesPercent': {str(m): text(v * 100) if v is not None else None for m, v in fwd.items()}},
            'limitations': ['zero-rate inputs only; no bootstrap from coupon instruments', 'no extrapolation beyond the last knot']}


def _ar_forecast(history, h):
    """Direct h-step AR(1) per factor; random walk when fewer than 3 pairs or singular."""
    out, methods = [], []
    for k in range(3):
        series = [b[k] for b in history]
        pairs = [(series[s], series[s + h]) for s in range(len(series) - h)]
        try:
            if len(pairs) < 3:
                raise NumericalError('SINGULAR_DESIGN', 'factor')
            a, b = ols([[x] for x, _ in pairs], [y for _, y in pairs], 'factor')
            out.append(a + b * series[-1]); methods.append('direct_ar1')
        except NumericalError:
            out.append(series[-1]); methods.append('random_walk')
    return out, methods


def rolling_forecast(c):
    """Rolling-origin evaluation: bp RMSE by tenor vs unchanged and forward-implied baselines."""
    fields(c, 'registration curves horizonMonths lambdaPerMonth minHistory intervalLevel', 'evaluation')
    curves = [parse_curve(x, f'curves.{i}') for i, x in enumerate(rows(c['curves'], 'curves', 600, 3))]
    h = integer(c['horizonMonths'], 1, 120, 'horizonMonths')
    lam = number(c['lambdaPerMonth'], 'lambdaPerMonth', F(1, 1000), F(1))
    minimum = integer(c['minHistory'], 2, 600, 'minHistory')
    level = number(c['intervalLevel'], 'intervalLevel', F(1, 2), F(99, 100))
    first = curves[0]
    tenors = [m for m, _ in first['points']]
    for i, cur in enumerate(curves):
        if ([m for m, _ in cur['points']] != tenors or cur['compounding'] != first['compounding']
                or cur['constructionVersion'] != first['constructionVersion'] or cur['geography'] != first['geography']):
            raise NumericalError('CURVE_CONVENTION_CHANGE', f'curves.{i}')
        y, mo = int(cur['period'][:4]), int(cur['period'][5:])
        y0, m0 = int(first['period'][:4]), int(first['period'][5:])
        if (y - y0) * 12 + mo - m0 != i:
            raise NumericalError('NON_CONSECUTIVE_PERIODS', f'curves.{i}.period')
        published = cur['asOf']
        if (published.year, published.month) < (y, mo) or (i and published <= curves[i - 1]['asOf']):
            raise NumericalError('CURVE_AVAILABILITY_ORDER', f'curves.{i}.asOf')
    registration(c['registration'], [cur['asOf'] for cur in curves[minimum + h - 1:]])
    betas = [ns_fit(cur, lam) for cur in curves]
    records, past_errors = [], {m: [] for m in tenors}
    for t in range(minimum - 1, len(curves) - h):
        origin, actual = curves[t], curves[t + h]
        # An earlier forecast error is admissible when its target curve has been published.
        if len(records) >= h:
            matured = records[-h]['tenors']
            for m in tenors:
                previous = matured[m]
                past_errors[m].append(abs(previous['model'] - previous['actual']))
        factors, methods = _ar_forecast(betas[:t + 1], h)
        fwd = forward_implied(origin, h, tenors)
        row = {'originPeriod': origin['period'], 'targetPeriod': actual['period'], 'regime': actual['regime'], 'factorMethods': methods,
               'maturedIntervalErrors': len(past_errors[tenors[0]]),
               'factorErrors': [f - b for f, b in zip(factors, betas[t + h])], 'tenors': {}}
        for (m, now), (_, truth) in zip(origin['points'], actual['points']):
            model = ns_rate(factors, m, lam)
            q = sorted(past_errors[m])
            rank = math.ceil(level * (len(q) + 1))
            width = q[rank - 1] if q and rank <= len(q) else None
            row['tenors'][m] = {'model': model, 'unchanged': now, 'forward': fwd[m], 'actual': truth,
                                'covered': None if width is None else abs(model - truth) <= width}
        records.append(row)
    if not records:
        raise NumericalError('NO_EVALUATION_ORIGINS', 'curves')

    def summarise(group):
        out = {}
        for m in tenors:
            cells = [r['tenors'][m] for r in group]
            fw = [x for x in cells if x['forward'] is not None]
            cov = [x['covered'] for x in cells if x['covered'] is not None]
            out[str(m)] = {
                'modelRmseBp': sqrt_text(mean(_bp(x['model'] - x['actual']) ** 2 for x in cells)),
                'unchangedRmseBp': sqrt_text(mean(_bp(x['unchanged'] - x['actual']) ** 2 for x in cells)),
                'forwardImpliedRmseBp': sqrt_text(mean(_bp(x['forward'] - x['actual']) ** 2 for x in fw)) if fw else None,
                'forwardImpliedUnavailable': len(cells) - len(fw),
                'intervalCoverage': text(F(sum(cov), len(cov))) if cov else None, 'intervalOrigins': len(cov)}
        return out

    regimes = sorted({r['regime'] for r in records})
    return {**evaluation_meta('GF-M04', EVALUATION_VERSION), 'registrationId': c['registration']['id'],
            'origins': len(records), 'horizonMonths': h, 'units': 'basis_points',
            'byTenor': summarise(records), 'byRegime': {g: summarise([r for r in records if r['regime'] == g]) for g in regimes},
            'factorRmseBp': {name: sqrt_text(mean(_bp(r['factorErrors'][k]) ** 2 for r in records)) for k, name in enumerate(('level', 'slope', 'curvature'))},
            'factorMethods': [r['factorMethods'] for r in records],
            'maturedIntervalErrorsByOrigin': [r['maturedIntervalErrors'] for r in records]}
