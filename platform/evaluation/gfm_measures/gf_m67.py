"""GF-M67 (#179): rankings of companies by several factors, recomputed from the declared rules.

Spreads come from the mean of the squares, ranks from counting the companies with a higher score, and the report of a
company from a search through all reports. Numbers are exact up to the square root, which has 50 digits. No engine module
is imported.
"""
import copy
from datetime import date
from decimal import ROUND_HALF_EVEN, Decimal, localcontext
from fractions import Fraction as F
from itertools import product
import math

from gfm_experiments import cases_of, metric, unavailable

GROUPS = ('status', 'score', 'rank', 'spread', 'exclusion', 'average', 'comparison')
NEAR = F(1, 10 ** 12)


def twelve(value):
    """an exact number or one with 50 digits, as it is reported"""
    with localcontext() as context:
        context.prec = 50
        value = Decimal(value.numerator) / Decimal(value.denominator) if isinstance(value, F) else Decimal(value)
        return format(value.quantize(Decimal(1).scaleb(-12), ROUND_HALF_EVEN) + 0, 'f')


def root(value):
    with localcontext() as context:
        context.prec = 50
        return F((Decimal(value.numerator) / Decimal(value.denominator)).sqrt())


def cut(values, share):
    """the value at a share of the way through the ordered values, on a straight line between its neighbours"""
    ordered, place = sorted(values), (len(values) - 1) * share
    before, part = int(place), place - int(place)
    return ordered[before] if not part else ordered[before] * (1 - part) + ordered[before + 1] * part


def known(data):
    """the report that counts for each company and factor, and how many reports were too new or too old"""
    today, allowed = date.fromisoformat(data['asOfDate']), data['policy']['maxObservationAgeDays']
    age = lambda report: (today - date.fromisoformat(report['publishedDate'])).days
    inside = {c['id'] for c in data['universe'] if date.fromisoformat(c['eligibleFrom']) <= today and (c['eligibleTo'] is None or today < date.fromisoformat(c['eligibleTo']))}
    reports = [report for report in data['observations'] if report['securityId'] in inside]
    seen = [report for report in reports if age(report) >= 0]
    used = {}
    for name, factor in product(inside, (f['id'] for f in data['factors'])):
        own = [report for report in seen if (report['securityId'], report['factor']) == (name, factor)]
        last = [report for report in own if all((report['periodEnd'], report['publishedDate']) >= (other['periodEnd'], other['publishedDate']) for other in own)]
        if last and age(last[0]) <= allowed:
            used[name, factor] = last[0]
    return inside, used, len(reports) - len(seen), sum(age(report) > allowed for report in seen)


def places(values):
    """place of every value from the smallest; equal values share the middle place"""
    return [F(2 * sum(other < value for other in values) + sum(other == value for other in values) + 1, 2) for value in values]


def correlation(one, two):
    x, y = places(one), places(two)
    middle = F(len(x) + 1, 2)
    xy, xx, yy = (sum((a - middle) * (b - middle) for a, b in zip(p, q)) for p, q in ((x, y), (x, x), (y, y)))
    return None if not xx or not yy else math.copysign(math.sqrt(F(xy * xy, xx * yy)), xy)


