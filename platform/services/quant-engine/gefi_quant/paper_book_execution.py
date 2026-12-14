"""Deterministic top-of-book paper replay for GF-M73 schedules."""

from fractions import Fraction

from .execution_sim import MAX_SHARES, ROUTING, _cap, _order, _price, baseline_schedules
from .reference_common import NumericalError, blocked, decimal, fields, integer, metadata, ratio

VERSION = 'paper-book-execution-1.0.0'
MAX_BUCKETS = 100
MAX_LATENCIES = 8
BPS = 10_000
F = Fraction


def _fee_rate(value, field):
    rate = decimal(value, field)
    if not 0 <= rate <= BPS:
        raise NumericalError('BPS_RANGE', field)
    return rate


def _book(book, side):
    if not isinstance(book, list) or not 1 <= len(book) <= MAX_BUCKETS:
        raise NumericalError('BOOK_LENGTH', 'book')
    snapshots = []
    for row in book:
        fields(row, 'marketVolume quote', 'book')
        volume = row['marketVolume']
        if volume is not None:
            integer(volume, 0, 10 ** 15, 'book.marketVolume')
        quote = row['quote']
        if quote is None:
            snapshots.append((volume, None, None, None))
            continue
        fields(quote, 'bidMinor askMinor bidShares askShares', 'book.quote')
        bid = _price(quote['bidMinor'], 'book.quote.bidMinor')
        ask = _price(quote['askMinor'], 'book.quote.askMinor')
        if ask < bid:
            raise NumericalError('CROSSED_BOOK', 'book.quote')
        bid_size = integer(quote['bidShares'], 0, MAX_SHARES, 'book.quote.bidShares')
        ask_size = integer(quote['askShares'], 0, MAX_SHARES, 'book.quote.askShares')
        price, size = (ask, ask_size) if side == 'buy' else (bid, bid_size)
        snapshots.append((volume, price, size, (ask + bid) / 2))
    return snapshots


def _shares(values, horizon, field, maximum):
    if not isinstance(values, list) or len(values) != horizon:
        raise NumericalError('HORIZON_MISMATCH', field)
    return [integer(value, 0, maximum, field) for value in values]


def _latencies(values, horizon):
    if not isinstance(values, list) or not 1 <= len(values) <= MAX_LATENCIES:
        raise NumericalError('LATENCY_COUNT', 'latencyBuckets')
    delays = [integer(value, 0, horizon, 'latencyBuckets') for value in values]
    if len(delays) != len(set(delays)):
        raise NumericalError('DUPLICATE_LATENCY', 'latencyBuckets')
    return sorted(delays)


def _position(policy):
    fields(policy, 'openingShares minimumShares maximumShares', 'position')
    opening, lower, upper = (
        integer(policy[name], -MAX_SHARES, MAX_SHARES, 'position.' + name)
        for name in ('openingShares', 'minimumShares', 'maximumShares')
    )
    if not lower <= opening <= upper:
        raise NumericalError('OPENING_POSITION_OUTSIDE_LIMITS', 'position')
    return opening, lower, upper


