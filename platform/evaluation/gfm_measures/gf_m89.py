"""GF-M89 Volatility Surface Service (issue #201): measure the pre-registered protocol.

Synthetic known-parameter quotes are priced here with an independent Black-76 (math.erf) and
inverted by quote_iv (through the runner); each artifact feeds black_variance_curve, imported
directly as the protocol's additional study. Price bounds, strike/calendar arbitrage and linear
total-variance interpolation are recomputed from inputs and outputs (exact rationals where the
engine publishes them). The engine's requiredDiagnostics, residual and runtime fields are not read.
"""
import copy
import json
import math
import time
from datetime import date
from decimal import ROUND_HALF_EVEN, Decimal
from fractions import Fraction as F

from gefi_quant.cash import NumericalError
from gfm_experiments import Runner, canonical, check_agreement, load_study, metric, rational, unavailable

RUNTIME_FIELDS = ('measuredRuntimeSeconds', 'executionArtifactSha256')
VOL, PRICE = 'annualized decimal volatility', 'USD per underlying unit'


def dec12(value):
    return format(Decimal(value).quantize(Decimal('0.000000000001'), rounding=ROUND_HALF_EVEN), 'f')


def black(f, k, d, t, sigma, kind):
    if t == 0 or sigma == 0:
        return d * max(f - k if kind == 'call' else k - f, 0.0)
    sd = sigma * math.sqrt(t)
    d1 = math.log(f / k) / sd + sd / 2
    n = lambda x: 0.5 * (1 + math.erf(x / math.sqrt(2)))
    if kind == 'call':
        return d * (f * n(d1) - k * n(d1 - sd))
    return d * (k * n(sd - d1) - f * n(-d1))


def vega(f, k, d, t, sigma):
    sd = sigma * math.sqrt(t)
    d1 = math.log(f / k) / sd + sd / 2
    return d * f * math.exp(-d1 * d1 / 2) * math.sqrt(t) / math.sqrt(2 * math.pi)


def days(surface, expiry):
    return (date.fromisoformat(expiry) - date.fromisoformat(surface['valuationDate'])).days


def quote(surface, d, expiry, n, strike, kind, bid, ask):
    return {'id': f't{n}-k{strike}-{kind}', 'sourceId': surface['sourceId'], 'contractType': 'european_forward_option',
            'expiryDate': expiry, 'yearFraction': dec12(Decimal(n) / Decimal(365)),
            'strike': strike, 'optionType': kind, 'forward': surface['forward'], 'discountFactor': d, 'bid': bid, 'ask': ask}


def known_quotes(surface, d, vols=None, tenors=None):
    """Exact zero-spread quotes of the known surface; returns (quotes, {id: (days, sigma, price string)})."""
    rows, known = [], {}
    for tenor in surface['tenors']:
        if tenors is not None and tenor['expiryDate'] not in tenors:
            continue
        sigma = (vols or {}).get(tenor['expiryDate'], tenor['volatility'])
        for strike in surface['strikes']:
            kind = 'put' if F(strike) < F(surface['forward']) else 'call'
            price = dec12(black(float(surface['forward']), float(strike), float(d), tenor['days'] / 365, float(sigma), kind))
            q = quote(surface, d, tenor['expiryDate'], tenor['days'], strike, kind, price, price)
            rows.append(q)
            known[q['id']] = (tenor['days'], sigma, price)
    return rows, known


def iv_input(surface, quotes):
    return {'currency': surface['currency'], 'minorDigits': surface['minorDigits'], 'underlyingId': surface['underlyingId'],
            'valuationDate': surface['valuationDate'], 'pricingConvention': 'european_black76_forward',
            'volatilityUnit': 'annualized_decimal', 'dayCount': 'ACT/365F', 'solver': copy.deepcopy(surface['quoteIvSolver']),
            'quotes': quotes, 'requestedAssurance': 'none'}


