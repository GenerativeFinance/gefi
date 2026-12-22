"""GF-M05 holdout evaluation commodity-flows-evaluation-1.1.0: the time holdout starts after the registered cutoff.

commodity-flows-evaluation-1.0.0 (`gefi_quant.commodity_flows.evaluate_flows`, left byte-for-byte unchanged because
`declarations/commodity-flow-interface-1.0.0.json` pins that file) requires `registration.informationCutoff` and parses
it, but never compares it with the holdout. A registration whose information cutoff lies inside or after the time
holdout (`holdout.fromWeek`) was therefore accepted, and weeks the registrant could already see were scored as held out.

1.1.0 is 1.0.0 with one added refusal: the first time-holdout ISO week must begin (Monday 00:00 UTC) strictly after the
registered information cutoff, else `TIME_HOLDOUT_BEFORE_CUTOFF` on `holdout.fromWeek`. A `fromWeek` that is not a real
ISO week (for example W53 of a 52-week year) is refused as `INVALID_WEEK`. All other validation, the order of 1.0.0's
refusals and every number are 1.0.0's; only `evaluationVersion` differs.

Held-out ports are not bound by the cutoff here: whether a port holdout may include weeks before the cutoff is an open
owner decision, recorded in the pull request, and 1.1.0 neither allows nor refuses more than 1.0.0 for those rows.
"""
from datetime import date, datetime, timezone

from .cash import NumericalError
from .commodity_flows import evaluate_flows as evaluate_flows_100
from .forecast_common import utc

EVALUATION_VERSION = 'commodity-flows-evaluation-1.1.0'
PREVIOUS_EVALUATION_VERSION = 'commodity-flows-evaluation-1.0.0'


def week_start(value, field):
    year, week = int(value[:4]), int(value[6:])
    try:
        return datetime.combine(date.fromisocalendar(year, week, 1), datetime.min.time(), timezone.utc)
    except ValueError as error:
        raise NumericalError('INVALID_WEEK', field) from error


def evaluate_flows(c):
    """1.0.0's holdout evaluation, refused when the time holdout does not start after the information cutoff."""
    result = evaluate_flows_100(c)  # every 1.0.0 refusal keeps its precedence
    if result['evaluationVersion'] != PREVIOUS_EVALUATION_VERSION:
        raise NumericalError('EVALUATION_VERSION_DRIFT', 'evaluationVersion')
    cutoff = utc(c['registration']['informationCutoff'], 'registration.informationCutoff')
    if week_start(c['holdout']['fromWeek'], 'holdout.fromWeek') <= cutoff:
        raise NumericalError('TIME_HOLDOUT_BEFORE_CUTOFF', 'holdout.fromWeek')
    return {**result, 'evaluationVersion': EVALUATION_VERSION}
