"""GF-M14 slice 2: declared corridor business-day calendars, cut-off rollover and value dates.

Recommendation only: no payment is authorised, initiated or transmitted. Each corridor declares a
sending and a receiving calendar (fixed UTC offset, weekend days, holidays, coverage window), a sender
cut-off, an opening time, a settlement lag in joint business days and a receiver credit time. An
instruction after the cut-off or on a non-business day rolls to the next sender business day; the
consequence for any attached FX quote (valid / expires before execution -> requote required) is
reported explicitly. A replay evaluation compares predicted with observed arrival (exact lateness
distribution, on-time rate by corridor) against a declared no-rollover baseline. Slice 1
(`payment-router-1.0.0`) is unchanged; its UTC timestamp parser and formatter are reused.
"""
from datetime import datetime, timedelta
from fractions import Fraction as F
import re
from .reference_common import fields, identity, ratio, metadata, blocked, integer, NumericalError
from .cash import day
from .payment_router import instant, _text

VERSION = 'payment-calendar-1.0.0'
MODEL = 'GF-M14'
BASELINES = ('no_rollover',)
MAX_COVERAGE_DAYS = 3660
CALENDAR_FIELDS = 'calendarId version utcOffsetMinutes weekendDays holidays coverageStart coverageEnd'
CORRIDOR_FIELDS = ('corridorId sendCalendarId receiveCalendarId cutoffLocalTime openingLocalTime '
                   'settlementBusinessDays creditLocalTime')
UNITS = {'instants': 'UTC instants YYYY-MM-DDTHH:MM:SSZ', 'localTimes': 'HH:MM wall-clock time at the calendar\'s '
         'declared fixed UTC offset', 'localInstants': 'YYYY-MM-DDTHH:MM:SS+HH:MM at the declared offset',
         'dates': 'ISO calendar dates YYYY-MM-DD (local to the stated calendar)', 'utcOffset': 'integer minutes east of UTC',
         'settlementLag': 'integer joint business days', 'lateness': 'integer seconds, observed - predicted (positive = late)',
         'quoteRemaining': 'integer seconds from execution to quote expiry', 'rates': 'exact {numerator, denominator} ratios'}
RULES = {
    'calendar': 'a date is a business day of a calendar iff its ISO weekday is not a declared weekend day and it is not '
                'a declared holiday; dates outside [coverageStart, coverageEnd] are unknown, never assumed business days',
    'localTime': 'local = UTC + utcOffsetMinutes (fixed offset; no DST or tz database)',
    'cutoff': 'request local date is a sender business day and local time <= cutoffLocalTime -> same-day processing; '
              'otherwise rollover to the next sender business day strictly after the local request date',
    'rolloverReasons': 'non_business_day if the local request date is not a sender business day, else after_cutoff',
    'execution': 'same day: max(request, opening on that date); rolled: openingLocalTime on the processing date',
    'valueDate': 'joint business day = business day in both send and receive calendars; lag 0 -> first joint business '
                 'day on or after the processing date; lag N > 0 -> N-th joint business day strictly after it',
    'creditTime': 'predicted arrival = valueDate at creditLocalTime (receive offset); if that is before execution the '
                  'value date moves to the next joint business day (credit_time_passed), repeated until not before',
    'quote': 'quotedAt > requestTime -> withheld_after_request; requestTime >= expiresAt -> expired_at_request; '
             'execution >= expiresAt -> expires_before_execution (requote_required); else valid_at_execution',
    'quoteRolloverConsequence': 'rolloverCausesExpiry = quote valid at the no-rollover execution (request time) but '
                                'expires before the rolled execution',
    'coverage': 'any date needed beyond a calendar coverage window -> status calendar_coverage_exceeded, no prediction',
    'noRolloverBaseline': 'processing date = sender local request date and execution = request time regardless of '
                          'cut-off or non-business day; value-date and credit-time rules identical',
    'onTime': 'lateness <= declared onTimeToleranceSeconds',
    'ordering': 'calendars, corridors and payments by id; lateness distribution by seconds ascending'}
