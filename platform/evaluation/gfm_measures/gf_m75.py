"""GF-M75 (#187): every allowed set of positions listed in amounts of money.

The engine walks through lots in fractions of the portfolio. This measure tries every whole number of shares, works in
money, and sorts what is allowed. Every comparison is exact. No engine module is imported.
"""
import copy
from datetime import date
from fractions import Fraction as F
from itertools import product

from gfm_experiments import cases_of, metric, unavailable

LIMITS = ('gross', 'net', 'turnover', 'post_cost_cash')
SHARES = {'currentShares', 'targetShares', 'tradeShares', 'liquiditySlackShares'}
GROUPS = ('status', 'eligibility', 'target', 'objective', 'cost', 'residual', 'search')


def exact(ratio):
    return F(int(ratio['numerator']), int(ratio['denominator']))


def usable(asset, decision, policy, signals, volatility):
    signal = signals.get(asset)
    if signal is None:
        return 'missing_signal'
    if signal['horizonDays'] != policy['horizonDays']:
        return 'incompatible_horizon'
    if (decision - date.fromisoformat(signal['asOf'])).days > policy['maxSignalAgeDays']:
        return 'stale_signal'
    return 'eligible' if asset in volatility else 'missing_risk_estimate'


def cost(shares, price, volume, model):
    """the first rate on the whole trade, plus each rise in the rate on what lies above its step"""
    steps, rate, above, total = model['tiers'], F(0), F(0), F(0)
    for step in steps:
        rise = F(step['marginalRate']) - rate
        total += rise * max(F(0), shares - above)
        rate += rise
        above = None if step['upToParticipation'] is None else F(step['upToParticipation']) * volume
    return total * price, F(model['impactCoefficient']) * price * shares * shares / volume


