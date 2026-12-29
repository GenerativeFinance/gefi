"""GF-M70 (#182): risk shares of the proposed weights against the supplied budgets, by exact fractions.

The engine searches for the weights in steps. This measure takes the weights as given and works out, without rounding,
which share of the risk each asset has. No engine module is imported.
"""
import copy
from decimal import Decimal as D, localcontext
from fractions import Fraction as F

from gfm_experiments import cases_of, metric, unavailable
from gfm_measures.allowed_weights import (dot, exact, largest_fall, limit_rows, market_of, matrix, quadratic, reduced, refusal_input, reversed_assets, scaled_covariance,
                                          turnover, whole_set)

NEAR = F(1, 10**12)
CLOSE = F(1, 10**8)
UNSOLVABLE = ('unavailable_zero_risk', 'unavailable_singular_covariance')


def root(value):
    with localcontext() as context:
        context.prec = 60
        return F((D(value.numerator) / D(value.denominator)).sqrt())


def far(found, due, size=1):
    """Whether a reported number, or a list of them, is further than 1e-12 of the size from the exact value."""
    if isinstance(due, list):
        return sum(far(a, b, size) for a, b in zip(found, due)) if isinstance(found, list) and len(found) == len(due) else 1
    return (found is None) != (due is None) or due is not None and abs(F(found) - due) > NEAR * size


def risk(w, covariance):
    """variance, volatility and shares of the risk, as exact as a root allows"""
    parts = [v * dot(row, w) for v, row in zip(w, covariance)]
    total = sum(parts)
    return total, root(total), parts, [p / total for p in parts] if total else None


def risk_faults(found, w, covariance):
    total, volatility, parts, shares = risk(w, covariance)
    if not total:
        return sum(found[key] != due for key, due in (('variance', 0), ('volatility', 0), ('volatilityContributions', None), ('riskShares', None))) + (any(found['varianceContributions']))
    return (far(found['variance'], total, total) + far(found['volatility'], volatility, volatility) + far(found['varianceContributions'], parts, total)
            + far(found['volatilityContributions'], [p / volatility for p in parts], volatility) + far(found['riskShares'], shares))


def limit_faults(found, w, rows, tolerance):
    if [r['id'] for r in found] != list(rows):
        return 1
    return sum(far(r['slack'], row[-1] - dot(row, w)) + (r['withinTolerance'] != (row[-1] - dot(row, w) >= -tolerance)) for r, row in zip(found, rows.values()))


def composition(out):
    candidate = out.get('candidate')
    return {row['assetId']: exact(row['weight']) for row in candidate['composition']} if candidate else None


def moved(a, b, limit):
    return (a is None) != (b is None) or a is not None and (set(a) != set(b) or any(abs(a[key] - b[key]) > limit for key in a))


def due_state(config, w, rows, tolerance):
    effective, target = matrix(config['market']), config['targetVolatility']
    if len(reduced([(*row, F(0)) for row in effective])) < len(effective):
        return UNSOLVABLE[any(any(row) for row in effective)]
    variance, cap = quadratic(w, matrix(config['market'], ridge=False)), F(config['maxLeverage']) + tolerance
    if target is not None and not variance:
        return 'unavailable_original_zero_risk'
    if F(target) ** 2 > cap**2 * variance if target is not None else 1 > cap:
        return 'infeasible_target_volatility_leverage'
    if target is not None and F(target) == 0:
        return 'unavailable_zero_target_risk_budget'
    if any(dot(row, w) > row[-1] + tolerance for row in rows.values()):
        return 'infeasible_exact_risk_budgets_under_limits'
    return 'computed_provisional'


def scaling_faults(config, candidate, w):
    capital, target, volatility = int(config['capitalMinor']), config['targetVolatility'], root(quadratic(w, matrix(config['market'], ridge=False)))
    scaled = ('grossWeights', 'exposuresMinor', 'borrowingRequiredMinor', 'uninvestedCashMinor', 'fundingIdentityResidualMinor', 'requiredLeverage', 'leverageSlack', 'achievedVolatility')
    if candidate['grossExposure'] is None:
        return sum(candidate[key] is not None for key in scaled) + (target is None or volatility != 0)
    scale = exact(candidate['grossExposure'])
    wrong_scale = scale != 1 if target is None else abs(scale * volatility - F(target)) > NEAR * F(target)
    exposures, borrowed, cash = [exact(v) for v in candidate['exposuresMinor']], exact(candidate['borrowingRequiredMinor']), exact(candidate['uninvestedCashMinor'])
    return (wrong_scale + ([exact(r['weight']) for r in candidate['grossWeights']] != [v * scale for v in w]) + (exposures != [v * scale * capital for v in w])
            + (borrowed != capital * max(F(0), scale - 1)) + (cash != capital * max(F(0), 1 - scale)) + (sum(exposures) + cash != capital + borrowed)
            + (exact(candidate['fundingIdentityResidualMinor']) != 0) + far(candidate['requiredLeverage'], scale, max(scale, 1)) + far(candidate['leverageSlack'], F(config['maxLeverage']) - scale, 4)
            + far(candidate['achievedVolatility'], scale * volatility, max(scale * volatility, NEAR)))


def comparison_is_wrong(found, config, rows):
    corners = whole_set(rows)
    if not corners or found['weights'] is None:
        return found['computationStatus'] != 'infeasible' or bool(corners) or found['weights'] is not None
    w = [exact(row['weight']) for row in found['weights']]
    return (found['computationStatus'] != 'optimal' or sum(w) != 1 or any(dot(row, w) > row[-1] for row in rows.values())
            or largest_fall(w, matrix(config['market']), F(2), [F(0)] * len(w), corners) != 0)


