"""GF-M04 yield-curve-forecast-1.0.0: the expected curve `horizonMonths` after the last published curve.

`yield_curve.rolling_forecast` holds the same factor forecast, but only as a back-test that needs the realized target
curve. This entry takes the history alone and returns a forecast. The method is unchanged: a fixed-lambda Nelson-Siegel
fit per curve, then a direct h-step AR(1) on each factor, or a random walk with fewer than 3 pairs or a singular design.
For the same history it equals the back-test's forecast at that origin.

Every curve must have been published at or before `informationCutoff`. The band for a tenor is the forecast plus or
minus the ceil(level * (n + 1))-th smallest absolute error of the n earlier forecasts whose target curve is in the
history. With too few of them the band is null, never guessed. The unchanged and forward-implied curves are labelled
comparisons, not forecasts. A forecast outside the input rate domain is refused, not clipped.
"""
import math
from fractions import Fraction as F
from .cash import NumericalError
from .forecast_common import number, rows, text, utc
from .reference_common import blocked, fields, integer, metadata
from .yield_curve import _ar_forecast, _bp, discount, forward_implied, ns_fit, ns_rate, parse_curve

VERSION = 'yield-curve-forecast-1.0.0'
FACTORS = ('level', 'slope', 'curvature')
MIN_RATE, MAX_RATE = F(-1, 5), F(1)  # the domain parse_curve accepts


def _month(period):
    return int(period[:4]) * 12 + int(period[5:]) - 1


def _history(value, cutoff):
    curves = [parse_curve(x, f'curves.{i}') for i, x in enumerate(rows(value, 'curves', 240, 3))]
    first = curves[0]
    for i, cur in enumerate(curves):
        if ([m for m, _ in cur['points']] != [m for m, _ in first['points']]
                or any(cur[k] != first[k] for k in ('compounding', 'constructionVersion', 'geography'))):
            raise NumericalError('CURVE_CONVENTION_CHANGE', f'curves.{i}')
        if _month(cur['period']) != _month(first['period']) + i:
            raise NumericalError('NON_CONSECUTIVE_PERIODS', f'curves.{i}.period')
        published = cur['asOf']
        if published.year * 12 + published.month - 1 < _month(cur['period']) or (i and published <= curves[i - 1]['asOf']):
            raise NumericalError('CURVE_AVAILABILITY_ORDER', f'curves.{i}.asOf')
        if published > cutoff:
            raise NumericalError('CURVE_AFTER_CUTOFF', f'curves.{i}.asOf')
    return curves


def curve_forecast(c):
    fields(c, 'curves informationCutoff horizonMonths lambdaPerMonth minHistory intervalLevel requestedAssurance', 'forecast')
    meta = metadata(c, 'GF-M04', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    cutoff = utc(c['informationCutoff'], 'informationCutoff')
    h = integer(c['horizonMonths'], 1, 120, 'horizonMonths')
    lam = number(c['lambdaPerMonth'], 'lambdaPerMonth', F(1, 1000), F(1))
    minimum = integer(c['minHistory'], 2, 240, 'minHistory')
    level = number(c['intervalLevel'], 'intervalLevel', F(1, 2), F(99, 100))
    curves = _history(c['curves'], cutoff)
    if len(curves) < minimum:
        raise NumericalError('INSUFFICIENT_HISTORY', 'curves')
    origin = curves[-1]
    target = _month(origin['period']) + h
    if target // 12 > 9999:
        raise NumericalError('DATE_RANGE', 'horizonMonths')
    tenors = [m for m, _ in origin['points']]
    betas = [ns_fit(cur, lam) for cur in curves]
    errors = {m: [] for m in tenors}
    for t in range(minimum - 1, len(curves) - h):
        factors, _ = _ar_forecast(betas[:t + 1], h)
        for m, truth in curves[t + h]['points']:
            errors[m].append(abs(ns_rate(factors, m, lam) - truth))
    count = len(errors[tenors[0]])
    rank = math.ceil(level * (count + 1))
    factors, methods = _ar_forecast(betas, h)
    forward = forward_implied(origin, h, tenors)
    points = []
    for m, now in origin['points']:
        rate = ns_rate(factors, m, lam)
        if not MIN_RATE <= rate <= MAX_RATE:
            raise NumericalError('FORECAST_OUT_OF_DOMAIN', f'tenorMonths.{m}')
        width = sorted(errors[m])[rank - 1] if rank <= count else None
        points.append({'tenorMonths': m, 'forecastRatePercent': text(rate * 100),
                       'forecastDiscountFactor': text(F(discount(rate, m, origin['compounding'])), 18),
                       'intervalLowPercent': None if width is None else text((rate - width) * 100),
                       'intervalHighPercent': None if width is None else text((rate + width) * 100),
                       'changeFromOriginBp': text(_bp(rate - now)),
                       'originFitResidualBp': text(_bp(ns_rate(betas[-1], m, lam) - now)),
                       'unchangedRatePercent': text(now * 100),
                       'forwardImpliedRatePercent': None if forward[m] is None else text(forward[m] * 100)})
    return {**meta, 'computationStatus': 'computed_provisional', 'geography': origin['geography'],
            'constructionVersion': origin['constructionVersion'], 'compounding': origin['compounding'], 'dayCount': 'months/12',
            'originCurveId': origin['curveId'], 'originPeriod': origin['period'], 'originPublishedAt': c['curves'][-1]['asOf'],
            'targetPeriod': f'{target // 12:04d}-{target % 12 + 1:02d}', 'horizonMonths': h, 'historyCurves': len(curves),
            'factors': {name: {'forecastPercent': text(f * 100), 'method': method}
                        for name, f, method in zip(FACTORS, factors, methods)},
            'interval': {'level': text(level), 'maturedErrors': count,
                         'status': 'available' if rank <= count else 'insufficient_matured_errors'},
            'points': points,
            'comparisons': 'unchanged_and_forward_implied_are_comparisons_not_forecasts',
            'permittedUse': 'caller_supplied_curve_history_research_forecast'}
