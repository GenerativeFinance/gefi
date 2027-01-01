"""GF-M85 measures of version 1.1.0 (protocol gfm_protocols/v2.GF-M85.json).

Everything that v1 measures is measured by its code. Open points and reasons are worked out here from the input: every
path of transfers in time order is listed, first with the rules and then without them.
"""
import copy
from datetime import date
from itertools import product

from gefi_quant.cash import NumericalError
from gefi_quant.wallet_risk import wallet_risk as version_100
from gfm_experiments import canonical, metric
import gfm_measures.gf_m85 as first

NEW = ('modelVersion', 'configurationSha256', 'openPoints', 'manualReviewRequired', 'manualReviewReasons', 'resultMeaning')
LISTS = {'transfers': 'id', 'labels': 'labelId', 'clusters': 'clusterId', 'retractions': 'labelId'}
RULES = ('label_older_than_limit', 'transfer_below_dust_threshold', 'transfer_not_final', 'cluster_link_below_confidence')
BASES = ('verified_identity', 'observed_attribution', 'inferred_cluster')
BANNED = {'inbound': 'bridge_in', 'outbound': 'bridge_out'}


def first_version(data):
    try:
        return version_100({**copy.deepcopy(data), **{name: sorted(copy.deepcopy(data[name]), key=lambda row: row[key]) for name, key in LISTS.items()}})
    except NumericalError as error:
        return {'errorCode': error.code, 'field': error.field}


def without(out, names):
    return canonical({key: value for key, value in out.items() if key not in names})


def counting_labels(data, lifted):
    """[(label, its addresses, age)] of every label that passes the rules that still hold."""
    as_of, clusters = data['asOfDate'], {row['clusterId']: row for row in data['clusters']}
    withdrawn = {row['labelId'] for row in data['retractions'] if row['retractedOn'] <= as_of}
    rows = []
    for label in data['labels']:
        age = (date.fromisoformat(as_of) - date.fromisoformat(label['observedOn'])).days
        if label['chain'] != data['chain'] or age < 0 or label['labelId'] in withdrawn:
            continue
        if age > data['policy']['maxLabelAgeDays']:
            if RULES[0] not in lifted:
                continue
            age = 0
        members = [label['target']['value']]
        if label['target']['type'] == 'cluster':
            cluster = clusters[members[0]]
            if cluster['observedOn'] > as_of or (RULES[3] not in lifted and cluster['confidencePpm'] < data['policy']['minClusterConfidencePpm']):
                continue
            members = cluster['members']
        rows.append((label, members, age))
    return rows


def counting_transfers(data, lifted):
    smallest = int(data['policy']['dustThresholdBaseUnits'])
    if RULES[1] in lifted:
        smallest = min(1, smallest)
    depth = 1 if RULES[2] in lifted else data['finality']['confirmations']
    return [row for row in data['transfers']
            if data['blockRange']['fromBlock'] <= row['blockNumber'] <= data['blockRange']['toBlock']
            and data['canonicalBlocks'][str(row['blockNumber'])] == row['blockHash']
            and data['finality']['headBlock'] - row['blockNumber'] + 1 >= depth and int(row['amountBaseUnits']) >= smallest]


def paths(data, transfers):
    """Every path in time order that visits no address twice, as its list of transfers, up to maxHops long."""
    layer = [[row] for row in transfers]
    for _ in range(data['policy']['maxHops']):
        yield from layer
        layer = [[*path, row] for path in layer for row in transfers
                 if row['from'] == path[-1]['to'] and row['blockNumber'] >= path[-1]['blockNumber'] and row['to'] not in {path[0]['from'], *(step['to'] for step in path)}]


def joined(data, transfers):
    """({(direction, address): transfers needed}, whether a path ends at a bridge)."""
    wallet, reached, bridge = data['subjectAddress'], {}, False
    for path in paths(data, transfers):
        for direction, here, far, rest, other in (('inbound', path[-1]['to'], path[0], path[1:], path[0]['from']), ('outbound', path[0]['from'], path[-1], path[:-1], path[-1]['to'])):
            if here != wallet or any(row['kind'] == BANNED[direction] for row in rest):
                continue
            if far['kind'] == BANNED[direction]:
                bridge = True
            else:
                reached[direction, other] = min(len(path), reached.get((direction, other), len(path)))
    return reached, bridge


def hits(data, lifted=()):
    """{(category, direction, address): (transfers needed, label id, basis)}"""
    reached, _ = joined(data, counting_transfers(data, lifted))
    best, found = {}, {}
    for label, members, age in counting_labels(data, lifted):
        rank = (BASES.index(label['basis']), age, label['labelId'])
        for member in members:
            key = (label['category'], member)
            order = (label['labelId'],) if member == data['subjectAddress'] else rank
            if key not in best or order < best[key][0]:
                best[key] = (order, label)
    for (category, address), (_, label) in best.items():
        if address == data['subjectAddress']:
            found[category, 'subject', address] = (0, label['labelId'], label['basis'])
        for direction in BANNED:
            if (direction, address) in reached:
                found[category, direction, address] = (reached[direction, address], label['labelId'], label['basis'])
    return found


