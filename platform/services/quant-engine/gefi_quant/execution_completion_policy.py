"""Tabular execution policy with the same completion objective in fitting and replay."""

from fractions import Fraction
import re

from .execution_policy import BOUNDS, _Env, _Lcg, _argmax, _bin, _evaluate, _learning, _rollout, _scenarios
from .execution_sim import ROUTING, _cap, _order, baseline_schedules
from .reference_common import NumericalError, blocked, decimal, fields, integer, metadata, ratio

VERSION = 'execution-completion-policy-1.0.0'
BPS = 10_000
F = Fraction


def _splits(config, horizon):
    labels = ('trainScenarios', 'validationScenarios', 'testScenarios')
    groups = {
        key: _scenarios(config[key], horizon, key, key == 'trainScenarios')
        for key in labels
    }
    ids, books = set(), {}
    for key, scenarios in groups.items():
        for scenario in scenarios:
            scenario_id = scenario['id']
            if scenario_id in ids:
                raise NumericalError('DUPLICATE_SCENARIO_ID', key)
            ids.add(scenario_id)
            book = tuple((bucket['volume'], bucket['mid']) for bucket in scenario['buckets'])
            if book in books and books[book] != key:
                raise NumericalError('MARKET_PATH_SPLIT_OVERLAP', key)
            books[book] = key
    return groups


def _training_parameters(config):
    fields(config, 'seed episodes learningRate epsilon remainingBins actionGrid curveChunk', 'learning')
    seed = config['seed']
    if not isinstance(seed, str) or not re.fullmatch(r'0|[1-9][0-9]{0,19}', seed):
        raise NumericalError('INVALID_SEED', 'learning.seed')
    return _learning({**config, 'seed': int(seed)})


def _completion_charge(order, filled, penalty_bps):
    return (order['quantity'] - filled) * order['arrival'] * penalty_bps / BPS


def _fit(order, scenarios, cap, slices, settings, penalty_bps):
    quantity, decisions = order['quantity'], len(slices) - 1
    actions = settings['grid']
    action_count, bins = len(actions), settings['bins']
    notional = quantity * order['arrival']
    alpha = float(settings['alpha'])
    table = [[[0.0] * action_count for _ in range(bins)] for _ in range(decisions)]
    visits = [[[0] * action_count for _ in range(bins)] for _ in range(decisions)]
    rng, episode_returns = _Lcg(settings['seed']), []
    access = {'training': {}}
    for episode in range(settings['episodes']):
        scenario = scenarios[episode % len(scenarios)]
        env = _Env(order, scenario, cap, 'training', access)
        total = F()
        for bucket in range(decisions):
            remaining = quantity - env.filled
            if not remaining:
                break
            state = _bin(remaining, quantity, bins)
            action = rng.index(action_count) if rng.explore(settings['epsilon']) else _argmax(table[bucket][state])
            cost = env.step(min(remaining, int(actions[action] * slices[bucket])))
            future = 0.0
            if bucket == decisions - 1:
                cost += env.step(min(quantity - env.filled, slices[-1]))
                cost += _completion_charge(order, env.filled, penalty_bps)
            elif env.filled < quantity:
                future = max(table[bucket + 1][_bin(quantity - env.filled, quantity, bins)])
            reward = -BPS * cost / notional
            previous = table[bucket][state][action]
            table[bucket][state][action] = (1 - alpha) * previous + alpha * (float(reward) + future)
            visits[bucket][state][action] += 1
            total += reward
        episode_returns.append(total)
    # Evaluation receives immutable tables after training has finished.
    frozen = tuple(tuple(tuple(row) for row in bucket) for bucket in table)
    counts = tuple(tuple(tuple(row) for row in bucket) for bucket in visits)
    return frozen, counts, episode_returns, access['training']


def _score(order, scenario, cap, env, schedule, penalty_bps):
    result = _evaluate(order, scenario, cap, env, schedule)
    penalty = _completion_charge(order, result['filledShares'], penalty_bps)
    notional = order['quantity'] * order['arrival']
    cost = result.pop('_bps') + BPS * penalty / notional
    return {
        **result, 'completionPenaltyMinor': ratio(penalty), 'penalizedCostBps': ratio(cost),
        'rewardBps': ratio(-cost),
    }, cost


