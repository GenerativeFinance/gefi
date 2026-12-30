"""GF-M67 multifactor ranking 1.2.0: exact scores, the newest period, and no result that depends on the order of a list (#179).

1.0.0 and 1.1.0 added scores as binary numbers, so companies with equal scores could get different ranks. Here every step
up to the spread is exact, scores have 12 decimal places, and equal reported scores share a rank.

Both used the report that was published last, so a late correction of an old period replaced a newer period. Here the last
period that ended is used, in its last publication. Both refused two reports with equal dates only if no later report stood
before them in the list. Here they are refused wherever they stand.

The comparison of the best and the worst bucket is withheld if companies with equal scores stand on both sides of an edge of
a bucket, because their order has no meaning. A negative cost is refused.
"""
from copy import deepcopy
from datetime import date
from decimal import Decimal, localcontext
from fractions import Fraction
import math

from .directional_common import dec
from .multifactor_ranking_110 import LIMITATIONS
from .ranking_eval import competition_ranks, spearman
from .reference_common import NumericalError, blocked, day, decimal, fields, identity, integer, metadata, ratio

VERSION = 'multifactor-ranking-1.2.0'
POLICY = 'winsorizeLowerQuantile winsorizeUpperQuantile standardization sectorNeutral minimumFactorCoverage missingPolicy maxObservationAgeDays'


def _root(value):
    """square root of an exact number, with 60 digits"""
    with localcontext() as context:
        context.prec = 60
        return Fraction((Decimal(value.numerator) / Decimal(value.denominator)).sqrt())


def _quantile(ordered, q):
    """Linear interpolation between order statistics (Hyndman-Fan type 7)."""
    place = (len(ordered) - 1) * q
    low = math.floor(place)
    return ordered[low] + (place - low) * (ordered[min(low + 1, len(ordered) - 1)] - ordered[low])


def _normalise(values, lower, upper):
    """Winsorise at the quantiles, then divide the distance from the mean by the population spread."""
    ordered = sorted(values.values())
    low, high = _quantile(ordered, lower), _quantile(ordered, upper)
    clipped = {k: min(max(v, low), high) for k, v in values.items()}
    mean = sum(clipped.values()) / len(clipped)
    spread = _root(sum((v - mean) ** 2 for v in clipped.values()) / len(clipped))
    return {k: (v - mean) / spread if spread else Fraction(0) for k, v in clipped.items()}, {
        'lowerClip': dec(low), 'upperClip': dec(high), 'mean': dec(mean), 'standardDeviation': dec(spread), 'degenerate': spread == 0,
        'clippedCount': sum(clipped[k] != v for k, v in values.items())}


def _policy(c):
    policy = c['policy']
    fields(policy, POLICY, 'policy')
    lower, upper = (decimal(policy[key], key) for key in ('winsorizeLowerQuantile', 'winsorizeUpperQuantile'))
    if not 0 <= lower < upper <= 1 or policy['standardization'] != 'population_zscore' or type(policy['sectorNeutral']) is not bool:
        raise NumericalError('POLICY_DOMAIN', 'policy')
    if policy['missingPolicy'] not in ('renormalize_available_weights', 'exclude_security'):
        raise NumericalError('POLICY_DOMAIN', 'policy.missingPolicy')
    return policy, lower, upper, integer(policy['maxObservationAgeDays'], 1, 3660, 'maxObservationAgeDays')


def _factors(c):
    if not isinstance(c['factors'], list) or not 1 <= len(c['factors']) <= 16:
        raise NumericalError('FACTOR_LIMIT', 'factors')
    factors = {}
    for f in c['factors']:
        fields(f, 'id direction weight', 'factors')
        weight = decimal(f['weight'], 'factors.weight')
        if identity(f['id'], 'factors.id') in factors or f['direction'] not in ('higher_better', 'lower_better') or weight < 0:
            raise NumericalError('FACTOR_DOMAIN', 'factors')
        factors[f['id']] = {'sign': 1 if f['direction'] == 'higher_better' else -1, 'weight': weight}
    if sum(f['weight'] for f in factors.values()) != 1:
        raise NumericalError('WEIGHTS_NOT_NORMALISED', 'factors.weight')
    return factors


