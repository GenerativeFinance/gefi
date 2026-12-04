"""GF-M91 Underwriting Pricing Engine measures (issue #203).

Exposure, developed and capped losses, credibility, loadings and posted premiums are
recomputed from the inputs with exact rationals outside the engine. Deviance, calibration,
tail error, subgroup performance, out-of-time stability and actuarial review need real
portfolio outcomes or a review and are reported unavailable.
"""
import copy
from datetime import date
from fractions import Fraction as F

from gfm_experiments import metric, unavailable, cases_of, rational


def days(start, end):
    return (date.fromisoformat(end) - date.fromisoformat(start)).days


def overlap(start, end, w_start, w_end):
    return max(0, (min(date.fromisoformat(end), w_end) - max(date.fromisoformat(start), w_start)).days)


def reprice(data):
    """Independent technical indication: {exposure, portfolio, claims, excluded, cells, quote}."""
    w_start = date.fromisoformat(data['experienceWindow']['start'])
    w_end = date.fromisoformat(data['experienceWindow']['endExclusive'])
    cells = {c['cellId']: {'exposure': F(0), 'n': 0, 'capped': F(0), 'excess': F(0)} for c in data['cells']}
    policy_cell = {}
    for p in data['policies']:
        cells[p['cellId']]['exposure'] += F(p['exposureUnits'] * overlap(p['start'], p['endExclusive'], w_start, w_end), 365)
        policy_cell[p['policyId']] = p['cellId']
    ldf, threshold = F(data['development']['factor']), int(data['largeLoss']['thresholdMinor'])
    claims, excluded = {}, []
    for cl in data['claims']:
        if not w_start <= date.fromisoformat(cl['lossDate']) < w_end:
            excluded.append(cl['claimId'])
            continue
        ultimate = int(cl['reportedIncurredMinor']) * ldf
        capped = min(ultimate, F(threshold))
        claims[cl['claimId']] = (ultimate, capped, ultimate - capped)
        cell = cells[policy_cell[cl['policyId']]]
        cell['n'] += 1
        cell['capped'] += capped
        cell['excess'] += ultimate - capped
    exposure = sum(c['exposure'] for c in cells.values())
    capped = sum(c['capped'] for c in cells.values())
    load = sum(c['excess'] for c in cells.values()) / capped if capped else None
    k = F(data['credibility']['k'])
    e = data['expenses']
    fixed, variable, margin = int(e['fixedPerExposureYearMinor']), F(e['variableRatio']), F(e['riskMarginRatio'])
    rates = {}
    for cid, c in cells.items():
        if c['exposure'] == 0 or load is None:
            rates[cid] = None
            continue
        z = F(c['n']) / (c['n'] + k)
        cred = z * c['capped'] / c['exposure'] + (1 - z) * capped / exposure
        rates[cid] = (cred * (1 + load) + fixed) / (1 - variable - margin)
    quote = None
    q = data['quote']
    if q is not None:
        years = F(q['exposureUnits'] * days(q['start'], q['endExclusive']), 365)
        raw = None if rates[q['cellId']] is None else rates[q['cellId']] * years
        quote = {'years': years, 'raw': raw, 'posted': None if raw is None else str(round(raw))}
    return {'cells': cells, 'exposure': exposure, 'claims': claims, 'excluded': excluded, 'rates': rates, 'load': load,
            'quote': quote, 'expenses': (fixed, variable, margin)}


def forbidden_used(data):
    policy = data['ratingPolicy']
    used = set(policy['ratingFactors']) | {name for cell in data['cells'] for name in cell['factors']}
    return used & set(policy['forbiddenFactors'])


