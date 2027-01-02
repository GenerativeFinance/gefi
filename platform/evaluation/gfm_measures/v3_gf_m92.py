"""GF-M92 measures of version 1.1.0 (protocol gfm_protocols/v3.GF-M92.json).

Everything that v1 measures is measured by its code, also for the new grid points. Due cells, factors from one year and
totals are worked out here from the input.
"""
import copy
from datetime import date
from itertools import product

from gefi_quant.cash import NumericalError
from gefi_quant.reserving import reserving as version_101
from gfm_experiments import canonical, metric
import gfm_measures.gf_m92 as first

NEW = ('modelVersion', 'cohortsBehindValuationDate', 'factorsFromOneYear')


def first_version(data):
    try:
        return version_101(copy.deepcopy(data))
    except NumericalError as error:
        return {'errorCode': error.code, 'field': error.field}


def amounts(out):
    return canonical({key: value for key, value in out.items() if key not in NEW})


def behind(data):
    valuation, ages, rows = date.fromisoformat(data['valuationDate']), data['developmentMonths'], []
    for year, known in zip(data['accidentYears'], first.convert(data)[0]):
        due = [age for age in ages if date(year + age // 12 - 1, 12, 31) <= valuation]
        latest = max((age for age, value in zip(ages, known) if value is not None), default=None)
        if due and (latest or 0) < max(due):
            rows.append({'accidentYear': year, 'latestDevelopmentMonth': latest, 'dueDevelopmentMonth': max(due)})
    return rows


def from_one_year(data):
    ages, known = data['developmentMonths'], first.convert(data)[0]
    changed = {row['developmentMonth'] for row in data['overrides']}
    pairs = [[row[place] for row in known if row[place] is not None and row[place + 1] is not None] for place in range(len(ages) - 1)]
    return [age for age, cells in zip(ages, pairs) if age not in changed and len(cells) == 1 and cells[0]]


def status(out):
    done = [row['ultimateMinor'] is not None for row in out['cohorts']]
    return 'computed_provisional' if all(done) else 'computed_partial' if any(done) else 'unavailable'


def known_cells(grid, inputs):
    for case, *counts, day in product(grid['cases'], *(grid[f'known cells of {year}, from the first'] for year in (2023, 2024, 2025)), grid['valuationDate']):
        data = copy.deepcopy(inputs[case])
        data['triangle'] = [[value if place < count else None for place, value in enumerate(row)] for row, count in zip(data['triangle'], counts)]
        newest = [row[count - 1] if count else None for row, count in zip(data['triangle'], counts)]
        data.update(valuationDate=day, paidToDateMinor=newest, reportedToDateMinor=[*newest])
        yield data


def measure(protocol, spec, run, observed):
    counts = dict.fromkeys(('executions', 'different', 'results', 'behind', 'single', 'totals', 'late', 'thin'), 0)

    def checked(data, out):
        counts['executions'] += 1
        counts['different'] += amounts(out) != amounts(first_version(data))
        if 'cohorts' in out:
            counts['results'] += 1
            counts['behind'] += out['cohortsBehindValuationDate'] != behind(data)
            counts['single'] += out['factorsFromOneYear'] != from_one_year(data)
            counts['totals'] += out['computationStatus'] != status(out) or (out['totals'] is not None) != (status(out) == 'computed_provisional')
            counts['late'] += bool(out['cohortsBehindValuationDate'])
            counts['thin'] += bool(out['factorsFromOneYear'])
        return out

    def execute(data):
        return checked(data, run(data))

    inputs = {case['id']: case['input'] for case in spec['cases']}
    points = [*known_cells(protocol['population']['perturbationGrid']['knownCells'], inputs)]
    further = [{'id': f'grid-point-{number}', 'input': data} for number, data in enumerate(points)]
    results = {name: checked(inputs[name], out) for name, out in observed.items()}
    results.update({row['id']: execute(row['input']) for row in further})
    return [*first.measure(protocol, {**spec, 'cases': [*spec['cases'], *further]}, execute, results),
            metric('behind-year-mismatch-count', counts['behind'], 'executions', counts['results']),
            metric('one-year-factor-mismatch-count', counts['single'], 'executions', counts['results']),
            metric('incomplete-total-count', counts['totals'], 'executions', counts['results']),
            metric('first-version-mismatch-count', counts['different'], 'executions', counts['executions']),
            metric('behind-year-execution-count', counts['late'], 'executions', counts['results']),
            metric('one-year-factor-execution-count', counts['thin'], 'executions', counts['results'])]
