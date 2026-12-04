"""GF-M92 reserving engine (issue #204): measure the pre-registered protocol.

Conversions, development factors, ultimates and the reserve bridge are recomputed here from
the inputs with exact rationals and half-even posting; the engine's bridge residual fields are
never read. The backtest truncates the synthetic mature square declared in the protocol.
"""
import copy
from fractions import Fraction as F

from gfm_experiments import check_agreement, load_study, metric, unavailable

USD = 'USD minor units'
METHODS = (('chain-ladder', 'chain_ladder'), ('bf', 'bornhuetter_ferguson'))


def num(value):
    return None if value is None else int(value)


def convert(data):
    """Independent cumulative and incremental rows of the input triangle (missing stays missing)."""
    cumulative, incremental = [], []
    for raw in data['triangle']:
        vals = [num(v) for v in raw]
        if data['representation'] == 'cumulative':
            cum = vals
            inc = [vals[0]] + [None if vals[j] is None or vals[j - 1] is None else vals[j] - vals[j - 1] for j in range(1, len(vals))]
        else:
            inc, cum, running = vals, [], 0
            for v in vals:
                running = None if v is None or running is None else running + v
                cum.append(running)
        cumulative.append(cum)
        incremental.append(inc)
    return cumulative, incremental


def selected_factors(data, cumulative):
    ages = data['developmentMonths']
    overrides = {o['developmentMonth']: F(o['factor']) for o in data['overrides']}
    factors = []
    for j in range(len(ages) - 1):
        pairs = [(row[j], row[j + 1]) for row in cumulative if row[j] is not None and row[j + 1] is not None]
        denominator = sum(a for a, _ in pairs)
        observed = F(sum(b for _, b in pairs), denominator) if denominator else None
        factors.append(overrides.get(ages[j], observed))
    return factors


class Totals:
    def __init__(self):
        self.conversion = self.conversion_points = 0
        self.reconciliation = F(0)
        self.reconciliation_points = 0
        self.recovery = self.recovery_points = 0


def check_output(data, out, t):
    if 'cohorts' not in out:
        return
    cumulative, incremental = convert(data)
    factors = selected_factors(data, cumulative)
    tail = F(data['tail']['factor']) if data['tail'] is not None else None
    recoveries = {(r['accidentYear'], r['developmentMonth']): int(r['amountMinor']) for r in data['recoveries']}
    ages = data['developmentMonths']
    for i, cohort in enumerate(out['cohorts']):
        for mine, theirs in ((cumulative[i], cohort['cumulativeMinor']), (incremental[i], cohort['incrementalMinor'])):
            t.conversion_points += len(mine)
            t.conversion += sum(a != num(b) for a, b in zip(mine, theirs)) + abs(len(mine) - len(theirs))
        for age, value in zip(ages, cohort['incrementalMinor']):
            t.recovery_points += 1
            if value is not None and int(value) < 0 and recoveries.get((cohort['accidentYear'], age)) != -int(value):
                t.recovery += 1
        if cohort['status'] != 'computed_provisional':
            continue
        t.reconciliation_points += 1
        row = cumulative[i]
        latest = max(j for j, v in enumerate(row) if v is not None)
        cdf = tail
        for f in factors[latest:]:
            cdf *= f
        prior = num(data['aPrioriUltimateMinor'][i])
        raw = row[latest] * cdf if data['method'] == 'chain_ladder' else row[latest] + prior * (1 - 1 / cdf)
        paid, reported = int(data['paidToDateMinor'][i]), int(data['reportedToDateMinor'][i])
        ultimate, outstanding, ibnr, case = (int(cohort[k]) for k in ('ultimateMinor', 'outstandingMinor', 'ibnrMinor', 'caseReserveMinor'))
        t.reconciliation = max(t.reconciliation, abs(ultimate - round(raw)), abs(outstanding - (ultimate - paid)),
                               abs(ibnr - (ultimate - reported)), abs(case - (reported - paid)), abs(outstanding - case - ibnr))
    if out.get('totals'):
        for key in ('ultimateMinor', 'paidToDateMinor', 'reportedToDateMinor', 'outstandingMinor', 'ibnrMinor', 'caseReserveMinor'):
            t.reconciliation = max(t.reconciliation, abs(int(out['totals'][key]) - sum(int(c[key]) for c in out['cohorts'])))


def swapped(data):
    data = copy.deepcopy(data)
    cumulative, incremental = convert(data)
    rows = incremental if data['representation'] == 'cumulative' else cumulative
    data['triangle'] = [[None if v is None else str(v) for v in row] for row in rows]
    data['representation'] = 'incremental' if data['representation'] == 'cumulative' else 'cumulative'
    return data


def signature(out):
    if 'cohorts' not in out:
        return out
    return ([(c['status'], c['ultimateMinor'], c['outstandingMinor'], c['ibnrMinor']) for c in out['cohorts']],
            [f['selectedFactor'] for f in out['factors']])