LIMITATIONS = ['Recommendation only: no payment is authorised, initiated or transmitted.',
               'Calendars, offsets, cut-offs, lags and credit times are caller-declared and not verified.',
               'Fixed UTC offsets only: daylight-saving transitions are not modelled; declare the offset in force.',
               'Joint business days use only the two declared corridor calendars; no intermediary or currency '
               'settlement calendars beyond those declared.',
               'Predicted arrival is a declared-rule schedule, not a settlement guarantee or a delay prediction.']


class _Coverage(Exception):
    def __init__(self, calendar_id, value):
        super().__init__(calendar_id)
        self.calendar_id, self.value = calendar_id, value


def _err(code, field):
    raise NumericalError(code, field)


def _clock(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'([01][0-9]|2[0-3]):[0-5][0-9]', value):
        _err('INVALID_TIME', field)
    return int(value[:2]) * 60 + int(value[3:])


def _calendar(c, i):
    f = f'calendars[{i}]'
    fields(c, CALENDAR_FIELDS, f)
    start, end = day(c['coverageStart'], f + '.coverageStart'), day(c['coverageEnd'], f + '.coverageEnd')
    if end < start or (end - start).days > MAX_COVERAGE_DAYS:
        _err('COVERAGE_WINDOW', f)
    weekend = c['weekendDays']
    if not isinstance(weekend, list) or len(weekend) > 6 or any(type(w) is not int or not 1 <= w <= 7 for w in weekend):
        _err('WEEKEND_POLICY', f + '.weekendDays')
    if len(set(weekend)) != len(weekend):
        _err('WEEKEND_POLICY', f + '.weekendDays')
    if not isinstance(c['holidays'], list) or len(c['holidays']) > 2000:
        _err('HOLIDAY_COUNT', f + '.holidays')
    holidays = [day(h, f + '.holidays') for h in c['holidays']]
    if len(set(holidays)) != len(holidays):
        _err('DUPLICATE_HOLIDAY', f + '.holidays')
    if any(not start <= h <= end for h in holidays):
        _err('HOLIDAY_OUTSIDE_COVERAGE', f + '.holidays')
    return {'calendarId': identity(c['calendarId'], f + '.calendarId'), 'version': identity(c['version'], f + '.version'),
            'offset': integer(c['utcOffsetMinutes'], -720, 840, f + '.utcOffsetMinutes'), 'weekend': set(weekend),
            'holidays': set(holidays), 'start': start, 'end': end}


def _corridor(c, i, calendars):
    f = f'corridors[{i}]'
    fields(c, CORRIDOR_FIELDS, f)
    for k in ('sendCalendarId', 'receiveCalendarId'):
        if c[k] not in calendars:
            _err('UNKNOWN_CALENDAR', f + '.' + k)
    out = {'corridorId': identity(c['corridorId'], f + '.corridorId'), 'send': calendars[c['sendCalendarId']],
           'receive': calendars[c['receiveCalendarId']], 'cutoff': _clock(c['cutoffLocalTime'], f + '.cutoffLocalTime'),
           'opening': _clock(c['openingLocalTime'], f + '.openingLocalTime'),
           'lag': integer(c['settlementBusinessDays'], 0, 30, f + '.settlementBusinessDays'),
           'credit': _clock(c['creditLocalTime'], f + '.creditLocalTime'),
           'text': {k: c[k] for k in ('cutoffLocalTime', 'openingLocalTime', 'creditLocalTime')}}
    if out['opening'] > out['cutoff']:
        _err('OPENING_AFTER_CUTOFF', f + '.openingLocalTime')
    return out


