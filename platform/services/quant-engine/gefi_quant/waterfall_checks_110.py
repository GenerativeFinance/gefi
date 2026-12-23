"""GF-M35 waterfall checks 1.1.0: adds displayed-payout falls and penny adjustments.

Runs the unchanged ``waterfall-checks-1.0.0`` and adds two views of its recoveries (#1242):

- ``pennyAdjustmentMinor`` per class and grid point: displayed payout minus exact payout.
- ``displayedPayoutFalls``: every class whose displayed payout is lower at one grid point than at
  the grid point before it.

Falls are reported, not repaired, and do not change ``checkOutcome``: the declared rounding
rule ``largest_remainder_id_tie`` permits them. No payout is computed here.
"""
from .cash import NumericalError
from .reference_common import ratio
from .waterfall_checks import VERSION as BASE_VERSION, _fraction, check_waterfall as _check_100

VERSION = 'waterfall-checks-1.1.0'


def _with_adjustments(point):
    if point['classes'] is None:
        return point
    return {**point, 'classes': [
        {**row, 'pennyAdjustmentMinor': ratio(int(row['recoveryMinor']) - _fraction(row['recoveryExactMinor']))}
        for row in point['classes']]}


def _falls(points):
    """Falls between neighbouring computed grid points, and the number of neighbours not comparable."""
    falls, not_compared = [], 0
    for low, high in zip(points, points[1:]):
        if int(high['proceedsMinor']) <= int(low['proceedsMinor']):
            raise NumericalError('GRID_NOT_ASCENDING', 'grid')
        if low['classes'] is None or high['classes'] is None:
            not_compared += 1
            continue
        before = {row['classId']: row for row in low['classes']}
        for row in high['classes']:
            previous = before[row['classId']]
            change = int(row['recoveryMinor']) - int(previous['recoveryMinor'])
            if change >= 0:
                continue
            exact_change = _fraction(row['recoveryExactMinor']) - _fraction(previous['recoveryExactMinor'])
            falls.append({
                'check': 'displayed_payout_fall', 'classId': row['classId'],
                'fromProceedsMinor': low['proceedsMinor'], 'toProceedsMinor': high['proceedsMinor'],
                'fromRecoveryMinor': previous['recoveryMinor'], 'toRecoveryMinor': row['recoveryMinor'],
                'recoveryChangeMinor': str(change), 'recoveryExactChangeMinor': ratio(exact_change),
                # A lower exact recovery is an economic change (for example another class converting).
                'cause': 'exact_recovery_fell' if exact_change < 0 else 'rounding_only',
            })
    return falls, not_compared


def check_waterfall(c):
    """The 1.0.0 checks plus penny adjustments and displayed-payout falls."""
    result = _check_100(c)
    if 'recoveries' not in result:
        return {**result, 'modelVersion': VERSION}
    falls, not_compared = _falls(result['recoveries'])
    currency = result['currency']
    return {
        **result,
        'modelVersion': VERSION,
        'baseChecksVersion': BASE_VERSION,
        'recoveries': [_with_adjustments(point) for point in result['recoveries']],
        'displayedPayoutFalls': falls,
        'summary': {**result['summary'], 'displayedPayoutFalls': len(falls),
                    'adjacentPointsNotCompared': not_compared},
        'units': {**result['units'],
                  'pennyAdjustmentMinor': f'{currency} exact rational minor units, displayed payout minus exact payout',
                  'recoveryChangeMinor': f'{currency} integer minor units, displayed payout change between neighbouring grid points',
                  'recoveryExactChangeMinor': f'{currency} exact rational minor units, exact payout change between neighbouring grid points'},
    }
