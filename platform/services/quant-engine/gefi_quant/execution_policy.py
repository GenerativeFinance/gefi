"""GF-M73 slice 2: bounded, deterministic tabular Q-learning schedule policy.

The policy is trained only on declared training scenarios of the slice-1 linear-impact
simulator and evaluated greedily on held-out scenarios, which may use a second
(square-root) temporary-impact family, next to the slice-1 TWAP/VWAP/front-loaded
baselines. Simulation only: no order is routed and no superiority is claimed.
"""
from fractions import Fraction as F
from math import isqrt
from .reference_common import fields, decimal, identity, ratio, metadata, blocked, integer, NumericalError
from .execution_sim import VERSION as SIM_VERSION, VIOLATIONS, ROUTING, _order, _cap, _impact, _buckets, _run, baseline_schedules

VERSION = 'execution-policy-1.0.0'
BOUNDS = {'episodes': [1, 5000], 'buckets': [2, 50], 'remainingBins': [1, 20], 'actions': [1, 11],
          'scenariosPerSplit': [1, 20]}
FAMILIES = ('linear', 'square_root')
SQRT_SCALE = 10 ** 12
LCG_A, LCG_C, MASK = 6364136223846793005, 1442695040888963407, 2 ** 64 - 1
UNITS = {'quantity': 'shares (integer)', 'reward': 'negative incremental shortfall, bps of arrival notional '
         '(arrival * orderQuantity); exact ratio in curves and results', 'qValues': 'expected remaining return in bps '
         '(IEEE-754 double)', 'bps': 'basis points of arrival notional (exact ratio), positive = cost',
         'completion': 'filled shares / order quantity (exact ratio)', 'participation': 'executed shares / bucket volume'}
RULES = {
    'state': '(bucket t, remaining bin = min(nBins-1, floor(nBins*remaining/orderQuantity))), decisions in buckets 0..H-2',
    'action': 'proposed_t = min(remaining, floor(a * floor(cap * forecastVolume_t))) for a in actionGrid',
    'finalBucket': 'force_remaining_up_to_cap: proposed_{H-1} = min(remaining, floor(cap * forecastVolume_{H-1})); '
                   'its cost and the opportunity cost of any unfilled shares are added to the last decision reward',
    'reward': '-10000 * s*executed_t*(fillPrice_t - arrival) / (arrival * orderQuantity); terminal adds '
              '-10000 * unfilled*s*(finalImpactedMid - arrival) / (arrival * orderQuantity); episode return = -totalShortfallBps',
    'update': 'one-step Q-learning, undiscounted: Q <- (1-alpha)*Q + alpha*(r + max_a Q(next)); next = 0 when terminal '
              'or remaining = 0; Q initialised to 0.0',
    'exploration': 'epsilon-greedy, constant epsilon; LCG x <- (6364136223846793005*x + 1442695040888963407) mod 2^64 '
                   'seeded with learning.seed; explore iff (x>>11)/2^53 < epsilon; random action from the next draw: ((x>>32)*nActions)>>32',
    'greedyTieBreak': 'lowest action index (unvisited states therefore choose actionGrid[0])',
    'scenarioOrder': 'training episode e uses trainScenarios[e mod nTrain]; held-out scenarios are never simulated in training',
    'linearFamily': 'slice-1 ' + SIM_VERSION + ' arithmetic; every held-out linear run is cross-checked against its _run',
    'squareRootFamily': 'as linear but fillPrice = impactedMid * (1 + s*eta*sqrtT(participation)); '
                        'sqrtT(x) = floor(sqrt(x)*10^12)/10^12 by integer isqrt (deterministic, exact rational)',
    'trainingFamily': 'linear only; square_root is evaluation-only (simulator mismatch)'}
POLICY_INFORMATION = 'policy and baselines see forecastVolumes, participationCap and own fills only, not scenario paths'


