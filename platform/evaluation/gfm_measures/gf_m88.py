"""GF-M88 Monte Carlo Simulation Service (issue #200): measure the pre-registered protocol.

Every expected value is a closed form of the declared lognormal process (moments, quantiles,
zero-volatility levels, the drift-convention ratio) or ground truth by construction (correlation
validity), computed here with math and statistics.NormalDist. The engine's analyticMean,
analyticSecondMoment and meanErrorFromDeclaredProcess fields are never read. Paths are synthetic.
"""
import copy
import hashlib
import json
import math
import time
from statistics import NormalDist

from gfm_experiments import STUDIES, canonical, metric, unavailable

CORRELATION_ERRORS = {'CORRELATION_SHAPE', 'INVALID_CORRELATION', 'CORRELATION_NOT_PSD'}
K_SE = 5


def identity(n):
    return [[1 if i == j else 0 for j in range(n)] for i in range(n)]


def config(grid, states, seed, paths, steps, step_days, convention, correlation=None, stream=None):
    common = {k: v for k, v in grid['commonInput'].items() if k != 'correlation'}
    return dict(common, states=copy.deepcopy(states), seed=seed, paths=paths, steps=steps, stepDays=step_days,
                driftConvention=convention, stream=stream or common['stream'],
                correlation=copy.deepcopy(correlation) if correlation is not None else identity(len(states)))


def law(state, convention, horizon):
    """(S0, log-mean per year m, sigma) of the declared process."""
    mu, sigma = state['annualDriftPpm'] / 1e6, state['annualVolatilityPpm'] / 1e6
    return state['initialLevel'], (mu - sigma * sigma / 2 if convention == 'arithmetic_sde_drift' else mu), sigma


def raw_moment(s0, m, sigma, t, k):
    return s0 ** k * math.exp(k * m * t + k * k * sigma * sigma * t / 2)


def mean_se(s0, m, sigma, t, n):
    return math.sqrt((raw_moment(s0, m, sigma, t, 2) - raw_moment(s0, m, sigma, t, 1) ** 2) / n)


def quantile_law(s0, m, sigma, t, p, n):
    """Closed-form quantile and its asymptotic standard error sqrt(p(1-p)/n)/f(q_p)."""
    z = NormalDist().inv_cdf(p)
    q = s0 * math.exp(m * t + sigma * math.sqrt(t) * z)
    density = NormalDist().pdf(z) / (q * sigma * math.sqrt(t))
    return q, math.sqrt(p * (1 - p) / n) / density


