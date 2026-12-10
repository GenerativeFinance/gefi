"""Validate a same-geography, pre-release calendar before publishing a nowcast."""

from .cash import NumericalError
from .forecast_common import rows
from .macro_nowcast import nowcast
from .reference_common import fields, identity

VERSION = "macro-release-calendar-1.0.0"


def nowcast_release_calendar(config):
    fields(config, "calendarVersion nowcast", "releaseCalendar")
    if config["calendarVersion"] != VERSION:
        raise NumericalError("CALENDAR_VERSION", "calendarVersion")
    request = config["nowcast"]
    fields(request, "target indicators releases origin previousOrigin targetPeriod trainingPeriods intervalLevel requestedAssurance", "nowcast")
    target = request["target"]
    fields(target, "id kind geography transform annualisationFactor compounding unit", "nowcast.target")
    geography = identity(target["geography"], "nowcast.target.geography")
    for index, release in enumerate(rows(request["releases"], "nowcast.releases", 5000, 1)):
        path = f"nowcast.releases.{index}"
        fields(release, "seriesId geography period value publishedAt vintage", path)
        if identity(release["geography"], f"{path}.geography") != geography:
            raise NumericalError("GEOGRAPHY_MISMATCH", f"{path}.geography")
    forecast = nowcast(request)
    if forecast.get("targetAlreadyReleasedAtOrigin"):
        raise NumericalError("TARGET_ALREADY_RELEASED", "nowcast.origin")
    return {"calendarVersion": VERSION, "forecast": forecast}
