"""GF-M01 vintage-correct macro nowcast: frozen information sets, exact bridge regression, news.

Supported subset: one quarterly target (GDP growth, inflation or unemployment) in
one geography, 1-3 monthly indicators averaged within the quarter, exact OLS
with intercept, and a last-release benchmark. Every value is the latest vintage
published at or before the forecast origin; later publications are ignored and
counted. Not a dynamic-factor model and not evidence of predictive utility.
"""
import math
import re
from fractions import Fraction as F
from .cash import NumericalError
from .reference_common import fields, identity, metadata, blocked
from .forecast_common import utc, number, rows, choice, text, errors, ols, registration, evaluation_meta

VERSION = 'macro-nowcast-1.0.0'
TRANSFORMS = {
    # kind: {transform: (annualisation factor, compounding)}
    'gdp_growth': {'qoq_saar': (4, 'compound'), 'qoq': (1, 'none'), 'yoy': (1, 'none')},
    'inflation': {'qoq_saar': (4, 'compound'), 'yoy': (1, 'none')},
    'unemployment': {'level': (None, 'none')},
}
UNITS = {'gdp_growth': 'percent', 'inflation': 'percent', 'unemployment': 'percent_of_labour_force'}


def quarter(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]{4}Q[1-4]', value):
        raise NumericalError('INVALID_PERIOD', field)
    return int(value[:4]), int(value[5])


def monthp(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]{4}-(0[1-9]|1[0-2])', value):
        raise NumericalError('INVALID_PERIOD', field)
    return int(value[:4]), int(value[5:])


def months_of(q):
    y, n = q
    return [(y, 3 * (n - 1) + i) for i in (1, 2, 3)]


def _target(t):
    fields(t, 'id kind geography transform annualisationFactor compounding unit', 'target')
    identity(t['id'], 'target.id')
    identity(t['geography'], 'target.geography')
    kind = choice(t['kind'], TRANSFORMS, 'target.kind')
    if t['transform'] not in TRANSFORMS[kind]:
        raise NumericalError('TRANSFORM_FOR_TARGET', 'target.transform')
    if (t['annualisationFactor'], t['compounding']) != TRANSFORMS[kind][t['transform']]:
        raise NumericalError('INCONSISTENT_ANNUALISATION', 'target.annualisationFactor')
    if t['unit'] != UNITS[kind]:
        raise NumericalError('UNIT_FOR_TARGET', 'target.unit')
    return t


def snapshot(releases, origin, series_kind):
    """Latest vintage per (series, period) published at or before origin."""
    seen, by_key, ignored = set(), {}, 0
    for i, r in enumerate(releases):
        fields(r, 'seriesId geography period value publishedAt vintage', f'releases.{i}')
        sid = identity(r['seriesId'], f'releases.{i}.seriesId')
        if sid not in series_kind:
            raise NumericalError('UNDECLARED_SERIES', f'releases.{i}.seriesId')
        period = (quarter if series_kind[sid] == 'quarterly' else monthp)(r['period'], f'releases.{i}.period')
        if type(r['vintage']) is not int or r['vintage'] < 1:
            raise NumericalError('INVALID_INTEGER', f'releases.{i}.vintage')
        key = (sid, period, r['vintage'])
        if key in seen:
            raise NumericalError('DUPLICATE_VINTAGE', f'releases.{i}')
        seen.add(key)
        published = utc(r['publishedAt'], f'releases.{i}.publishedAt')
        value = number(r['value'], f'releases.{i}.value', -1000, 1000)
        by_key.setdefault((sid, period), []).append((r['vintage'], published, value))
    frozen = {}
    for key, versions in by_key.items():
        versions.sort()
        if any(a[1] >= b[1] for a, b in zip(versions, versions[1:])):
            raise NumericalError('VINTAGE_ORDER', key[0])
        visible = [v for v in versions if v[1] <= origin]
        ignored += len(versions) - len(visible)
        if visible:
            frozen[key] = visible[-1]
    return frozen, ignored


