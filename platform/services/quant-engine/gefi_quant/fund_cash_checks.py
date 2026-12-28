"""GF-M39 corrected plan checks: forecast error and plan reconciliation, version 1.1.0.

The 1.0.0 functions are called unchanged and keep their versions.
- fund_cash_forecast_error_110 refuses a supplied plan whose periods repeat, overlap or leave a gap. 1.0.0 scored one
  observation once per repeat and applied the look-ahead check only to the last one.
- fund_cash_reconciliation_110 also compares every field of the supplied plan with the plan recomputed from the config.
  1.0.0 compared totals only, so a wrong currency or a call moved between LPs could pass.
"""
from __future__ import annotations

from .cash import NumericalError, day
from .fund_cash import fund_cash_flow
from .fund_cash_scenarios import fund_cash_forecast_error
from .fund_cash_stress import fund_cash_reconciliation

FORECAST_VERSION = 'fund-cash-forecast-error-1.1.0'
RECONCILIATION_VERSION = 'fund-cash-reconciliation-1.1.0'
LISTED = 100


def fund_cash_forecast_error_110(c: dict) -> dict:
    out = {**fund_cash_forecast_error(c), 'modelVersion': FORECAST_VERSION}
    if out['computationStatus'] != 'blocked' and c['forecast']['kind'] == 'plan_output':
        end = None
        for period in c['forecast']['value']['periods']:
            start, previous, end = day(period['startDate'], 'forecast.periods'), end, day(period['endExclusive'], 'forecast.periods')
            if start >= end or previous not in (None, start):
                raise NumericalError('PERIOD_BOUNDARY', 'forecast.periods')
    return out


def _differences(expected, supplied, path):
    """Yield (path, kind) for each value that differs. True and 1 differ, as they do in JSON."""
    if isinstance(expected, dict) and isinstance(supplied, dict):
        for key in expected:
            if key in supplied:
                yield from _differences(expected[key], supplied[key], f'{path}.{key}' if path else key)
            else:
                yield f'{path}.{key}' if path else key, 'missing'
        for key in supplied:
            if key not in expected:
                yield f'{path}.{key}' if path else key, 'unexpected'
    elif isinstance(expected, list) and isinstance(supplied, list) and len(expected) == len(supplied):
        for i, (a, b) in enumerate(zip(expected, supplied)):
            yield from _differences(a, b, f'{path}[{i}]')
    elif type(expected) is not type(supplied) or expected != supplied:
        yield path, 'changed'


def fund_cash_reconciliation_110(c: dict) -> dict:
    out = {**fund_cash_reconciliation(c), 'modelVersion': RECONCILIATION_VERSION}
    if out['computationStatus'] == 'blocked':
        return out
    found = [{'field': path, 'difference': kind} for path, kind in _differences(fund_cash_flow(c['config']), c['plan'], '')]
    out['reconciliationStatus'] = 'failed' if found else out['reconciliation']['status']
    out['planComparison'] = {'method': 'every plan field compared with the plan recomputed from config',
                             'differenceCount': len(found), 'differences': found[:LISTED],
                             'omittedDifferenceCount': max(0, len(found) - LISTED)}
    return out