def variants(spec, grid):
    ref = cases_of(spec, {'reference-experience', 'zero-claim-cell'})
    out = []
    for name in ('reference-experience', 'zero-claim-cell'):
        for scale in grid['exposureUnitsScale']['values']:
            d = copy.deepcopy(ref[name])
            for p in d['policies']:
                p['exposureUnits'] *= scale
            out.append(('exposure', (name, scale), d))
    base = ref['reference-experience']
    for value in grid['largeLossThresholdMinor']['values']:
        out.append(('threshold', value, dict(copy.deepcopy(base), largeLoss={'thresholdMinor': value})))
    for value in grid['credibilityK']['values']:
        out.append(('k', value, dict(copy.deepcopy(base), credibility={'k': value})))
    for value in grid['quoteEndExclusive']['values']:
        d = copy.deepcopy(base)
        d['quote']['endExclusive'] = value
        out.append(('quote', value, d))
    injection = grid['forbiddenFactorInjection']
    for factor in injection['factor']:
        for placement in injection['placement']:
            d = copy.deepcopy(base)
            if placement == 'ratingFactors_and_cells':
                d['ratingPolicy']['ratingFactors'].append(factor)
            for cell in d['cells']:
                cell['factors'][factor] = injection['cellValue']
            out.append(('forbidden', (factor, placement), d))
    return out


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    grid_points = [(kind, key, data, run(data)) for kind, key, data in variants(spec, grid)]
    points = [(case['input'], observed[case['id']]) for case in spec['cases']] + [(d, o) for _, _, d, o in grid_points]

    exposure_residual, exposure_n = F(0), 0
    decomposition, decomposition_n = F(0), 0
    rate_bad, rate_n = 0, 0
    forbidden_bad, forbidden_n = 0, 0
    for data, out in points:
        if forbidden_used(data):
            forbidden_n += 1
            forbidden_bad += out.get('errorCode') != 'FORBIDDEN_RATING_FACTOR'
        if 'cells' not in out:
            continue
        expected = reprice(data)
        rows = {r['cellId']: r for r in out['cells']}
        for cid, cell in expected['cells'].items():
            exposure_residual = max(exposure_residual, abs(rational(rows[cid]['earnedExposureYears']) - cell['exposure']))
            exposure_n += 1
        exposure_residual = max(exposure_residual, abs(rational(out['portfolio']['earnedExposureYears']) - expected['exposure']))
        exposure_n += 1
        fixed, variable, margin = expected['expenses']
        for cid, rate in expected['rates'].items():
            row = rows[cid]
            rate_n += 1
            if rate is None:
                rate_bad += row['status'] == 'technical_indication' or 'technicalRatePerExposureYearMinor' in row
                continue
            if row.get('status') != 'technical_indication':
                rate_bad += 1
                continue
            engine_rate = rational(row['technicalRatePerExposureYearMinor'])
            rate_bad += engine_rate != rate
            c = {name: rational(value) for name, value in row['components'].items()}
            decomposition = max(decomposition, abs(sum(c.values()) - engine_rate), abs(c['variableExpense'] - engine_rate * variable),
                                abs(c['riskMargin'] - engine_rate * margin), abs(c['fixedExpense'] - fixed),
                                abs(c['largeLossLoad'] - c['cappedCredibilityRiskPremium'] * expected['load']))
            decomposition_n += 1
        engine_claims = {r['claimId']: r for r in out['claims']}
        rate_n += 1
        rate_bad += set(engine_claims) != set(expected['claims'])
        for cid, (ultimate, capped, excess) in expected['claims'].items():
            rate_n += 1
            r = engine_claims.get(cid)
            rate_bad += r is None or (rational(r['ultimateMinor']), rational(r['cappedMinor']), rational(r['excessMinor'])) != (ultimate, capped, excess)
        rate_n += 1
        rate_bad += [x['claimId'] for x in out['excludedClaims']] != expected['excluded']
        q, eq = out['quote'], expected['quote']
        if eq is not None:
            rate_n += 2
            if eq['raw'] is None:
                rate_bad += q['premiumMinor'] is not None
                rate_bad += 'rawPremiumMinor' in q
            else:
                exposure_residual = max(exposure_residual, abs(rational(q['exposureYears']) - eq['years']))
                exposure_n += 1
                rate_bad += rational(q['rawPremiumMinor']) != eq['raw']
                rate_bad += q['premiumMinor'] != eq['posted']

    def rate_a(kind, key):
        out = next(o for k, v, _, o in grid_points if k == kind and v == key)
        return rational(next(r for r in out['cells'] if r['cellId'] == 'A')['technicalRatePerExposureYearMinor'])

    ref = reprice(cases_of(spec, {'reference-experience'})['reference-experience'])
    cell = ref['cells']['A']
    z = F(cell['n']) / (cell['n'] + F(cases_of(spec, {'reference-experience'})['reference-experience']['credibility']['k']))
    total_capped = sum(c['capped'] for c in ref['cells'].values())
    cred = z * cell['capped'] / cell['exposure'] + (1 - z) * total_capped / ref['exposure']
    return [
        metric('exposure-normalisation-residual-max', exposure_residual, 'exposure years', exposure_n),
        metric('premium-decomposition-residual-max', decomposition, 'USD minor units per exposure year', decomposition_n),
        metric('technical-rate-recompute-mismatch-count', rate_bad, 'values', rate_n),
        metric('forbidden-feature-policy-violation-count', forbidden_bad, 'grid points', forbidden_n),
        metric('exposure-change-rate-sensitivity', rate_a('exposure', ('reference-experience', 2)) - rate_a('exposure', ('reference-experience', 1)),
               'USD minor units per exposure year'),
        metric('large-loss-threshold-sensitivity', rate_a('threshold', '50000') - rate_a('threshold', '10000'), 'USD minor units per exposure year'),
        metric('credibility-k-sensitivity', rate_a('k', '10') - rate_a('k', '1'), 'USD minor units per exposure year'),
        metric('large-loss-load-share', cred * ref['load'] / ref['rates']['A'], 'ratio'),
        unavailable('holdout-deviance', 'deviance units'),
        unavailable('loss-ratio-calibration', 'ratio'),
        unavailable('tail-error', 'USD minor units'),
        unavailable('subgroup-performance', 'ratio'),
        unavailable('out-of-time-rate-stability', 'ratio'),
        unavailable('actuarial-review-findings', 'findings'),
    ]