def _bounded(value, key, code, field):
    if type(value) is not int:
        raise NumericalError('INVALID_INTEGER', field)
    if not BOUNDS[key][0] <= value <= BOUNDS[key][1]:
        raise NumericalError(code, field)
    return value


def _learning(l):
    fields(l, 'seed episodes learningRate epsilon remainingBins actionGrid curveChunk', 'learning')
    if type(l['seed']) is not int or not 0 <= l['seed'] <= MASK:
        raise NumericalError('INVALID_SEED', 'learning.seed')
    episodes = _bounded(l['episodes'], 'episodes', 'EPISODE_BOUND', 'learning.episodes')
    alpha = decimal(l['learningRate'], 'learning.learningRate')
    if not 0 < alpha <= 1:
        raise NumericalError('LEARNING_RATE_RANGE', 'learning.learningRate')
    epsilon = decimal(l['epsilon'], 'learning.epsilon')
    if not 0 <= epsilon <= 1:
        raise NumericalError('EPSILON_RANGE', 'learning.epsilon')
    bins = _bounded(l['remainingBins'], 'remainingBins', 'BIN_BOUND', 'learning.remainingBins')
    grid = l['actionGrid']
    if not isinstance(grid, list) or not BOUNDS['actions'][0] <= len(grid) <= BOUNDS['actions'][1]:
        raise NumericalError('ACTION_BOUND', 'learning.actionGrid')
    grid = [decimal(a, 'learning.actionGrid') for a in grid]
    if any(not 0 <= a <= 1 for a in grid):
        raise NumericalError('ACTION_RANGE', 'learning.actionGrid')
    if any(x >= y for x, y in zip(grid, grid[1:])):
        raise NumericalError('ACTION_GRID_ORDER', 'learning.actionGrid')
    chunk = l['curveChunk']
    if type(chunk) is not int or not 1 <= chunk <= episodes:
        raise NumericalError('CURVE_CHUNK_RANGE', 'learning.curveChunk')
    return {'seed': l['seed'], 'episodes': episodes, 'alpha': alpha, 'epsilon': epsilon, 'bins': bins,
            'grid': grid, 'chunk': chunk}


def _scenarios(items, horizon, field, training):
    if not isinstance(items, list) or not BOUNDS['scenariosPerSplit'][0] <= len(items) <= BOUNDS['scenariosPerSplit'][1]:
        raise NumericalError('SCENARIO_COUNT', field)
    out = []
    for sc in items:
        fields(sc, 'id buckets temporaryImpact permanentImpact impactFamily', field)
        if sc['impactFamily'] not in FAMILIES:
            raise NumericalError('INVALID_IMPACT_FAMILY', field + '.impactFamily')
        if training and sc['impactFamily'] != 'linear':
            raise NumericalError('TRAINING_FAMILY_NOT_LINEAR', field + '.impactFamily')
        buckets = _buckets(sc['buckets'])
        if len(buckets) != horizon:
            raise NumericalError('SCENARIO_HORIZON_MISMATCH', field + '.buckets')
        out.append({'id': identity(sc['id'], field + '.id'), 'buckets': buckets, 'family': sc['impactFamily'],
                    'eta': _impact(sc['temporaryImpact'], field + '.temporaryImpact'),
                    'gamma': _impact(sc['permanentImpact'], field + '.permanentImpact')})
    return out


def _content(sc):
    return (tuple((b['volume'], b['mid']) for b in sc['buckets']), sc['eta'], sc['gamma'], sc['family'])


class _Lcg:
    """Self-contained 64-bit linear congruential generator (no global random state)."""
    def __init__(self, seed):
        self.x = seed

    def next(self):
        self.x = (LCG_A * self.x + LCG_C) & MASK
        return self.x

    def explore(self, epsilon):
        return F(self.next() >> 11, 2 ** 53) < epsilon

    def index(self, n):
        return ((self.next() >> 32) * n) >> 32