def _payment(p, i, corridors):
    f = f'payments[{i}]'
    fields(p, 'paymentId corridorId requestTime quote', f)
    if p['corridorId'] not in corridors:
        _err('UNKNOWN_CORRIDOR', f + '.corridorId')
    out = {'paymentId': identity(p['paymentId'], f + '.paymentId'), 'corridor': corridors[p['corridorId']],
           'request': instant(p['requestTime'], f + '.requestTime'), 'quote': None}
    q = p['quote']
    if q is not None:
        fields(q, 'quoteId quotedAt expiresAt', f + '.quote')
        quoted, expires = instant(q['quotedAt'], f + '.quote.quotedAt'), instant(q['expiresAt'], f + '.quote.expiresAt')
        if expires <= quoted:
            _err('QUOTE_WINDOW', f + '.quote')
        out['quote'] = {'quoteId': identity(q['quoteId'], f + '.quote.quoteId'), 'quoted': quoted, 'expires': expires}
    return out


def _config(c):
    fields(c, 'calendars corridors payments requestedAssurance', 'paymentCalendar')
    if not isinstance(c['calendars'], list) or not 1 <= len(c['calendars']) <= 50:
        _err('CALENDAR_COUNT', 'calendars')
    cals = [_calendar(x, i) for i, x in enumerate(c['calendars'])]
    calendars = {x['calendarId']: x for x in cals}
    if len(calendars) != len(cals):
        _err('DUPLICATE_CALENDAR_ID', 'calendars.calendarId')
    if not isinstance(c['corridors'], list) or not 1 <= len(c['corridors']) <= 100:
        _err('CORRIDOR_COUNT', 'corridors')
    cors = [_corridor(x, i, calendars) for i, x in enumerate(c['corridors'])]
    corridors = {x['corridorId']: x for x in cors}
    if len(corridors) != len(cors):
        _err('DUPLICATE_CORRIDOR_ID', 'corridors.corridorId')
    if not isinstance(c['payments'], list) or not 1 <= len(c['payments']) <= 1000:
        _err('PAYMENT_COUNT', 'payments')
    pays = [_payment(x, i, corridors) for i, x in enumerate(c['payments'])]
    if len({p['paymentId'] for p in pays}) != len(pays):
        _err('DUPLICATE_PAYMENT_ID', 'payments.paymentId')
    return {'calendars': calendars, 'corridors': corridors, 'payments': sorted(pays, key=lambda p: p['paymentId'])}


def is_business(cal, d):
    if not cal['start'] <= d <= cal['end']:
        raise _Coverage(cal['calendarId'], d)
    return d.isoweekday() not in cal['weekend'] and d not in cal['holidays']


def _joint(cor, d):
    return is_business(cor['send'], d) & is_business(cor['receive'], d)


def _local(t, cal):
    return t + timedelta(minutes=cal['offset'])


def _utc(d, minutes, cal):
    return datetime(d.year, d.month, d.day) + timedelta(minutes=minutes - cal['offset'])


def _local_text(t, cal):
    off = cal['offset']
    return _local(t, cal).strftime('%Y-%m-%dT%H:%M:%S') + f"{'-' if off < 0 else '+'}{abs(off) // 60:02d}:{abs(off) % 60:02d}"


def _value(cor, processing, execution):
    """Value date and predicted arrival from a processing date (sender-local) and execution instant."""
    d, adjustments = processing, []
    if cor['lag'] == 0:
        while not _joint(cor, d):
            d += timedelta(days=1)
    else:
        n = 0
        while n < cor['lag']:
            d += timedelta(days=1)
            n += _joint(cor, d)
    arrival = _utc(d, cor['credit'], cor['receive'])
    while arrival < execution:
        adjustments.append(d.isoformat())
        d += timedelta(days=1)
        while not _joint(cor, d):
            d += timedelta(days=1)
        arrival = _utc(d, cor['credit'], cor['receive'])
    return d, arrival, adjustments


