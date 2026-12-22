"""Synthetic same-currency funding readback for the existing paper book."""
from collections import defaultdict
from fractions import Fraction
from hashlib import sha256
import json

from gefi_quant.cash import NumericalError, format_money, integer
from gefi_quant.forecast_common import rows
from gefi_quant.paper_book_execution import ROUTING, replay_paper_execution
from gefi_quant.reference_common import decimal, fields, identity, nonnegative, ratio


def proposal_digest(proposal):
    return sha256(json.dumps(proposal, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()


def _fraction(value):
    return Fraction(int(value['numerator']), int(value['denominator']))


def _orders(proposal, restrictions):
    orders = {}
    clock = None
    requested_turnover = Fraction(0)
    for i, entry in enumerate(rows(proposal['orders'], 'orders', 16, 1)):
        field = f'orders.{i}'
        fields(entry, 'assetId bookReplay', field)
        asset = identity(entry['assetId'], f'{field}.assetId')
        if asset in orders:
            raise NumericalError('DUPLICATE_PAPER_ASSET', f'{field}.assetId')
        request = entry['bookReplay']
        fields(request, 'order book schedule forecastVolumes latencyBuckets bucketDurationMs participationCap '
               'position feeBps completionPenaltyBps terminalReferenceMinor requestedAssurance', f'{field}.bookReplay')
        order = request['order']
        fields(order, 'side quantity arrivalPriceMinor currency minorDigits', f'{field}.bookReplay.order')
        if (order['currency'], order['minorDigits']) != (proposal['currency'], proposal['minorDigits']):
            raise NumericalError('PAPER_CURRENCY_CONTEXT', f'{field}.bookReplay.order')
        fields(request['position'], 'openingShares minimumShares maximumShares', f'{field}.bookReplay.position')
        integer(request['position']['minimumShares'], 0, 10**12, f'{field}.bookReplay.position.minimumShares')
        interval = integer(request['bucketDurationMs'], 1, 86_400_000, f'{field}.bookReplay.bucketDurationMs')
        n = len(rows(request['book'], f'{field}.bookReplay.book', 100, 1))
        if clock is not None and clock != (interval, n):
            raise NumericalError('PAPER_CLOCK_MISMATCH', field)
        clock = interval, n
        if request['requestedAssurance'] != 'none' or len(rows(request['latencyBuckets'], 'latencyBuckets', 1, 1)) != 1:
            raise NumericalError('PAPER_REPLAY_SCOPE', field)
        quantity = integer(order['quantity'], 1, 10**12, f'{field}.bookReplay.order.quantity')
        price = decimal(order['arrivalPriceMinor'], f'{field}.bookReplay.order.arrivalPriceMinor')
        if price <= 0:
            raise NumericalError('NONPOSITIVE_VALUE', f'{field}.bookReplay.order.arrivalPriceMinor')
        requested_turnover += quantity * price
        orders[asset] = request
    return (orders, requested_turnover, clock[1], sorted(orders.keys() & restrictions))


def replay_funded_paper(proposal, review):
    """Read back a fixture-approved proposal, with no partial promotion of unfunded paths."""
    fields(proposal, 'proposalId authorId currency minorDigits openingSettledCashMinor reserveMinor '
           'maxGrossTurnoverMinor restrictedAssetIds settlementLagBuckets orders', 'proposal')
    fields(review, 'reviewerId proposalSha256 decision', 'review')
    identity(proposal['proposalId'], 'proposalId')
    reviewer = identity(review['reviewerId'], 'review.reviewerId')
    author = identity(proposal['authorId'], 'authorId')
    digest = proposal_digest(proposal)
    result = {'scope': 'synthetic_paper_only', 'proposalId': proposal['proposalId'], 'proposalSha256': digest,
              'currency': proposal['currency'], 'minorDigits': proposal['minorDigits'], 'liveOrderCount': 0,
              'routing': ROUTING}
    if reviewer == author or review['proposalSha256'] != digest or review['decision'] != 'approve_paper':
        return {**result, 'status': 'blocked', 'reason': 'INDEPENDENT_BOUND_PAPER_REVIEW_REQUIRED'}

    format_money('0', proposal['currency'], proposal['minorDigits'])
    settled = Fraction(nonnegative(proposal['openingSettledCashMinor'], 'openingSettledCashMinor'))
    reserve = nonnegative(proposal['reserveMinor'], 'reserveMinor')
    turnover_limit = nonnegative(proposal['maxGrossTurnoverMinor'], 'maxGrossTurnoverMinor')
    lag = integer(proposal['settlementLagBuckets'], 1, 100, 'settlementLagBuckets')
    restricted = {identity(a, 'restrictedAssetIds') for a in rows(proposal['restrictedAssetIds'], 'restrictedAssetIds', 100)}
    orders, proposed_turnover, horizon, violations = _orders(proposal, restricted)
    if violations:
        return {**result, 'status': 'blocked', 'reason': 'RESTRICTED_ASSET', 'assets': violations}
    if proposed_turnover > turnover_limit:
        return {**result, 'status': 'blocked', 'reason': 'PROPOSED_TURNOVER_LIMIT'}
    if settled < reserve:
        return {**result, 'status': 'blocked', 'reason': 'STARTING_RESERVE_SHORTFALL'}

    schedules = {key: replay_paper_execution(request)['runs'][0]['schedules']['supplied']
                 for key, request in orders.items()}
    payable, receivable = defaultdict(Fraction), defaultdict(Fraction)
    reserved, turnover = Fraction(0), Fraction(0)
    cash_checks = []
    for bucket in range(horizon):
        due_payable = payable.pop(bucket, Fraction(0))
        settled += receivable.pop(bucket, Fraction(0)) - due_payable
        reserved -= due_payable
        fills = [s['buckets'][bucket] for s in schedules.values() if s['buckets'][bucket]['filledShares']]
        turnover += sum(fill['filledShares'] * _fraction(fill['fillPriceMinor']) for fill in fills)
        cash_movements = [_fraction(fill['netCashMinor']) for fill in fills]
        # Buys reserve settled money on trade date. Positive proceeds become available on settlement.
        new_payables = -sum(min(value, 0) for value in cash_movements)
        new_receivables = sum(max(value, 0) for value in cash_movements)
        available = settled - reserved - new_payables
        if turnover > turnover_limit or available < reserve:
            return {**result, 'status': 'blocked',
                    'reason': 'REALIZED_PAPER_TURNOVER_LIMIT' if turnover > turnover_limit else 'UNSETTLED_FUNDING_SHORTFALL',
                    'firstBlockedBucket': bucket, 'availableAfterCandidateMinor': ratio(available),
                    'computedTurnoverMinor': ratio(turnover)}
        if new_payables:
            payable[bucket + lag] += new_payables
        if new_receivables:
            receivable[bucket + lag] += new_receivables
        reserved += new_payables
        cash_checks.append({'bucket': bucket, 'settledCashMinor': ratio(settled),
                            'pendingPayablesMinor': ratio(reserved), 'availableCashMinor': ratio(available)})
    closing = []
    for key, replay in schedules.items():
        unsubmitted = orders[key]['order']['quantity'] - sum(replay['schedule'])
        cancelled = sum(row['cancelledIocShares'] for row in replay['buckets'])
        expired = replay['expiredInTransitShares']
        if unsubmitted + cancelled + expired != replay['unfilledShares']:
            raise ArithmeticError('paper residual shares did not reconcile')
        closing.append({'assetId': key, 'positionShares': replay['closingPositionShares'],
                        'filledShares': replay['filledShares'], 'cancelledIocShares': cancelled,
                        'expiredShares': expired, 'unsubmittedShares': unsubmitted,
                        'residualTargetShares': replay['unfilledShares']})
    return {**result, 'status': 'funded_paper_readback', 'grossTurnoverMinor': ratio(turnover),
            'cashChecks': cash_checks, 'positions': closing, 'pendingReceiptsMinor': ratio(sum(receivable.values())),
            'pendingPaymentsMinor': ratio(reserved)}
