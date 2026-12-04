"""GF-M86 bounded stablecoin peg-deviation monitor over caller-supplied timestamped evidence.

Model-local numerical interface. Spot deviation, venue depth, reserve documents and
redemption terms are reported as distinct signals. A reserve attestation is a dated
point-in-time document, not continuous proof of reserves or a redemption guarantee.
No stress forecast is produced; alert transitions are deterministic given the previous state.
"""
from datetime import datetime, timezone
from fractions import Fraction as F
import re
from .reference_common import fields, identity, ratio, metadata, blocked, day, integer, NumericalError
from .cash import round_even

VERSION = 'depeg-monitor-1.0.0'
LEVELS = ('normal', 'warning', 'alert')


def stamp(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z', value):
        raise NumericalError('INVALID_TIMESTAMP', field)
    try:
        return datetime.strptime(value, '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc)
    except ValueError as error:
        raise NumericalError('INVALID_TIMESTAMP', field) from error


def positive(value, field, upper=10 ** 15, allow_zero=False):
    if not isinstance(value, str) or not re.fullmatch(r'(?:0|[1-9][0-9]{0,15})(?:\.[0-9]{1,12})?', value):
        raise NumericalError('INVALID_DECIMAL', field)
    result = F(value)
    if result > upper or result < 0 or (result == 0 and not allow_zero):
        raise NumericalError('DECIMAL_DOMAIN', field)
    return result


def posted(value, digits):
    """Half-even decimal string with a fixed number of fractional digits."""
    scale = 10 ** digits
    n = round_even(value.numerator * scale, value.denominator)
    sign, n = ('-' if n < 0 else ''), abs(n)
    text = str(n).zfill(digits + 1)
    return sign + (text if digits == 0 else text[:-digits] + '.' + text[-digits:])


def median(values):
    ordered = sorted(values)
    mid = len(ordered) // 2
    return ordered[mid] if len(ordered) % 2 else (ordered[mid - 1] + ordered[mid]) / 2


def currency(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'[A-Z]{3}', value):
        raise NumericalError('INVALID_CURRENCY', field)
    return value


def depeg_monitor(c):
    fields(c, 'stablecoin asOf pegHistory fxRates quotes reserveDocuments redemption policy previousAlert requestedAssurance', 'depeg_monitor')
    meta = metadata(c, 'GF-M86', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if not isinstance(c['stablecoin'], str) or not re.fullmatch(r'[A-Z0-9]{2,11}', c['stablecoin']):
        raise NumericalError('INVALID_ASSET', 'stablecoin')
    as_of = stamp(c['asOf'], 'asOf')
    p = c['policy']
    fields(p, 'maxQuoteAgeSeconds maxFxAgeSeconds maxSpreadBps minDepthPeg outlierBandBps minVenues '
              'warnBps alertBps clearBps renotifyAfterSeconds maxReserveAgeDays reportingMinorDigits', 'policy')
    max_quote_age = integer(p['maxQuoteAgeSeconds'], 1, 86400, 'policy.maxQuoteAgeSeconds')
    max_fx_age = integer(p['maxFxAgeSeconds'], 1, 7 * 86400, 'policy.maxFxAgeSeconds')
    max_spread = integer(p['maxSpreadBps'], 1, 10000, 'policy.maxSpreadBps')
    min_depth = positive(p['minDepthPeg'], 'policy.minDepthPeg', allow_zero=True)
    band = integer(p['outlierBandBps'], 1, 10000, 'policy.outlierBandBps')
    min_venues = integer(p['minVenues'], 1, 50, 'policy.minVenues')
    clear = integer(p['clearBps'], 1, 10000, 'policy.clearBps')
    warn = integer(p['warnBps'], clear + 1, 10000, 'policy.warnBps')
    alert = integer(p['alertBps'], warn, 10000, 'policy.alertBps')
    renotify = integer(p['renotifyAfterSeconds'], 60, 30 * 86400, 'policy.renotifyAfterSeconds')
    max_reserve_age = integer(p['maxReserveAgeDays'], 1, 3650, 'policy.maxReserveAgeDays')
    digits = integer(p['reportingMinorDigits'], 0, 6, 'policy.reportingMinorDigits')

    # Peg-currency/reference-value history: the latest entry effective at the cutoff applies.
    history = c['pegHistory']
    if not isinstance(history, list) or not 1 <= len(history) <= 20:
        raise NumericalError('PEG_HISTORY_LIMIT', 'pegHistory')
    pegs = []
    for item in history:
        fields(item, 'effectiveFrom pegCurrency referenceValue sourceId', 'pegHistory')
        identity(item['sourceId'], 'pegHistory.sourceId')
        pegs.append((stamp(item['effectiveFrom'], 'pegHistory.effectiveFrom'), currency(item['pegCurrency'], 'pegHistory.pegCurrency'),
                     positive(item['referenceValue'], 'pegHistory.referenceValue', 10 ** 6), item))
    if [x[0] for x in pegs] != sorted({x[0] for x in pegs}):
        raise NumericalError('PEG_HISTORY_ORDER', 'pegHistory')
    effective = [x for x in pegs if x[0] <= as_of]
    if not effective:
        raise NumericalError('PEG_NOT_EFFECTIVE', 'pegHistory')
    _, peg, reference, peg_item = effective[-1]

    fx = {}
    if not isinstance(c['fxRates'], list) or len(c['fxRates']) > 100:
        raise NumericalError('FX_LIMIT', 'fxRates')
    for item in c['fxRates']:
        fields(item, 'currency pegCurrency rate observedAt sourceId', 'fxRates')
        identity(item['sourceId'], 'fxRates.sourceId')
        key = (currency(item['currency'], 'fxRates.currency'), currency(item['pegCurrency'], 'fxRates.pegCurrency'))
        observed = stamp(item['observedAt'], 'fxRates.observedAt')
        rate = positive(item['rate'], 'fxRates.rate', 10 ** 6)
        if observed <= as_of and (key not in fx or observed > fx[key][0]):
            fx[key] = (observed, rate, item['sourceId'])

    quotes = c['quotes']
    if not isinstance(quotes, list) or len(quotes) > 50:
        raise NumericalError('QUOTE_LIMIT', 'quotes')
    venues, decisions, eligible = set(), [], []
    for q in quotes:
        fields(q, 'venueId observedAt currency bid ask bidDepth askDepth', 'quotes')
        venue = identity(q['venueId'], 'quotes.venueId')
        if venue in venues:
            raise NumericalError('DUPLICATE_VENUE', 'quotes.venueId')
        venues.add(venue)
        observed = stamp(q['observedAt'], 'quotes.observedAt')
        quote_currency = currency(q['currency'], 'quotes.currency')
        bid, ask = positive(q['bid'], 'quotes.bid', 10 ** 6), positive(q['ask'], 'quotes.ask', 10 ** 6)
        bid_depth, ask_depth = positive(q['bidDepth'], 'quotes.bidDepth', allow_zero=True), positive(q['askDepth'], 'quotes.askDepth', allow_zero=True)
        age = int((as_of - observed).total_seconds())
        row = {'venueId': venue, 'observedAt': q['observedAt'], 'ageSeconds': age, 'quoteCurrency': quote_currency}
        rate, reason = F(1), None
        if quote_currency != peg:
            entry = fx.get((quote_currency, peg))
            if entry is None:
                reason = 'excluded_no_fx_rate'
            else:
                rate = entry[1]
                row['fx'] = {'rate': ratio(rate), 'observedAt': entry[0].strftime('%Y-%m-%dT%H:%M:%SZ'), 'sourceId': entry[2],
                             'ageSeconds': int((as_of - entry[0]).total_seconds())}
                if row['fx']['ageSeconds'] > max_fx_age:
                    reason = 'excluded_stale_fx_rate'
        if observed > as_of:
            reason = 'excluded_after_cutoff'
        elif age > max_quote_age:
            reason = 'excluded_stale_quote'
        elif ask < bid:
            reason = 'excluded_crossed_quote'
        if reason is None:
            local_mid = (bid + ask) / 2
            mid, depth = local_mid * rate, min(bid_depth, ask_depth) * rate
            spread = (ask - bid) / local_mid * 10000
            row.update(midPeg=ratio(mid), spreadBps=ratio(spread), depthPeg=ratio(depth))
            if spread > max_spread:
                reason = 'excluded_wide_spread'
            elif depth < min_depth:
                reason = 'excluded_thin_depth'
            else:
                eligible.append((venue, mid, depth))
        row['decision'] = reason or 'eligible'
        decisions.append(row)

    retained, preliminary = [], None
    if len(eligible) >= min_venues:
        preliminary = median([mid for _, mid, _ in eligible])
        for venue, mid, depth in eligible:
            if abs(mid - preliminary) / reference * 10000 > band:
                next(r for r in decisions if r['venueId'] == venue)['decision'] = 'excluded_outlier'
            else:
                retained.append((venue, mid, depth))
    covered = len(retained) >= min_venues and len(retained) > 0

    docs, visible, delayed = c['reserveDocuments'], [], []
    if not isinstance(docs, list) or len(docs) > 100:
        raise NumericalError('RESERVE_DOCUMENT_LIMIT', 'reserveDocuments')
    for d in docs:
        fields(d, 'documentId kind periodEnd publishedAt sourceId', 'reserveDocuments')
        identity(d['documentId'], 'reserveDocuments.documentId'); identity(d['sourceId'], 'reserveDocuments.sourceId')
        if d['kind'] not in ('attestation', 'audit'):
            raise NumericalError('RESERVE_DOCUMENT_KIND', 'reserveDocuments.kind')
        period_end, published = day(d['periodEnd'], 'reserveDocuments.periodEnd'), stamp(d['publishedAt'], 'reserveDocuments.publishedAt')
        if published.date() < period_end:
            raise NumericalError('RESERVE_DOCUMENT_DATES', 'reserveDocuments')
        (visible if published <= as_of else delayed).append((period_end, published, d))
    reserve = {'status': 'missing', 'latestDocumentId': None, 'periodEnd': None, 'ageDays': None,
               'notYetPublishedAtCutoff': sorted(d['documentId'] for _, _, d in delayed),
               'evidenceNature': 'point_in_time_document_not_continuous_proof_or_redemption_guarantee'}
    if visible:
        period_end, _, d = max(visible, key=lambda x: (x[0], x[1], x[2]['documentId']))
        age = (as_of.date() - period_end).days
        reserve.update(status='stale' if age > max_reserve_age else 'fresh', latestDocumentId=d['documentId'], kind=d['kind'],
                       periodEnd=d['periodEnd'], ageDays=age, maximumAgeDays=max_reserve_age)

    redemption = c['redemption']
    if redemption is not None:
        fields(redemption, 'available gated feeBps minimumTokens settlementBusinessDays sourceId', 'redemption')
        identity(redemption['sourceId'], 'redemption.sourceId')
        if type(redemption['available']) is not bool or type(redemption['gated']) is not bool:
            raise NumericalError('REDEMPTION_TERMS', 'redemption')
        integer(redemption['feeBps'], 0, 10000, 'redemption.feeBps'); integer(redemption['settlementBusinessDays'], 0, 365, 'redemption.settlementBusinessDays')
        positive(redemption['minimumTokens'], 'redemption.minimumTokens', allow_zero=True)
        redemption = {**redemption, 'impaired': (not redemption['available']) or redemption['gated'],
                      'signal': 'separate_contractual_terms_not_holder_redemption_guarantee'}

    previous = c['previousAlert']
    if previous is not None:
        fields(previous, 'alertId state openedAt lastNotifiedAt', 'previousAlert')
        identity(previous['alertId'], 'previousAlert.alertId')
        if previous['state'] not in ('warning', 'alert'):
            raise NumericalError('ALERT_STATE', 'previousAlert.state')
        opened, notified = stamp(previous['openedAt'], 'previousAlert.openedAt'), stamp(previous['lastNotifiedAt'], 'previousAlert.lastNotifiedAt')
        if not opened <= notified <= as_of:
            raise NumericalError('ALERT_CHRONOLOGY', 'previousAlert')

    result = {**meta, 'stablecoin': c['stablecoin'], 'asOf': c['asOf'],
              'peg': {'pegCurrency': peg, 'referenceValue': peg_item['referenceValue'], 'effectiveFrom': peg_item['effectiveFrom'],
                      'sourceId': peg_item['sourceId']},
              'aggregationPolicy': 'median_of_eligible_venue_mids_then_outlier_band_around_preliminary_median',
              'venueDecisions': decisions, 'eligibleVenueCount': len(eligible), 'retainedVenueCount': len(retained),
              'reserve': reserve, 'redemption': redemption, 'stressForecast': None,
              'stressForecastStatus': 'not_supplied_observed_prices_only',
              'detectionMetrics': 'not_run_permitted_labelled_event_data_required'}
    if not covered:
        action = 'data_unavailable_alert_held' if previous else 'data_unavailable'
        result.update(computationStatus='insufficient_coverage', deviationBps=None, alert={
            'state': 'data_unavailable', 'action': action, 'alertId': previous['alertId'] if previous else None,
            'notify': previous is None})
        return result
    mids = [mid for _, mid, _ in retained]
    aggregate = median(mids)
    deviation = (aggregate - reference) / reference * 10000
    dispersion = (max(mids) - min(mids)) / reference * 10000
    depth = sum(d for _, _, d in retained)
    magnitude = abs(deviation)
    level = 'alert' if magnitude >= alert else 'warning' if magnitude >= warn else 'normal'
    alert_id = previous['alertId'] if previous else None
    if previous is None:
        action, state = ('none', 'normal') if level == 'normal' else ('open', level)
        if action == 'open':
            alert_id = f"{c['stablecoin']}-{c['asOf']}"
    elif level == 'normal':
        action, state = ('resolve', 'normal') if magnitude < clear else ('continue_held_by_hysteresis', previous['state'])
    elif LEVELS.index(level) > LEVELS.index(previous['state']):
        action, state = 'escalate', level
    else:
        elapsed = (as_of - stamp(previous['lastNotifiedAt'], 'previousAlert.lastNotifiedAt')).total_seconds()
        action, state = ('renotify' if elapsed >= renotify else 'continue_suppressed'), level
    ages = [r['ageSeconds'] for r in decisions if r['venueId'] in {v for v, _, _ in retained}]
    result.update(computationStatus='computed_observed',
                  aggregateMidPeg=ratio(aggregate), aggregateMidPegDecimal=posted(aggregate, 8),
                  deviationBps=ratio(deviation), deviationBpsPosted=posted(deviation, 2),
                  crossVenueDispersionBps=ratio(dispersion), crossVenueDispersionBpsPosted=posted(dispersion, 2),
                  retainedDepthPeg=ratio(depth), retainedDepthPegPosted=posted(depth, digits),
                  freshness={'oldestRetainedQuoteAgeSeconds': max(ages), 'newestRetainedQuoteAgeSeconds': min(ages),
                             'maximumQuoteAgeSeconds': max_quote_age},
                  alert={'state': state, 'level': level, 'action': action, 'alertId': alert_id,
                         'notify': action in ('open', 'escalate', 'renotify', 'resolve'),
                         'thresholdsBps': {'clear': clear, 'warn': warn, 'alert': alert}})
    return result