def finite_positive_failures(out):
    values = [v for p in out.get('samplePaths', []) for row in p['levels'] for v in row]
    values += [v for row in out.get('meanPath', []) for v in row]
    values += [q['level'] for s in out.get('terminal', []) for q in s['quantiles']]
    return sum(not (isinstance(v, (int, float)) and math.isfinite(v) and v > 0) for v in values)


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    paths_total, failed = 0, 0

    def execute(data):
        nonlocal paths_total, failed
        out = run(data)
        if 'errorCode' in out:
            failed += out['errorCode'] == 'NONFINITE_SIMULATED_PATH'
        else:
            paths_total += data['paths']
            failed += int(out['failedSampleCount']) + finite_positive_failures(out)
        return out

    # Zero volatility: every level equals 100*exp(mu*t) up to the registered relative 1e-9.
    zero = grid['zeroVolatility']
    violations = values = 0
    for convention in zero['driftConvention']:
        for drift in zero['annualDriftPpm']:
            for schedule in zero['schedule']:
                state = dict(zero['state'], annualDriftPpm=drift)
                steps, step_days = schedule['steps'], schedule['stepDays']
                out = execute(config(grid, [state], zero['seed'], zero['paths'], steps, step_days, convention))
                level = lambda k: state['initialLevel'] * math.exp(drift / 1e6 * k * step_days / 365)
                if 'errorCode' in out:
                    violations, values = violations + 1, values + 1
                    continue
                checks = [(row[0], level(k)) for p in out['samplePaths'] for k, row in enumerate(p['levels'])]
                checks += [(row[0], level(k + 1)) for k, row in enumerate(out['meanPath'])]
                checks.append((out['terminal'][0]['terminalMean'], level(steps)))
                values += len(checks)
                violations += sum(abs(a - b) > 1e-9 * abs(b) for a, b in checks)

    # Sampled grid: moments within K_SE closed-form standard errors, quantile z, drift ratio, seeds.
    sampled = grid['sampled']
    variants = {v['id']: v for v in sampled['variants']}
    outputs = {}
    moment_fail = moment_tests = 0
    moment_z, quantile_z = 0.0, 0.0
    for seed in sampled['seeds']:
        for v in sampled['variants']:
            out = outputs[v['id'], seed] = execute(config(grid, v['states'], seed, sampled['paths'], v['steps'], v['stepDays'],
                                                          v['driftConvention'], v.get('correlation')))
            t = v['steps'] * v['stepDays'] / 365
            for j, state in enumerate(v['states']):
                moment_tests += 2
                if 'errorCode' in out:
                    moment_fail += 2
                    continue
                s0, m, sigma = law(state, v['driftConvention'], t)
                result, n = out['terminal'][j], sampled['paths']
                e1, e2, e4 = (raw_moment(s0, m, sigma, t, k) for k in (1, 2, 4))
                z1 = abs(result['terminalMean'] - e1) / math.sqrt((e2 - e1 * e1) / n)
                z2 = abs(result['terminalSecondMoment'] - e2) / math.sqrt((e4 - e2 * e2) / n)
                moment_fail += (z1 > K_SE) + (z2 > K_SE)
                moment_z = max(moment_z, z1, z2)
                for q in result['quantiles']:
                    level, se = quantile_law(s0, m, sigma, t, q['probability'], n)
                    quantile_z = max(quantile_z, abs(q['level'] - level) / se)
    extra = sampled['extraStreamReplay']
    v = variants[extra['variant']]
    stream_out = execute(config(grid, v['states'], extra['seed'], sampled['paths'], v['steps'], v['stepDays'],
                                v['driftConvention'], v.get('correlation'), stream=extra['stream']))

    ratio_error, ratio_points, ratio_missing = 0.0, 0, False
    for arithmetic, log_return in sampled['driftConventionPairs']:
        v = variants[arithmetic]
        sigma = v['states'][0]['annualVolatilityPpm'] / 1e6
        for seed in sampled['seeds']:
            a, b = outputs[arithmetic, seed], outputs[log_return, seed]
            if 'errorCode' in a or 'errorCode' in b:
                ratio_missing = True  # no pathwise ratio exists: the criterion is inconclusive
                continue
            pairs = [(b['terminal'][0]['terminalMean'] / a['terminal'][0]['terminalMean'], v['steps'] * v['stepDays'] / 365)]
            for pa, pb in zip(a['samplePaths'], b['samplePaths']):
                pairs += [(rb[0] / ra[0], k * v['stepDays'] / 365) for k, (ra, rb) in enumerate(zip(pa['levels'], pb['levels']))]
            for observed_ratio, t in pairs:
                expected = math.exp(sigma * sigma * t / 2)
                ratio_error = max(ratio_error, abs(observed_ratio - expected) / expected)
            ratio_points += len(pairs)

    collisions, pairs = 0, 0
    terminal = lambda out: canonical(out.get('terminal', out))
    for v in sampled['variants']:
        seeds = sampled['seeds']
        for i in range(len(seeds)):
            for j in range(i + 1, len(seeds)):
                pairs += 1
                collisions += terminal(outputs[v['id'], seeds[i]]) == terminal(outputs[v['id'], seeds[j]])
    pairs += 1
    collisions += terminal(stream_out) == terminal(outputs[extra['variant'], extra['seed']])

    # Convergence grid.
    conv = grid['convergence']
    v = variants[conv['variant']]
    s0, m, sigma = law(v['states'][0], v['driftConvention'], v['steps'] * v['stepDays'] / 365)
    t = v['steps'] * v['stepDays'] / 365
    conv_z, logs, runtime = 0.0, [], None
    for n in conv['paths']:
        started = time.perf_counter()
        out = execute(config(grid, v['states'], conv['seed'], n, v['steps'], v['stepDays'], v['driftConvention'], v.get('correlation')))
        elapsed = time.perf_counter() - started
        if n == max(conv['paths']):
            runtime = elapsed
        result = out['terminal'][0]
        conv_z = max(conv_z, abs(result['terminalMean'] - raw_moment(s0, m, sigma, t, 1)) / mean_se(s0, m, sigma, t, n))
        logs.append((math.log(n), math.log(result['meanStandardError'])))
    mx, my = sum(x for x, _ in logs) / len(logs), sum(y for _, y in logs) / len(logs)
    slope = sum((x - mx) * (y - my) for x, y in logs) / sum((x - mx) ** 2 for x, _ in logs)

    # Invalid covariance classification (ground truth by construction).
    cov = grid['invalidCovariance']
    misclassified = matrices = 0
    for expected_valid, entries in ((False, cov['invalid']), (True, cov['valid'])):
        for entry in entries:
            states = [dict(cov['stateTemplate'], id=f's{i}') for i in range(entry['states'])]
            out = execute(config(grid, states, cov['seed'], cov['paths'], cov['steps'], cov['stepDays'],
                                 cov['driftConvention'], entry['correlation']))
            matrices += 1
            if expected_valid:
                misclassified += 'errorCode' in out
            else:
                misclassified += not (out.get('errorCode') in CORRELATION_ERRORS and out.get('field') == 'correlation')

    # Reported standard errors against closed forms (base-arithmetic, first seed).
    base = outputs['base-arithmetic', sampled['seeds'][0]]['terminal'][0]
    v = variants['base-arithmetic']
    t = v['steps'] * v['stepDays'] / 365
    s0, m, sigma = law(v['states'][0], v['driftConvention'], t)
    median = next(q for q in base['quantiles'] if q['probability'] == 0.5)
    _, median_se = quantile_law(s0, m, sigma, t, 0.5, sampled['paths'])

    # Archived replay (descriptive): fresh outputs against the archived observed record.
    archive = protocol['population']['archivedObserved']
    data = (STUDIES / archive['file']).read_bytes()
    if hashlib.sha256(data).hexdigest() != archive['sha256']:
        raise RuntimeError('GF-M88: archived observed file changed after registration')
    recorded = {case['id']: case['observed'] for case in json.loads(data)['cases']}
    replay = sum(canonical(observed[c['id']]) != canonical(recorded.get(c['id'])) for c in spec['cases'])

    return [
        metric('zero-volatility-violation-count', violations, 'values', values),
        metric('moment-tolerance-violation-count', moment_fail, 'tests', moment_tests),
        unavailable('drift-convention-ratio-error-max', 'ratio',
                    'a drift-convention pair execution returned an error, so no pathwise ratio exists') if ratio_missing
        else metric('drift-convention-ratio-error-max', ratio_error, 'ratio', ratio_points),
        metric('covariance-misclassification-count', misclassified, 'matrices', matrices),
        metric('seed-collision-count', collisions, 'pairs', pairs),
        metric('mean-standard-error', base['meanStandardError'], 'index level'),
        metric('mean-standard-error-ratio', base['meanStandardError'] / mean_se(s0, m, sigma, t, sampled['paths']), 'ratio'),
        metric('quantile-standard-error', median['standardError'], 'index level'),
        metric('quantile-standard-error-ratio', median['standardError'] / median_se, 'ratio'),
        metric('quantile-error-z-max', quantile_z, 'standard errors'),
        metric('moment-error-z-max', moment_z, 'standard errors', moment_tests),
        metric('convergence-error-z-max', conv_z, 'standard errors', len(conv['paths'])),
        metric('convergence-standard-error-slope', slope, 'log-log slope', len(conv['paths'])),
        metric('simulated-path-count', paths_total, 'paths'),
        metric('simulation-runtime', runtime, 'seconds'),
        metric('failed-sample-count', failed, 'samples'),
        unavailable('market-calibration-error', 'ratio'),
        metric('archived-replay-mismatch-count', replay, 'cases', len(spec['cases'])),
    ]