def amounts(out):
    candidate = out.get('candidate')
    if not candidate or candidate['exposuresMinor'] is None:
        return None
    return [exact(v) for v in (*candidate['exposuresMinor'], candidate['borrowingRequiredMinor'], candidate['uninvestedCashMinor'])]


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    executions = [(case['input'], observed[case['id']], False) for case in spec['cases']]

    def execute(data, must_solve=True):
        out = run(data)
        executions.append((data, out, must_solve))
        return out

    points = []
    for s in grid['structures']:
        for scaling in grid['scalings']:
            data = {**copy.deepcopy(base), **scaling, 'capitalMinor': grid['capitalMinor'], 'market': market_of(base, s), 'limits': s['limits'], 'riskBudgets': s['riskBudgets']}
            points.append((s['id'], data, execute(data)))
    order = capital = covariance = 0
    untargeted = [(data, out) for _, data, out in points if data['targetVolatility'] is None]
    k = int(grid['capitalScale'])
    for _, data, out in points:
        other = execute({**reversed_assets(data), 'riskBudgets': data['riskBudgets'][::-1]})
        order += other.get('computationStatus') != out.get('computationStatus') or moved(composition(out), composition(other), CLOSE)
        richer, before = execute({**data, 'capitalMinor': str(int(data['capitalMinor']) * k)}), amounts(out)
        capital += moved(composition(out), composition(richer), 0) or amounts(richer) != (before and [k * v for v in before])
    for data, out in untargeted:
        riskier = execute({**data, 'market': scaled_covariance(data['market'], F(grid['covarianceScale']))})
        covariance += riskier.get('computationStatus') != out.get('computationStatus') or moved(composition(out), composition(riskier), CLOSE)
    early = 0
    for name in grid['oneStep']:
        data = next(data for i, data, _ in points if i == name)
        out = execute({**data, 'solver': {**data['solver'], 'maxIterations': 1}}, must_solve=False)
        early += out.get('computationStatus') != 'solver_failed' or out['weights'] is not None or out['candidate'] is not None
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    states = shares = reports = scaling = comparisons = computed = candidates = final = borrowing = assets = 0
    for data, out, must_solve in executions:
        if 'errorCode' in out:
            states += must_solve
            continue
        computed += 1
        if data['requestedAssurance'] == 'proof_required':
            states += out['computationStatus'] != 'blocked'
            continue
        ids, rows, tolerance = data['market']['assetIds'], limit_rows(data['limits'], data['market']['assetIds']), 10 * F(data['solver']['tolerance'])
        original, effective = matrix(data['market'], ridge=False), matrix(data['market'])
        equal, found = out['comparisons']['equalWeight'], out['candidate']
        even = [F(1, len(ids))] * len(ids)
        reports += far(equal['weights'], even) + risk_faults(equal['risk'], even, original) + limit_faults(equal['constraintReport'], even, rows, tolerance)
        comparisons += comparison_is_wrong(out['comparisons']['constrainedMinimumVariance'], data, rows)
        states += (out['weights'] is not None) != (out['computationStatus'] == 'computed_provisional')
        final += out['weights'] is not None
        if found is None:
            if out['computationStatus'] == 'solver_failed':
                states += must_solve or not out['stationarityResidual'] > F(data['solver']['tolerance'])
            else:
                states += out['computationStatus'] != due_state(data, even, rows, tolerance) or out['computationStatus'] not in UNSOLVABLE
            continue
        candidates += 1
        held = composition(out)
        if list(held) != ids:
            shares += len(ids)
            continue
        w, budgets = [held[name] for name in ids], [F(v) for v in data['riskBudgets']]
        assets += len(w)
        states += out['computationStatus'] != due_state(data, w, rows, tolerance) or out['weights'] is not None and out['weights'] != found['grossWeights']
        exact_shares = risk(w, effective)[3] or [F(0)] * len(w)
        shares += sum(v <= 0 or abs(share - budget) > tolerance for v, share, budget in zip(w, exact_shares, budgets)) + (sum(w) != 1)
        reports += (risk_faults(found['effectiveRisk'], w, effective) + risk_faults(found['originalRisk'], w, original) + far(found['riskBudgetResiduals'], [a - b for a, b in zip(exact_shares, budgets)])
                    + limit_faults(found['constraintReport'], w, rows, tolerance) + far(found['oneWayTurnover'], turnover(w, data['limits'])))
        scaling += scaling_faults(data, found, w)
        borrowing += bool(found['borrowingRequiredMinor']) and exact(found['borrowingRequiredMinor']) > 0
    return [
        metric('state-mismatch-count', states, 'executions', computed),
        metric('risk-share-mismatch-count', shares, 'assets', assets),
        metric('risk-report-mismatch-count', reports, 'fields', computed * 7 + candidates * 13),
        metric('scaling-mismatch-count', scaling, 'fields', candidates * 10),
        metric('comparison-mismatch-count', comparisons, 'executions', computed),
        metric('asset-order-dependence-count', order, 'executions', len(points)),
        metric('capital-homogeneity-mismatch-count', capital, 'executions', len(points)),
        metric('covariance-homogeneity-mismatch-count', covariance, 'executions', len(untargeted)),
        metric('early-stop-mismatch-count', early, 'executions', len(grid['oneStep'])),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('candidate-count', candidates, 'executions'),
        metric('final-weight-count', final, 'executions'),
        metric('borrowing-count', borrowing, 'executions'),
        unavailable('held-out-performance', 'ratio'),
        unavailable('financing-cost', 'ratio'),
    ]
