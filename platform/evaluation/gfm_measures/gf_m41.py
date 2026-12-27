"""GF-M41 (#153): project appraisals against an exact recomputation by another route.

Present values are nested from the last period. The returns were fixed in the protocol and the cash flows built from them.
The best set comes from a recursion that decides one exclusion group at a time. No engine module is imported.
"""
import copy
from datetime import date, timedelta
from fractions import Fraction as F

from gfm_experiments import cases_of, metric, unavailable

MILLION = 1_000_000


def exact(value):
    return F(int(value['numerator']), int(value['denominator']))


def half_even(value):
    whole, rest = divmod(value.numerator, value.denominator)
    twice = 2 * rest
    return whole + (twice > value.denominator or (twice == value.denominator and whole % 2 == 1))


def present_value(amounts, rate_ppm):
    value = F(0)
    for amount in reversed(amounts):
        value = amount + value / F(MILLION + rate_ppm, MILLION)
    return value


def index_of(amounts, rate_ppm):
    cost = present_value([-a if a < 0 else 0 for a in amounts], rate_ppm)
    return present_value([a if a > 0 else 0 for a in amounts], rate_ppm) / cost if cost else None


def payback_of(amounts):
    """(status, period)"""
    totals = [sum(amounts[:n + 1]) for n in range(len(amounts))]
    first = next((n for n, t in enumerate(totals) if t < 0), None)
    if first is None:
        return 'undefined', None
    back = next((n for n in range(first, len(totals)) if totals[n] >= 0), None)
    return ('not_reached', None) if back is None else ('observed', back)


def best_set(config, values):
    """(names, value, commitment, number of allowed sets)"""
    cost = {p['id']: int(p['capitalCommitmentMinor']) for p in config['projects']}
    needs = {p['id']: set(p['requires']) for p in config['projects']}
    groups = {}
    for p in config['projects']:
        groups.setdefault(('group', p['exclusionGroup']) if p['exclusionGroup'] is not None else ('alone', p['id']), []).append(p['id'])
    decisions = list(groups.values())

    def rest(n, left, chosen):
        """Best (minus the value, names) from decision n on, and the number of allowed sets."""
        if n == len(decisions):
            whole = all(needs[p] <= chosen for p in chosen)
            return ((-sum((values[p] for p in chosen), F(0)), tuple(sorted(chosen))), 1) if whole else (None, 0)
        results = [rest(n + 1, left - (cost[p] if p else 0), chosen | ({p} if p else set())) for p in (None, *decisions[n]) if p is None or cost[p] <= left]
        return min((best for best, _ in results if best is not None), default=None), sum(sets for _, sets in results)
    (value, names), sets = rest(0, int(config['capitalBudgetMinor']), frozenset())
    return list(names), -value, sum(cost[p] for p in names), sets


def dated(start, days, amounts):
    first = date.fromisoformat(start)
    return [{'date': (first + timedelta(days=days * n)).isoformat(), 'amountMinor': a} for n, a in enumerate(amounts)]


def view(out, k=1):
    if 'errorCode' in out:
        return out['errorCode']
    return (sorted(out['selectedProjectIds']), exact(out['selectedNpvExactMinor']) / k,
            {p['id']: (exact(p['npvExactMinor']) / k, p['profitabilityIndex'], p['payback']) for p in out['projects']})


def scaled(config, k):
    projects = [{**p, 'capitalCommitmentMinor': str(int(p['capitalCommitmentMinor']) * k),
                 'cashFlows': [{**c, 'amountMinor': str(int(c['amountMinor']) * k)} for c in p['cashFlows']]} for p in config['projects']]
    return {**config, 'capitalBudgetMinor': str(int(config['capitalBudgetMinor']) * k), 'projects': projects}


def refusal_input(base, row):
    data = {**copy.deepcopy(base), **copy.deepcopy(row.get('change', {}))}
    if 'project' in row:
        data['projects'] = [{**p, **copy.deepcopy(row['project'])} for p in data['projects']]
    return data


