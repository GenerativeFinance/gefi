"""GF-M85 wallet exposure assessment 1.1.0: 1.0.0, and what its rules leave out is never a silent pass (#197).

1.0.0 leaves out old labels, small transfers, transfers that are not final and weak cluster links, and then answered
manualReviewRequired false even if one of them led to a sanctioned address. It gave the same answer without any label, and
when money came through a bridge that nobody followed.

Here the assessment is repeated with each of these four rules lifted, and once with all of them lifted. A counterparty that
only then appears, or appears nearer, is an open point with the rule that hid it. Open points never enter the amounts, the
states or the reason codes. A review is required for an applied label, an open point, a bridge, or if no label applied.

A transfer of 0 stays out, because anyone can send one to any address. A label that its source withdrew stays out as well.
Every number of the assessment itself is that of 1.0.0, which is called unchanged. Lists are read in the order of their ids.
"""
from .cash import NumericalError
from .reference_common import day, metadata
from .wallet_risk import wallet_risk as version_100

VERSION = 'wallet-risk-1.1.0'
ORDER = {'transfers': 'id', 'labels': 'labelId', 'clusters': 'clusterId', 'retractions': 'labelId'}
DIRECTIONS = ('inbound', 'outbound')
TOGETHER = 'several_rules_together'


def _sorted(rows, key):
    if not isinstance(rows, list) or not all(isinstance(row, dict) and isinstance(row.get(key), str) for row in rows):
        raise NumericalError('INPUT_FIELDS', 'wallet_risk')
    return sorted(rows, key=lambda row: row[key])


def _young(c):
    """Every label that is older than the limit, as if it was seen today."""
    as_of, limit = day(c['asOfDate'], 'asOfDate'), c['policy']['maxLabelAgeDays']
    return {**c, 'labels': [{**label, 'observedOn': c['asOfDate']} if (as_of - day(label['observedOn'], 'labels.observedOn')).days > limit else label for label in c['labels']]}


def _any_size(c):
    return {**c, 'policy': {**c['policy'], 'dustThresholdBaseUnits': str(min(1, int(c['policy']['dustThresholdBaseUnits'])))}}


def _any_confirmation(c):
    return {**c, 'finality': {**c['finality'], 'confirmations': 1}}


def _any_confidence(c):
    return {**c, 'policy': {**c['policy'], 'minClusterConfidencePpm': 0}}


RULES = (('label_older_than_limit', _young), ('transfer_below_dust_threshold', _any_size), ('transfer_not_final', _any_confirmation), ('cluster_link_below_confidence', _any_confidence))


def _hits(c, result):
    """Labelled counterparties with their distance, and labels of the wallet itself at distance 0."""
    hits = {}
    for dimension in result['dimensions']:
        for direction in DIRECTIONS:
            for source in dimension[direction]['sources']:
                hits[dimension['category'], direction, source['counterparty']] = (source['minimumHops'], source['attribution']['labelId'], source['attribution']['basis'])
    applied = {row['labelId'] for row in result['labelDecisions'] if row['status'] == 'applied'}
    members = {cluster['clusterId']: cluster['members'] for cluster in c['clusters']}
    for label in c['labels']:
        target = label['target']['value']
        if label['labelId'] in applied and c['subjectAddress'] in (members[target] if label['target']['type'] == 'cluster' else [target]):
            hits.setdefault((label['category'], 'subject', c['subjectAddress']), (0, label['labelId'], label['basis']))
    return hits


def _open_points(c, known):
    points, everything = [], c
    for cause, lift in RULES:
        everything = lift(everything)
    for cause, request in [*((cause, lift(c)) for cause, lift in RULES), (TOGETHER, everything)]:
        for (category, direction, counterparty), (hops, label, basis) in sorted(_hits(request, version_100(request)).items()):
            seen = known.get((category, direction, counterparty))
            if (seen is None or hops < seen[0]) and not (cause == TOGETHER and any(
                    (p['category'], p['direction'], p['counterparty']) == (category, direction, counterparty) and p['minimumHops'] <= hops for p in points)):
                points.append({'cause': cause, 'category': category, 'direction': direction, 'counterparty': counterparty, 'minimumHops': hops, 'labelId': label, 'basis': basis})
    return points


def wallet_risk(c):
    if not isinstance(c, dict) or not set(ORDER) <= set(c):
        raise NumericalError('INPUT_FIELDS', 'wallet_risk')
    meta = metadata(c, 'GF-M85', VERSION)
    c = {**c, **{name: _sorted(c[name], key) for name, key in ORDER.items()}}
    result = {**version_100(c), **meta}
    if result['computationStatus'] == 'blocked':
        return result
    points = _open_points(c, _hits(c, result))
    reasons = [reason for reason, holds in (
        ('applied_label', result['reasonCodes']), ('label_or_transfer_left_out', points), ('bridge_not_traced', result['unresolvedBridgeBoundaries']),
        ('no_label_applied', not any(row['status'] == 'applied' for row in result['labelDecisions']))) if holds]
    return {**result, 'openPoints': points, 'manualReviewRequired': bool(reasons), 'manualReviewReasons': reasons, 'resultMeaning': 'no_finding_is_no_clearance'}
