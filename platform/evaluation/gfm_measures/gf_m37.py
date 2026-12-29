"""GF-M37 (#150): follow-on comparisons against an exact recomputation by another route.

The engine counts units and lists every set of choices. Here ownership and gains come from money values, and the best set
comes from a recursion over companies and the money that is left. A yearly return is checked by the growth it must give.
No engine module is imported.
"""
import copy
from datetime import date
from fractions import Fraction as F
from functools import lru_cache

from gfm_experiments import cases_of, metric, unavailable

CHOICES = ('none', 'half', 'full')
MILLION = 1_000_000


def exact(value):
    return None if value is None else F(int(value['numerator']), int(value['denominator']))


def half_even(value):
    whole, rest = divmod(value.numerator, value.denominator)
    twice = 2 * rest
    return whole + (twice > value.denominator or (twice == value.denominator and whole % 2 == 1))


def options(config, company):
    """Per choice: spend, ownership, concentration, eligible, and per scenario (total proceeds, gain, multiple)."""
    pre, right, mark, fund = (int(v) for v in (company['preMoneyMinor'], company['maxParticipationMinor'], company['currentMarkMinor'], config['fundNavMinor']))
    post = pre + int(company['roundTotalMinor'])
    kept = F(int(company['heldUnits']), int(company['preRoundUnits'])) * pre / post
    rows = []
    for spend in (0, half_even(F(right, 2)), right):
        share = kept + F(spend, post)
        weight = F(mark + spend, fund) if fund else None
        results = [(share * int(e), spend * (F(int(e), post) - 1), F(int(e), post) if spend else None) for e in company['exitEquityByScenarioMinor']]
        rows.append((spend, share, weight, spend == 0 or (weight is not None and weight * MILLION <= config['maxPositionNavPpm']), results))
    return rows


def best_set(rows, reserves, worth):
    """(highest worth, choices, number of allowed sets). Of equal sets the first, in the order none, half, full, company by company."""
    @lru_cache(maxsize=None)
    def rest(n, left):
        if n == len(rows):
            return F(0), (), 1
        best, sets = None, 0
        for choice, option in enumerate(rows[n]):
            if option[3] and option[0] <= left:
                value, later, count = rest(n + 1, left - option[0])
                sets += count
                value += worth(option)
                if best is None or value > best[0]:
                    best = value, (choice, *later)
        return (*best, sets)
    return rest(0, reserves)


def solve(config):
    rows = [options(config, c) for c in config['companies']]
    weights = [s['objectiveWeightPpm'] for s in config['scenarios']]
    reserves = int(config['reservesMinor'])
    value, chosen, sets = best_set(rows, reserves, lambda o: sum((F(w, MILLION) * r[1] for w, r in zip(weights, o[4])), F(0)))
    regrets = {}
    for n, scenario in enumerate(config['scenarios']):
        top = best_set(rows, reserves, lambda o: o[4][n][1])[0]
        regrets[scenario['id']] = top - sum((row[c][4][n][1] for row, c in zip(rows, chosen)), F(0))
    spent = sum(row[c][0] for row, c in zip(rows, chosen))
    return rows, {'choices': [CHOICES[c] for c in chosen], 'objective': value, 'spent': spent, 'left': reserves - spent, 'sets': sets, 'regrets': regrets}


@lru_cache(maxsize=None)
def holds(low, high, days, spend, posted):
    growth = F(posted, spend) ** 365
    return (1 + low) ** days <= growth <= (1 + high) ** days


def wrong_return(found, spend, posted, days):
    """True unless the reported interval holds the one r with (1 + r) ** (days / 365) = posted / spend."""
    present = found['status'] == 'unique' and found['annualRate'] is not None
    if not (spend and posted):
        return present
    if not present:
        return True
    low, high = F(found['lowerAnnualRate']), F(found['upperAnnualRate'])
    return high - low > F(1, 10**12) or not holds(low, high, days, spend, posted)


def view(out, k=1):
    """Choices, objective over k, regrets over k and ownership, without the order of the scenarios."""
    if 'errorCode' in out:
        return out['errorCode']
    return ([(c['companyId'], c['choice']) for c in out['selectedChoices']], exact(out['objectiveExactMinor']) / k,
            {r['scenarioId']: exact(r) / k for r in out['scenarioRegretExactMinor']},
            [exact(o['ownership']) for c in out['comparisons'] for o in c['options']])


def reversed_scenarios(config):
    return {**config, 'scenarios': config['scenarios'][::-1],
            'companies': [{**c, 'exitEquityByScenarioMinor': c['exitEquityByScenarioMinor'][::-1]} for c in config['companies']]}


def scaled(config, k):
    def times(row, *keys):
        return {**row, **{key: str(int(row[key]) * k) for key in keys}}
    companies = [{**times(c, 'preMoneyMinor', 'roundTotalMinor', 'maxParticipationMinor', 'currentMarkMinor'),
                  'exitEquityByScenarioMinor': [str(int(e) * k) for e in c['exitEquityByScenarioMinor']]} for c in config['companies']]
    return {**times(config, 'reservesMinor', 'fundNavMinor'), 'companies': companies}