def open_points(data):
    known, points = hits(data), []
    nearer = lambda found: [(key, row) for key, row in sorted(found.items()) if key not in known or row[0] < known[key][0]]
    for cause in RULES:
        points += [(cause, key, row) for key, row in nearer(hits(data, (cause,)))]
    alone = {}
    for _, key, row in points:
        alone[key] = min(row[0], alone.get(key, row[0]))
    points += [('several_rules_together', key, row) for key, row in nearer(hits(data, RULES)) if key not in alone or row[0] < alone[key]]
    return [{'cause': cause, 'category': key[0], 'direction': key[1], 'counterparty': key[2], 'minimumHops': row[0], 'labelId': row[1], 'basis': row[2]} for cause, key, row in points]


def reasons(data, points):
    return [reason for reason, holds in (
        ('applied_label', hits(data)), ('label_or_transfer_left_out', points), ('bridge_not_traced', joined(data, counting_transfers(data, ()))[1]),
        ('no_label_applied', not counting_labels(data, ()))) if holds]


def rule_points(grid, base):
    fields = ('maxLabelAgeDays', 'dustThresholdBaseUnits', 'minClusterConfidencePpm', 'maxHops')
    for *policy, confirmations, labels in product(*(grid[name] for name in fields), grid['confirmations'], grid['labels']):
        data = copy.deepcopy(base)
        data['policy'].update(zip(fields, policy))
        data['finality']['confirmations'] = confirmations
        if labels == 'none':
            data.update(labels=[], retractions=[])
        elif labels == 'withdrawn':
            data['retractions'] = [{'labelId': row['labelId'], 'retractedOn': '2026-12-01', 'sourceId': 'review-all', 'rationale': 'Withdrawn'} for row in data['labels']]
        elif labels != 'all':
            raise RuntimeError(f'GF-M85: undeclared label state {labels}')
        yield data


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    counts = dict.fromkeys(('executions', 'computed', 'points', 'reasons', 'different', 'open', 'newly'), 0)

    def checked(data, out):
        counts['executions'] += 1
        before = first_version(data)
        counts['different'] += without(out, NEW) != without(before, NEW)
        if first.computed(out):
            points = open_points(data)
            expected = reasons(data, points)
            counts['computed'] += 1
            counts['points'] += out['openPoints'] != points
            counts['reasons'] += out['manualReviewReasons'] != expected or out['manualReviewRequired'] is not bool(expected)
            counts['open'] += bool(out['openPoints'])
            counts['newly'] += out['manualReviewRequired'] and not before.get('manualReviewRequired')
        return out

    def execute(data):
        return checked(data, run(data))

    inputs = {case['id']: case['input'] for case in spec['cases']}
    for name, out in observed.items():
        checked(inputs[name], out)
    further = [(inputs[name], out) for name, out in observed.items() if name not in grid['constructedTruthForReferenceCases'] and first.computed(out)]
    changed = points = 0
    for data in rule_points(grid['rules'], inputs['reference-graph']):
        points += 1
        further.append((data, execute(data)))
        turned = {**data, **{name: data[name][::-1] for name in LISTS}}
        changed += without(execute(turned), ('configurationSha256',)) != without(further[-1][1], ('configurationSha256',))

    rows = {row['id']: row for row in first.measure(protocol, spec, execute, observed)}
    residual = evidence = bridged = broken = 0
    for data, out in further:
        residual = max(residual, first.reconciliation_residual(data, out, {label['labelId'] for label, _, _ in counting_labels(data, ())}))
        for direction, source in first.sources(out):
            evidence += 1
            broken += first.path_violation(data, direction, source)
            bridged += first.bridge_traversal(data, direction, source)
    for name, value, n in (('exposure-reconciliation-residual-max', residual, len(further)), ('evidence-path-violation-count', broken, evidence), ('bridge-traversal-count', bridged, evidence)):
        row = rows[name]
        rows[name] = metric(name, max(row['value'], value) if name.endswith('max') else row['value'] + value, row['unit'], row['denominator'] + n)
    return [*rows.values(),
            metric('open-point-mismatch-count', counts['points'], 'executions', counts['computed']),
            metric('review-reason-mismatch-count', counts['reasons'], 'executions', counts['computed']),
            metric('first-version-mismatch-count', counts['different'], 'executions', counts['executions']),
            metric('list-order-change-count', changed, 'executions', points),
            metric('open-point-execution-count', counts['open'], 'executions', counts['computed']),
            metric('newly-required-review-count', counts['newly'], 'executions', counts['computed'])]
