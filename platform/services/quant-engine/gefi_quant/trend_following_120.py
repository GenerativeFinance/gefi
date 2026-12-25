"""GF-M51 trend research 1.2.0: 1.1.0, and it says when the newest bar is old (#1238, owner decision of 24 December 2026).

The caller gives the date of the decision and a maximum age. Older bars are still used, and the result is marked stale.
Signals, exposures and costs are those of 1.1.0, which is called unchanged.

Age is counted in calendar days from the date of the last bar, so weekends and holidays count towards it.
"""
from .cash import NumericalError, day, integer
from .reference_common import blocked, fields, metadata
from .trend_following import FIELDS, MODEL
from .trend_following_110 import trend_following as trend_following_110

VERSION = 'trend-following-1.2.0'
MAX_AGE_DAYS = 3660


def trend_following(c):
    fields(c, f'{FIELDS} decisionDate maxAgeDays', 'trendFollowing')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    decision = day(c['decisionDate'], 'decisionDate')
    limit = integer(c['maxAgeDays'], 0, MAX_AGE_DAYS, 'maxAgeDays')
    result = trend_following_110({key: c[key] for key in FIELDS.split()})
    newest = result['bars'][-1]['date']
    age = (decision - day(newest, 'bar.date')).days
    if age < 0:
        raise NumericalError('BAR_AFTER_DECISION', 'decisionDate')
    stale = age > limit
    return {**result, **meta,
            'dataFreshness': {'status': 'stale' if stale else 'fresh', 'measuredFrom': 'date_of_newest_bar', 'newestBar': newest,
                              'decisionDate': c['decisionDate'], 'ageDays': age, 'maxAgeDays': limit},
            'warnings': ['stale_source_observation'] if stale else []}