def _sqrt(x):
    return F(isqrt(x.numerator * SQRT_SCALE * SQRT_SCALE // x.denominator), SQRT_SCALE)


class _Env:
    """Step-by-step mirror of the slice-1 _run arithmetic, with an optional square-root impact family."""
    def __init__(self, order, sc, cap, phase, access):
        access[phase][sc['id']] = access[phase].get(sc['id'], 0) + 1
        self.o, self.sc, self.cap = order, sc, cap
        self.volume = sum(b['volume'] for b in sc['buckets'] if b['volume'] is not None)
        self.t, self.filled, self.shortfall, self.opportunity, self.missing = 0, 0, F(0), F(0), 0
        self.counts, self.executed = dict.fromkeys(VIOLATIONS, 0), []

    def _mid(self, mid):
        s, gamma = self.o['sign'], self.sc['gamma']
        return mid * (1 + s * gamma * F(self.filled, self.volume)) if self.volume else mid

    def step(self, proposed):
        """Execute bucket t; return its cost in minor units (plus opportunity cost at the last bucket)."""
        o, b, s = self.o, self.sc['buckets'][self.t], self.o['sign']
        slice_ = max(proposed, 0)
        if proposed < 0:
            self.counts['negative_slice'] += 1
        mid = self._mid(b['mid'])
        if b['volume'] is None:
            self.missing, slice_ = self.missing + 1, 0
        else:
            if slice_ > int(self.cap * b['volume']):
                self.counts['over_participation_cap'] += 1
                slice_ = int(self.cap * b['volume'])
            if slice_ > o['quantity'] - self.filled:
                self.counts['exceeds_remaining_quantity'] += 1
                slice_ = o['quantity'] - self.filled
        cost = F(0)
        if slice_:
            p = F(slice_, b['volume'])
            impact = p if self.sc['family'] == 'linear' else _sqrt(p)
            cost = s * slice_ * (mid * (1 + s * self.sc['eta'] * impact) - o['arrival'])
        self.shortfall += cost
        self.filled += slice_
        self.executed.append(slice_)
        self.t += 1
        if self.t == len(self.sc['buckets']):
            self.opportunity = s * (o['quantity'] - self.filled) * (self._mid(b['mid']) - o['arrival'])
            cost += self.opportunity
        return cost

    def summary(self, schedule):
        q, filled = self.o['quantity'], self.filled
        unfilled = q - filled
        if self.t != len(self.sc['buckets']) or filled + unfilled != q or not 0 <= filled <= q:
            raise NumericalError('QUANTITY_CONSERVATION', 'simulation')
        notional = self.o['arrival']
        total = self.shortfall + self.opportunity
        return {'proposedSchedule': list(schedule), 'executedSchedule': list(self.executed),
                'executionStatus': 'complete' if unfilled == 0 else 'incomplete_unfilled',
                'filledShares': filled, 'unfilledShares': unfilled, 'quantityResidual': q - filled - unfilled,
                'completion': ratio(F(filled, q)),
                'executionShortfallBps': ratio(10000 * self.shortfall / (notional * filled)) if filled else None,
                'opportunityCostMinor': ratio(self.opportunity), 'totalShortfallMinor': ratio(total),
                'totalShortfallBps': ratio(10000 * total / (notional * q)), 'violations': dict(self.counts),
                'totalViolations': sum(self.counts.values()), 'missingLiquidityBuckets': self.missing,
                '_bps': 10000 * total / (notional * q)}


def _bin(remaining, quantity, bins):
    return min(bins - 1, remaining * bins // quantity)


def _argmax(values):
    return max(range(len(values)), key=lambda a: (values[a], -a))


def _train(order, scenarios, cap, slices, L, access):
    q_, horizon, n = order['quantity'], len(slices), len(L['grid'])
    notional, alpha = order['arrival'] * q_, float(L['alpha'])
    table = [[[0.0] * n for _ in range(L['bins'])] for _ in range(horizon - 1)]
    visits = [[[0] * n for _ in range(L['bins'])] for _ in range(horizon - 1)]
    rng, returns, steps = _Lcg(L['seed']), [], 0
    for episode in range(L['episodes']):
        env = _Env(order, scenarios[episode % len(scenarios)], cap, 'training', access)
        total = F(0)
        for t in range(horizon - 1):
            remaining = q_ - env.filled
            if remaining == 0:
                break
            b = _bin(remaining, q_, L['bins'])
            a = rng.index(n) if rng.explore(L['epsilon']) else _argmax(table[t][b])
            cost = env.step(min(remaining, int(L['grid'][a] * slices[t])))
            if t == horizon - 2:
                cost += env.step(min(q_ - env.filled, slices[-1]))
                future = 0.0
            else:
                left = q_ - env.filled
                future = max(table[t + 1][_bin(left, q_, L['bins'])]) if left else 0.0
            reward = -10000 * cost / notional
            total += reward
            table[t][b][a] = (1 - alpha) * table[t][b][a] + alpha * (float(reward) + future)
            visits[t][b][a] += 1
            steps += 1
        returns.append(total)
    return table, visits, returns, steps


def _rollout(order, sc, cap, slices, table, visits, L, access):
    """Greedy (epsilon = 0) schedule for one held-out scenario, simulated step by step."""
    q_, horizon = order['quantity'], len(slices)
    env, schedule, unvisited = _Env(order, sc, cap, 'evaluation', access), [], 0
    for t in range(horizon):
        remaining = q_ - env.filled
        if remaining == 0:
            proposed = 0
        elif t == horizon - 1:
            proposed = min(remaining, slices[t])
        else:
            b = _bin(remaining, q_, L['bins'])
            unvisited += not any(visits[t][b])
            proposed = min(remaining, int(L['grid'][_argmax(table[t][b])] * slices[t]))
        schedule.append(proposed)
        env.step(proposed)
    return env, schedule, unvisited


def _evaluate(order, sc, cap, env, schedule):
    result = env.summary(schedule)
    if sc['family'] == 'linear':
        ref = _run(order, sc['buckets'], cap, sc['eta'], sc['gamma'], schedule)
        if (ref['_totalBps'], ref['filledShares'], ref['violations']) != (result['_bps'], result['filledShares'], result['violations']):
            raise NumericalError('SIMULATOR_CONSISTENCY', 'heldOutScenarios')
    return result


def _aggregate(rows, names):
    out = {}
    for name in names:
        runs = [r['schedules'][name] for r in rows]
        bps = [r['_bps'] for r in runs]
        out[name] = {'meanTotalShortfallBps': ratio(sum(bps, F(0)) / len(bps)), 'worstTotalShortfallBps': ratio(max(bps)),
                     'completionRate': ratio(F(sum(r['executionStatus'] == 'complete' for r in runs), len(runs))),
                     'totalViolations': sum(r['totalViolations'] for r in runs), '_m': sum(bps, F(0)) / len(bps)}
    diff = {n: {'meanTotalShortfallBps': ratio(out['learned']['_m'] - out[n]['_m'])} for n in names if n != 'learned'}
    for v in out.values():
        v.pop('_m')
    return {'scenarioIds': [r['scenarioId'] for r in rows], 'schedules': out, 'learnedMinusBaseline': diff}


def train_and_evaluate_policy(c):
    """Train a tabular Q-learning schedule policy on trainScenarios; evaluate it on heldOutScenarios."""
    fields(c, 'order forecastVolumes participationCap trainScenarios heldOutScenarios learning requestedAssurance',
           'executionPolicy')
    meta = metadata(c, 'GF-M73', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    order, cap, L = _order(c['order']), _cap(c['participationCap']), _learning(c['learning'])
    forecast = c['forecastVolumes']
    if not isinstance(forecast, list) or not BOUNDS['buckets'][0] <= len(forecast) <= BOUNDS['buckets'][1]:
        raise NumericalError('BUCKET_BOUND', 'forecastVolumes')
    forecast = [integer(v, 0, 10 ** 15, 'forecastVolumes') for v in forecast]
    if sum(forecast) == 0:
        raise NumericalError('FORECAST_PROFILE_ZERO', 'forecastVolumes')
    train = _scenarios(c['trainScenarios'], len(forecast), 'trainScenarios', True)
    held = _scenarios(c['heldOutScenarios'], len(forecast), 'heldOutScenarios', False)
    ids = [sc['id'] for sc in train + held]
    if len(set(ids)) != len(ids):
        raise NumericalError('DUPLICATE_SCENARIO_ID', 'heldOutScenarios.id')
    if {_content(sc) for sc in train} & {_content(sc) for sc in held}:
        raise NumericalError('HELD_OUT_CONTENT_OVERLAP', 'heldOutScenarios')
    slices = [int(cap * v) for v in forecast]
    access = {'training': {}, 'evaluation': {}}
    table, visits, returns, steps = _train(order, train, cap, slices, L, access)
    if set(access['training']) - {sc['id'] for sc in train}:
        raise NumericalError('HELD_OUT_LEAKAGE', 'trainScenarios')
    baselines = baseline_schedules(order['quantity'], forecast, cap)
    names = ['learned', *baselines]
    rows = []
    for sc in held:
        env, schedule, unvisited = _rollout(order, sc, cap, slices, table, visits, L, access)
        runs = {'learned': _evaluate(order, sc, cap, env, schedule)}
        for name, sched in baselines.items():
            env = _Env(order, sc, cap, 'evaluation', access)
            for p in sched:
                env.step(p)
            runs[name] = _evaluate(order, sc, cap, env, sched)
        rows.append({'scenarioId': sc['id'], 'impactFamily': sc['family'], 'learnedSchedule': schedule,
                     'unvisitedStateDecisions': unvisited, 'schedules': runs,
                     'simulator': SIM_VERSION + ' (cross-checked)' if sc['family'] == 'linear' else VERSION + ' square_root variant'})
    by_family = {f: {**_aggregate([r for r in rows if r['impactFamily'] == f], names), 'trainedOnFamily': f == 'linear'}
                 for f in FAMILIES if any(r['impactFamily'] == f for r in rows)}
    overall = _aggregate(rows, names)
    for r in rows:
        for run in r['schedules'].values():
            run.pop('_bps')
    curve = [{'startEpisode': i, 'episodes': len(returns[i:i + L['chunk']]),
              'meanEpisodeReturnBps': ratio(sum(returns[i:i + L['chunk']], F(0)) / len(returns[i:i + L['chunk']]))}
             for i in range(0, len(returns), L['chunk'])]
    q_rows = [{'bucket': t, 'remainingBin': b, 'actionValues': list(table[t][b]), 'visits': list(visits[t][b]),
               'greedyAction': c['learning']['actionGrid'][_argmax(table[t][b])]}
              for t in range(len(table)) for b in range(L['bins'])]
    return {**meta, 'computationStatus': 'computed_provisional', 'routing': ROUTING, 'units': dict(UNITS),
            'rules': dict(RULES), 'policyInformation': POLICY_INFORMATION,
            'computeBounds': {k: list(v) for k, v in BOUNDS.items()},
            'side': order['side'], 'orderQuantity': order['quantity'], 'horizon': len(forecast),
            'actionGrid': list(c['learning']['actionGrid']), 'remainingBins': L['bins'],
            'forecastCapSlices': slices, 'baselineSchedules': baselines,
            'training': {'scenarioIds': [sc['id'] for sc in train], 'impactFamily': 'linear', 'seed': L['seed'],
                         'episodes': L['episodes'], 'decisionSteps': steps, 'curveChunk': L['chunk'],
                         'curve': curve, 'qTable': q_rows},
            'heldOut': {'scenarioIds': [sc['id'] for sc in held], 'results': rows, 'summary': overall, 'byFamily': by_family},
            'scenarioAccess': access,
            'rankingClaim': 'none: numbers are conditional on the declared simulator, scenarios and seed only'}