def listing(data):
    """the best set and everything that is said about it, from the supplied records alone"""
    build, policy, model, covariance = (data[k] for k in ('construction', 'jointPolicy', 'convexCostModel', 'covarianceModel'))
    limits, value = build['constraints'], int(build['portfolio']['navMinor'])
    rows = sorted(build['portfolio']['positions'], key=lambda row: row['assetId'])
    names = [row['assetId'] for row in rows]
    signals = {row['assetId']: row for row in build['signals']}
    status = [usable(a, date.fromisoformat(build['decisionDate']), build['signalPolicy'], signals, build['riskModel']['annualisedVol']) for a in names]
    place = [covariance['assetIds'].index(a) for a in names]
    risk = [[F(covariance['covariance'][i][j]) for j in place] for i in place]
    lowest, highest = [[F(limits[k][a]) * value for a in names] for k in ('lower', 'upper')]
    aversion, scale = F(build['objective']['riskAversion']), F(build['objective']['alphaScale'])
    own = {'names': names, 'status': status, 'value': value, 'held': [int(row['currentShares']) for row in rows], 'price': [int(row['priceMinor']) for row in rows],
           'rejected': dict.fromkeys(LIMITS, 0), 'allowed': 0, 'listed': 0, 'best': None}
    options = []
    for i, row in enumerate(rows):
        held, price, choices = own['held'][i], own['price'][i], []
        reach = int(policy['maxTradeShares'][names[i]]) if status[i] == 'eligible' else 0
        for shares in range(held - reach, held + reach + 1):
            amount = shares * price
            if (shares == held or shares % row['lotSize'] == 0) and lowest[i] <= amount <= highest[i]:
                fees = cost(abs(shares - held), price, int(build['costModel']['advShares'][names[i]]), model)
                score = scale * F(signals[names[i]]['score']) * amount if status[i] == 'eligible' else F(0)
                choices.append((shares, amount, abs(shares - held) * price, fees, sum(fees), score, risk[i][i] * amount * amount))
        options.append(choices)
    own['choices'] = [len(c) for c in options]
    own['odd'] = [any(c[0] == held for c in options[i]) and (status[i] != 'eligible' or held % rows[i]['lotSize'] != 0) for i, held in enumerate(own['held'])]
    count = 1
    for choices in options:
        count *= len(choices)
    own['count'] = count
    if 'eligible' not in status:
        return {**own, 'outcome': ('unavailable', 'NO_ELIGIBLE_SIGNAL')}
    if count > policy['maxJointCandidates']:
        return {**own, 'outcome': ('unavailable', 'JOINT_CANDIDATE_LIMIT')}
    most_gross = min(F(limits['maxGross']), F(build['targetGross'])) * value
    net_band = F(limits['minNet']) * value, F(limits['maxNet']) * value
    most_traded, least_cash = 2 * F(policy['maxOneWayTurnover']) * value, int(policy['minPostCostCashMinor'])
    allowed = []
    for chosen in product(*options):
        own['listed'] += 1
        gross, net, traded, fees = sum(abs(c[1]) for c in chosen), sum(c[1] for c in chosen), sum(c[2] for c in chosen), sum(c[4] for c in chosen)
        broken = [gross > most_gross, not net_band[0] <= net <= net_band[1], traded > most_traded, value - net - fees < least_cash]
        if any(broken):
            own['rejected'][LIMITS[broken.index(True)]] += 1
            continue
        spread = sum(c[6] for c in chosen) + 2 * sum(chosen[i][1] * chosen[j][1] * risk[i][j] for j in range(len(chosen)) for i in range(j))
        score = sum(c[5] for c in chosen)
        allowed.append(((score - fees) * value - aversion * spread, -traded, [-c[0] for c in chosen], chosen, score, spread, fees, gross, net))
    own['allowed'] = len(allowed)
    if not allowed:
        return {**own, 'outcome': ('infeasible', 'NO_FEASIBLE_DECLARED_GRID_POINT')}
    result, traded, _, chosen, score, spread, fees, gross, net = max(allowed, key=lambda row: row[:3])
    square = value * value
    return {**own, 'outcome': ('computed', None), 'best': {
        'chosen': chosen, 'fees': fees,
        'objective': {'expectedAlpha': score / value, 'annualisedVariance': spread / square, 'riskTerm': aversion * spread / square, 'costTerm': fees / value, 'net': result / square,
                      'oneWayTurnover': F(-traded, 2 * value), 'preCostCashMinor': F(value - net), 'postCostCashMinor': value - net - fees},
        'residuals': {'grossSlack': (most_gross - gross) / value, 'netLowerSlack': (net - net_band[0]) / value, 'netUpperSlack': (net_band[1] - net) / value,
                      'turnoverSlack': (most_traded + traded) / (2 * value), 'postCostCashSlackMinor': value - net - fees - least_cash},
        'byAsset': [((c[1] - lowest[i]) / value, (highest[i] - c[1]) / value, (int(policy['maxTradeShares'][names[i]]) - abs(c[0] - own['held'][i]))) for i, c in enumerate(chosen)]}}


def unequal(pairs):
    return sum(found != own for found, own in pairs), len(pairs)


