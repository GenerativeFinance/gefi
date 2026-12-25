"""GF-M01 nowcasts that say when their inputs are old (#1238, owner decision of 24 December 2026).

The caller gives a maximum age for the target and each indicator. Older data is still calculated, and the result is
marked stale. The numbers are those of the 1.0.0 versions, which are called unchanged.

Age runs from the end of the newest period that was published by the forecast origin, not from its publication. A late
revision of an old period therefore does not make a series look fresh.
"""
from datetime import date

from .cash import NumericalError, integer
from .forecast_common import utc
from .macro_nowcast import months_of, nowcast, snapshot
from .macro_release_calendar import VERSION as CALENDAR_1_0_0, nowcast_release_calendar
from .reference_common import blocked, fields, metadata

NOWCAST_VERSION = 'macro-nowcast-1.1.0'
CALENDAR_VERSION = 'macro-release-calendar-1.1.0'
FACTOR_VERSION = 'macro-factor-bridge-1.1.0'
NOWCAST_FIELDS = 'target indicators releases origin previousOrigin targetPeriod trainingPeriods intervalLevel requestedAssurance'
MAX_AGE_DAYS = 3660


def _limits(request):
    names = [request['target']['id'], *(indicator['id'] for indicator in request['indicators'])]
    limits = request['maxAgeDays']
    if not isinstance(limits, dict) or set(limits) != set(names):
        raise NumericalError('AGE_LIMIT_SERIES', 'maxAgeDays')
    return {name: integer(limits[name], 0, MAX_AGE_DAYS, f'maxAgeDays.{name}') for name in names}


def freshness(request):
    """Age of every series at the origin. The request must already have passed the nowcast's own checks."""
    target, origin = request['target']['id'], utc(request['origin'], 'origin').date()
    limits = _limits(request)
    visible, _ = snapshot(request['releases'], utc(request['origin'], 'origin'),
                          {name: 'quarterly' if name == target else 'monthly' for name in limits})
    series = []
    for name, limit in limits.items():
        row = {'seriesId': name, 'latestPeriod': None, 'ageDays': None, 'maxAgeDays': limit, 'status': 'no_observation'}
        periods = [period for series_id, period in visible if series_id == name]
        if periods:
            newest = max(periods)
            year, month = months_of(newest)[-1] if name == target else newest
            if year == 0:
                raise NumericalError('INVALID_PERIOD', 'releases.period')
            # A period that has not ended yet has age 0; this also keeps December 9999 inside the calendar.
            ended = (year, month) < (origin.year, origin.month)
            age = (origin - date(year + month // 12, month % 12 + 1, 1)).days if ended else 0
            label = f'{year:04}Q{newest[1]}' if name == target else f'{year:04}-{month:02}'
            row.update(latestPeriod=label, ageDays=age, status='stale' if age > limit else 'fresh')
        series.append(row)
    fresh = all(row['status'] == 'fresh' for row in series)
    return {'status': 'fresh' if fresh else 'stale', 'measuredFrom': 'end_of_newest_published_period', 'series': series}


def _marked(request, names, field, version, calculate):
    fields(request, f'{names} maxAgeDays', field)
    meta = metadata(request, 'GF-M01', version)
    if request['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    result = calculate({key: value for key, value in request.items() if key != 'maxAgeDays'})
    age = freshness(request)
    return {**result, **meta, 'dataFreshness': age, 'warnings': [] if age['status'] == 'fresh' else ['stale_source_observation']}


def nowcast_with_freshness(request):
    return _marked(request, NOWCAST_FIELDS, 'nowcast', NOWCAST_VERSION, nowcast)


def nowcast_calendar_with_freshness(config):
    fields(config, 'calendarVersion nowcast', 'releaseCalendar')
    if config['calendarVersion'] != CALENDAR_VERSION:
        raise NumericalError('CALENDAR_VERSION', 'calendarVersion')
    forecast = _marked(config['nowcast'], NOWCAST_FIELDS, 'nowcast', NOWCAST_VERSION, lambda request:
                       nowcast_release_calendar({'calendarVersion': CALENDAR_1_0_0, 'nowcast': request})['forecast'])
    return {'calendarVersion': CALENDAR_VERSION, 'forecast': forecast}


def factor_nowcast_with_freshness(request):
    from .macro_factor_bridge import factor_nowcast  # only this entry needs NumPy
    return _marked(request, f'{NOWCAST_FIELDS} settings', 'factorBridge', FACTOR_VERSION, factor_nowcast)