def wrong_return(found, case):
    """True unless the returns are exactly the chosen ones, each inside its own narrow interval."""
    chosen = sorted(exact(r) for r in case['returns'])
    spans = sorted((exact(r['lowerRate']), exact(r['upperRate'])) for r in found['roots'])
    return found['status'] != case['status'] or len(spans) != len(chosen) or any(
        not low <= r <= high or high - low > F(1, 10**12) for r, (low, high) in zip(chosen, spans))


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    executions = [(case['input'], observed[case['id']], False) for case in spec['cases']]

    def execute(data):
        out = run(data)
        executions.append((data, out, True))
        return out

    def one_project(amounts, rate):
        flows = dated(base['valuationDate'], base['periodDays'], amounts)
        return {**copy.deepcopy(base), 'discountRatePpmPerPeriod': rate, 'capitalBudgetMinor': '0', 'projects': [{**copy.deepcopy(base['projects'][0]), 'cashFlows': flows}]}

    for row in grid['appraisals']['rows']:
        for rate in grid['appraisals']['ratesPpm']:
            execute(one_project(row['amountsMinor'], rate))
    returns = 0
    for case in grid['returns']['rows']:
        out = execute(one_project(case['amountsMinor'], 100_000))
        returns += 'errorCode' in out or wrong_return(out['projects'][0]['irr'], case)
    points = []
    for s in grid['selections']:
        projects = [{**{key: copy.deepcopy(p[key]) for key in ('id', 'capitalCommitmentMinor', 'requires', 'exclusionGroup')},
                     'cashFlows': dated(base['valuationDate'], base['periodDays'], p['amountsMinor'])} for p in s['projects']]
        for budget in s['budgetsMinor']:
            data = {**copy.deepcopy(base), 'discountRatePpmPerPeriod': s['ratePpm'], 'capitalBudgetMinor': budget, 'projects': copy.deepcopy(projects)}
            points.append((data, execute(data)))
    order = sum(view(execute({**data, 'projects': data['projects'][::-1]})) != view(out) for data, out in points)
    homogeneity = sum(view(execute(scaled(data, int(k))), int(k)) != view(out) for data, out in points for k in grid['moneyScales'])
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    present = index = selection = violations = computed = projects = 0
    residual = 0
    for data, out, must_compute in executions:
        if 'errorCode' in out:
            present += must_compute
            continue
        computed += 1
        rate, budget = data['discountRatePpmPerPeriod'], int(data['capitalBudgetMinor'])
        found = {p['id']: p for p in out['projects']}
        present += len(found.keys() ^ {p['id'] for p in data['projects']}) + len(out['projects']) - len(found)
        values = {}
        for p in data['projects']:
            projects += 1
            amounts = [int(c['amountMinor']) for c in p['cashFlows']]
            values[p['id']] = value = present_value(amounts, rate)
            if p['id'] not in found:
                continue
            f = found[p['id']]
            present += (exact(f['npvExactMinor']), f['npvMinor']) != (value, str(half_even(value)))
            i = f['profitabilityIndex']
            index += (i['status'], exact(i) if i['status'] == 'finite' else None) != (('finite', r) if (r := index_of(amounts, rate)) is not None else ('undefined', None)) \
                or (f['payback']['status'], f['payback']['periodIndex']) != payback_of(amounts)
        names, value, commitment, sets = best_set(data, values)
        selected = out['selectedProjectIds']
        committed, unused = int(out['committedCapitalMinor']), int(out['unusedCapitalMinor'])
        selection += sum((selected != names, exact(out['selectedNpvExactMinor']) != value, committed != commitment, unused != budget - commitment,
                          out['feasibleSubsetsEvaluated'] != sets))
        taken = [p for p in data['projects'] if p['id'] in selected]
        spent = sum(int(p['capitalCommitmentMinor']) for p in taken)
        residual = max(residual, abs(budget - committed - unused), abs(committed - spent), abs(int(out['capitalResidualMinor'])))
        groups = [p['exclusionGroup'] for p in taken if p['exclusionGroup'] is not None]
        violations += spent > budget or len(set(groups)) < len(groups) or any(not set(p['requires']) <= set(selected) for p in taken)
    cases = grid['returns']['rows']
    shown = [(data, out) for data, out in points if 'errorCode' not in out]
    return [
        metric('present-value-mismatch-count', present, 'projects', projects),
        metric('index-mismatch-count', index, 'projects', projects),
        metric('return-mismatch-count', returns, 'cash flow rows', len(cases)),
        metric('selection-mismatch-count', selection, 'fields', 5 * computed),
        metric('capital-residual-max', residual, 'USD minor units', computed),
        metric('constraint-violation-count', violations, 'executions', computed),
        metric('order-dependence-count', order, 'executions', len(points)),
        metric('money-homogeneity-mismatch-count', homogeneity, 'executions', len(points) * len(grid['moneyScales'])),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('several-returns-count', sum(len(c['returns']) > 1 for c in cases), 'cash flow rows'),
        metric('no-return-count', sum(not c['returns'] for c in cases), 'cash flow rows'),
        metric('selected-share', F(sum(len(out['selectedProjectIds']) for _, out in shown), sum(len(data['projects']) for data, _ in shown)), 'ratio'),
        unavailable('realised-project-agreement', 'ratio'),
        unavailable('discount-rate-support', 'ratio'),
    ]