def compared(terms, scores):
    returns = {name: F(value) for name, value in terms['forwardReturns'].items() if name in scores}
    if len(returns) < 3:
        return 'RANK_SAMPLE'
    if len(returns) < terms['buckets']:
        return 'QUANTILE_SAMPLE'
    order = sorted(returns, key=lambda name: -scores[name])
    # Bucket b holds the companies whose place, counted from 0, falls into it. The first buckets are larger by one.
    sizes = [len(order) // terms['buckets'] + (b < len(order) % terms['buckets']) for b in range(terms['buckets'])]
    bucket = [b for b, size in enumerate(sizes) for _ in range(size)]
    of = {}
    for name, b in zip(order, bucket):
        of.setdefault(scores[name], set()).add(b)
    quantiles = {'status': 'withheld_equal_scores_across_buckets'}
    if all(len(found) == 1 for found in of.values()):
        means = [sum(returns[name] for name, own in zip(order, bucket) if own == b) / F(size) for b, size in enumerate(sizes)]
        quantiles = {'status': 'computed', 'bucketMeans': [twelve(m) for m in means], 'bucketSizes': sizes, 'topMinusBottom': twelve(means[0] - means[-1]), 'topMinusBottomAfterCost': twelve(means[0] - means[-1] - F(terms['roundTripCost']))}
    return {'outcomeCoverage': len(returns), 'withoutOutcome': sorted(set(scores) - set(returns)), 'rankInformationCoefficient': correlation([scores[n] for n in order], [returns[n] for n in order]),
            'quantiles': quantiles, 'status': 'diagnostic_single_cross_section_not_walk_forward_study'}


def recomputed(data):
    policy, factors = data['policy'], [f['id'] for f in data['factors']]
    weight, sign = {f['id']: F(f['weight']) for f in data['factors']}, {f['id']: 1 if f['direction'] == 'higher_better' else -1 for f in data['factors']}
    sector = {c['id']: c['sector'] for c in data['universe']}
    inside, used, later, old = known(data)
    group = {name: sector[name] if policy['sectorNeutral'] else '__all__' for name in inside}
    away, spreads = {}, {}
    for own, factor in product(sorted(set(group.values())), factors):
        values = {name: F(used[name, factor]['value']) for name in inside if group[name] == own and (name, factor) in used}
        if not values:
            continue
        low, high = (cut(values.values(), F(policy[key])) for key in ('winsorizeLowerQuantile', 'winsorizeUpperQuantile'))
        kept = {name: low if value < low else high if value > high else value for name, value in values.items()}
        mean = sum(kept.values()) / F(len(kept))
        spread = root(sum(value * value for value in kept.values()) / F(len(kept)) - mean * mean)
        away.update({(name, factor): sign[factor] * (value - mean) / spread if spread else F(0) for name, value in kept.items()})
        spreads[own, factor] = {'count': len(kept), 'lowerClip': twelve(low), 'upperClip': twelve(high), 'mean': twelve(mean), 'standardDeviation': twelve(spread), 'degenerate': len(set(kept.values())) == 1,
                                'clippedCount': sum(value < low or value > high for value in values.values())}
    excluded = {name: {'reason': 'not_in_point_in_time_universe'} for name in sector if name not in inside}
    parts, shares = {}, {}
    for name in inside:
        has = [factor for factor in factors if (name, factor) in away]
        if len(has) < policy['minimumFactorCoverage'] or policy['missingPolicy'] == 'exclude_security' and len(has) < len(factors):
            excluded[name] = {'reason': 'insufficient_factor_coverage', 'availableFactors': sorted(has)}
        elif not any(weight[factor] for factor in has):
            excluded[name] = {'reason': 'zero_weight_on_available_factors'}
        else:
            shares[name] = {factor: weight[factor] / (1 - sum(weight[other] for other in factors if other not in has)) for factor in has}
            parts[name] = {factor: share * away[name, factor] for factor, share in shares[name].items()}
    if len(parts) < 2:
        return {'status': 'INSUFFICIENT_RANKED_SECURITIES'}
    exact = {name: sum(own.values()) for name, own in parts.items()}
    scores = {name: F(twelve(value)) for name, value in exact.items()}
    rank = {name: 1 + sum(other > score for other in scores.values()) for name, score in scores.items()}
    comparison = None if data['evaluation'] is None else compared(data['evaluation'], scores)
    if isinstance(comparison, str):
        return {'status': comparison}
    return {'status': 'computed_provisional',
            'score': {name: {'sector': sector[name], 'score': twelve(exact[name]), 'contributions': {f: twelve(v) for f, v in parts[name].items()}, 'coverage': {'available': len(parts[name]), 'required': len(factors)},
                             'effectiveWeights': {f: {'numerator': str(v.numerator), 'denominator': str(v.denominator)} for f, v in shares[name].items()}, 'sources': {f: used[name, f]['sourceId'] for f in parts[name]}} for name in parts},
            'rank': {'each': rank, 'order': sorted(rank, key=lambda name: (rank[name], name)), 'equal': [own for own in (sorted(n for n in rank if rank[n] == place) for place in sorted(set(rank.values()))) if len(own) > 1]},
            'spread': spreads, 'exclusion': {'names': excluded, 'coverage': {'ranked': len(parts), 'universe': len(inside), 'lookAheadObservationsExcluded': later, 'staleObservationsExcluded': old}},
            'average': {'factor': {f: twelve(sum((own.get(f, F(0)) for own in parts.values()), F(0)) / len(parts)) for f in factors},
                        'sector': {s: twelve(sum((exact[n] for n in parts if sector[n] == s), F(0)) / sum(sector[n] == s for n in parts)) for s in {sector[n] for n in parts}}},
            'comparison': comparison}


def reported(out):
    """the result of the engine in the groups of the recomputation, without the order of lists that has no meaning"""
    rows = out['ranking']
    return {'score': {row['id']: {k: v for k, v in row.items() if k not in ('id', 'rank')} for row in rows},
            'rank': {'each': {row['id']: row['rank'] for row in rows}, 'order': out['rankedOrder'] if out['rankedOrder'] == [row['id'] for row in rows] else None, 'equal': out['tieGroups']},
            'spread': {(row['group'], row['factor']): {k: v for k, v in row.items() if k not in ('group', 'factor')} for row in out['normalisation']},
            'exclusion': {'names': {row['id']: {k: sorted(v) if isinstance(v, list) else v for k, v in row.items() if k != 'id'} for row in out['excluded']}, 'coverage': out['coverage']},
            'average': {'factor': out['meanFactorContribution'], 'sector': out['sectorMeanScore']}, 'comparison': out['evaluation']}


def leaves(value, path=()):
    if isinstance(value, (dict, list, tuple)):
        items = value.items() if isinstance(value, dict) else enumerate(value)
        return {k: v for key, item in items for k, v in leaves(item, (*path, key)).items()} or {path: 'empty'}
    return {path: value}


def equal(found, own):
    """texts that are no numbers with 12 places, whole numbers and missing values must be equal; others may differ by the last place"""
    if isinstance(found, str) and isinstance(own, str) and found[-13:-12] == own[-13:-12] == '.':
        return abs(F(found) - F(own)) <= NEAR
    if isinstance(found, float) and isinstance(own, float):
        return math.isfinite(found) and abs(F(found) - F(own)) <= NEAR
    return type(found) is type(own) and found == own


def differences(found, own):
    """differing and compared values. A value that only one side has differs."""
    found, own = leaves(found), leaves(own)
    names = found.keys() | own.keys()
    return sum(k not in found or k not in own or not equal(found[k], own[k]) for k in names), len(names)


def grid_inputs(base, grid):
    result = []
    for values, reports, weights, cuts, near, coverage in product(grid['values'], grid['reports'], grid['weights'], grid['cuts'], grid['sectorNeutral'], grid['coverage']):
        result.append({**copy.deepcopy(base),
            'universe': [{'id': name, 'sector': grid['sectors'][name], 'eligibleFrom': '2020-01-01', 'eligibleTo': None} for name in grid['names']],
            'factors': [{'id': f, 'direction': grid['directions'][f], 'weight': w} for f, w in zip(grid['factorOrder'], weights, strict=True)],
            'policy': {'winsorizeLowerQuantile': cuts[0], 'winsorizeUpperQuantile': cuts[1], 'standardization': 'population_zscore', 'sectorNeutral': near, **coverage, 'maxObservationAgeDays': grid['maxObservationAgeDays']},
            'observations': [{'securityId': name, 'factor': f, 'value': value, 'periodEnd': grid['periodEnd'], 'publishedDate': grid['publishedDate'], 'sourceId': f'{f}-{name}'}
                             for f in grid['factorOrder'] for name, value in zip(grid['names'], values[f].split(), strict=True) if [name, f] not in reports['leaveOut']] + copy.deepcopy(reports['extra']),
            'evaluation': copy.deepcopy(grid['evaluation'])})
    return result


def later_knowledge(data, grid):
    data, rule = copy.deepcopy(data), grid['laterKnowledge']
    for report in data['observations']:
        if report['publishedDate'] > data['asOfDate']:
            report['value'] = rule['value']
    data['evaluation']['forwardReturns'] = dict.fromkeys(data['evaluation']['forwardReturns'], rule['forwardReturn'])
    return data


def turned(data):
    return {**data, **{key: data[key][::-1] for key in ('universe', 'factors', 'observations')}}


def other_unit(data, grid):
    data, unit = copy.deepcopy(data), grid['otherUnit']
    for report in data['observations']:
        value = Decimal(report['value']) * Decimal(unit['factor']) + Decimal(unit['shift'])
        report['value'] = format(value + 0, 'f')
    return data


def refusal_input(base, row):
    data = copy.deepcopy(base)

    def parent(path):
        at = data
        for step in path[:-1]:
            at = at[step]
        return at
    for path, value in row['set']:
        parent(path)[path[-1]] = copy.deepcopy(value)
    for path in row['remove']:
        del parent(path)[path[-1]]
    return data


def status(out):
    return out.get('errorCode') or out['computationStatus']


def same(out, other, *groups):
    """whether two results have the same status and exactly the same values in these groups"""
    if status(out) != status(other):
        return False
    return 'errorCode' in out or all(reported(out)[group] == reported(other)[group] for group in groups)


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    # Study cases about a refusal or a blocked request are reference checks only.
    executions = [(case['input'], observed[case['id']]) for case in spec['cases'] if observed[case['id']].get('computationStatus') == 'computed_provisional']
    ahead = order = unit = refused = 0
    inputs = grid_inputs(base, grid)
    for data in inputs:
        out = run(data)
        executions.append((data, out))
        refused += 'errorCode' in out
        ahead += not same(out, run(later_knowledge(data, grid)), 'score', 'rank', 'spread', 'exclusion', 'average')
        order += not same(out, run(turned(data)), *GROUPS[1:])
        unit += not same(out, run(other_unit(data, grid)), 'score', 'rank', 'exclusion', 'average', 'comparison')
    codes = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    wrong, compared_values = dict.fromkeys(GROUPS, 0), dict.fromkeys(GROUPS, 0)
    computed = shared = withheld = sums = companies = 0
    for data, out in executions:
        own = recomputed(data)
        compared_values['status'] += 1
        if status(out) != own['status']:
            wrong['status'] += 1
            continue
        if own['status'] != 'computed_provisional':
            continue
        computed += 1
        shared += sum(map(len, own['rank']['equal']))
        withheld += (own['comparison'] or {}).get('quantiles', {}).get('status', '').startswith('withheld')
        companies += len(out['ranking'])
        sums += sum(abs(F(row['score']) - sum(map(F, row['contributions'].values()))) > 2 * NEAR for row in out['ranking'])
        for group, found in reported(out).items():
            bad, count = differences(found, own[group])
            wrong[group] += bad
            compared_values[group] += count
    named = lambda group, unit='fields': metric(f'{group}-mismatch-count', wrong[group], unit, compared_values[group])
    return [
        named('status', 'executions'), *[named(group) for group in GROUPS[1:]],
        metric('sum-violation-count', sums, 'companies', companies),
        metric('look-ahead-count', ahead, 'executions', len(inputs)),
        metric('list-order-dependence-count', order, 'executions', len(inputs)),
        metric('unit-dependence-count', unit, 'executions', len(inputs)),
        metric('controlled-refusal-mismatch-count', codes, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('refused-executions', refused, 'executions'),
        metric('equal-rank-count', shared, 'companies'),
        metric('withheld-comparison-count', withheld, 'executions'),
        unavailable('market-rank-correlation', 'ratio'),
        unavailable('turnover-between-dates', 'ratio'),
        unavailable('walk-forward-result', 'ratio'),
    ]