def _universe(c, as_of):
    if not isinstance(c['universe'], list) or not 2 <= len(c['universe']) <= 5_000:
        raise NumericalError('UNIVERSE_LIMIT', 'universe')
    seen, universe, excluded = set(), {}, []
    for s in c['universe']:
        fields(s, 'id sector eligibleFrom eligibleTo', 'universe')
        identity(s['sector'], 'universe.sector')
        if identity(s['id'], 'universe.id') in seen:
            raise NumericalError('DUPLICATE_ID', 'universe.id')
        seen.add(s['id'])
        start = day(s['eligibleFrom'], 'universe.eligibleFrom')
        end = date.max if s['eligibleTo'] is None else day(s['eligibleTo'], 'universe.eligibleTo')
        if start <= as_of < end:
            universe[s['id']] = s['sector']
        else:
            excluded.append({'id': s['id'], 'reason': 'not_in_point_in_time_universe'})
    return universe, excluded


def _latest(c, as_of, universe, factors, max_age):
    """The last publication of the last period, for each company and factor. If that one is too old, there is no value."""
    if not isinstance(c['observations'], list) or len(c['observations']) > 100_000:
        raise NumericalError('OBSERVATION_LIMIT', 'observations')
    reports, later, stale = {}, 0, 0
    for o in c['observations']:
        fields(o, 'securityId factor value periodEnd publishedDate sourceId', 'observations')
        identity(o['sourceId'], 'observations.sourceId')
        if o['factor'] not in factors:
            raise NumericalError('UNKNOWN_FACTOR', 'observations.factor')
        period, published = day(o['periodEnd'], 'observations.periodEnd'), day(o['publishedDate'], 'observations.publishedDate')
        if published < period:
            raise NumericalError('PUBLISHED_BEFORE_PERIOD_END', 'observations.publishedDate')
        value = decimal(o['value'], 'observations.value')
        if o['securityId'] not in universe:
            continue
        if published > as_of:
            later += 1
            continue
        stale += (as_of - published).days > max_age
        known = reports.setdefault((o['securityId'], o['factor']), {})
        if (period, published) in known:
            raise NumericalError('AMBIGUOUS_OBSERVATION', 'observations')
        known[period, published] = value, o['sourceId']
    latest = {key: (max(known), known[max(known)]) for key, known in reports.items()}
    return {key: report for key, ((_, published), report) in latest.items() if (as_of - published).days <= max_age}, later, stale


def _evaluation(e, as_of, scores):
    """How the reported scores compare with later returns that the caller supplies, on one date."""
    fields(e, 'forwardReturns buckets roundTripCost outcomeStartDate', 'evaluation')
    if day(e['outcomeStartDate'], 'evaluation.outcomeStartDate') <= as_of:
        raise NumericalError('OUTCOME_NOT_AFTER_AS_OF', 'evaluation.outcomeStartDate')
    if not isinstance(e['forwardReturns'], dict):
        raise NumericalError('EVALUATION_DOMAIN', 'forwardReturns')
    cost, buckets = decimal(e['roundTripCost'], 'roundTripCost'), integer(e['buckets'], 2, 10, 'buckets')
    if cost < 0:
        raise NumericalError('COST_DOMAIN', 'roundTripCost')
    returns = {a: decimal(e['forwardReturns'][a], 'forwardReturns') for a in scores if a in e['forwardReturns']}
    names = sorted(returns, key=lambda a: (-scores[a], a))
    correlation = spearman([scores[a] for a in names], [returns[a] for a in names])
    if buckets > len(names):
        raise NumericalError('QUANTILE_SAMPLE', 'buckets')
    # The first buckets get one more company if the number does not divide.
    size, extra = divmod(len(names), buckets)
    ends = [size * (b + 1) + min(b + 1, extra) for b in range(buckets)]
    if any(scores[names[end - 1]] == scores[names[end]] for end in ends[:-1]):
        compared = {'status': 'withheld_equal_scores_across_buckets'}
    else:
        groups = [names[start:end] for start, end in zip([0, *ends], ends)]
        means = [sum(returns[a] for a in group) / len(group) for group in groups]
        compared = {'status': 'computed', 'bucketMeans': [dec(m) for m in means], 'bucketSizes': [len(group) for group in groups],
                    'topMinusBottom': dec(means[0] - means[-1]), 'topMinusBottomAfterCost': dec(means[0] - means[-1] - cost)}
    return {'outcomeCoverage': len(names), 'withoutOutcome': sorted(scores.keys() - returns.keys()),
            'rankInformationCoefficient': None if correlation is None else round(correlation, 12), 'quantiles': compared,
            'status': 'diagnostic_single_cross_section_not_walk_forward_study'}