def curve_input(surface, artifact, d, holdout=(), require_holdout=False):
    c = surface['curveConfiguration']
    queries = [(e, k) for e in surface['queries']['expiryDates'] for k in surface['queries']['strikes']]
    queries += [(o['expiryDate'], o['strike']) for o in surface['queries']['outsideRepresentation']]
    return {'modelPolicy': c['modelPolicy'], 'quoteArtifact': artifact,
            'observationWeights': [{'quoteId': q['id'], 'weight': '1', 'role': 'holdout' if q.get('expiryDate') in holdout else 'calibration'}
                                   for q in artifact.get('quotes', [])],
            'minimumCalibrationQuotes': c['minimumCalibrationQuotes'], 'requireHoldout': require_holdout,
            **{k: copy.deepcopy(c[k]) for k in ('maximumTotalVariance', 'maxMerges', 'maximumWeightedVarianceRMSE', 'maximumAbsolutePriceResidual',
                                                'diagnosticMoneyness', 'diagnosticTolerance', 'sensitivityBump', 'requestedAssurance')},
            'queries': [{'id': f'q-{e}-{k}', 'sourceId': surface['sourceId'], 'expiryDate': e,
                         'yearFraction': dec12(Decimal(days(surface, e)) / Decimal(365)), 'forward': surface['forward'],
                         'discountFactor': d, 'strike': k, 'optionType': surface['queries']['optionType']} for e, k in queries]}


def knots(out):
    curve = out.get('curve') or out.get('candidateCurve')
    if not curve:
        return None
    return {k['expiryDate']: (rational(k['yearFractionExact']), rational(k['totalVarianceExact'])) for k in curve['definition']['knots']}


def interpolate(points, t):
    left_t, left_w = F(0), F(0)
    for right_t, right_w in sorted(points.values()):
        if t <= right_t:
            return left_w + (right_w - left_w) * (t - left_t) / (right_t - left_t)
        left_t, left_w = right_t, right_w
    return None


def priced_rmse(surface, points, rows):
    """RMSE of measure-priced quotes (from interpolated knot variance) against their midpoints."""
    errors = []
    for q in rows:
        t = F(days(surface, q['expiryDate']), 365)
        sigma = math.sqrt(interpolate(points, t) / t)
        price = black(float(q['forward']), float(q['strike']), float(q['discountFactor']), float(t), sigma, q['optionType'])
        errors.append(price - float((F(q['bid']) + F(q['ask'])) / 2))
    return math.sqrt(sum(e * e for e in errors) / len(errors))


def bound_violation(f, k, d, kind, price):
    lower = d * max(f - k if kind == 'call' else k - f, 0)
    upper = d * (f if kind == 'call' else k)
    tol = F(1e-12) * d * max(f, k)
    return not (lower - tol <= F(price) <= upper + tol)