def _quote(q, request, execution, baseline_execution):
    if q is None:
        return {'status': 'no_quote_declared', 'consequence': None}
    out = {'quoteId': q['quoteId'], 'quotedAt': _text(q['quoted']), 'expiresAt': _text(q['expires'])}
    if q['quoted'] > request:
        return {**out, 'status': 'withheld_after_request', 'consequence': 'no_usable_quote_at_request'}
    if request >= q['expires']:
        return {**out, 'status': 'expired_at_request', 'consequence': 'requote_required', 'rolloverCausesExpiry': False}
    rollover_expiry = baseline_execution < q['expires'] <= execution
    if execution >= q['expires']:
        return {**out, 'status': 'expires_before_execution', 'consequence': 'requote_required',
                'rolloverCausesExpiry': rollover_expiry}
    return {**out, 'status': 'valid_at_execution', 'consequence': None, 'rolloverCausesExpiry': False,
            'secondsRemainingAtExecution': int((q['expires'] - execution).total_seconds())}


def _schedule(p):
    cor = p['corridor']
    send, request = cor['send'], p['request']
    local = _local(request, send)
    local_date, seconds = local.date(), local.hour * 3600 + local.minute * 60 + local.second
    try:
        same_day = is_business(send, local_date)
        reasons, skipped = [], []
        if same_day and seconds <= cor['cutoff'] * 60:
            processing = local_date
            execution = max(request, _utc(local_date, cor['opening'], send))
        else:
            reasons.append('after_cutoff' if same_day else 'non_business_day')
            processing = local_date + timedelta(days=1)
            while not is_business(send, processing):
                skipped.append(processing.isoformat())
                processing += timedelta(days=1)
            execution = _utc(processing, cor['opening'], send)
        value, arrival, adjust = _value(cor, processing, execution)
        b_value, b_arrival, b_adjust = _value(cor, local_date, request)
    except _Coverage as gap:
        return {'paymentId': p['paymentId'], 'corridorId': cor['corridorId'], 'requestTime': _text(request),
                'status': 'calendar_coverage_exceeded',
                'coverageGap': {'calendarId': gap.calendar_id, 'date': gap.value.isoformat()}}
    same_day_cutoff = _utc(local_date, cor['cutoff'], send) if same_day else None
    return {'paymentId': p['paymentId'], 'corridorId': cor['corridorId'], 'status': 'scheduled',
            'requestTime': _text(request), 'requestLocalTime': _local_text(request, send),
            'sameDayCutoffUtc': _text(same_day_cutoff) if same_day_cutoff else None,
            'rolled': bool(reasons), 'rolloverReasons': reasons, 'skippedNonBusinessDates': skipped,
            'processingDate': processing.isoformat(), 'executionTime': _text(execution),
            'executionLocalTime': _local_text(execution, send), 'valueDate': value.isoformat(),
            'creditTimePassedDates': adjust, 'predictedArrival': _text(arrival),
            'predictedArrivalLocal': _local_text(arrival, cor['receive']),
            'quote': _quote(p['quote'], request, execution, request),
            'noRolloverBaseline': {'processingDate': local_date.isoformat(), 'executionTime': _text(request),
                                   'valueDate': b_value.isoformat(), 'creditTimePassedDates': b_adjust,
                                   'predictedArrival': _text(b_arrival)},
            '_arrival': arrival, '_baseline': b_arrival}


def _clean(r):
    return {k: v for k, v in r.items() if not k.startswith('_')}


def _describe(cfg):
    return {'calendars': [{'calendarId': k, 'version': v['version'], 'utcOffsetMinutes': v['offset'],
                           'weekendDays': sorted(v['weekend']), 'holidayCount': len(v['holidays']),
                           'coverageStart': v['start'].isoformat(), 'coverageEnd': v['end'].isoformat()}
                          for k, v in sorted(cfg['calendars'].items())],
            'corridors': [{'corridorId': k, 'sendCalendarId': v['send']['calendarId'],
                           'receiveCalendarId': v['receive']['calendarId'], **v['text'],
                           'settlementBusinessDays': v['lag']} for k, v in sorted(cfg['corridors'].items())]}


