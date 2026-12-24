"""GF-M68 momentum walk-forward 1.1.0: only periods whose outcomes do not overlap are scored.

1.0.0 scores every period and flags one whose outcome runs past the next rebalance, so the same returns can count
twice. Here a period is scored only if it starts on or after the end of the last scored outcome. The choice uses dates
alone: a rebalance dated before the last scored outcome ended is refused, even if its own outcome starts later. The others are listed as refused, and at least two must remain.
"""
from copy import deepcopy

from .cash import NumericalError, day
from .ranking_walk_forward import momentum_walk_forward as _historical
from .reference_common import blocked, metadata

VERSION = 'momentum-walk-forward-1.1.0'
FLAGGED = ('overlapping outcome windows are flagged, not corrected', 'a period that overlaps a scored outcome is refused, not corrected')


def momentum_walk_forward(c):
    meta = metadata(c, 'GF-M68', VERSION) if isinstance(c, dict) else None
    result = _historical(c)  # also validates every period, including those refused below
    if result['computationStatus'] == 'blocked':
        return blocked(meta)
    kept, refused, last = [], [], None
    for period in c['periods']:
        as_of = day(period['config']['asOfDate'], 'periods.config.asOfDate')
        if last is not None and as_of < last[1]:
            refused.append({'periodId': period['id'], 'reason': 'overlaps_scored_outcome', 'overlaps': last[0]})
            continue
        kept.append(period)
        last = period['id'], day(period['outcomeEndDate'], 'periods.outcomeEndDate')
    if len(kept) < 2:
        raise NumericalError('INSUFFICIENT_SEPARATE_PERIODS', 'periods')
    if refused:
        result = _historical({**c, 'periods': kept})
    limits = [text.replace(*FLAGGED) for text in result['limitations']]
    return {**result, **meta, 'limitations': limits, 'periodSelection': 'earliest_first_non_overlapping_by_date', 'refusedPeriods': refused, 'input': deepcopy(c)}
