"""GF-M02 (#115): portfolio weights against an exact test of optimality.

The engine solves for the best weights on every face of the allowed set. This measure solves for nothing: it lists the
corners of the set and asks whether the objective falls towards any of them. No engine module is imported.
"""
import copy
from decimal import Decimal as D, localcontext
from fractions import Fraction as F

from gfm_experiments import cases_of, metric, unavailable
from gfm_measures.allowed_weights import (all_optima, dot, exact, largest_fall, limit_rows, market_of, matrix, plain, quadratic, refusal_input, reversed_assets,
                                          scaled_covariance, turnover, whole_set)


def weights(out):
    return {row['assetId']: exact(row['weight']) for row in out['weights']} if out.get('weights') else None


def root_is_wrong(value, square):
    with localcontext() as context:
        context.prec = 60
        root = (D(square.numerator) / D(square.denominator)).sqrt()
        return abs(D(value) - root) > root * D('1e-15')


def terms(config):
    """Aversion and returns of the objective aversion / 2 * variance - returns.w"""
    if config['objective'] == 'minimum_variance':
        return F(2), [F(0)] * len(config['market']['assetIds'])
    return F(config['riskAversion']), [F(v) for v in config['market']['expectedReturns']]


def due_amounts(config, w):
    """Every number that follows from the weights, as the engine names it."""
    aversion, returns = terms(config)
    q, effective, limits = matrix(config['market'], ridge=False), matrix(config['market']), limit_rows(config['limits'], config['market']['assetIds'])
    capital = int(config['capitalMinor'])
    return {'objective': aversion / 2 * quadratic(w, effective) - dot(returns, w), 'expectedReturn': dot([F(v) for v in config['market']['expectedReturns']], w),
            'variance': quadratic(w, q), 'effectiveVariance': quadratic(w, effective), 'budgetResidual': F(0), 'oneWayTurnover': turnover(w, config['limits']),
            'exposures': [capital * v for v in w],
            'constraintReport': [(name, dot(row, w), row[-1], row[-1] - dot(row, w), dot(row, w) == row[-1]) for name, row in limits.items()]}


def reported(out):
    def value(key):
        return None if out[key] is None else exact(out[key])
    return {**{key: value(key) for key in ('objective', 'expectedReturn', 'variance', 'effectiveVariance', 'budgetResidual', 'oneWayTurnover')},
            'exposures': [exact(row['exposureMinor']) for row in out['weights']],
            'constraintReport': [(r['id'], exact(r['lhs']), exact(r['upper']), exact(r['slack']), r['binding']) for r in out['constraintReport']]}


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    executions = [(case['input'], observed[case['id']], False) for case in spec['cases']]

    def execute(data):
        out = run(data)
        executions.append((data, out, True))
        return out

    points = []
    for s in grid['structures']:
        for objective in grid['objectives']:
            data = {**copy.deepcopy(base), **objective, 'capitalMinor': grid['capitalMinor'], 'market': market_of(base, s), 'limits': s['limits']}
            points.append((data, execute(data)))

    states = violations = ties = amounts = computed = optimal = infeasible = several = 0
    checked_limits = 0
    gap = F(0)

    def optima(data, w):
        return all_optima(w, matrix(data['market']), terms(data)[1], limit_rows(data['limits'], data['market']['assetIds']))

    order = capital = covariance = 0
    k, scale = int(grid['capitalScale']), grid['covarianceScale']
    for data, out in points:
        first, other = weights(out), execute(reversed_assets(data))
        if first is None or weights(other) is None:
            order += out.get('computationStatus') != other.get('computationStatus') or first != weights(other)
        else:
            order += out['objective'] != other['objective'] or len(optima(data, list(first.values()))) == 1 and weights(other) != first
        richer = execute({**data, 'capitalMinor': str(int(data['capitalMinor']) * k)})
        capital += weights(richer) != first or first is not None and [exact(r['exposureMinor']) for r in richer['weights']] != [k * exact(r['exposureMinor']) for r in out['weights']]
        riskier = execute({**data, 'market': scaled_covariance(data['market'], F(scale['covariance'])), 'riskAversion': plain(F(data['riskAversion']) * F(scale['riskAversion']))})
        covariance += weights(riskier) != first or riskier.get('computationStatus') != out.get('computationStatus')
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    for data, out, must_compute in executions:
        if 'errorCode' in out:
            states += must_compute
            continue
        computed += 1
        rows, found = limit_rows(data['limits'], data['market']['assetIds']), weights(out)
        corners = whole_set(rows)
        due = 'blocked' if data['requestedAssurance'] == 'proof_required' else 'optimal' if corners else 'infeasible'
        states += out['computationStatus'] != due or (found is None) != (due != 'optimal')
        infeasible += out['computationStatus'] == 'infeasible'
        if found is None or not corners:
            continue
        optimal += 1
        w = [found.get(name) for name in data['market']['assetIds']]
        if None in w or len(found) != len(w):
            amounts += 1
            continue
        broken = sum(dot(row, w) > row[-1] for row in rows.values()) + (sum(w) != 1)
        violations += broken
        checked_limits += len(rows) + 1
        aversion, returns = terms(data)
        fall = largest_fall(w, matrix(data['market']), aversion, returns, corners)
        gap = max(gap, fall)
        if not broken and not fall:
            equal = optima(data, w)
            several += len(equal) > 1
            ties += equal[0] != tuple(w)
        expected, actual = due_amounts(data, w), reported(out)
        amounts += sum(expected[key] != actual[key] for key in expected) + root_is_wrong(out['volatility'], expected['variance'])
    return [
        metric('state-mismatch-count', states, 'executions', computed),
        metric('limit-violation-count', violations, 'limits', checked_limits),
        metric('optimality-gap-max', gap, 'objective', optimal),
        metric('tie-rule-mismatch-count', ties, 'executions', optimal),
        metric('amount-mismatch-count', amounts, 'fields', optimal * 9),
        metric('asset-order-dependence-count', order, 'executions', len(points)),
        metric('capital-homogeneity-mismatch-count', capital, 'executions', len(points)),
        metric('covariance-homogeneity-mismatch-count', covariance, 'executions', len(points)),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('optimal-count', optimal, 'executions'),
        metric('infeasible-count', infeasible, 'executions'),
        metric('several-optima-count', several, 'executions'),
        unavailable('held-out-performance', 'ratio'),
        unavailable('approved-benchmark-comparison', 'ratio'),
    ]
