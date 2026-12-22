"""Exact corporate-action readback over a frozen single-asset paper snapshot."""
from fractions import Fraction

from gefi_quant.cash import NumericalError, day, format_money, integer
from gefi_quant.forecast_common import rows
from gefi_quant.reference_common import decimal, fields, identity, nonnegative, ratio

VERSION = 'paper-corporate-actions-1.0.0'


def _value_mark(mark, as_of, oldest_basis_date, basis, max_age):
    if mark is None:
        return None, 'MISSING_MARK'
    fields(mark, 'markId observedOn availableOn shareBasisId unitPriceMinor', 'mark')
    identity(mark['markId'], 'mark.markId')
    observed = day(mark['observedOn'], 'mark.observedOn')
    released = day(mark['availableOn'], 'mark.availableOn')
    if released < observed:
        raise NumericalError('MARK_PUBLICATION_ORDER', 'mark.availableOn')
    if released > as_of:
        return None, 'MARK_NOT_AVAILABLE_AT_CUTOFF'
    if mark['shareBasisId'] != basis or observed < oldest_basis_date:
        return None, 'MARK_SHARE_BASIS_MISMATCH'
    if (as_of - observed).days > max_age:
        return None, 'STALE_MARK'
    return nonnegative(mark['unitPriceMinor'], 'mark.unitPriceMinor'), None


def _dividend_receipt(action, effective, as_of, path):
    payable = day(action['payableOn'], f'{path}.payableOn')
    if payable < effective:
        raise NumericalError('DIVIDEND_PAYABLE_ORDER', f'{path}.payableOn')
    settlement = action['settlement']
    if settlement is None:
        return None
    fields(settlement, 'settledOn availableOn receiptId', f'{path}.settlement')
    identity(settlement['receiptId'], f'{path}.settlement.receiptId')
    settled = day(settlement['settledOn'], f'{path}.settlement.settledOn')
    available = day(settlement['availableOn'], f'{path}.settlement.availableOn')
    if not payable <= settled <= available:
        raise NumericalError('DIVIDEND_SETTLEMENT_ORDER', f'{path}.settlement')
    return settlement['receiptId'] if available <= as_of else None


def read_corporate_actions(config):
    """Value the supplied holding and recognized dividend assets without guessing marks."""
    fields(config, 'assetId currency minorDigits openingDate asOf openingShares openingCashMinor '
           'openingShareBasisId actionsCompleteThrough actions maxMarkAgeDays mark', 'paperCorporateActions')
    asset = identity(config['assetId'], 'assetId')
    format_money('0', config['currency'], config['minorDigits'])
    first, as_of = day(config['openingDate'], 'openingDate'), day(config['asOf'], 'asOf')
    complete = day(config['actionsCompleteThrough'], 'actionsCompleteThrough')
    if first > as_of or complete > as_of:
        raise NumericalError('PAPER_ACTION_CUTOFF', 'asOf')
    common = {'version': VERSION, 'assetId': asset, 'currency': config['currency'],
              'minorDigits': config['minorDigits'], 'asOf': config['asOf']}
    if complete < as_of:
        return {**common, 'status': 'unavailable', 'reason': 'CORPORATE_ACTION_COVERAGE_INCOMPLETE', 'navMinor': None}

    shares = decimal(config['openingShares'], 'openingShares')
    if shares <= 0:
        raise NumericalError('LONG_HOLDING_REQUIRED', 'openingShares')
    cash = Fraction(nonnegative(config['openingCashMinor'], 'openingCashMinor'))
    receivable = Fraction(0)
    basis = identity(config['openingShareBasisId'], 'openingShareBasisId')
    oldest_basis_date = first
    max_age = integer(config['maxMarkAgeDays'], 0, 366, 'maxMarkAgeDays')
    ids, keys, scheduled, observed = set(), set(), [], []
    for i, action in enumerate(rows(config['actions'], 'actions', 100)):
        path = f'actions.{i}'
        if not isinstance(action, dict) or action.get('kind') not in ('split', 'dividend'):
            raise NumericalError('UNSUPPORTED_CORPORATE_ACTION', path)
        split = action['kind'] == 'split'
        extra = 'newShares oldShares outputShareBasisId' if split else 'perShareMinor payableOn settlement'
        fields(action, f'id kind effectiveOn availableOn sequence {extra}', path)
        key = identity(action['id'], f'{path}.id')
        effective = day(action['effectiveOn'], f'{path}.effectiveOn')
        available = day(action['availableOn'], f'{path}.availableOn')
        sequence = integer(action['sequence'], 1, 100, f'{path}.sequence')
        if effective < first or available > as_of:
            raise NumericalError('ACTION_OUTSIDE_SNAPSHOT', path)
        if key in ids or (effective, sequence) in keys:
            raise NumericalError('DUPLICATE_CORPORATE_ACTION_OR_SEQUENCE', path)
        ids.add(key)
        keys.add((effective, sequence))
        if effective <= as_of:
            scheduled.append((effective, sequence, action, path))

    bases, seen_receipts = {basis}, set()
    for effective, _, action, path in sorted(scheduled):
        event = {'id': action['id'], 'effectiveOn': effective.isoformat(), 'kind': action['kind']}
        if action['kind'] == 'split':
            new = integer(action['newShares'], 1, 1000, f'{path}.newShares')
            old = integer(action['oldShares'], 1, 1000, f'{path}.oldShares')
            basis = identity(action['outputShareBasisId'], f'{path}.outputShareBasisId')
            if basis in bases:
                raise NumericalError('DUPLICATE_SHARE_BASIS', f'{path}.outputShareBasisId')
            bases.add(basis)
            shares *= Fraction(new, old)
            oldest_basis_date = effective
            observed.append({**event, 'sharesAfter': ratio(shares), 'shareBasisId': basis})
        else:
            entitled = shares * nonnegative(action['perShareMinor'], f'{path}.perShareMinor')
            receipt = _dividend_receipt(action, effective, as_of, path)
            if receipt is not None:
                if receipt in seen_receipts:
                    raise NumericalError('DUPLICATE_DIVIDEND_RECEIPT', f'{path}.settlement.receiptId')
                seen_receipts.add(receipt)
                cash += entitled
            else:
                receivable += entitled
            observed.append({**event, 'entitlementMinor': ratio(entitled),
                             'state': 'settled' if receipt is not None else 'receivable',
                             'settlementReceiptId': receipt})
    price, reason = _value_mark(config['mark'], as_of, oldest_basis_date, basis, max_age)
    return {**common, 'status': 'valued_paper' if reason is None else 'unavailable', 'reason': reason,
            'shares': ratio(shares), 'shareBasisId': basis, 'settledCashMinor': ratio(cash),
            'markId': config['mark']['markId'] if config['mark'] is not None else None,
            'dividendReceivableMinor': ratio(receivable), 'events': observed,
            'navMinor': ratio(shares * price + cash + receivable) if price is not None else None}
