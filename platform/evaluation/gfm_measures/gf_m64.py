"""GF-M64 option residual measures against a supplied Black76 surface (protocol gfm_protocols/GF-M64.json).

Every priced quote is recomputed here from its input: Black76 price (put by parity) with the normal CDF from math.erf,
mid and residuals, analytic Greeks and their central finite differences, bid/ask classification with transaction and
financing costs, the reported implied volatility repricing the mid, deterministic hedge revaluations, static
no-arbitrage diagnostics and calibration/holdout separation. The engine's output is compared against that
recomputation, never trusted. Implied-volatility inversion itself belongs to the quote_iv producer; here the reported
volatility is only required to reprice the mid. The population is hand-built synthetic quotes: nothing here measures a
market, a mispricing or an executable edge.
"""
import copy
from datetime import date
from fractions import Fraction
import math

from gfm_experiments import metric, unavailable, cases_of

PRICED = ('model_inside_bid_ask', 'quote_rich_model_below_bid', 'quote_cheap_model_above_ask',
          'quote_rich_model_below_bid_not_surviving_costs', 'quote_cheap_model_above_ask_not_surviving_costs')


def cdf(x):
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def pdf(x):
    return math.exp(-x * x / 2) / math.sqrt(2 * math.pi)


def black(f, k, d, t, vol, kind):
    if vol <= 0 or t <= 0:
        intrinsic = max(f - k, 0.0) if kind == 'call' else max(k - f, 0.0)
        return d * intrinsic
    s = vol * math.sqrt(t)
    d1 = math.log(f / k) / s + s / 2
    call = d * (f * cdf(d1) - k * cdf(d1 - s))
    return call if kind == 'call' else call - d * (f - k)


def closed_greeks(f, k, d, t, vol, kind):
    s = vol * math.sqrt(t)
    d1 = math.log(f / k) / s + s / 2
    return {'deltaForward': d * (cdf(d1) - (0 if kind == 'call' else 1)), 'gammaForward': d * pdf(d1) / (f * s),
            'vegaPerUnitVol': d * f * pdf(d1) * math.sqrt(t), 'thetaPerYearFixedDiscount': -d * f * pdf(d1) * vol / (2 * math.sqrt(t)),
            'd1': d1, 'd2': d1 - s}


def close(actual, expected, relative, floor=1.0):
    return type(actual) in (int, float) and math.isfinite(actual) and abs(actual - expected) <= relative * max(floor, abs(expected))


def quote_terms(q):
    return (float(Fraction(q['forward'])), float(Fraction(q['strike'])), float(Fraction(q['discountFactor'])),
            float(Fraction(q['yearFraction'])), q['optionType'])


def computed(out):
    return out.get('computationStatus') == 'computed_provisional'


def expected_diagnostics(data, out):
    """Diagnostics from the priced quotes' mids (input bid/ask) and the surface, independently of the engine's lists."""
    quotes = {q['id']: q for q in data['quotes']}
    groups = {}
    for row in out['quotes']:
        if row['classification'] not in PRICED:
            continue
        q = quotes[row['id']]
        mid = float((Fraction(q['bid']) + Fraction(q['ask'])) / 2)
        groups.setdefault((q['expiryDate'], q['optionType']), []).append((float(Fraction(q['strike'])), mid, q['id']))
    found = []
    for (expiry, kind), values in sorted(groups.items()):
        values.sort()
        for (k1, p1, i1), (k2, p2, i2) in zip(values, values[1:]):
            if (p2 > p1) if kind == 'call' else (p2 < p1):
                found.append({'type': 'strike_monotonicity', 'expiryDate': expiry, 'optionType': kind, 'quoteIds': [i1, i2]})
        for (k1, p1, i1), (k2, p2, i2), (k3, p3, i3) in zip(values, values[1:], values[2:]):
            w = (k3 - k2) / (k3 - k1)
            if p2 > w * p1 + (1 - w) * p3 + 1e-12:
                found.append({'type': 'butterfly_convexity', 'expiryDate': expiry, 'optionType': kind, 'quoteIds': [i1, i2, i3]})
    valuation = date.fromisoformat(data['valuationDate'])
    surface = sorted((e['expiryDate'], float(Fraction(e['volatility']))) for e in data['surface']['expiries'])
    variances = [(e, v * v * (date.fromisoformat(e) - valuation).days / 365) for e, v in surface]
    for (e1, w1), (e2, w2) in zip(variances, variances[1:]):
        if w2 < w1:
            found.append({'type': 'calendar_total_variance_decreasing', 'expiries': [e1, e2]})
    return found


