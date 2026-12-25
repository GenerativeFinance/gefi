"""GF-M53 breakout-1.1.0: breakout events that say when the newest bar is old (#1238, owner decision of 24 December 2026).

The caller gives the date of the decision and a maximum age. Older bars are still replayed, and the result is marked
stale. The events and metrics are those of breakout-1.0.0, which is called unchanged.

Age is counted in calendar days from the date of the newest bar used, so weekends and holidays count towards it.
"""
from .breakout import FIELDS, MODEL, breakout_signals
from .cash import NumericalError, day, integer
from .reference_common import blocked, fields, metadata

VERSION = 'breakout-1.1.0'
MAX_AGE_DAYS = 3660


def breakout_signals_with_freshness(request):
    fields(request, f'{FIELDS} decisionDate maxAgeDays', 'breakout')
    meta = metadata(request, MODEL, VERSION)
    if request['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    decision = day(request['decisionDate'], 'decisionDate')
    limit = integer(request['maxAgeDays'], 0, MAX_AGE_DAYS, 'maxAgeDays')
    result = breakout_signals({key: request[key] for key in FIELDS.split()})
    age = (decision - day(result['asOf'], 'asOf')).days
    if age < 0:
        raise NumericalError('BAR_AFTER_DECISION', 'decisionDate')
    stale = age > limit
    return {**result, **meta,
            'dataFreshness': {'status': 'stale' if stale else 'fresh', 'measuredFrom': 'date_of_newest_bar_used',
                              'newestBar': result['asOf'], 'decisionDate': request['decisionDate'],
                              'ageDays': age, 'maxAgeDays': limit},
            'warnings': ['stale_source_observation'] if stale else []}