def backtest_input(spec, year, basis, method):
    years, ages = spec['accidentYears'], spec['developmentMonths']
    squares = {'paid': spec['paidCumulativeMinor'], 'incurred': spec['incurredCumulativeMinor']}

    def truncate(square):
        rows = []
        for y, row in zip(years, square):
            rows.append([v if y + a // 12 - 1 <= year and not (y == 2017 and a == 24) else None for a, v in zip(ages, row)])
        return rows
    paid, incurred = truncate(squares['paid']), truncate(squares['incurred'])
    latest = lambda row: [v for v in row if v is not None][-1]
    return {
        'currency': 'USD', 'minorDigits': 2, 'valuationDate': f'{year}-12-31', 'basis': basis, 'representation': 'cumulative',
        'accidentYears': list(years), 'developmentMonths': list(ages), 'triangle': paid if basis == 'paid' else incurred,
        'paidToDateMinor': [latest(r) for r in paid], 'reportedToDateMinor': [latest(r) for r in incurred],
        'aPrioriUltimateMinor': list(spec['aPrioriUltimateMinor']), 'recoveries': [],
        'tail': {'factor': '1', 'authorId': 'actuary', 'sourceId': 'tail-v1', 'rationale': 'Synthetic square fully developed at 72 months'},
        'overrides': [], 'method': method, 'requestedAssurance': 'none',
    }


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    inputs = {case['id']: case['input'] for case in spec['cases']}
    t = Totals()
    for key, out in observed.items():
        check_output(inputs[key], out, t)

    def execute(data):
        out = run(data)
        check_output(data, out, t)
        return out

    extra = load_study(protocol, protocol['population']['additionalStudies'][0])
    extra_matched, extra_total, _ = check_agreement(extra, run)

    tails = {}
    for key in ('chain_ladder', 'paid_bf'):
        for value in grid['tailFactors']['values']:
            data = copy.deepcopy(inputs[key])
            data['tail']['factor'] = value
            tails[key, value] = execute(data)

    invariance = 0
    for key in grid['representationSwap']['appliesTo']:
        for row in inputs[key]['triangle']:
            known = [v is not None for v in row]
            if known != sorted(known, reverse=True):
                raise RuntimeError(f'GF-M92: {key} is not a known-prefix triangle')
        invariance += signature(execute(swapped(inputs[key]))) != signature(observed[key])

    undocumented = execute(dict(copy.deepcopy(inputs['recovery']), recoveries=[]))
    t.recovery_points += 1
    t.recovery += 'errorCode' not in undocumented

    back = grid['backtest']
    actual = [int(row[-1]) for row in back['paidCumulativeMinor']]
    pairs = {}  # (basis, method) -> {(year, cohort): (latest age, ultimate)}
    for valuation in back['truncationValuationDates']:
        year = int(valuation[:4])
        for basis in ('paid', 'incurred'):
            for _, method in METHODS:
                out = execute(backtest_input(back, year, basis, method))
                found = pairs.setdefault((basis, method), {})
                for i, cohort in enumerate(out.get('cohorts', [])):
                    if cohort['latestDevelopmentMonth'] < 72 and cohort['status'] == 'computed_provisional':
                        found[year, i] = (cohort['latestDevelopmentMonth'], int(cohort['ultimateMinor']))

    results = [
        metric('additional-study-check-agreement', extra_matched, 'checks', extra_total),
        metric('conversion-mismatch-count', t.conversion, 'cells', t.conversion_points),
        metric('representation-invariance-mismatch-count', invariance, 'cases', len(grid['representationSwap']['appliesTo'])),
        metric('reserve-reconciliation-residual-max', t.reconciliation, USD, t.reconciliation_points),
        metric('recovery-documentation-violation-count', t.recovery, 'cells', t.recovery_points),
    ]
    for basis in ('paid', 'incurred'):
        for label, method in METHODS:
            found = pairs[basis, method]
            error = F(sum(abs(u - actual[i]) for (_, i), (_, u) in found.items()), sum(actual[i] for _, i in found))
            results.append(metric(f'runoff-error-{basis}-{label}', error, 'ratio', len(found)))
    for basis in ('paid', 'incurred'):
        for label, method in METHODS:
            found = pairs[basis, method]
            biases = []
            for age in (12, 24, 36, 48, 60):
                at = [(i, u) for (_, i), (a, u) in found.items() if a == age]
                if at:
                    biases.append(F(sum(u - actual[i] for i, u in at), sum(actual[i] for i, _ in at)))
            results.append(metric(f'maturity-bias-max-abs-{basis}-{label}', max(abs(b) for b in biases), 'ratio', len(found)))
    total = lambda out: int(out['totals']['ultimateMinor'])
    cl, bf = pairs['paid', 'chain_ladder'], pairs['paid', 'bornhuetter_ferguson']
    common = sorted(set(cl) & set(bf))
    results += [
        unavailable('interval-coverage', 'ratio'),
        metric('tail-factor-sensitivity-chain-ladder', total(tails['chain_ladder', '1.05']) - total(tails['chain_ladder', '1']), USD),
        metric('tail-factor-sensitivity-bf', total(tails['paid_bf', '1.05']) - total(tails['paid_bf', '1']), USD),
        metric('method-difference-reference', total(observed['paid_bf']) - total(observed['chain_ladder']), USD),
        metric('method-difference-backtest-max-abs', max(F(abs(bf[k][1] - cl[k][1]), actual[k[1]]) for k in common), 'ratio', len(common)),
    ]
    return results