def compare(data, out):
    """Mismatch counts per family for one computed execution."""
    counts = dict.fromkeys(('price', 'greeks', 'classification', 'iv', 'hedge', 'diagnostics', 'fit'), 0)
    quotes = {q['id']: q for q in data['quotes']}
    surface = {e['expiryDate']: float(Fraction(e['volatility'])) for e in data['surface']['expiries']}
    calibration = set(data['surface']['calibrationQuoteIds'])
    cost = float(Fraction(data['costs']['transactionCostPerUnit']))
    financing = float(Fraction(data['costs']['financingRateAnnual']))
    scenarios = [(h['id'], float(Fraction(h['forwardShift'])), float(Fraction(h['volShift']))) for h in data['hedgeScenarios']]
    residuals = {'calibration': [], 'holdout': []}
    for row in out['quotes']:
        role = 'calibration' if row['id'] in calibration else 'holdout'
        counts['fit'] += row.get('role') != role
        if row['classification'] not in PRICED:
            continue
        q = quotes[row['id']]
        f, k, d, t, kind = quote_terms(q)
        vol = surface[q['expiryDate']]
        bid, ask = float(Fraction(q['bid'])), float(Fraction(q['ask']))
        mid = float((Fraction(q['bid']) + Fraction(q['ask'])) / 2)
        model = black(f, k, d, t, vol, kind)
        counts['price'] += row.get('modelVolatility') != vol
        counts['price'] += not close(row.get('modelPrice'), model, 1e-10)
        counts['price'] += not close(row.get('mid'), mid, 1e-12)
        counts['price'] += not close(row.get('priceResidualMidMinusModel'), mid - model, 1e-10)
        greeks = closed_greeks(f, k, d, t, vol, kind)
        reported = row.get('greeks') or {}
        counts['greeks'] += sum(not close(reported.get(name), value, 1e-9) for name, value in greeks.items())
        hf, hv = 1e-4 * f, 1e-5
        fd_delta = (black(f + hf, k, d, t, vol, kind) - black(f - hf, k, d, t, vol, kind)) / (2 * hf)
        fd_gamma = (black(f + hf, k, d, t, vol, kind) - 2 * model + black(f - hf, k, d, t, vol, kind)) / (hf * hf)
        fd_vega = (black(f, k, d, t, vol + hv, kind) - black(f, k, d, t, vol - hv, kind)) / (2 * hv)
        counts['greeks'] += not close(reported.get('deltaForward'), fd_delta, 1e-5, 1e-3)
        counts['greeks'] += not close(reported.get('gammaForward'), fd_gamma, 1e-5, 1e-3)
        counts['greeks'] += not close(reported.get('vegaPerUnitVol'), fd_vega, 1e-5, 1e-3)
        if model < bid:
            edge, cls = bid - model, 'quote_rich_model_below_bid'
        elif model > ask:
            edge, cls = model - ask, 'quote_cheap_model_above_ask'
        else:
            edge, cls = 0.0, 'model_inside_bid_ask'
        financing_cost = model * financing * t
        net = edge - (cost + financing_cost) if edge > 0 else 0.0
        if edge > 0 and net <= 0:
            cls += '_not_surviving_costs'
        counts['classification'] += row.get('classification') != cls
        counts['classification'] += not close(row.get('grossEdgePerUnit'), edge, 1e-10)
        counts['classification'] += row.get('transactionCostPerUnit') != cost
        counts['classification'] += not close(row.get('financingCostPerUnit'), financing_cost, 1e-10)
        counts['classification'] += not close(row.get('netEdgePerUnit'), net, 1e-10)
        iv = row.get('impliedVolatility')
        if iv is not None:
            counts['iv'] += not close(black(f, k, d, t, iv, kind), mid, 1e-8)
            counts['iv'] += not close(row.get('volPointResidual'), (iv - vol) * 100, 1e-9)
        else:
            counts['iv'] += row.get('volPointResidual') is not None
        hedge = row.get('hedgeScenarios') or []
        counts['hedge'] += [h.get('id') for h in hedge] != [s[0] for s in scenarios]
        for h, (_, shift, dv) in zip(hedge, scenarios):
            option = black(f * (1 + shift), k, d, t, max(vol + dv, 0.0), kind) - model
            hedge_pnl = -greeks['deltaForward'] * f * shift
            counts['hedge'] += not close(h.get('optionPnL'), option, 1e-10)
            counts['hedge'] += not close(h.get('hedgePnL'), hedge_pnl, 1e-10)
            counts['hedge'] += not close(h.get('hedgedPnL'), option + hedge_pnl, 1e-10)
        residuals[role].append(mid - model)
    fit = out.get('fit') or {}

    def rmse(values):
        return math.sqrt(sum(v * v for v in values) / len(values)) if values else None
    for role in ('calibration', 'holdout'):
        counts['fit'] += fit.get(f'{role}Count') != len(residuals[role])
        expected = rmse(residuals[role])
        counts['fit'] += (fit.get(f'{role}Rmse') is None) != (expected is None) or (
            expected is not None and not close(fit.get(f'{role}Rmse'), expected, 1e-10))
    counts['diagnostics'] += out.get('arbitrageDiagnostics') != expected_diagnostics(data, out)
    return counts