def faults(out, own):
    """differing and compared values by group"""
    found = {k: (0, 0) for k in GROUPS}
    found['status'] = (int((out['computationStatus'], out['reason']) != own['outcome']), 1)
    search, best = out['search'], own['best']
    eligibility = [((row['assetId'], row['status']), pair) for row, pair in zip(out['signalEligibility'], zip(own['names'], own['status']))]
    counts = [(int(search['candidateCount']), own['count']), (search['enumeratedCandidates'], own['listed']), (search['feasibleCandidates'], own['allowed']), *((search['rejections'][k], own['rejected'][k]) for k in LIMITS)]
    counts += [(int(row['count']), n) for row, n in zip(search['domainByAsset'], own['choices'])] + [(row['includeHeld'], odd) for row, odd in zip(search['domainByAsset'], own['odd'])]
    found['search'] = unequal(counts)
    charged = exact(search['costChargedMinor']) + exact(out['costs']['costChargedMinor']) + (exact(out['constraints']['costChargedMinor']) if out['constraints'] else 0)
    if out['targets'] is None or best is None:
        found['target'] = (int((out['targets'] is None) != (best is None)), 1)
        found['cost'] = unequal([(charged, 0)])
        found['eligibility'] = unequal(eligibility)
        return found
    chosen, value = best['chosen'], own['value']
    targets = [(row['assetId'], row['currentShares'], row['targetShares'], row['tradeShares'], exact(row['finalWeight']), exact(row['targetExposureMinor']), exact(row['deltaFromCurrentWeight'])) for row in out['targets']]
    expected = [(name, held, c[0], c[0] - held, F(c[1], value), c[1], F(c[1] - held * price, value)) for name, held, price, c in zip(own['names'], own['held'], own['price'], chosen)]
    found['target'] = unequal([pair for a, b in zip(targets, expected) for pair in zip(a, b)] + [(len(targets), len(expected))])
    eligibility += [(row['tradeShares'], 0) for row, status in zip(out['targets'], own['status']) if status != 'eligible']
    found['eligibility'] = unequal(eligibility)
    found['objective'] = unequal([(exact(out['objective'][k]), v) for k, v in best['objective'].items()])
    found['cost'] = unequal([(charged, best['fees'])] + [pair for row, c in zip(out['costs']['assets'], chosen) for pair in ((exact(row['tierCostMinor']), c[3][0]), (exact(row['impactCostMinor']), c[3][1]), (exact(row['costMinor']), c[4]))])
    room = out['constraints']['residuals']
    pairs = [(exact(room[k]), v) for k, v in best['residuals'].items()] + [(exact(room['budgetIdentityResidualMinor']), 0)]
    pairs += [pair for row, own_row in zip(room['byAsset'], best['byAsset']) for pair in zip((exact(row['lowerSlack']), exact(row['upperSlack']), row['liquiditySlackShares']), own_row)]
    below = sum(value < 0 for value, _ in pairs)
    found['residual'] = (unequal(pairs)[0] + below, len(pairs))
    return found


def rescaled(value, money=1, shares=1, name=''):
    """a result with its amounts of money and its numbers of shares multiplied, and without its input digest"""
    if isinstance(value, dict):
        if set(value) == {'numerator', 'denominator'}:
            return exact(value) * (money if name.endswith('Minor') else 1)
        return {k: rescaled(v, money, shares, k) for k, v in value.items() if k != 'configurationSha256'}
    if isinstance(value, list):
        return [rescaled(v, money, shares, name) for v in value]
    return value * shares if name in SHARES else value


def grid_input(base, grid, book, signals, limits, costs):
    assets, data = book['assets'], copy.deepcopy(base)
    names = [a['id'] for a in assets]
    each = lambda key: {a['id']: a[key] for a in assets}
    data['construction'].update({
        'decisionDate': grid['decisionDate'], 'signalPolicy': dict(grid['signalPolicy']), 'targetGross': limits['targetGross'],
        'signals': [{'assetId': a, **row} for a, row in zip(names, signals['rows']) if row is not None],
        'portfolio': {'currency': 'EUR', 'navMinor': book['navMinor'], 'positions': [{'assetId': a['id'], **{k: a[k] for k in ('priceMinor', 'lotSize', 'currentShares')}} for a in assets]},
        'riskModel': {**data['construction']['riskModel'], 'annualisedVol': {a: '0.2' for i, a in enumerate(names) if i not in signals['withoutVolatility']}},
        'constraints': {**{k: dict.fromkeys(names, limits[k]) for k in ('lower', 'upper')}, **{k: limits[k] for k in ('maxGross', 'minNet', 'maxNet')}},
        'costModel': {**data['construction']['costModel'], 'advShares': each('advShares')}, 'objective': {k: costs[k] for k in ('alphaScale', 'riskAversion')}})
    data['convexCostModel'].update(tiers=copy.deepcopy(costs['tiers']), impactCoefficient=costs['impactCoefficient'])
    data['covarianceModel'].update(assetIds=names, covariance=copy.deepcopy(book['covariance']))
    data['jointPolicy'] = {'maxJointCandidates': 20000, 'maxOneWayTurnover': limits['maxOneWayTurnover'], 'maxTradeShares': each('maxTradeShares'), 'minPostCostCashMinor': limits['minPostCostCashMinor']}
    return data


def times(row, key, factor):
    row[key] = str(int(row[key]) * factor) if isinstance(row[key], str) else row[key] * factor


