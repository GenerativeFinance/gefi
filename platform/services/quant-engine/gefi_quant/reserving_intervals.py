"""Bounded GF-M92 intervals for annual paid triangles with a 48-month target."""
from datetime import date

from .cash import NumericalError, amount, checked, day, format_money, integer
from .reference_common import blocked, fields, metadata

VERSION = 'reserving-intervals-1.0.0'
MINIMUM_COHORTS = 12


def reserve_interval(c):
    fields(c, 'currency minorDigits method targetAccidentYear maturityMonths valuationDate outstandingMinor calibration requestedAssurance',
           'reserveInterval')
    meta = metadata(c, 'GF-M92', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    format_money('0', c['currency'], c['minorDigits'])
    valuation = day(c['valuationDate'], 'valuationDate')
    target = integer(c['targetAccidentYear'], 1900, 9996, 'targetAccidentYear')
    maturity = integer(c['maturityMonths'], 12, 36, 'maturityMonths')
    if maturity % 12 or valuation != date(target + maturity // 12 - 1, 12, 31):
        raise NumericalError('INVALID_INTERVAL_MATURITY', 'valuationDate')
    if c['method'] not in ('chain_ladder', 'bornhuetter_ferguson'):
        raise NumericalError('RESERVING_POLICY', 'method')
    point = amount(c['outstandingMinor'], 'outstandingMinor')
    calibration = c['calibration']
    if not isinstance(calibration, list) or len(calibration) > 50:
        raise NumericalError('CALIBRATION_LIMIT', 'calibration')
    years, errors = set(), []
    for row in calibration:
        fields(row, 'accidentYear maturityMonths method resolvedDate signedErrorMinor', 'calibration')
        year = integer(row['accidentYear'], 1900, 9996, 'calibration.accidentYear')
        resolved = day(row['resolvedDate'], 'calibration.resolvedDate')
        if (year >= target or year in years or row['method'] != c['method'] or row['maturityMonths'] != maturity
                or resolved != date(year + 3, 12, 31) or resolved > valuation):
            raise NumericalError('CALIBRATION_CONTEXT', 'calibration')
        years.add(year)
        errors.append(abs(amount(row['signedErrorMinor'], 'calibration.signedErrorMinor')))
    count = len(errors)
    rank = ((count + 1) * 9 + 9) // 10
    identity = {**meta, 'currency': c['currency'], 'minorDigits': c['minorDigits'], 'method': c['method'],
                'targetAccidentYear': target, 'maturityMonths': maturity, 'targetDevelopmentMonths': 48,
                'valuationDate': c['valuationDate'], 'nominalCoverage': '0.90', 'calibrationCount': count,
                'outstandingMinor': c['outstandingMinor']}
    if count < MINIMUM_COHORTS or rank > count:
        return {**identity, 'computationStatus': 'unavailable', 'reason': 'insufficient_resolved_cohorts',
                'lowerMinor': None, 'upperMinor': None, 'widthMinor': None}
    radius = sorted(errors)[rank - 1]
    return {**identity, 'computationStatus': 'computed_provisional', 'orderStatisticRank': rank,
            'lowerMinor': str(checked(point - radius)), 'upperMinor': str(checked(point + radius)),
            'widthMinor': str(checked(2 * radius))}
