"""GF-M69 value and low-volatility screens, version 1.1.0 (#1238).

Version 1.0.0 uses the last price of a security however old it is. Here the
caller gives a maximum price age. Older prices are still used, and the
security and the result are marked stale (owner decision of 24 December 2026).

Version 1.0.0 also goes on compounding after a rule has lost all capital, which
a loss of 100% with trading costs allows. Here the cumulative returns of a rule
end with the first period that loses all capital, and the result says so (#1236).
Everything else is version 1.0.0, which stays unchanged.

Age is counted in calendar days from the last price up to the screen date.
"""
from fractions import Fraction
from math import prod

from .cash import NumericalError, day, integer
from .reference_common import blocked, fields, metadata, ratio
from .value_low_vol import MODEL, VERSION as VERSION_100
from .value_low_vol import compare_screen_history as compare_100, value_low_vol_screen as screen_100

VERSION = 'value-low-vol-1.1.0'
MAX_AGE_DAYS = 3660
WARNING = 'stale_source_observation'
FIELDS = ('asOf currency priceBasis maxFilingAgeDays returnFrequency annualisationPeriods lookbackReturns '
          'volatilitySource impliedVolatility selectionFraction securities requestedAssurance')


def value_low_vol_screen(c):
    fields(c, FIELDS + ' maxPriceAgeDays', 'valueLowVol')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    limit = integer(c['maxPriceAgeDays'], 0, MAX_AGE_DAYS, 'maxPriceAgeDays')
    result = screen_100({key: c[key] for key in FIELDS.split()})
    as_of, rows, stale = day(c['asOf'], 'asOf'), [], []
    for row, security in zip(result['securities'], c['securities']):
        dates = [p['date'] for p in security['closes'] if day(p['date'], 'close.date') <= as_of]
        age = (as_of - day(dates[-1], 'close.date')).days if dates else None
        status = 'no_price' if age is None else 'stale' if age > limit else 'fresh'
        rows.append({**row, 'priceFreshness': {'status': status, 'newestPrice': dates[-1] if dates else None, 'ageDays': age}})
        if status == 'stale':
            stale.append(row['id'])
    return {**result, **meta, 'policy': {**result['policy'], 'maxPriceAgeDays': limit}, 'securities': rows,
            'staleSecurities': sorted(stale), 'warnings': [WARNING] if stale else []}


def _until_loss(rule, periods, aggregate):
    """The aggregate of a rule, with cumulative returns up to its first loss of all capital."""
    def compounded(key):
        values = [p['rules'][rule][key] for p in used]
        return ratio(prod(1 + Fraction(int(v['numerator']), int(v['denominator'])) for v in values) - 1)

    used = []
    for period in periods:
        used.append(period)
        net = period['rules'][rule]['costAdjustedReturn']
        if net is None:
            break
        if int(net['numerator']) <= -int(net['denominator']):
            return {**aggregate, 'cumulativeGrossReturn': compounded('grossReturn'),
                    'cumulativeCostAdjustedReturn': compounded('costAdjustedReturn'), 'cumulativeStatus': 'capital_exhausted',
                    'capitalExhaustion': {'screenAsOf': period['asOf'], 'endDate': period['endDate'], 'costAdjustedReturn': net,
                                          'periodsNotCompounded': len(periods) - len(used)}}
    return {**aggregate, 'capitalExhaustion': None}


def compare_screen_history(c):
    """Compare screens of version 1.1.0, and name the screens that used a stale price."""
    fields(c, 'screens forwardReturns costRate requestedAssurance', 'screenHistory')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    screens = c['screens']
    if not isinstance(screens, list) or any(not isinstance(s, dict) or s.get('modelVersion') != VERSION for s in screens):
        raise NumericalError('SCREEN_RESULT', 'screens')
    result = compare_100({**c, 'screens': [{**s, 'modelVersion': VERSION_100} for s in screens]})
    stale = [s['asOf'] for s in screens if s['staleSecurities']]
    aggregate = {rule: _until_loss(rule, result['periods'], row) for rule, row in result['aggregate'].items()}
    policy = {**result['policy'], 'cumulative': 'compounded up to the first period that loses all capital; '
                                                'null if a period before that has no return'}
    return {**result, **meta, 'policy': policy, 'aggregate': aggregate, 'staleScreens': stale, 'warnings': [WARNING] if stale else []}
