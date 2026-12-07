"""Calendar-validated JSON interface to the unchanged observed-flow calculation."""
from datetime import date

from .cash import NumericalError
from .commodity_flows import estimate_flows_v1_1, iso_week
from .forecast_common import rows
from .reference_common import blocked, fields, metadata, ratio

VERSION = "commodity-flow-interface-1.0.0"


def _week(value, field):
    iso_week(value, field)
    try:
        date.fromisocalendar(int(value[:4]), int(value[6:]), 1)
    except ValueError as error:
        raise NumericalError("INVALID_WEEK", field) from error
    return value


def estimate_observed_flows(config):
    """Reject invalid/duplicate periods and preserve exact JSON-safe voyage quantities."""
    fields(config, "asOf canonicalUnits conversions corridors observations coverage weeks minCoverage "
           "overlapToleranceHours requestedAssurance", "flows")
    meta = metadata(config, "GF-M05", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)
    seen = set()
    for index, value in enumerate(rows(config["weeks"], "weeks", 520, 1)):
        week = _week(value, f"weeks.{index}")
        if week in seen:
            raise NumericalError("DUPLICATE_WEEK", f"weeks.{index}")
        seen.add(week)
    for index, value in enumerate(rows(config["coverage"], "coverage", 52000)):
        fields(value, "corridorId week fraction", f"coverage.{index}")
        _week(value["week"], f"coverage.{index}.week")
    result = estimate_flows_v1_1(config)
    # The underlying calculation returns exact Fraction objects here. Do not
    # coerce them through float or borrow the rounded cell-display strings.
    result["voyages"] = [dict(voyage, quantity=ratio(voyage["quantity"]),
                              relativeError=ratio(voyage["relativeError"]))
                         for voyage in result["voyages"]]
    return {**result, **meta}