def refusal_input(base, row):
    data = {**copy.deepcopy(base), **copy.deepcopy(row.get('change', {}))}
    if 'company' in row:
        data['companies'] = [{**c, **copy.deepcopy(row['company'])} for c in data['companies']]
    return data


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    # input, output, a grid case that must compute, money in its first unit
    executions = [(case['input'], observed[case['id']], False, True) for case in spec['cases']]

    def execute(data, first_unit=True):
        out = run(data)
        executions.append((data, out, True, first_unit))
        return out

    points = []
    for s in grid['structures']:
        for limit in s['maxPositionNavPpm']:
            for reserves in s['reservesMinor']:
                data = {**copy.deepcopy(base), 'fundNavMinor': s['fundNavMinor'], 'reservesMinor': reserves, 'maxPositionNavPpm': limit,
                        'scenarios': copy.deepcopy(s['scenarios']), 'companies': copy.deepcopy(s['companies'])}
                points.append((data, execute(data)))
    order = sum(view(execute(reversed_scenarios(data))) != view(out) for data, out in points)
    even = [(data, out) for data, out in points if all(int(c['maxParticipationMinor']) % 2 == 0 for c in data['companies'])]
    homogeneity = sum(view(execute(scaled(data, int(k)), False), int(k)) != view(out) for data, out in even for k in grid['moneyScales'])
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    option = gain = returns = selection = regret = violations = 0
    computed = option_count = result_count = field_count = scenario_count = passed = chosen_count = excluded = 0
    residual = largest = F(0)
    for data, out, must_compute, first_unit in executions:
        if 'errorCode' in out:
            option += must_compute
            continue
        computed += 1
        rows, due = solve(data)
        reserves, spent = int(data['reservesMinor']), 0
        above = False
        days = [(date.fromisoformat(s['exitDate']) - date.fromisoformat(data['decisionDate'])).days for s in data['scenarios']]
        picks = {c['companyId']: c['choice'] for c in out['selectedChoices']}
        option += [c['companyId'] for c in out['comparisons']] != [c['id'] for c in data['companies']]
        for expected, company in zip(rows, out['comparisons']):
            option += [o['choice'] for o in company['options']] != list(CHOICES)
            for (spend, share, weight, eligible, results), o in zip(expected, company['options']):
                option_count += 1
                option += (o['spendMinor'], exact(o['ownership']), exact(o['concentration']), o['eligible']) != (str(spend), share, weight, eligible)
                excluded += spend > 0 and not eligible
                if picks.get(company['companyId']) == o['choice']:
                    spent += int(o['spendMinor'])
                    above |= spend > 0 and not eligible
                    chosen_count += 1
                    passed += o['spendMinor'] == '0'
                gain += [r['scenarioId'] for r in o['scenarios']] != [s['id'] for s in data['scenarios']]
                for (proceeds, more, multiple), length, r in zip(results, days, o['scenarios']):
                    result_count += 1
                    gain += (exact(r['totalProceedsExactMinor']), exact(r['incrementalNetExactMinor']), exact(r['incrementalMoic'])) != (proceeds, more, multiple)
                    returns += wrong_return(r['incrementalIrr'], spend, half_even(more + spend), length)
        field_count += len(rows) + 4
        found = [c['choice'] for c in out['selectedChoices']]
        selection += sum(a != b for a, b in zip(due['choices'], found)) + abs(len(found) - len(rows))
        selection += exact(out['objectiveExactMinor']) != due['objective']
        selection += out['committedReserveMinor'] != str(due['spent'])
        selection += out['remainingReserveMinor'] != str(due['left'])
        selection += out['feasibleAllocations'] != due['sets']
        reported = {r['scenarioId']: exact(r) for r in out['scenarioRegretExactMinor']}
        scenario_count += len(due['regrets'])
        regret += sum(reported.get(key) != value for key, value in due['regrets'].items())
        if first_unit:
            largest = max(largest, *reported.values())
        committed = int(out['committedReserveMinor'])
        residual = max(residual, abs(reserves - committed - int(out['remainingReserveMinor'])), abs(committed - spent))
        violations += spent > reserves or above
    return [
        metric('option-mismatch-count', option, 'options', option_count),
        metric('scenario-gain-mismatch-count', gain, 'scenario results', result_count),
        metric('return-mismatch-count', returns, 'scenario results', result_count),
        metric('selection-mismatch-count', selection, 'fields', field_count),
        metric('regret-mismatch-count', regret, 'scenarios', scenario_count),
        metric('reserve-residual-max', residual, 'USD minor units', computed),
        metric('constraint-violation-count', violations, 'executions', computed),
        metric('scenario-order-dependence-count', order, 'executions', len(points)),
        metric('money-homogeneity-mismatch-count', homogeneity, 'executions', len(even) * len(grid['moneyScales'])),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('pass-share', F(passed, chosen_count), 'ratio'),
        metric('limit-excluded-count', excluded, 'options'),
        metric('largest-regret', largest, 'USD minor units'),
        unavailable('realised-outcome-agreement', 'ratio'),
        unavailable('scenario-calibration', 'ratio'),
    ]
