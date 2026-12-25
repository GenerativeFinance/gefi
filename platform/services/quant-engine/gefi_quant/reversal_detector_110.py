"""GF-M54 signal evaluation, version 1.1.0 (#166).

Version 1.0.0 scores a bar as "no reversal" when its outcome window runs past
the end of the prices, although the outcome is not known yet. It does the same
for the first bars, which have too few earlier bars to be a turning point.

Here only bars with a full window, from priorBars before to horizonBars after,
are used for scores, matches and the training base rate. The rule looks at the
position of a bar only. Keeping the late bars that happen to be settled already
would favour quick outcomes. Everything else is version 1.0.0, which stays
unchanged.
"""
from .reference_common import blocked, metadata
from .reversal_detector import reversal_detector as reversal_detector_100

VERSION = 'reversal-detector-1.1.0'


def reversal_detector(c):
    result = reversal_detector_100(c)  # also validates the whole request
    meta = metadata(c, 'GF-M54', VERSION)
    if result['computationStatus'] == 'blocked':
        return blocked(meta)
    first, last = c['event']['priorBars'], len(c['prices']) - 1 - c['event']['horizonBars']
    unresolved, used = {}, []
    for p in c['partitions']:
        start, end = max(p['start'], first), min(p['end'], last + 1)
        unresolved[p['id']] = p['end'] - p['start'] - max(0, end - start)
        if start < end:
            used.append({**p, 'start': start, 'end': end})
    window = {'firstBar': first, 'lastBar': last, 'unresolvedBarsByPartition': unresolved}
    if result['computationStatus'] == 'failed_separation':
        return {**result, **meta, 'resolvedWindow': window}
    if {p['role'] for p in used} != {'train', 'test'}:
        common = {k: v for k, v in result.items() if k not in ('labels', 'partitions', 'scoredBars', 'limitations', 'abstainedBars')}
        return {**common, **meta, 'computationStatus': 'unavailable_no_resolved_bars', 'resolvedWindow': window,
                'trainingBaseRate': None, 'evaluation': None}
    result = {**reversal_detector_100({**c, 'partitions': used}), **meta, 'resolvedWindow': window}
    if 'partitions' in result:
        usable = {p['id']: p for p in result['partitions']}
        empty = {'usableBars': 0, 'purgedBars': 0, 'embargoedBars': 0}
        result['partitions'] = [{**usable.get(p['id'], empty), **p, 'unresolvedBars': unresolved[p['id']]} for p in c['partitions']]
    return result