def _estimate(c, origin, target, indicators, series_kind, target_q, training):
    frozen, ignored = snapshot(c['releases'], origin, series_kind)
    ids = [x['id'] for x in indicators]

    def quarter_average(q, sid, partial):
        values = [frozen[(sid, m)][2] for m in months_of(q) if (sid, m) in frozen]
        if not values or (not partial and len(values) < 3):
            return None, len(values)
        return sum(values, F(0)) / len(values), len(values)

    xs, ys, excluded = [], [], []
    for q in training:
        y = frozen.get((target['id'], q))
        x = [quarter_average(q, sid, False)[0] for sid in ids]
        if y is None or None in x:
            excluded.append('%dQ%d' % q)
            continue
        xs.append(x)
        ys.append(y[2])
    if len(ys) < len(ids) + 2:
        raise NumericalError('INSUFFICIENT_TRAINING', 'trainingPeriods')
    beta = ols(xs, ys)
    residuals = sorted(abs(y - beta[0] - sum(b * v for b, v in zip(beta[1:], x))) for x, y in zip(xs, ys))
    current = [quarter_average(target_q, sid, True) for sid in ids]
    available = {sid: n for sid, (_, n) in zip(ids, current)}
    if any(v is None for v, _ in current):
        estimate = None
        x_now = None
    else:
        x_now = [v for v, _ in current]
        estimate = beta[0] + sum(b * v for b, v in zip(beta[1:], x_now))
    earlier = [(p, v) for (sid, p), v in frozen.items() if sid == target['id'] and p < target_q]
    benchmark = max(earlier)[1][2] if earlier else None
    return {'beta': beta, 'residuals': residuals, 'estimate': estimate, 'x': x_now, 'available': available,
            'benchmark': benchmark, 'ignored': ignored, 'used': len(frozen), 'excluded': excluded,
            'released': (target['id'], target_q) in frozen}


