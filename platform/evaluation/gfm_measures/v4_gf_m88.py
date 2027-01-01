"""GF-M88 measures of version 1.1.0 (protocol gfm_protocols/v4.GF-M88.json).

Everything that v1 measures is measured by its code. New are the movement of two indices together, the end of the
average path, and the comparison with the numbers of the first version.
"""
from itertools import product
import math

from gefi_quant.cash import NumericalError
from gefi_quant.monte_carlo import monte_carlo as version_100
from gfm_experiments import canonical, metric
import gfm_measures.gf_m88 as first

NEW = ('modelVersion', 'configurationSha256', 'sourceIdentityStatus', 'computationStatus', 'runtimeStatus')


def first_version(data):
    try:
        return version_100({key: value for key, value in data.items() if key != 'requestedAssurance'})
    except NumericalError as error:
        return {'errorCode': error.code, 'field': error.field}


def numbers(out):
    return canonical({key: value for key, value in out.items() if key not in NEW})


def together(out):
    """Sample correlation of the log changes of two indices over every returned path, and the number of pairs."""
    pairs = [[math.log(after / before) for before, after in zip(*rows)] for path in out['samplePaths'] for rows in zip(path['levels'], path['levels'][1:])]
    means = [sum(column) / len(pairs) for column in zip(*pairs)]
    xy, xx, yy = (sum((row[i] - means[i]) * (row[j] - means[j]) for row in pairs) for i, j in ((0, 1), (0, 0), (1, 1)))
    return xy / math.sqrt(xx * yy), len(pairs)


def measure(protocol, spec, run, observed):
    counts = dict.fromkeys(('compared', 'different', 'ends', 'wrong_ends'), 0)

    def checked(data, out):
        if data['requestedAssurance'] == 'none':
            counts['compared'] += 1
            counts['different'] += numbers(out) != numbers(first_version(data))
        for place, index in enumerate(out.get('terminal', ())):
            counts['ends'] += 1
            counts['wrong_ends'] += not abs(out['meanPath'][-1][place] - index['terminalMean']) <= 1e-9 * abs(index['terminalMean'])
        return out

    def execute(data):
        data = {**data, 'requestedAssurance': 'none'}
        return checked(data, run(data))

    for case in spec['cases']:
        checked(case['input'], observed[case['id']])
    grid = protocol['population']['perturbationGrid']
    paired, tests, violations, largest = grid['pairedMovement'], 0, 0, 0.0
    for rho, seed in product(paired['correlation between the two indices'], paired['seeds']):
        out = execute({**first.config(grid, paired['states'], seed, paired['paths'], paired['steps'], paired['stepDays'], paired['driftConvention'],
                                      [[1, rho], [rho, 1]]), 'samplePaths': paired['paths']})
        tests += 1
        if 'errorCode' in out:
            violations += 1
            continue
        value, pairs = together(out)
        if pairs != paired['paths'] * paired['steps']:
            raise RuntimeError('GF-M88: the returned paths are not those of the plan')
        # Two indices that move as one have no finite distance to any declared correlation below one.
        distance = abs(math.atanh(value) - math.atanh(rho)) * math.sqrt(pairs - 3) if abs(value) < 1 else 1e9
        violations += distance > first.K_SE
        largest = max(largest, distance)
    return [*first.measure(protocol, spec, execute, observed),
            metric('paired-movement-violation-count', violations, 'tests', tests),
            metric('mean-path-mismatch-count', counts['wrong_ends'], 'values', counts['ends']),
            metric('first-version-mismatch-count', counts['different'], 'executions', counts['compared']),
            metric('paired-movement-z-max', largest, 'standard errors', tests)]
