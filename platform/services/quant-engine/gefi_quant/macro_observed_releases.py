"""Versioned GF-M01 entry points for observed releases in the target geography."""
from datetime import date

from .cash import NumericalError
from .forecast_common import rows, utc
from .macro_nowcast import monthp, months_of, nowcast, quarter
from .reference_common import blocked, fields, identity, metadata

NOWCAST_VERSION = 'macro-nowcast-2.0.0'
CALENDAR_VERSION = 'macro-release-calendar-2.0.0'
FACTOR_VERSION = 'macro-factor-bridge-2.0.0'

NOWCAST_FIELDS = 'target indicators releases origin previousOrigin targetPeriod trainingPeriods intervalLevel requestedAssurance'
TARGET_FIELDS = 'id kind geography transform annualisationFactor compounding unit'
INDICATOR_FIELDS = 'id geography frequency transform'
RELEASE_FIELDS = 'seriesId geography period value publishedAt vintage'


def validate_observed_releases(request):
    """Validate the whole tape, including rows after the forecast origin."""
    target = request['target']
    fields(target, TARGET_FIELDS, 'target')
    geography = identity(target['geography'], 'target.geography')
    series = {identity(target['id'], 'target.id'): 'quarterly'}
    for i, indicator in enumerate(rows(request['indicators'], 'indicators', 3, 1)):
        path = f'indicators.{i}'
        fields(indicator, INDICATOR_FIELDS, path)
        series_id = identity(indicator['id'], f'{path}.id')
        if series_id in series:
            raise NumericalError('DUPLICATE_SERIES', f'{path}.id')
        if identity(indicator['geography'], f'{path}.geography') != geography:
            raise NumericalError('GEOGRAPHY_MISMATCH', f'{path}.geography')
        series[series_id] = 'monthly'

    for i, release in enumerate(rows(request['releases'], 'releases', 5000, 1)):
        path = f'releases.{i}'
        fields(release, RELEASE_FIELDS, path)
        if identity(release['geography'], f'{path}.geography') != geography:
            raise NumericalError('GEOGRAPHY_MISMATCH', f'{path}.geography')
        series_id = identity(release['seriesId'], f'{path}.seriesId')
        if series_id not in series:
            raise NumericalError('UNDECLARED_SERIES', f'{path}.seriesId')
        period_field = f'{path}.period'
        if series[series_id] == 'quarterly':
            year, month = months_of(quarter(release['period'], period_field))[-1]
        else:
            year, month = monthp(release['period'], period_field)
        if year == 0:
            raise NumericalError('INVALID_PERIOD', period_field)
        reference = date(year, month, 1)
        if utc(release['publishedAt'], f'{path}.publishedAt').date() < reference:
            raise NumericalError('REFERENCE_AFTER_PUBLICATION_MONTH', period_field)


def nowcast_observed(request):
    fields(request, NOWCAST_FIELDS, 'nowcast')
    meta = metadata(request, 'GF-M01', NOWCAST_VERSION)
    if request['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    validate_observed_releases(request)
    return {**nowcast(request), **meta}


def nowcast_observed_calendar(config):
    fields(config, 'calendarVersion nowcast', 'releaseCalendar')
    if config['calendarVersion'] != CALENDAR_VERSION:
        raise NumericalError('CALENDAR_VERSION', 'calendarVersion')
    forecast = nowcast_observed(config['nowcast'])
    if forecast.get('targetAlreadyReleasedAtOrigin'):
        raise NumericalError('TARGET_ALREADY_RELEASED', 'nowcast.origin')
    return {'calendarVersion': CALENDAR_VERSION, 'forecast': forecast}


def factor_nowcast_observed(request):
    fields(request, f'{NOWCAST_FIELDS} settings', 'factorBridge')
    meta = metadata(request, 'GF-M01', FACTOR_VERSION)
    if request['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    validate_observed_releases(request)
    # Only the factor entry point requires NumPy.
    from .macro_factor_bridge import factor_nowcast

    return {**factor_nowcast(request), **meta}