def _evaluate_partition(order, scenarios, cap, slices, baselines, settings, table, visits, penalty_bps):
    records = []
    comparisons = {name: F() for name in baselines}
    access = {'evaluation': {}}
    for scenario in scenarios:
        env, schedule, unvisited = _rollout(order, scenario, cap, slices, table, visits, settings, access)
        learned, learned_cost = _score(order, scenario, cap, env, schedule, penalty_bps)
        runs = {'learned': learned}
        for name, submitted in baselines.items():
            env = _Env(order, scenario, cap, 'evaluation', access)
            for shares in submitted:
                env.step(shares)
            runs[name], baseline_cost = _score(order, scenario, cap, env, submitted, penalty_bps)
            comparisons[name] += learned_cost - baseline_cost
        records.append({'scenarioId': scenario['id'], 'impactFamily': scenario['family'],
                        'unvisitedPolicyDecisions': unvisited, 'schedules': runs})
    return {
        'scenarioCount': len(records), 'records': records, 'scenarioAccess': access['evaluation'],
        'completeCases': {name: sum(not row['schedules'][name]['unfilledShares'] for row in records)
                          for name in ('learned', *baselines)},
        'meanPairedPenalizedCostDifferenceBps': {name: ratio(value / len(records)) for name, value in comparisons.items()},
    }


def train_completion_policy(config):
    """Fit only the declared training split, then score both partitions without refitting."""
    fields(config, 'order participationCap forecastVolumes learning completionPenaltyBps trainScenarios '
           'validationScenarios testScenarios requestedAssurance', 'executionCompletionPolicy')
    meta = metadata(config, 'GF-M73', VERSION)
    if config['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    order, cap = _order(config['order']), _cap(config['participationCap'])
    penalty_bps = decimal(config['completionPenaltyBps'], 'completionPenaltyBps')
    if not 0 <= penalty_bps <= BPS:
        raise NumericalError('BPS_RANGE', 'completionPenaltyBps')
    forecast = config['forecastVolumes']
    if not isinstance(forecast, list) or not 2 <= len(forecast) <= BOUNDS['buckets'][1]:
        raise NumericalError('BUCKET_BOUND', 'forecastVolumes')
    forecast = [integer(volume, 0, 10 ** 15, 'forecastVolumes') for volume in forecast]
    if not sum(forecast):
        raise NumericalError('FORECAST_PROFILE_ZERO', 'forecastVolumes')
    settings = _training_parameters(config['learning'])
    groups = _splits(config, len(forecast))
    slices = [int(cap * volume) for volume in forecast]
    table, visits, returns, access = _fit(order, groups['trainScenarios'], cap, slices, settings, penalty_bps)
    baselines = baseline_schedules(order['quantity'], forecast, cap)
    chunk = settings['chunk']
    chunks = [returns[index:index + chunk] for index in range(0, len(returns), chunk)]
    training = {
        'seed': config['learning']['seed'], 'episodes': len(returns), 'scenarioAccess': access,
        'decisionSteps': sum(sum(row) for states in visits for row in states),
        'curve': [{'episodes': len(block), 'meanRewardBps': ratio(sum(block, F()) / len(block))} for block in chunks],
        'rows': [{'bucket': bucket, 'remainingBin': state, 'values': list(values), 'visits': list(visits[bucket][state]),
                  'greedyAction': config['learning']['actionGrid'][_argmax(values)]}
                 for bucket, states in enumerate(table) for state, values in enumerate(states)],
    }
    return {
        **meta, 'computationStatus': 'computed_provisional', 'routing': ROUTING,
        'currency': order['currency'], 'minorDigits': order['minorDigits'], 'horizonBuckets': len(forecast),
        'orderQuantity': order['quantity'], 'completionPenaltyRateBps': ratio(penalty_bps),
        'training': training, 'baselineSchedules': baselines,
        'validation': _evaluate_partition(order, groups['validationScenarios'], cap, slices, baselines,
                                          settings, table, visits, penalty_bps),
        'test': _evaluate_partition(order, groups['testScenarios'], cap, slices, baselines,
                                    settings, table, visits, penalty_bps),
    }