def schedule_payments(c):
    """Cut-off rollover, execution instant, value date, predicted arrival and quote consequences per payment."""
    fields(c, 'calendars corridors payments requestedAssurance', 'paymentCalendar')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    cfg = _config(c)
    rows = [_schedule(p) for p in cfg['payments']]
    return {**meta, 'computationStatus': 'computed_provisional', 'paymentInitiation': 'not_supported_recommendation_only',
            'units': dict(UNITS), 'rules': dict(RULES), **_describe(cfg), 'payments': [_clean(r) for r in rows],
            'counts': {'payments': len(rows), 'scheduled': sum(r['status'] == 'scheduled' for r in rows),
                       'coverageExceeded': sum(r['status'] != 'scheduled' for r in rows),
                       'rolled': sum(r.get('rolled', False) for r in rows),
                       'requoteRequired': sum(r.get('quote', {}).get('consequence') == 'requote_required' for r in rows),
                       'rolloverCausesExpiry': sum(r.get('quote', {}).get('rolloverCausesExpiry', False) for r in rows)},
            'limitations': list(LIMITATIONS)}


def _median(values):
    s, n = sorted(values), len(values)
    return F(s[n // 2]) if n % 2 else F(s[n // 2 - 1] + s[n // 2], 2)


def _stats(values, tolerance):
    if not values:
        return {'observed': 0, 'onTime': 0, 'onTimeRate': None, 'latenessSeconds': [], 'distribution': [],
                'minSeconds': None, 'maxSeconds': None, 'medianSeconds': None, 'meanSeconds': None,
                'meanAbsoluteSeconds': None, '_rate': None, '_mae': None}
    on_time = sum(v <= tolerance for v in values)
    counts = {}
    for v in values:
        counts[v] = counts.get(v, 0) + 1
    mae = F(sum(abs(v) for v in values), len(values))
    return {'observed': len(values), 'onTime': on_time, 'onTimeRate': ratio(F(on_time, len(values))),
            'latenessSeconds': sorted(values), 'distribution': [{'seconds': k, 'count': counts[k]} for k in sorted(counts)],
            'minSeconds': min(values), 'maxSeconds': max(values), 'medianSeconds': ratio(_median(values)),
            'meanSeconds': ratio(F(sum(values), len(values))), 'meanAbsoluteSeconds': ratio(mae),
            '_rate': F(on_time, len(values)), '_mae': mae}


def _compare(m, b):
    out = {'onTimeRate': None, 'meanAbsoluteSeconds': None}
    if m['_rate'] is not None:
        out = {'onTimeRate': ratio(m['_rate'] - b['_rate']), 'meanAbsoluteSeconds': ratio(m['_mae'] - b['_mae'])}
    for s in (m, b):
        s.pop('_rate'), s.pop('_mae')
    return out


def evaluate_arrivals(c):
    """Replay: predicted vs observed arrival per corridor, model (rollover) vs the declared no-rollover baseline."""
    fields(c, 'schedule observations onTimeToleranceSeconds baseline requestedAssurance', 'evaluateArrivals')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if c['baseline'] not in BASELINES:
        _err('BASELINE_POLICY', 'baseline')
    tolerance = integer(c['onTimeToleranceSeconds'], 0, 7 * 86400, 'onTimeToleranceSeconds')
    if not isinstance(c['schedule'], dict) or c['schedule'].get('requestedAssurance') != 'none':
        _err('ASSURANCE_POLICY', 'schedule.requestedAssurance')
    cfg = _config(c['schedule'])
    ids = {p['paymentId'] for p in cfg['payments']}
    if not isinstance(c['observations'], list) or len(c['observations']) > 1000:
        _err('OBSERVATION_COUNT', 'observations')
    observed = {}
    for i, o in enumerate(c['observations']):
        f = f'observations[{i}]'
        fields(o, 'paymentId observedArrival', f)
        if o['paymentId'] not in ids:
            _err('OBSERVATION_UNKNOWN_PAYMENT', f + '.paymentId')
        if o['paymentId'] in observed:
            _err('DUPLICATE_OBSERVATION', f + '.paymentId')
        observed[o['paymentId']] = instant(o['observedArrival'], f + '.observedArrival')
    rows, groups = [], {}
    for p in cfg['payments']:
        s = _schedule(p)
        row = {'paymentId': p['paymentId'], 'corridorId': s['corridorId'], 'status': s['status'],
               'observedArrival': _text(observed[p['paymentId']]) if p['paymentId'] in observed else None,
               'predictedArrival': s.get('predictedArrival'),
               'baselinePredictedArrival': s['noRolloverBaseline']['predictedArrival'] if s['status'] == 'scheduled' else None,
               'rolled': s.get('rolled'), 'latenessSeconds': None, 'baselineLatenessSeconds': None}
        g = groups.setdefault(s['corridorId'], {'payments': 0, 'unobserved': 0, 'notPredicted': 0, 'model': [], 'baseline': []})
        g['payments'] += 1
        if s['status'] != 'scheduled':
            g['notPredicted'] += 1
        elif row['observedArrival'] is None:
            g['unobserved'] += 1
        else:
            obs = observed[p['paymentId']]
            row['latenessSeconds'] = int((obs - s['_arrival']).total_seconds())
            row['baselineLatenessSeconds'] = int((obs - s['_baseline']).total_seconds())
            g['model'].append(row['latenessSeconds'])
            g['baseline'].append(row['baselineLatenessSeconds'])
        rows.append(row)
    by_corridor, pooled = {}, {'model': [], 'baseline': []}
    for k in sorted(groups):
        g = groups[k]
        m, b = _stats(g['model'], tolerance), _stats(g['baseline'], tolerance)
        pooled['model'] += g['model']
        pooled['baseline'] += g['baseline']
        by_corridor[k] = {'payments': g['payments'], 'unobserved': g['unobserved'], 'notPredicted': g['notPredicted'],
                          'rolledObserved': sum(bool(r['rolled']) and r['latenessSeconds'] is not None
                                                for r in rows if r['corridorId'] == k),
                          'model': m, 'baseline': b, 'modelMinusBaseline': _compare(m, b)}
    pm, pb = _stats(pooled['model'], tolerance), _stats(pooled['baseline'], tolerance)
    return {**meta, 'computationStatus': 'computed_provisional', 'paymentInitiation': 'not_supported_recommendation_only',
            'units': dict(UNITS), 'rules': dict(RULES), 'onTimeToleranceSeconds': tolerance,
            'baselineRule': 'no_rollover: ' + RULES['noRolloverBaseline'],
            'metricRules': {'latenessSeconds': 'observed arrival - predicted arrival (positive = late)',
                            'onTimeRate': 'observed payments with lateness <= onTimeToleranceSeconds / observed payments',
                            'distribution': 'exact count of observed payments per lateness value in seconds',
                            'medianSeconds': 'middle value, or exact mean of the two middle values',
                            'exclusions': 'unobserved and calendar_coverage_exceeded payments are counted, not scored',
                            'aggregation': 'per corridor; pooled pools the same payments across corridors'},
            'payments': rows, 'byCorridor': by_corridor,
            'pooled': {'model': pm, 'baseline': pb, 'modelMinusBaseline': _compare(pm, pb)},
            'thresholds': 'none_declared: metrics are descriptive only', 'selectionLatency': 'not_measured',
            'limitations': list(LIMITATIONS) + ['Replay fixtures are caller-supplied; no predictive or calibration '
                                                'claim beyond them.']}
