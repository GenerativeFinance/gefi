"""GF-M18 measures of version 1.2.0 (protocol gfm_protocols/v2.GF-M18.json).

Places and contradicting values are built again here from the supplied evidence and scores. Everything else is checked by
the code of v1, which puts equal scores in the order of their names: it gets its own order only where the shared places
are right, and none where they are wrong.
"""
import copy
from fractions import Fraction
from itertools import combinations, product

from gfm_experiments import metric, rational
import gfm_s03_grounding as first

LISTS = ('evidence', 'assessments', 'unitConversions')


def shared(scores):
    return {topic: 1 + sum(other > score for other in scores.values()) for topic, score in scores.items()}


def by_name(scores):
    return {topic: place for place, topic in enumerate(sorted(scores, key=lambda t: (-scores[t], t)), 1)}


def moves(before, after):
    return {topic: after[topic] - before[topic] for topic in before if after[topic] != before[topic]}


def topic_scores(data):
    """Combined scores at a weight, from the supplied reviews only."""
    applicable, in_scope, _, _ = first._m18_scope(data)
    given = {}
    for row in data['assessments']:
        given.setdefault((row['topic'], row['axis']), []).append(row['score'])
    backed = {(row['topic'], row['axis']) for row, _ in in_scope.values()}
    both = {t: [first._m18_median(given[t, axis]) for axis in first.AXES] for t in applicable
            if all((t, axis) in backed and (t, axis) in given for axis in first.AXES)}
    return lambda weight: {t: weight * money + (1 - weight) * nature for t, (money, nature) in both.items()}


def in_order_of_names(data, out):
    """The output with the places of v1, or with no places where the shared ones are wrong."""
    plain = copy.deepcopy(out)
    composite = plain['compositeScore']
    if composite is None:
        return plain
    scores, weight = topic_scores(data), Fraction(data['framework']['weights']['financial'])
    now = scores(weight)
    if composite['ranks'] == shared(now):
        composite['ranks'] = by_name(now)
    else:
        composite['ranks'] = None
    for variant in composite['sensitivity']:
        then = scores(rational(variant['financialWeight']))
        moved = moves(shared(now), shared(then))
        right = (variant['rankChanges'], variant['maxAbsoluteRankShift']) == (moved, max(map(abs, moved.values()), default=0))
        named = moves(by_name(now), by_name(then)) if right else None
        variant.update(rankChanges=named, maxAbsoluteRankShift=max(map(abs, named.values()), default=0) if right else -1)
    return plain


def conflicts(data):
    _, in_scope, _, _ = first._m18_scope(data)
    units = {m['id']: m['canonicalUnit'] for m in data['taxonomy']['metrics']}
    rows = sorted((name, row, value) for name, (row, value) in in_scope.items() if row['kind'] == 'measurement')
    return [((one, two), a['metric'], x, y, units[a['metric']], a['sourceId'] == b['sourceId'])
            for (one, a, x), (two, b, y) in combinations(rows, 2) if (a['metric'], a['date']) == (b['metric'], b['date']) and x != y]


def flagged(out):
    return sorted((tuple(f['evidenceIds']), f['metric'], *map(rational, f['values']), f['unit'], f['sameSource'])
                  for f in out['flags'] if f['kind'] == 'conflicting_measurements')


def reversed_lists(data):
    data = copy.deepcopy(data)
    for name in LISTS:
        data[name].reverse()
    data['taxonomy']['topics'].reverse()
    return data


def renamed(data):
    """The input with topic ids that sort the other way round, and the way back."""
    data = copy.deepcopy(data)
    names = sorted((t['id'] for t in data['taxonomy']['topics']), reverse=True)
    new = {name: f'topic-{place:03d}' for place, name in enumerate(names)}
    for row in data['taxonomy']['topics']:
        row['id'] = new[row['id']]
    for row in [*data['taxonomy']['metrics'], *data['evidence'], *data['assessments']]:
        row['topic'] = new[row['topic']]
    return data, {value: key for key, value in new.items()}


def without_digest(out):
    return {key: value for key, value in out.items() if key != 'configurationSha256'}


def measure(protocol, spec, run, observed):
    counts = dict.fromkeys(('executions', 'computed', 'composites', 'conflict', 'order', 'names', 'sharing', 'own'), 0)

    def checked(data, out):
        counts['executions'] += 1
        counts['order'] += without_digest(run(reversed_lists(data))) != without_digest(out)
        if not first.computed(out):
            return out
        counts['computed'] += 1
        counts['conflict'] += flagged(out) != conflicts(data)
        counts['own'] += sum(row[5] for row in flagged(out))
        composite = out['compositeScore']
        if composite is not None:
            counts['composites'] += 1
            other, back = renamed(data)
            got = run(other)['compositeScore']
            counts['names'] += any({back[t]: value for t, value in got[key].items()} != composite[key] for key in ('scores', 'ranks'))
            places = list(composite['ranks'].values())
            counts['sharing'] += sum(places.count(place) > 1 for place in places)
        return in_order_of_names(data, out)

    def execute(data):
        return checked(data, run(data))

    inputs = {case['id']: case['input'] for case in spec['cases']}
    plain = {name: checked(inputs[name], out) for name, out in observed.items()}
    grid = protocol['population']['perturbationGrid']
    equal, pairs, points = grid['equalScores'], grid['contradictingValues'], []
    for weight, rule in product(equal['framework.weights.financial'], equal['framework.combination']):
        data = copy.deepcopy(inputs[equal['case']])
        data['framework'].update(combination=rule, weights={'financial': weight, 'impact': first.decimal_text(1 - Fraction(weight), 12)})
        points.append(data)
    for sources, factor in product(pairs['sourceId of every measurement'], pairs['value factor of the first measurement']):
        data = copy.deepcopy(inputs[pairs['case']])
        rows = [row for row in data['evidence'] if row['kind'] == 'measurement']
        rows[0]['value'] = first.decimal_text(Fraction(rows[0]['value']) * Fraction(factor), 12)
        for place, row in enumerate(rows):
            row['sourceId'] = {'as supplied': row['sourceId'], 'all the same': 'report', 'all different': f'source-{place}'}[sources]
        points.append(data)
    # The criteria of v1 hold for the new grid points too, so its code gets them as further cases. What it describes is
    # about the reference cases, except for the largest move, which does not change with them.
    more = [{'id': f'grid-point-{n}', 'input': data} for n, data in enumerate(points)]
    results = first.gf_m18(protocol, {**spec, 'cases': [*spec['cases'], *more]}, execute, {**plain, **{row['id']: execute(row['input']) for row in more}})
    results = {row['id']: row for row in results}
    axes = [row[axis]['status'] for out in observed.values() if first.computed(out) for row in out['topics'] for axis in first.AXES]
    results['insufficient-evidence-axis-count'] = metric('insufficient-evidence-axis-count', axes.count('insufficient_evidence'), 'topic axes')
    return [*results.values(),
            metric('same-measure-conflict-mismatch-count', counts['conflict'], 'executions', counts['computed']),
            metric('list-order-change-count', counts['order'], 'executions', counts['executions']),
            metric('name-decides-rank-count', counts['names'], 'executions', counts['composites']),
            metric('topics-sharing-a-rank-count', counts['sharing'], 'topics', counts['composites']),
            metric('same-source-conflict-count', counts['own'], 'flags', counts['computed'])]