def nowcast(c):
    fields(c, 'target indicators releases origin previousOrigin targetPeriod trainingPeriods intervalLevel requestedAssurance', 'nowcast')
    meta = metadata(c, 'GF-M01', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    target = _target(c['target'])
    indicators = rows(c['indicators'], 'indicators', 3, 1)
    series_kind = {target['id']: 'quarterly'}
    for i, x in enumerate(indicators):
        fields(x, 'id geography frequency transform', f'indicators.{i}')
        if identity(x['id'], f'indicators.{i}.id') in series_kind:
            raise NumericalError('DUPLICATE_SERIES', f'indicators.{i}.id')
        if x['geography'] != target['geography']:
            raise NumericalError('GEOGRAPHY_MISMATCH', f'indicators.{i}.geography')
        choice(x['frequency'], ('monthly',), f'indicators.{i}.frequency')
        choice(x['transform'], ('level', 'mom', 'yoy', 'diffusion_index'), f'indicators.{i}.transform')
        series_kind[x['id']] = 'monthly'
    rows(c['releases'], 'releases', 5000, 1)
    target_q = quarter(c['targetPeriod'], 'targetPeriod')
    training = [quarter(q, f'trainingPeriods.{i}') for i, q in enumerate(rows(c['trainingPeriods'], 'trainingPeriods', 200, 1))]
    if len(set(training)) != len(training) or any(q >= target_q for q in training):
        raise NumericalError('TRAINING_NOT_BEFORE_TARGET', 'trainingPeriods')
    level = number(c['intervalLevel'], 'intervalLevel', F(1, 2), F(99, 100))
    origin = utc(c['origin'], 'origin')
    now = _estimate(c, origin, target, indicators, series_kind, target_q, training)
    n = len(now['residuals'])
    rank = math.ceil(level * (n + 1))
    width = now['residuals'][rank - 1] if rank <= n else None
    est = now['estimate']
    news = None
    if c['previousOrigin'] is not None:
        previous_origin = utc(c['previousOrigin'], 'previousOrigin')
        if previous_origin >= origin:
            raise NumericalError('ORIGIN_ORDER', 'previousOrigin')
        before = _estimate(c, previous_origin, target, indicators, series_kind, target_q, training)
        if est is not None and before['estimate'] is not None:
            contributions = {x['id']: b * (new - old) for x, b, new, old in zip(indicators, now['beta'][1:], now['x'], before['x'])}
            total = est - before['estimate']
            news = {'previousEstimate': text(before['estimate']), 'revision': text(total),
                    'indicatorContributions': {k: text(v) for k, v in contributions.items()},
                    'reestimationEffect': text(total - sum(contributions.values(), F(0))),
                    'method': 'new coefficients x change in quarter-average indicator; remainder is re-estimation'}
        else:
            news = {'previousEstimate': None, 'revision': None, 'unavailableReason': 'INDICATOR_DATA_MISSING_AT_AN_ORIGIN'}
    return {**meta, 'computationStatus': 'completed' if est is not None else 'unavailable',
            'unavailableReason': None if est is not None else 'NO_TARGET_QUARTER_INDICATOR_DATA',
            'target': {'id': target['id'], 'kind': target['kind'], 'geography': target['geography'], 'period': c['targetPeriod'],
                       'transform': target['transform'], 'unit': target['unit']},
            'origin': c['origin'], 'targetAlreadyReleasedAtOrigin': now['released'],
            'horizon': {'indicatorMonthsAvailable': now['available']},
            'estimate': text(est),
            'interval': None if est is None or width is None else {'level': text(level), 'lower': text(est - width), 'upper': text(est + width),
                                                                    'method': 'in-sample absolute-residual order statistic; not a coverage guarantee'},
            'benchmark': {'id': 'last_release', 'value': text(now['benchmark'])},
            'coefficients': {'intercept': text(now['beta'][0]), **{x['id']: text(b) for x, b in zip(indicators, now['beta'][1:])}},
            'informationSet': {'observationsUsed': now['used'], 'laterPublicationsIgnored': now['ignored'],
                               'trainingRows': n, 'trainingPeriodsExcluded': now['excluded']},
            'news': news,
            'limitations': ['bridge regression on frozen vintages only', 'no dynamic-factor model', 'not investment advice or a policy forecast']}


def evaluate_nowcasts(c):
    """MAE/RMSE/coverage/revision by geography and horizon versus the preregistered baseline."""
    fields(c, 'registration rows', 'evaluation')
    data = rows(c['rows'], 'rows', 10000, 1)
    parsed = []
    for i, r in enumerate(data):
        fields(r, 'geography horizon forecast lower upper baseline actual previousForecast actualPublishedAt forecastOrigin', f'rows.{i}')
        origin, published = utc(r['forecastOrigin'], f'rows.{i}.forecastOrigin'), utc(r['actualPublishedAt'], f'rows.{i}.actualPublishedAt')
        if published <= origin:
            raise NumericalError('FUTURE_PUBLICATION_LEAK', f'rows.{i}.actualPublishedAt')
        f_, lo, hi = (number(r[k], f'rows.{i}.{k}') for k in ('forecast', 'lower', 'upper'))
        if not lo <= f_ <= hi:
            raise NumericalError('INTERVAL_ORDER', f'rows.{i}')
        parsed.append({'g': identity(r['geography'], f'rows.{i}.geography'), 'h': identity(r['horizon'], f'rows.{i}.horizon'),
                       'f': f_, 'lo': lo, 'hi': hi, 'b': number(r['baseline'], f'rows.{i}.baseline'), 'a': number(r['actual'], f'rows.{i}.actual'),
                       'p': None if r['previousForecast'] is None else number(r['previousForecast'], f'rows.{i}.previousForecast'),
                       'origin': origin, 'published': published})
    reg = registration(c['registration'], [p['published'] for p in parsed])
    if any(p['origin'] <= reg['cutoff'] for p in parsed):
        raise NumericalError('HOLDOUT_BEFORE_CUTOFF', 'rows.forecastOrigin')

    def summary(group):
        model = errors((p['f'], p['a']) for p in group)
        base = errors((p['b'], p['a']) for p in group)
        revisions = [abs(p['f'] - p['p']) for p in group if p['p'] is not None]
        covered = sum(1 for p in group if p['lo'] <= p['a'] <= p['hi'])
        model_mae = sum((abs(p['f'] - p['a']) for p in group), F(0)) / len(group)
        base_mae = sum((abs(p['b'] - p['a']) for p in group), F(0)) / len(group)
        return {'model': model, 'baseline': base, 'intervalCoverage': text(F(covered, len(group))),
                'meanAbsoluteRevision': text(sum(revisions, F(0)) / len(revisions)) if revisions else None,
                'relativeMae': None if base_mae == 0 else text(model_mae / base_mae)}

    result = {**evaluation_meta('GF-M01', 'macro-nowcast-evaluation-1.0.0'), 'registrationId': c['registration']['id'],
              'overall': summary(parsed),
              'byGeography': {g: summary([p for p in parsed if p['g'] == g]) for g in sorted({p['g'] for p in parsed})},
              'byHorizon': {h: summary([p for p in parsed if p['h'] == h]) for h in sorted({p['h'] for p in parsed})}}
    limit = reg['thresholds'].get('maxRelativeMae')
    model_mae = sum((abs(p['f'] - p['a']) for p in parsed), F(0))
    base_mae = sum((abs(p['b'] - p['a']) for p in parsed), F(0))
    result['criteria'] = {'maxRelativeMae': text(limit) if limit is not None else None,
                          'met': None if limit is None or base_mae == 0 else model_mae / base_mae <= limit}
    return result
