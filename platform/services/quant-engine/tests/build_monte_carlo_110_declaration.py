"""The declaration of monte-carlo-1.1.0 (#200): the input of monte-carlo-run-1.0.0 on one level, and a closed result.

Run from anywhere: python3 platform/services/quant-engine/tests/build_monte_carlo_110_declaration.py
"""
from copy import deepcopy
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from build_deal_model_declarations import text  # noqa: E402
from build_s11_version_declarations import DECLARATIONS, NOT_ACTIVATED, historical, load, producer, revised  # noqa: E402
from gefi_quant import monte_carlo_110  # noqa: E402

VERSION, PARENT = monte_carlo_110.VERSION, 'monte-carlo-run-1.0.0'
NUMBER, WHOLE = {'type': 'number'}, {'type': 'integer', 'minimum': 0}
LEVEL = {'type': 'number', 'exclusiveMinimum': 0}


def or_null(schema):
    return {**schema, 'type': [schema['type'], 'null']}


def closed(properties):
    return {'type': 'object', 'additionalProperties': False, 'required': list(properties), 'properties': properties}


def rows(items, most):
    return {'type': 'array', 'maxItems': most, 'items': items}


def build():
    parent = load(f'{PARENT}.json')
    given = parent['inputSchema']['properties']
    config = {**deepcopy(given['configuration']['properties']), 'requestedAssurance': deepcopy(given['requestedAssurance'])}
    meta = {'model': {'const': 'GF-M88'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': {'type': 'string', 'pattern': '^[a-f0-9]{64}$'},
            'experimentStatus': {'const': 'not_run'}, 'assurance': {'const': 'unsupported_complete_workload'},
            'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}
    spread = {'type': 'number', 'minimum': 0}
    quantile = closed({'probability': {'enum': [0.05, 0.25, 0.5, 0.75, 0.95]}, 'level': LEVEL, 'standardError': or_null(spread)})
    terminal = closed({'id': deepcopy(config['states']['items']['properties']['id']), 'terminalMean': LEVEL, 'terminalSecondMoment': LEVEL,
                       'terminalSampleVariance': or_null(spread), 'meanStandardError': or_null(spread), 'analyticMean': LEVEL, 'analyticSecondMoment': LEVEL,
                       'quantiles': {**rows(quantile, 5), 'minItems': 5},
                       'quantileStandardErrorMethod': {'enum': ['16_equal_nonoverlapping_batch_quantiles', 'unavailable_requires_256_paths']},
                       'batchPathsUsed': WHOLE, 'meanErrorFromDeclaredProcess': NUMBER})
    levels = rows(LEVEL, 8)
    result = {**meta, 'computationStatus': {'const': 'computed'}, 'method': {'const': 'synthetic_correlated_geometric_index'},
              **{name: deepcopy(config[name]) for name in ('rng', 'seed', 'stream', 'stateUnit', 'timeBasis', 'driftConvention', 'startDate')},
              'endDate': deepcopy(config['startDate']), 'paths': deepcopy(config['paths']), 'steps': deepcopy(config['steps']), 'failedSampleCount': {'const': 0},
              'terminal': {**rows(terminal, 8), 'minItems': 1}, 'meanPath': {**rows(levels, 120), 'minItems': 1},
              'samplePaths': rows(closed({'pathIndex': WHOLE, 'levels': rows(levels, 121)}), 5),
              'convergenceStatus': {'const': 'precision_reported_no_universal_acceptance_threshold'},
              'replayScope': {'const': 'pinned_python_platform_math_environment'}, 'calibrationStatus': {'const': 'not_calibrated'},
              'trainedGenerativeModel': {'const': False}}
    declaration = {
        **{key: parent[key] for key in ('declaration', 'modelDefinitionId', 'experimentId', 'issue')},
        'producer': producer('monte_carlo_110', VERSION, 'monte_carlo'),
        'evidence': {'historical': historical(PARENT), 'revised': revised(['test_monte_carlo_110.py', 'test_monte_carlo_110_study.py'],
                     'Every number is that of monte-carlo-1.0.0. The result has a status and a digest of the input, and no facts about the computer.'),
                     'productAvailability': 'planned'},
        'owner': 'Unassigned, pending #1255',
        'prohibitedUses': ['Investment advice, order placement, live trading or a claim of future returns.', 'A statement about how likely something is in a real market.'],
        'dataRequirement': 'none',
        'capability': 'deterministic',
        'operationScope': 'synthetic_correlated_index_paths_from_supplied_growth_volatility_and_correlation_no_market_data',
        'units': {'state': 'Dimensionless index level, without a currency.',
                  'annualInput': 'Whole parts per million a year. 50000 is 5 percent.',
                  'time': 'ACT/365F: a step of stepDays calendar days is stepDays / 365 of a year.',
                  'rng': 'Whole numbers written as text, the seed with up to 64 bits and the stream with up to 63.',
                  'terminalSecondMoment': 'Squared index level. The same holds for terminalSampleVariance and analyticSecondMoment.'},
        'horizon': {'schedule': 'One to 120 steps of 1 to 366 calendar days from startDate.',
                    'size': 'One to 20000 paths and one to eight indices. Paths times steps times indices is at most 250000.',
                    'kept': 'At most five whole paths are returned, with the level at the start. The average path starts after the first step.'},
        'rounding': {'binary': 'Every level is a binary number. Nothing is rounded, and no amount of money occurs.',
                     'replay': 'The same input gives the same numbers on one computer with one version of Python. On another computer the last digits can differ.'},
        'missingValues': {'inputs': 'Every field is required. currency is null, because an index level is no money.',
                          'uncertainty': 'The variance and the standard error of the mean are null for one path. The standard error of a quantile is null below 256 paths.'},
        'permittedUse': ['See what declared growth, volatility and correlation mean for made-up indices, for research and teaching.'],
        'runtimeValidation': ['The producer checks the number of values, the names of the indices, and that the matrix of correlations is square, symmetric and possible. '
                              'Three indices cannot all move strongly against each other.',
                              'A simulation whose average would be too large for a binary number is refused.'],
        'limitations': ['Random paths of made-up indices with constant growth, volatility and correlation. Nothing is fitted to a market.',
                        'The standard errors come from the number of paths only. They say nothing about whether the assumptions are right.',
                        'Another seed gives other numbers. The order of the indices decides which random numbers each one gets, so another order also gives other numbers.',
                        'arithmetic_sde_drift means that the expected level grows at the given rate. log_return_mean means that the average logarithm does, and the expected level then grows faster.',
                        'The generator is made for repeatable simulation and not for secrets.',
                        'This is no trained model and no forecast.', NOT_ACTIVATED],
        'inputSchema': {'$schema': 'https://json-schema.org/draft/2020-12/schema', **closed(config)},
        'outputSchema': {'$schema': 'https://json-schema.org/draft/2020-12/schema',
                         'oneOf': [closed({**meta, 'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}}), closed(result)]},
    }
    example = load(f'{PARENT}-example.json')['input']
    request = {**example['configuration'], 'requestedAssurance': example['requestedAssurance']}
    return declaration, {'scope': f'Observed {VERSION} output on the authored synthetic {PARENT} example input. Not an independent oracle.',
                         'input': request, 'output': monte_carlo_110.monte_carlo(deepcopy(request))}


if __name__ == '__main__':
    for name, value in zip(('', '-example'), build()):
        (DECLARATIONS / f'{VERSION}{name}.json').write_text(text(value))