def with_put(data, spec):
    data = copy.deepcopy(data)
    template = copy.deepcopy(next(q for q in data['quotes'] if q['id'] == spec['copyOf']))
    template.update(id=spec['id'], optionType=spec['optionType'])
    data['quotes'].append(template)
    return data


def decimal_text(value):
    """A non-negative terminating Fraction as the producer's decimal string (at most 12 decimals)."""
    whole, frac = divmod(value, 1)
    if value < 0 or (frac * 10 ** 12).denominator != 1:
        raise RuntimeError('GF-M64: grid value is not a non-negative decimal with at most 12 places')
    digits = f'{int(frac * 10 ** 12):012d}'.rstrip('0')
    return f'{whole}.{digits}' if digits else f'{whole}'


def scaled(data, k):
    data = copy.deepcopy(data)
    for q in data['quotes']:
        for key in ('forward', 'strike', 'bid', 'ask'):
            q[key] = decimal_text(Fraction(q[key]) * k)
    data['costs']['transactionCostPerUnit'] = decimal_text(Fraction(data['costs']['transactionCostPerUnit']) * k)
    return data


def exclusion(data, name):
    data = copy.deepcopy(data)
    target = next(q for q in data['quotes'] if q['id'] == 'c100')
    if name == 'duplicate-contract':
        data['quotes'].append({**copy.deepcopy(target), 'id': 'c100-dup'})
        return data, ['c100', 'c100-dup']
    if name == 'expiry-without-surface':
        target.update(expiryDate='2025-07-02', yearFraction='0.498630136986')
        return data, ['c100']
    raise RuntimeError(f'GF-M64: undeclared exclusion {name}')