def multifactor_ranking(c):
    if not isinstance(c, dict):
        raise NumericalError('INPUT_FIELDS', 'multifactor_ranking')
    meta = metadata(c, 'GF-M67', VERSION)
    if c.get('requestedAssurance') == 'proof_required':
        return blocked(meta)
    fields(c, 'asOfDate universe factors weightsApprovedBy policy observations evaluation requestedAssurance', 'multifactor_ranking')
    as_of = day(c['asOfDate'], 'asOfDate')
    identity(c['weightsApprovedBy'], 'weightsApprovedBy')
    policy, lower, upper, max_age = _policy(c)
    factors = _factors(c)
    needed = len(factors) if policy['missingPolicy'] == 'exclude_security' else 0
    needed = max(needed, integer(policy['minimumFactorCoverage'], 1, len(factors), 'minimumFactorCoverage'))
    universe, excluded = _universe(c, as_of)
    latest, later, stale = _latest(c, as_of, universe, factors, max_age)

    groups, distance, normalisation = {}, {}, []
    for name, sector in universe.items():
        groups.setdefault(sector if policy['sectorNeutral'] else '__all__', []).append(name)
    for group, members in sorted(groups.items()):
        for f, factor in factors.items():
            values = {name: latest[name, f][0] for name in members if (name, f) in latest}
            if values:
                found, info = _normalise(values, lower, upper)
                distance.update({(name, f): factor['sign'] * v for name, v in found.items()})
                normalisation.append({'group': group, 'factor': f, 'count': len(values), **info})

    parts, weights, scores = {}, {}, {}
    for name in sorted(universe):
        available = [f for f in factors if (name, f) in distance]
        total = sum(factors[f]['weight'] for f in available)
        if len(available) < needed:
            excluded.append({'id': name, 'reason': 'insufficient_factor_coverage', 'availableFactors': available})
        elif total == 0:
            excluded.append({'id': name, 'reason': 'zero_weight_on_available_factors'})
        else:
            weights[name] = {f: factors[f]['weight'] / total for f in available}
            parts[name] = {f: w * distance[name, f] for f, w in weights[name].items()}
            # Scores are compared as they are reported, so that equal scores share a rank.
            scores[name] = Fraction(dec(sum(parts[name].values())))
    if len(scores) < 2:
        raise NumericalError('INSUFFICIENT_RANKED_SECURITIES', 'universe')
    names = list(scores)
    ranks, order = competition_ranks([scores[name] for name in names], names)
    rank, sectors, tied = dict(zip(names, ranks)), {}, {}
    for name in names:
        sectors.setdefault(universe[name], []).append(name)
        tied.setdefault(rank[name], []).append(name)
    return {**meta, 'artifactType': 'multifactor_ranking', 'artifactVersion': 1, 'asOfDate': c['asOfDate'],
            'scoreUnit': 'dimensionless_weighted_zscore_sum', 'rankUnit': 'ordinal_1_is_highest_score_competition_ties',
            'probabilityInterpretation': 'none', 'computationStatus': 'computed_provisional',
            'ranking': [{'id': name, 'sector': universe[name], 'score': dec(scores[name]), 'contributions': {f: dec(v) for f, v in parts[name].items()},
                         'effectiveWeights': {f: ratio(w) for f, w in weights[name].items()}, 'coverage': {'available': len(parts[name]), 'required': len(factors)},
                         'sources': {f: latest[name, f][1] for f in parts[name]}, 'rank': rank[name]} for name in order],
            'rankedOrder': order, 'tieGroups': [group for _, group in sorted(tied.items()) if len(group) > 1], 'excluded': excluded,
            'coverage': {'ranked': len(names), 'universe': len(universe), 'lookAheadObservationsExcluded': later, 'staleObservationsExcluded': stale},
            'normalisation': normalisation, 'meanFactorContribution': {f: dec(sum(parts[name].get(f, 0) for name in names) / Fraction(len(names))) for f in factors},
            'sectorMeanScore': {sector: dec(sum(sum(parts[name].values()) for name in members) / len(members)) for sector, members in sorted(sectors.items())},
            'permittedUse': 'research_screen_only', 'limitations': LIMITATIONS, 'input': deepcopy(c),
            'evaluation': None if c['evaluation'] is None else _evaluation(c['evaluation'], as_of, scores)}
