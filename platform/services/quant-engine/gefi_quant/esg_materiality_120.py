"""GF-M18 ESG materiality assessment 1.2.0: 1.1.0, and neither a name nor the order of a list decides (#131).

1.0.0 and 1.1.0 ranked topics with equal weighted scores by their names, so other weights could also seem to move a topic
that only changed its place among equals. Here equal scores share a rank: 1 plus the number of topics with a higher score.

Two different values for one measure and one day were flagged only if they came from two sources. A source that contradicts
itself is flagged here too, and every flag says whether it is about one source.

Evidence and assessments are read in the order of their ids, so the order of the input lists changes nothing.
Scores, medians, units, agreement and the determination of a topic are those of 1.1.0, which is called unchanged.
"""
from fractions import Fraction

from .cash import NumericalError
from .esg_materiality import AXES
from .esg_materiality_110 import esg_materiality as version_110
from .reference_common import metadata

VERSION = 'esg-materiality-1.2.0'
CONFLICT = 'conflicting_measurements'
ORDER = {'evidence': ('id',), 'assessments': ('topic', 'axis', 'reviewer')}


def _sorted(rows, keys):
    if not isinstance(rows, list) or not all(isinstance(row, dict) and all(isinstance(row.get(key), str) for key in keys) for row in rows):
        raise NumericalError('INPUT_FIELDS', 'esgMateriality')
    return sorted(rows, key=lambda row: [row[key] for key in keys])


def _fraction(value):
    return Fraction(int(value['numerator']), int(value['denominator']))


def _own_conflicts(evidence, conversions, metrics, in_scope):
    """Two values of one source for one measure and one day, in the unit of the taxonomy."""
    seen, flags = {}, []
    for row in evidence:
        if row['kind'] != 'measurement' or row['id'] not in in_scope:
            continue
        unit = metrics[row['metric']]
        value = Fraction(row['value']) * (1 if row['unit'] == unit else conversions[row['unit'], unit])
        for other, before in seen.setdefault((row['metric'], row['date'], row['sourceId']), []):
            if before != value:
                flags.append({'kind': CONFLICT, 'metric': row['metric'], 'evidenceIds': [other, row['id']],
                              'values': [{'numerator': str(v.numerator), 'denominator': str(v.denominator)} for v in (before, value)],
                              'unit': unit, 'status': 'evidence_backed_inconsistency_not_conclusive'})
        seen[row['metric'], row['date'], row['sourceId']].append((row['id'], value))
    return flags


def _places(scores):
    return {topic: 1 + sum(other > score for other in scores.values()) for topic, score in scores.items()}


def _composite(composite, topics):
    """The ranks again, with one place for equal scores."""
    axes = {row['topic']: {axis: _fraction(row[axis]['score']) for axis in AXES} for row in topics if row['topic'] in composite['scores']}
    ranks = _places({topic: _fraction(score) for topic, score in composite['scores'].items()})
    variants = []
    for variant in composite['sensitivity']:
        weight = _fraction(variant['financialWeight'])
        other = _places({topic: weight * score['financial'] + (1 - weight) * score['impact'] for topic, score in axes.items()})
        moved = {topic: other[topic] - ranks[topic] for topic in sorted(ranks) if other[topic] != ranks[topic]}
        variants.append({**variant, 'rankChanges': moved, 'maxAbsoluteRankShift': max(map(abs, moved.values()), default=0)})
    return {**composite, 'ranks': ranks, 'sensitivity': variants}


def esg_materiality(c):
    meta = metadata(c, 'GF-M18', VERSION) if isinstance(c, dict) else None
    if meta is None or not set(ORDER) <= set(c):
        raise NumericalError('INPUT_FIELDS', 'esgMateriality')
    c = {**c, **{key: _sorted(c[key], names) for key, names in ORDER.items()}}
    result = {**version_110(c), **meta}
    if result['computationStatus'] == 'blocked':
        return result
    left_out = {row['evidenceId'] for row in result['excludedEvidence']}
    conversions = {(row['from'], row['to']): Fraction(row['factor']) for row in c['unitConversions']}
    own = _own_conflicts(c['evidence'], conversions, {m['id']: m['canonicalUnit'] for m in c['taxonomy']['metrics']}, {row['id'] for row in c['evidence']} - left_out)
    flags = [{**flag, 'sameSource': False} if flag['kind'] == CONFLICT else flag for flag in result['flags']] + [{**flag, 'sameSource': True} for flag in own]
    flags.sort(key=lambda flag: (flag['kind'], flag['evidenceIds']))
    composite = result['compositeScore']
    return {**result, 'flags': flags, 'compositeScore': composite and _composite(composite, result['topics'])}
