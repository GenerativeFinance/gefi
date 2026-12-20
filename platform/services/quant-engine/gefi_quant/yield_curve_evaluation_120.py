"""GF-M04 rolling-origin evaluation yield-curve-evaluation-1.2.0: the registered information cutoff is enforced.

yield-curve-evaluation-1.1.0 (`gefi_quant.yield_curve.rolling_forecast`, left byte-for-byte unchanged because
`declarations/yield-curve-1.0.0.json` pins that file) requires `registration.informationCutoff` and parses it, but never
compares it with the curves it scores. A registration whose cutoff lies at or after a scored origin's publication time
was therefore accepted, and the origin was scored as if it were held out.

1.2.0 is 1.1.0 with one added refusal, mirroring `macro_nowcast` (`HOLDOUT_BEFORE_CUTOFF`): every scored forecast origin
(curves[minHistory - 1 .. len - horizonMonths - 1]) must have been published strictly after the registered information
cutoff. All other validation, ordering of refusals and every number are 1.1.0's; only `evaluationVersion` differs.
"""
from .cash import NumericalError
from .forecast_common import utc
from .reference_common import integer
from .yield_curve import parse_curve, rolling_forecast as rolling_forecast_110

EVALUATION_VERSION = 'yield-curve-evaluation-1.2.0'
PREVIOUS_EVALUATION_VERSION = 'yield-curve-evaluation-1.1.0'


def scored_origin_indices(c):
    """Indices of the curves 1.1.0 scores as forecast origins."""
    h = integer(c['horizonMonths'], 1, 120, 'horizonMonths')
    minimum = integer(c['minHistory'], 2, 600, 'minHistory')
    return range(minimum - 1, len(c['curves']) - h)


def rolling_forecast(c):
    """1.1.0's rolling-origin evaluation, refused when a scored origin is not after the information cutoff."""
    result = rolling_forecast_110(c)  # every 1.1.0 refusal keeps its precedence
    if result['evaluationVersion'] != PREVIOUS_EVALUATION_VERSION:
        raise NumericalError('EVALUATION_VERSION_DRIFT', 'evaluationVersion')
    cutoff = utc(c['registration']['informationCutoff'], 'registration.informationCutoff')
    for i in scored_origin_indices(c):
        if parse_curve(c['curves'][i], f'curves.{i}')['asOf'] <= cutoff:
            raise NumericalError('HOLDOUT_BEFORE_CUTOFF', f'curves.{i}.asOf')
    return {**result, 'evaluationVersion': EVALUATION_VERSION}