def other_currency(data, factor):
    data = copy.deepcopy(data)
    for row, key in [(data['construction']['portfolio'], 'navMinor'), (data['jointPolicy'], 'minPostCostCashMinor'), *((row, 'priceMinor') for row in data['construction']['portfolio']['positions'])]:
        times(row, key, factor)
    return data


def split_shares(data, factor):
    data = copy.deepcopy(data)
    for row in data['construction']['portfolio']['positions']:
        row['priceMinor'] = str(int(row['priceMinor']) // factor)
        times(row, 'lotSize', factor)
        times(row, 'currentShares', factor)
        times(data['construction']['costModel']['advShares'], row['assetId'], factor)
        times(data['jointPolicy']['maxTradeShares'], row['assetId'], factor)
    return data


def other_order(data):
    data = copy.deepcopy(data)
    for rows in (data['construction']['signals'], data['construction']['portfolio']['positions'], data['covarianceModel']['assetIds'], data['covarianceModel']['covariance'], *data['covarianceModel']['covariance']):
        rows.reverse()
    return data


def wider(data, limits):
    data = copy.deepcopy(data)
    data['construction']['targetGross'] = limits['targetGross']
    data['construction']['constraints'].update({k: limits[k] for k in ('maxGross', 'minNet', 'maxNet')})
    data['jointPolicy'].update({k: limits[k] for k in ('maxOneWayTurnover', 'minPostCostCashMinor')})
    return data


def refusal_input(base, row):
    data = copy.deepcopy(base)

    def parent(path):
        at = data
        for step in path[:-1]:
            at = at[step]
        return at
    for path, value in row['set']:
        parent(path)[path[-1]] = value
    for path in row['remove']:
        del parent(path)[path[-1]]
    return data


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    refused = {case['id'] for case in spec['cases'] if any(check['path'] in ('errorCode', 'code') for check in case['checks'])}
    executions = [(case['input'], observed[case['id']]) for case in spec['cases'] if case['id'] not in refused]
    currency = split = order = loss = points = 0
    money, parts = grid['currencyFactor'], grid['splitFactor']
    for book, signals, limits, costs in product(grid['books'], grid['signals'], grid['limits'], grid['costs']):
        data = grid_input(base, grid, book, signals, limits, costs)
        out = run(data)
        executions.append((data, out))
        points += 1
        currency += rescaled(out, money=money) != rescaled(run(other_currency(data, money)))
        split += rescaled(out, shares=parts) != rescaled(run(split_shares(data, parts)))
        order += rescaled(out) != rescaled(run(other_order(data)))
        if out.get('computationStatus') == 'computed':
            wide = run(wider(data, grid['widerLimits']))
            loss += wide.get('computationStatus') != 'computed' or exact(wide['objective']['net']) < exact(out['objective']['net'])
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0)
    computed = infeasible = listed = frozen = 0
    for data, out in executions:
        if 'computationStatus' not in out:
            wrong['status'] += 1
            compared['status'] += 1
            continue
        own = listing(data)
        for group, (bad, count) in faults(out, own).items():
            wrong[group] += bad
            compared[group] += count
        computed += out['computationStatus'] == 'computed'
        infeasible += out['computationStatus'] == 'infeasible'
        listed += own['listed']
        frozen += sum(status != 'eligible' for status in own['status'])
    return [
        *[metric(f'{name}-mismatch-count', wrong[group], unit, compared[group]) for name, group, unit in (
            ('status', 'status', 'executions'), ('eligibility', 'eligibility', 'fields'), ('target', 'target', 'fields'), ('objective', 'objective', 'fields'),
            ('cost', 'cost', 'fields'), ('residual', 'residual', 'fields'), ('search-count', 'search', 'fields'))],
        metric('currency-scale-mismatch-count', currency, 'executions', points),
        metric('share-split-mismatch-count', split, 'executions', points),
        metric('asset-order-dependence-count', order, 'executions', points),
        metric('wider-limit-loss-count', loss, 'executions', points),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('infeasible-executions', infeasible, 'executions'),
        metric('listed-set-count', listed, 'sets'),
        metric('frozen-position-count', frozen, 'positions'),
        unavailable('realised-net-return', 'ratio'),
        unavailable('signal-forecast-error', 'ratio'),
    ]