def input_flagged(quotes, tol=F(1, 10**10)):
    by_expiry = {}
    for q in quotes:
        f, k, d, mid = F(q['forward']), F(q['strike']), F(q['discountFactor']), (F(q['bid']) + F(q['ask'])) / 2
        call = mid if q['optionType'] == 'call' else mid + d * (f - k)
        by_expiry.setdefault(q['expiryDate'], {}).setdefault(k / f, call / (d * f))
    for points in by_expiry.values():
        xs = sorted(points)
        slopes = [(points[b] - points[a]) / (b - a) for a, b in zip(xs, xs[1:])]
        if any(s > tol for s in slopes) or any(r - l < -tol for l, r in zip(slopes, slopes[1:])):
            return True
    return False


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    surface = grid['knownSurface']
    curve_spec = load_study(protocol, protocol['population']['additionalStudies'][0])
    curve = Runner(curve_spec)
    matched, total, curve_observed = check_agreement(curve_spec, curve)

    markets, known = {}, {}
    for m in grid['markets']:
        d = m['discountFactor']
        if m['id'] == 'sparse-tenor':
            quotes, k = known_quotes(surface, d, tenors={'2027-01-01'})
        else:
            quotes, k = known_quotes(surface, d)
        if 'midOffsetsByStrikeIndex' in m:
            spread = Decimal(m['halfSpread'])
            for q in quotes:
                mid = Decimal(q['bid']) + Decimal(m['midOffsetsByStrikeIndex'][surface['strikes'].index(q['strike'])])
                if mid - spread < 0:
                    raise RuntimeError('GF-M89: declared noisy market has a negative bid')
                q['bid'], q['ask'] = format(mid - spread, 'f'), format(mid + spread, 'f')
        holdout = {'2025-07-01'} if m['id'] == 'holdout-tenor' else set()
        markets[m['id']] = (quotes, d, holdout, bool(m.get('requireHoldout')))
        known[m['id']] = k
    bumps = grid['parameterBumps']
    for delta in bumps['volatilityBumps']:
        sigma = format(Decimal('0.20') + Decimal(delta), 'f')
        markets['bump' + delta] = (known_quotes(surface, '1', vols={bumps['tenor']: sigma})[0], '1', set(), False)
    base, _ = known_quotes(surface, '1')
    cal = known_quotes(surface, '1', vols={'2026-01-01': '0.40', '2027-01-01': '0.10'})[0]
    convex = [q for q in base if q['expiryDate'] != '2026-01-01']
    convex += [quote(surface, '1', '2026-01-01', 365, k, 'call', mid, mid) for k, mid in (('80', '21'), ('100', '11'), ('120', '0.5'))]
    call = next(q for q in base if q['id'] == 't365-k100-call')
    parity = base + [quote(surface, '1', '2026-01-01', 365, '100', 'put', format(Decimal(call['bid']) + 2, 'f'), format(Decimal(call['bid']) + 2, 'f'))]
    crossed = copy.deepcopy(base)
    q = next(q for q in crossed if q['id'] == 't365-k100-call')
    q['bid'], q['ask'] = format(Decimal(call['bid']) + Decimal('0.01'), 'f'), format(Decimal(call['bid']) - Decimal('0.01'), 'f')
    inconsistent = {'calendar-inverted': cal, 'strike-convexity-violated': convex, 'parity-failed': parity, 'crossed': crossed}
    for name, quotes in inconsistent.items():
        markets[name] = (quotes, '1', set(), False)

    ivs, fits, inputs, runtime = {}, {}, {}, None
    for name, (quotes, d, holdout, required) in markets.items():
        ivs[name] = run(iv_input(surface, quotes))
        inputs[name] = curve_input(surface, ivs[name], d, holdout, required)
        started = time.perf_counter()
        fits[name] = curve(inputs[name])
        if name == 'exact-d1':
            runtime = time.perf_counter() - started

    # Known-volatility recovery and known total variance (exact markets).
    recovery, recovery_points, low_vega, tv_error, tv_points = 0.0, 0, False, F(0), 0
    for name in ('exact-d1', 'exact-d095'):
        d = float(markets[name][1])
        for row in ivs[name].get('quotes', []):
            n, sigma, _ = known[name][row['id']]
            low_vega |= vega(float(surface['forward']), row['strike'], d, n / 365, float(sigma)) < 1
            if row.get('impliedVolatility') is None:
                low_vega = True  # no recovered volatility: the criterion cannot be measured
                continue
            recovery = max(recovery, abs(row['impliedVolatility'] - float(sigma)))
            recovery_points += 1
        points = knots(fits[name]) or {}
        for tenor in surface['tenors']:
            if tenor['expiryDate'] in points:
                tv_error = max(tv_error, abs(points[tenor['expiryDate']][1] - F(tenor['volatility']) ** 2 * F(tenor['days'], 365)))
                tv_points += 1
    tv_missing = tv_points != 2 * len(surface['tenors'])

    # Price bounds over every engine price: grid and both frozen studies.
    violations = prices = 0
    for out in [*ivs.values(), *observed.values()]:
        raw = {q.get('id'): q for q in out.get('input', {}).get('quotes', []) if isinstance(q, dict)}
        for row in out.get('quotes', []):
            if row.get('acceptedForCalibration') and row.get('reconstructedPrice') is not None:
                q = raw[row['id']]
                prices += 1
                violations += bound_violation(F(q['forward']), F(q['strike']), F(q['discountFactor']), q['optionType'], row['reconstructedPrice'])
    pairs = [(inputs[n], fits[n]) for n in markets] + [(c['input'], curve_observed[c['id']]) for c in curve_spec['cases']]
    for data, out in pairs:
        artifact = data.get('quoteArtifact') if isinstance(data, dict) else None
        raw = {q['id']: q for q in artifact['input']['quotes']} if isinstance(artifact, dict) and 'input' in artifact else {}
        for row in out.get('quoteResiduals', []):
            if row.get('fittedPrice') is not None:
                q = raw[row['id']]
                prices += 1
                violations += bound_violation(F(q['forward']), F(q['strike']), F(q['discountFactor']), q['optionType'], row['fittedPrice'])
        queries = {q['id']: q for q in data.get('queries', []) if isinstance(q, dict) and 'id' in q}
        for row in out.get('queryResults', []):
            if row.get('price') is not None:
                q = queries[row['id']]
                prices += 1
                violations += bound_violation(F(q['forward']), F(q['strike']), F(q['discountFactor']), q['optionType'], row['price'])

    # Strike/calendar arbitrage and interpolation on the grid queries.
    strike_bad = strike_cmp = cal_bad = cal_cmp = interp_bad = interp_n = 0
    grid_strikes, outside = surface['queries']['strikes'], surface['queries']['outsideRepresentation']
    cap = F(surface['curveConfiguration']['maximumTotalVariance'])
    for name in markets:
        out, d = fits[name], F(markets[name][1])
        results = {r['id']: r for r in out.get('queryResults', [])}
        points = knots(out)
        tol = 1e-10 * float(d) * float(surface['forward'])
        for expiry in surface['queries']['expiryDates']:
            row = [results.get(f'q-{expiry}-{k}', {}).get('price') for k in grid_strikes]
            if None in row:
                continue
            gaps = [float(F(b) - F(a)) for a, b in zip(grid_strikes, grid_strikes[1:])]
            for i in range(len(row) - 1):
                strike_cmp += 2
                strike_bad += (row[i + 1] - row[i] > tol) + (row[i + 1] - row[i] < -float(d) * gaps[i] - tol)
            for i in range(1, len(row) - 1):
                strike_cmp += 1
                strike_bad += row[i - 1] - 2 * row[i] + row[i + 1] < -tol
        if points is None:
            continue
        ordered = sorted(points.values())
        cal_cmp += 2 * len(ordered) + len(ordered) - 1
        cal_bad += sum(w < 0 for _, w in ordered) + sum(w > cap for _, w in ordered)
        cal_bad += sum(b[1] < a[1] for a, b in zip(ordered, ordered[1:]))
        for k in grid_strikes:
            series = [results.get(f'q-{e}-{k}', {}).get('totalVarianceExact') for e in surface['queries']['expiryDates']]
            series = [rational(s) for s in series if s is not None]
            cal_cmp += max(len(series) - 1, 0)
            cal_bad += sum(b < a for a, b in zip(series, series[1:]))
        for expiry in surface['queries']['expiryDates']:
            expected = interpolate(points, F(days(surface, expiry), 365))
            for k in grid_strikes:
                interp_n += 1
                got = results.get(f'q-{expiry}-{k}', {}).get('totalVarianceExact')
                interp_bad += got is None or expected is None or rational(got) != expected
        for o in outside:
            interp_n += 1
            interp_bad += results.get(f"q-{o['expiryDate']}-{o['strike']}", {}).get('status') != 'unavailable_outside_representation'

    accepted_bad = sum(bool(fits[n].get('accepted')) or fits[n].get('curve') is not None for n in inconsistent)

    # Replay of every black_variance_curve call, ignoring only the two runtime-dependent fields.
    strip = lambda text: canonical({k: v for k, v in json.loads(text).items() if k not in RUNTIME_FIELDS})
    replay_bad = 0
    for data, first, unchanged in curve.calls:
        supplied = copy.deepcopy(data)
        try:
            again = curve.function(supplied)
        except NumericalError as error:
            again = {'errorCode': error.code, 'field': error.field}
        replay_bad += strip(canonical(again)) != strip(first) or not unchanged or supplied != data

    # Descriptive fit errors and stability.
    noisy, hold, sparse = knots(fits['noisy-within-spreads']), knots(fits['holdout-tenor']), knots(fits['sparse-tenor'])
    fit_error = priced_rmse(surface, noisy, markets['noisy-within-spreads'][0]) if noisy else None
    held_error = priced_rmse(surface, hold, [q for q in markets['holdout-tenor'][0] if q['expiryDate'] == '2025-07-01']) if hold else None
    sparse_error = priced_rmse(surface, sparse, [q for q in base if q['expiryDate'] != '2027-01-01']) if sparse else None
    stability, base_points = None, knots(fits['exact-d1'])
    for delta in bumps['volatilityBumps']:
        bumped = knots(fits['bump' + delta])
        if base_points and bumped:
            change = (F('0.20') + F(delta)) ** 2 - F('0.04')
            ratio = max(abs(bumped[e][1] - base_points[e][1]) for e in base_points) / abs(change)
            stability = ratio if stability is None else max(stability, ratio)
    flagged = sum(input_flagged(markets[n][0]) for n in markets if ivs[n].get('excludedCount') == 0)

    def maybe(id, value, unit, denominator=None, reason='the candidate fit returned no knots for this market'):
        return unavailable(id, unit, reason) if value is None else metric(id, value, unit, denominator)
    return [
        metric('curve-reference-check-agreement', matched, 'checks', total),
        maybe('known-volatility-recovery-error-max', None if low_vega or not recovery_points else recovery, VOL, recovery_points,
              'a grid quote had no recovered implied volatility or vega below 1, or an exact market returned no quotes, so the a-priori bound does not apply'),
        maybe('known-total-variance-error-max', None if tv_missing else tv_error,
              'annualized decimal volatility squared times ACT/365F years', tv_points,
              'the exact-d1 or exact-d095 fit did not return a knot for every tenor'),
        metric('price-bound-violation-count', violations, 'prices', prices),
        metric('strike-arbitrage-violation-count', strike_bad, 'comparisons', strike_cmp),
        metric('calendar-arbitrage-violation-count', cal_bad, 'comparisons', cal_cmp),
        metric('interpolation-mismatch-count', interp_bad, 'queries', interp_n),
        metric('inconsistent-market-acceptance-count', accepted_bad, 'markets', len(inconsistent)),
        metric('curve-replay-mismatch-count', replay_bad, 'executions', len(curve.calls)),
        maybe('weighted-fit-error', fit_error, PRICE),
        maybe('heldout-error', held_error, PRICE),
        maybe('sparse-tenor-heldout-error', sparse_error, PRICE),
        maybe('parameter-stability', stability, 'ratio', None, 'the base fit or every bumped fit returned no knots'),
        metric('input-arbitrage-flag-count', flagged, 'markets'),
        metric('noisy-market-accepted', int(bool(fits['noisy-within-spreads'].get('accepted'))), 'markets'),
        metric('calibration-runtime', runtime, 'seconds'),
        unavailable('market-heldout-error', PRICE),
        unavailable('realised-volatility-forecast-error', VOL),
    ]