def _replay(order, snapshots, schedule, delay, position, cap, fee_rate, completion_bps, terminal):
    quantity, sign, arrival = order['quantity'], order['sign'], order['arrival']
    opening, lower, upper = position
    capacity = upper - opening if sign == 1 else opening - lower
    filled = 0
    gross = fees = movement = spread = F(0)
    rows = []
    for bucket, (volume, price, depth, mid) in enumerate(snapshots):
        decision = bucket - delay
        requested = schedule[decision] if decision >= 0 else 0
        limits = {
            'displayed_depth': depth,
            'participation': int(cap * volume) if volume is not None else None,
            'remaining_order': quantity - filled,
            'position': capacity - filled,
        }
        fill = min(requested, *(value or 0 for value in limits.values()))
        binding = [name for name, value in limits.items() if requested > fill and value == fill]
        if requested and price is None:
            binding.append('missing_quote')
        if requested and volume is None:
            binding.append('missing_market_volume')
        filled += fill
        turnover = fill * price if fill else F(0)
        fee = turnover * fee_rate / BPS
        bucket_movement = sign * fill * (mid - arrival) if fill else F(0)
        bucket_spread = sign * fill * (price - mid) if fill else F(0)
        gross += turnover
        fees += fee
        movement += bucket_movement
        spread += bucket_spread
        rows.append({
            'bucket': bucket, 'arrivingDecisionBucket': decision if decision >= 0 else None,
            'requestedShares': requested, 'filledShares': fill, 'cancelledIocShares': requested - fill,
            'fillPriceMinor': ratio(price) if fill else None, 'marketVolume': volume,
            'displayedShares': depth, 'participation': ratio(F(fill, volume)) if volume else None,
            'netCashMinor': ratio(-sign * turnover - fee), 'feeMinor': ratio(fee),
            'positionShares': opening + sign * filled, 'cumulativeFilledShares': filled,
            'executionCostMinor': ratio(bucket_movement + bucket_spread + fee), 'bindingLimits': binding,
        })
    unfilled = quantity - filled
    expired = sum(schedule[len(snapshots) - delay:])
    opportunity = sign * unfilled * (terminal - arrival)
    penalty = unfilled * arrival * completion_bps / BPS
    execution = movement + spread + fees
    shortfall = execution + opportunity
    objective = shortfall + penalty
    notional = quantity * arrival
    return {
        'executionStatus': 'complete' if not unfilled else 'incomplete_unfilled',
        'schedule': schedule, 'buckets': rows, 'filledShares': filled, 'unfilledShares': unfilled,
        'expiredInTransitShares': expired, 'closingPositionShares': opening + sign * filled,
        'completion': ratio(F(filled, quantity)), 'grossNotionalMinor': ratio(gross),
        'averageFillPriceMinor': ratio(gross / filled) if filled else None,
        'netCashMinor': ratio(-sign * gross - fees), 'feesMinor': ratio(fees),
        'marketMovementMinor': ratio(movement), 'quotedSpreadCostMinor': ratio(spread),
        'executionShortfallMinor': ratio(execution), 'opportunityCostMinor': ratio(opportunity),
        'totalShortfallMinor': ratio(shortfall), 'totalShortfallBps': ratio(shortfall * BPS / notional),
        'completionPenaltyMinor': ratio(penalty), 'rewardBps': ratio(-objective * BPS / notional),
        'penalizedCostBps': ratio(objective * BPS / notional),
    }


def replay_paper_execution(config):
    """Replay forecast-only schedules against one fixed book at matched delays."""
    fields(config, 'order book schedule forecastVolumes latencyBuckets bucketDurationMs participationCap '
           'position feeBps completionPenaltyBps terminalReferenceMinor requestedAssurance', 'paperExecution')
    meta = metadata(config, 'GF-M73', VERSION)
    if config['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    order = _order(config['order'])
    snapshots = _book(config['book'], order['side'])
    horizon = len(snapshots)
    schedule = _shares(config['schedule'], horizon, 'schedule', order['quantity'])
    if sum(schedule) > order['quantity']:
        raise NumericalError('SCHEDULE_EXCEEDS_ORDER', 'schedule')
    forecast = _shares(config['forecastVolumes'], horizon, 'forecastVolumes', 10 ** 15)
    if not sum(forecast):
        raise NumericalError('FORECAST_PROFILE_ZERO', 'forecastVolumes')
    cap = _cap(config['participationCap'])
    delays = _latencies(config['latencyBuckets'], horizon)
    duration = integer(config['bucketDurationMs'], 1, 86_400_000, 'bucketDurationMs')
    position = _position(config['position'])
    fee_rate = _fee_rate(config['feeBps'], 'feeBps')
    completion_bps = _fee_rate(config['completionPenaltyBps'], 'completionPenaltyBps')
    terminal = _price(config['terminalReferenceMinor'], 'terminalReferenceMinor')
    baselines = baseline_schedules(order['quantity'], forecast, cap)
    schedules = {'supplied': schedule, 'twap': baselines['twap'], 'vwap': baselines['vwap']}
    runs = [
        {
            'latencyBuckets': delay, 'latencyMs': delay * duration,
            'schedules': {
                name: _replay(order, snapshots, submitted, delay, position, cap, fee_rate, completion_bps, terminal)
                for name, submitted in schedules.items()
            },
        }
        for delay in delays
    ]
    return {
        **meta, 'computationStatus': 'computed_provisional', 'routing': ROUTING,
        'currency': order['currency'], 'minorDigits': order['minorDigits'],
        'side': order['side'], 'orderQuantity': order['quantity'], 'horizonBuckets': horizon,
        'bucketDurationMs': duration, 'arrivalPriceMinor': ratio(order['arrival']),
        'terminalReferenceMinor': ratio(terminal), 'participationCap': ratio(cap),
        'positionLimits': dict(zip(('openingShares', 'minimumShares', 'maximumShares'), position)),
        'feeBps': ratio(fee_rate), 'completionPenaltyBps': ratio(completion_bps),
        'baselineInformation': 'frozen forecast and parent order only', 'runs': runs,
    }