def refusal(data, name):
    data = copy.deepcopy(data)
    surface = data['surface']
    if name == 'unsupported-surface-model':
        surface['model'] = 'sabr'
    elif name == 'unknown-fitting-objective':
        surface['fittingObjective'] = 'price_least_absolute'
    elif name == 'duplicate-calibration-id':
        surface['calibrationQuoteIds'] = ['c90', 'c90']
    elif name == 'calibration-id-not-quoted':
        surface['calibrationQuoteIds'] = surface['calibrationQuoteIds'] + ['c999']
    elif name == 'negative-transaction-cost':
        data['costs']['transactionCostPerUnit'] = '-0.01'
    elif name == 'financing-above-one':
        data['costs']['financingRateAnnual'] = '1.5'
    elif name == 'zero-surface-volatility':
        surface['expiries'][0]['volatility'] = '0'
    elif name == 'duplicate-surface-expiry':
        surface['expiries'] = surface['expiries'] + [copy.deepcopy(surface['expiries'][0])]
    elif name == 'forward-shift-minus-one':
        data['hedgeScenarios'] = [{'id': 'wipe', 'forwardShift': '-1', 'volShift': '0'}]
    elif name == 'crossed-quote':
        q = data['quotes'][0]
        q['bid'], q['ask'] = q['ask'], q['bid']
    elif name == 'proof-required':
        data['requestedAssurance'] = 'proof_required'
    else:
        raise RuntimeError(f'GF-M64: undeclared refusal {name}')
    return data


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    inputs = cases_of(spec, set(protocol['population']['caseIds']))
    executions = [(inputs[name], observed[name]) for name in protocol['population']['caseIds'] if computed(observed[name])]
    study_diagnostics = sum(len(out['arbitrageDiagnostics']) for _, out in executions)
    base, known = with_put(inputs[grid['base']], grid['atmPut']), with_put(inputs[grid['knownBase']], grid['atmPut'])

    def execute(data):
        out = run(data)
        if computed(out):
            executions.append((data, out))
        return out

    reference_base, reference_known = execute(base), execute(known)
    vol_runs = []
    for vol in grid['surfaceVolatilities']:
        data = copy.deepcopy(known)
        data['surface']['expiries'][0]['volatility'] = vol
        vol_runs.append(execute(data))
    not_surviving = 0
    for cost in grid['transactionCosts']:
        for rate in grid['financingRates']:
            out = execute({**copy.deepcopy(base), 'costs': {'transactionCostPerUnit': cost, 'financingRateAnnual': rate}})
            if computed(out):
                not_surviving += sum(row['classification'].endswith('_not_surviving_costs') for row in out['quotes'])
    execute({**copy.deepcopy(known), 'hedgeScenarios': copy.deepcopy(grid['hedgeScenarios'])})
    homogeneity, scales = 0, 0
    for start, reference in ((base, reference_base), (known, reference_known)):
        for k in grid['priceScales']:
            factor = Fraction(k)
            out = execute(scaled(start, factor))
            scales += 1
            if not (computed(out) and computed(reference)):
                homogeneity += 1
                continue
            kf = float(factor)
            for a, b in zip(reference['quotes'], out['quotes']):
                homogeneity += a['classification'] != b['classification']
                if a['classification'] not in PRICED:
                    continue
                for key in ('modelPrice', 'priceResidualMidMinusModel', 'grossEdgePerUnit', 'netEdgePerUnit'):
                    homogeneity += not close(b[key], kf * a[key], 1e-9)
                if a['volPointResidual'] is not None:
                    homogeneity += not close(b['volPointResidual'], a['volPointResidual'], 1e-9, 1e-6)
                homogeneity += not close(b['greeks']['deltaForward'], a['greeks']['deltaForward'], 1e-9)
                homogeneity += not close(b['greeks']['gammaForward'], a['greeks']['gammaForward'] / kf, 1e-9)
                homogeneity += not close(b['greeks']['vegaPerUnitVol'], kf * a['greeks']['vegaPerUnitVol'], 1e-9)
                homogeneity += not close(b['greeks']['thetaPerYearFixedDiscount'], kf * a['greeks']['thetaPerYearFixedDiscount'], 1e-9)
    for variant in grid['roleVariants']:
        data = copy.deepcopy(known)
        data['surface']['calibrationQuoteIds'] = list(variant['calibrationQuoteIds'])
        execute(data)
    moved = copy.deepcopy(known)
    shift = Fraction(grid['holdoutPerturbation']['bidAskShift'])
    target = next(q for q in moved['quotes'] if q['id'] == grid['holdoutPerturbation']['quoteId'])
    if target['id'] in moved['surface']['calibrationQuoteIds']:
        raise RuntimeError('GF-M64: the holdout perturbation must move a holdout quote')
    for key in ('bid', 'ask'):
        target[key] = decimal_text(Fraction(target[key]) + shift)
    moved_out = execute(moved)
    separation = 0
    if not (computed(moved_out) and computed(reference_known)):
        separation += 1
    else:
        separation += moved_out['fit']['calibrationRmse'] != reference_known['fit']['calibrationRmse']
        separation += [r for r in moved_out['quotes'] if r['role'] == 'calibration'] != \
                      [r for r in reference_known['quotes'] if r['role'] == 'calibration']
    excluded = 0
    for item in grid['exclusions']:
        data, affected = exclusion(known, item['id'])
        out = execute(data)
        if not computed(out):
            excluded += 1
            continue
        rows = {r['id']: r for r in out['quotes']}
        excluded += any(rows[i]['classification'] != item['expectedClassification'] or 'modelPrice' in rows[i] for i in affected)
    refusals = 0
    for item in grid['refusals']:
        out = run(refusal(base, item['id']))
        if item['id'] == 'proof-required':
            refusals += out.get('computationStatus') != 'blocked' or out.get('code') != item['expectedErrorCode']
        else:
            refusals += out.get('errorCode') != item['expectedErrorCode']

    monotonicity, previous = 0, None
    for out in vol_runs:
        if not computed(out):
            monotonicity += 1
            continue
        prices = [r['modelPrice'] for r in out['quotes'] if r['classification'] in PRICED]
        monotonicity += sum(r['greeks']['vegaPerUnitVol'] <= 0 for r in out['quotes'] if r['classification'] in PRICED)
        if previous is not None:
            monotonicity += sum(b <= a for a, b in zip(previous, prices)) + (len(previous) != len(prices))
        previous = prices

    totals = dict.fromkeys(('price', 'greeks', 'classification', 'iv', 'hedge', 'diagnostics', 'fit'), 0)
    priced = 0
    for data, out in executions:
        for key, value in compare(data, out).items():
            totals[key] += value
        priced += sum(r['classification'] in PRICED for r in out['quotes'])
    rich = observed[grid['base']]
    rich_quote = next(r for r in rich['quotes'] if r['id'] == 'c100')
    return [
        metric('model-price-mismatch-count', totals['price'], 'fields', priced),
        metric('greeks-mismatch-count', totals['greeks'], 'fields', priced),
        metric('classification-mismatch-count', totals['classification'], 'fields', priced),
        metric('implied-volatility-mismatch-count', totals['iv'], 'quotes', priced),
        metric('hedge-scenario-mismatch-count', totals['hedge'], 'fields', priced),
        metric('arbitrage-diagnostic-mismatch-count', totals['diagnostics'], 'executions', len(executions)),
        metric('fit-separation-mismatch-count', totals['fit'] + separation, 'fields', len(executions)),
        metric('exclusion-mismatch-count', excluded, 'executions', len(grid['exclusions'])),
        metric('price-homogeneity-mismatch-count', homogeneity, 'fields', scales),
        metric('volatility-monotonicity-violation-count', monotonicity, 'grid steps', len(vol_runs)),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('reference-holdout-rmse', rich['fit']['holdoutRmse'], 'currency'),
        metric('reference-vol-point-residual', rich_quote['volPointResidual'], 'vol points'),
        metric('cost-grid-edges-not-surviving', not_surviving, 'quotes', len(grid['transactionCosts']) * len(grid['financingRates'])),
        metric('study-arbitrage-diagnostics', study_diagnostics, 'diagnostics'),
        unavailable('market-mispricing-frequency', 'ratio'),
        unavailable('realised-hedged-pnl', 'currency'),
        unavailable('executable-edge', 'currency'),
    ]
