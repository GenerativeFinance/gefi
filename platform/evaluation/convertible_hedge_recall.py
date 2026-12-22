"""Synthetic short-hedge funding and recall accounting for a convertible position."""
from fractions import Fraction

from gefi_quant.cash import NumericalError, integer
from gefi_quant.reference_common import decimal, fields, identity, nonnegative, ratio

CLOCK_LIMIT = 2**53 - 1
ACT365_MS = 365 * 86_400_000
BPS = 10_000


def _executable(quote, now, max_age, path):
    if quote is None:
        return None, 'QUOTE_UNAVAILABLE'
    fields(quote, 'quoteId observedMs availableMs bidMinor askMinor bidDepthShares askDepthShares', path)
    identity(quote['quoteId'], f'{path}.quoteId')
    observed = integer(quote['observedMs'], 0, CLOCK_LIMIT, f'{path}.observedMs')
    available = integer(quote['availableMs'], observed, CLOCK_LIMIT, f'{path}.availableMs')
    if available > now:
        return None, 'QUOTE_NOT_AVAILABLE'
    if now - observed > max_age:
        return None, 'STALE_QUOTE'
    bid = nonnegative(quote['bidMinor'], f'{path}.bidMinor')
    ask = nonnegative(quote['askMinor'], f'{path}.askMinor')
    if not 0 < bid <= ask:
        raise NumericalError('CROSSED_OR_NONPOSITIVE_QUOTE', path)
    bid_depth = integer(quote['bidDepthShares'], 0, 10**9, f'{path}.bidDepthShares')
    ask_depth = integer(quote['askDepthShares'], 0, 10**9, f'{path}.askDepthShares')
    return (bid, ask, bid_depth, ask_depth), None


def _bps(value, field):
    bps = decimal(value, field)
    if not 0 <= bps <= BPS:
        raise NumericalError('RATE_BPS_DOMAIN', field)
    return bps / BPS


def replay_hedge_recall(config):
    """Qualify a dated entry, then attempt one paper buy-to-cover under a recall."""
    fields(config, 'hedgeId entryMs recallMs maxQuoteAgeMs shortShares openingCashMinor reserveBps executionFeeBps '
           'locate entryQuote recallQuote', 'hedgeRecall')
    hedge_id = identity(config['hedgeId'], 'hedgeId')
    entry = integer(config['entryMs'], 0, CLOCK_LIMIT, 'entryMs')
    recall = integer(config['recallMs'], entry + 1, CLOCK_LIMIT, 'recallMs')
    max_age = integer(config['maxQuoteAgeMs'], 0, 3_600_000, 'maxQuoteAgeMs')
    shares = integer(config['shortShares'], 1, 10**9, 'shortShares')
    cash = nonnegative(config['openingCashMinor'], 'openingCashMinor')
    margin = _bps(config['reserveBps'], 'reserveBps')
    trade_fee = _bps(config['executionFeeBps'], 'executionFeeBps')
    locate = config['locate']
    fields(locate, 'id availableMs expiresMs shares annualBorrowFeeBps', 'locate')
    locate_id = identity(locate['id'], 'locate.id')
    located = integer(locate['availableMs'], 0, CLOCK_LIMIT, 'locate.availableMs')
    expires = integer(locate['expiresMs'], located + 1, CLOCK_LIMIT, 'locate.expiresMs')
    capacity = integer(locate['shares'], 0, 10**9, 'locate.shares')
    borrow = _bps(locate['annualBorrowFeeBps'], 'locate.annualBorrowFeeBps')
    common = {'scope': 'synthetic_short_hedge_only', 'hedgeId': hedge_id, 'locateId': locate_id,
              'liveOrderCount': 0, 'requestedShares': shares}
    initial, reason = _executable(config['entryQuote'], entry, max_age, 'entryQuote')
    if not located <= entry < expires or capacity < shares:
        reason = 'LOCATE_NOT_AVAILABLE_FOR_REQUESTED_SIZE'
    if reason is None and initial[2] < shares:
        reason = 'ENTRY_BID_DEPTH_INSUFFICIENT'
    if reason is None and cash < shares * (initial[0] * trade_fee + initial[1] * margin):
        reason = 'ENTRY_MARGIN_UNFUNDED'
    if reason is not None:
        return {**common, 'status': 'entry_refused', 'reason': reason, 'openShares': 0, 'hedgePnlMinor': None}

    short_proceeds = shares * initial[0]
    entry_fee = short_proceeds * trade_fee
    free_after_entry = cash - entry_fee
    cost = short_proceeds * borrow * Fraction(recall - entry, ACT365_MS)
    cover, reason = _executable(config['recallQuote'], recall, max_age, 'recallQuote')
    covered = 0
    cover_fee = Fraction(0)
    remaining_proceeds = short_proceeds
    settled_cash = free_after_entry
    margin_required = None
    if reason is None:
        attempted = min(shares, cover[3])
        if attempted == 0:
            reason = 'RECALL_ASK_DEPTH_UNAVAILABLE'
            margin_required = shares * cover[1] * margin
        else:
            cover_debit = attempted * cover[1]
            fee = cover_debit * trade_fee
            released = attempted * initial[0]
            margin_required = (shares - attempted) * cover[1] * margin
            proposed_cash = free_after_entry + released - cover_debit - fee - cost
            if proposed_cash < margin_required:
                reason = 'RECALL_COVER_OR_RESIDUAL_MARGIN_UNFUNDED'
                margin_required = shares * cover[1] * margin
            else:
                covered, cover_fee = attempted, fee
                remaining_proceeds -= released
                settled_cash = proposed_cash
                if covered < shares:
                    reason = 'RECALL_ASK_DEPTH_PARTIAL'
    closed = covered == shares
    return {**common, 'status': 'closed_paper_hedge' if closed else 'unresolved_recalled_hedge', 'reason': reason,
            'openShares': shares - covered, 'coveredShares': covered,
            'shortProceedsRestrictedMinor': ratio(remaining_proceeds), 'settledCashMinor': ratio(settled_cash),
            'remainingMarginRequiredMinor': ratio(margin_required) if margin_required is not None else None,
            'entryFeeMinor': ratio(entry_fee), 'coverFeeMinor': ratio(cover_fee),
            'borrowAccruedThroughRecallMinor': ratio(cost), 'borrowPaidInThisReplay': covered > 0,
            'hedgePnlMinor': ratio(settled_cash - cash) if closed else None}
