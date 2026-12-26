"""GF-M29 growth-equity-sensitivity-1.0.0: change growth, margin or exit date one at a time.

growth-equity-exit-1.0.0 values three fixed scenarios that move every assumption together, so a difference between them
cannot be traced to one input. Each row here changes one input of one base case and keeps the rest. Valuation and returns
are the unchanged growth-equity-exit-1.0.0 and growth-equity-1.0.0 arithmetic.
"""
from datetime import timedelta
from fractions import Fraction

from .cash import NumericalError, day, integer, format_money
from .growth_equity_exit import PPM, _exit_case
from .reference_common import blocked, fields, metadata, nonnegative, ratio

VERSION = 'growth-equity-sensitivity-1.0.0'
CASE = 'revenueSteps ebitdaMarginPpm exitMultiple availableCashMinor grossDebtMinor otherDebtLikeClaimsMinor exitFeesMinor'
FACTORS = {'growthPerStepPpm': PPM, 'ebitdaMarginPpm': PPM, 'exitDateDays': 3650}


def _changed(case, factor, change):
    if factor == 'ebitdaMarginPpm':
        return {**case, factor: integer(case[factor] + change, -PPM, PPM, 'shifts.' + factor)}
    steps = [dict(s) for s in case['revenueSteps']]
    if factor == 'growthPerStepPpm':
        for step in steps:
            step[factor] = integer(step[factor] + change, -PPM, PPM, 'shifts.' + factor)
    else:
        # Only the exit moves: the final step keeps its growth, so the same proceeds arrive on another date.
        try:
            steps[-1]['asOfDate'] = (day(steps[-1]['asOfDate'], 'asOfDate') + timedelta(days=change)).isoformat()
        except OverflowError as error:
            raise NumericalError('DATE_RANGE', 'shifts.' + factor) from error
    return {**case, 'revenueSteps': steps}


def _outcome(result):
    deal, bridge = result['transaction'], result['bridge']
    return {'status': result['status'], 'exitDate': result['exitDate'], 'exitRevenueMinor': result['projection'][-1]['revenueMinor'],
            'exitEbitdaMinorExact': result['exitEbitdaMinorExact'],
            'signedEquityMinor': bridge['signedEquityMinor'] if bridge else None,
            'investorExitProceedsMinor': deal['investorExitProceedsMinor'] if deal else None,
            'investorMoic': deal['investorMoic'] if deal else None, 'investorIrr': deal['investorIrr'] if deal else None}


def _moic(outcome):
    value = outcome['investorMoic']
    return None if value is None else Fraction(int(value['numerator']), int(value['denominator']))


def growth_equity_sensitivity(c):
    fields(c, 'entry openingRevenueMinor case shifts requestedAssurance', 'growthEquitySensitivity')
    meta = metadata(c, 'GF-M29', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    entry, case = c['entry'], c['case']
    if not isinstance(entry, dict) or {'exitDate', 'exitEquityProceedsMinor'} & entry.keys():
        raise NumericalError('EXIT_ASSUMPTIONS_MUST_BE_SCOPED_TO_CASE', 'entry')
    fields(case, CASE, 'case')
    fields(c['shifts'], ' '.join(FACTORS), 'shifts')
    revenue = nonnegative(c['openingRevenueMinor'], 'openingRevenueMinor')
    format_money('0', entry.get('currency'), entry.get('minorDigits'))
    # The exit producer reads a scenario weight; one case carries the whole weight and it affects no value.
    value = lambda changed: _outcome(_exit_case(entry, revenue, {**changed, 'weightPpm': PPM}))
    base = value(case)
    grids = {}
    for factor, limit in FACTORS.items():
        shifts = c['shifts'][factor]
        if not isinstance(shifts, list) or not 1 <= len(shifts) <= 21:
            raise NumericalError('SENSITIVITY_GRID_LIMIT', 'shifts.' + factor)
        shifts = [integer(s, -limit, limit, 'shifts.' + factor) for s in shifts]
        if shifts != sorted(set(shifts)) or 0 in shifts:
            raise NumericalError('SENSITIVITY_GRID_ORDER', 'shifts.' + factor)
        rows = []
        for change in shifts:
            row = value(_changed(case, factor, change))
            both = _moic(base) is not None and _moic(row) is not None
            rows.append({'change': change, **row, 'moicChangeFromBase': ratio(_moic(row) - _moic(base)) if both else None})
        grids[factor] = rows
    return {**meta, 'currency': entry['currency'], 'minorDigits': entry['minorDigits'], 'computationStatus': 'computed_provisional',
            'base': base, 'oneFactorChanges': grids, 'interaction': 'not_measured_one_input_changes_at_a_time',
            'permittedUse': 'caller_supplied_conditional_valuation_sensitivity'}
