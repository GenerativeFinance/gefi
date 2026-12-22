"""Research cross-sectional spread over one frozen, point-in-time universe."""
from fractions import Fraction

from gefi_quant.cash import NumericalError, day, integer
from gefi_quant.forecast_common import number, rows
from gefi_quant.reference_common import fields, identity, ratio

VERSION = 'ranking-bucket-readback-1.0.0'


def _indexed(source, universe, schema, label):
    indexed = {}
    for i, row in enumerate(rows(source, label, 10000)):
        field = f'{label}.{i}'
        fields(row, schema, field)
        key = identity(row['assetId'], f'{field}.assetId')
        if key not in universe:
            raise NumericalError('ASSET_OUTSIDE_FROZEN_UNIVERSE', f'{field}.assetId')
        if key in indexed:
            raise NumericalError('DUPLICATE_RANKING_ASSET', f'{field}.assetId')
        indexed[key] = row
    return indexed


def read_bucket_spread(config):
    """Withhold a spread when ties or unavailable labels prevent an identified comparison."""
    fields(config, 'decisionDate evaluationAsOf universeAvailableOn universeId members buckets roundTripCost '
           'outcomeStart outcomeEnd scores outcomes', 'bucketReadback')
    decision = day(config['decisionDate'], 'decisionDate')
    as_of = day(config['evaluationAsOf'], 'evaluationAsOf')
    available = day(config['universeAvailableOn'], 'universeAvailableOn')
    start = day(config['outcomeStart'], 'outcomeStart')
    end = day(config['outcomeEnd'], 'outcomeEnd')
    if not available <= decision < start <= end or as_of < decision:
        raise NumericalError('RANKING_EVALUATION_WINDOW', 'decisionDate/outcomeStart/outcomeEnd')
    cost = number(config['roundTripCost'], 'roundTripCost')
    if cost < 0:
        raise NumericalError('COST_DOMAIN', 'roundTripCost')
    members = rows(config['members'], 'members', 10000, 2)
    universe = {identity(key, 'members') for key in members}
    if len(universe) != len(members):
        raise NumericalError('DUPLICATE_RANKING_ASSET', 'members')
    n = len(universe)
    buckets = integer(config['buckets'], 2, min(10, n), 'buckets')
    score_rows = _indexed(config['scores'], universe, 'assetId availableOn score', 'scores')
    outcome_rows = _indexed(config['outcomes'], universe, 'assetId start end availableOn returnFraction', 'outcomes')
    scores, outcomes = {}, {}
    for key, row in score_rows.items():
        if day(row['availableOn'], f'scores.{key}.availableOn') <= decision:
            scores[key] = number(row['score'], f'scores.{key}.score')
    for key, row in outcome_rows.items():
        window = day(row['start'], f'outcomes.{key}.start'), day(row['end'], f'outcomes.{key}.end')
        released = day(row['availableOn'], f'outcomes.{key}.availableOn')
        if window != (start, end) or released < end:
            raise NumericalError('RANKING_OUTCOME_WINDOW', f'outcomes.{key}')
        if released <= as_of:
            outcomes[key] = number(row['returnFraction'], f'outcomes.{key}.returnFraction', lower=-1)
    status = {'version': VERSION, 'universeId': identity(config['universeId'], 'universeId'),
              'decisionDate': config['decisionDate'], 'outcomeStart': config['outcomeStart'],
              'outcomeEnd': config['outcomeEnd'], 'evaluationAsOf': config['evaluationAsOf'],
              'declaredMembers': n, 'missingScores': sorted(universe - scores.keys()),
              'missingOutcomes': sorted(universe - outcomes.keys())}
    if len(scores) != n or len(outcomes) != n:
        return {**status, 'status': 'unavailable', 'reason': 'FROZEN_UNIVERSE_INCOMPLETE', 'spread': None}

    order = sorted(universe, key=scores.__getitem__, reverse=True)
    size, remainder = divmod(n, buckets)
    widths = [size + (i < remainder) for i in range(buckets)]
    bucket_rows, means = [], []
    offset = 0
    for width in widths:
        stop = offset + width
        if stop < n and scores[order[stop - 1]] == scores[order[stop]]:
            return {**status, 'status': 'unavailable', 'reason': 'TIE_STRADDLES_BUCKET_BOUNDARY', 'spread': None,
                    'boundaryScore': ratio(scores[order[stop]])}
        members = order[offset:stop]
        mean = sum((outcomes[key] for key in members), Fraction(0)) / width
        bucket_rows.append({'members': sorted(members), 'meanReturn': ratio(mean)})
        means.append(mean)
        offset = stop
    gross = means[0] - means[-1]
    return {**status, 'status': 'computed', 'bucketSizes': widths, 'buckets': bucket_rows,
            'spread': {'gross': ratio(gross), 'roundTripCost': ratio(cost), 'net': ratio(gross - cost)}}
