"""One dated ledger for a paper portfolio: holdings, cash and value by currency, with unsettled items kept apart. Synthetic (#1545).

Holdings follow the trade date and cash follows settlement. What is agreed but not settled is a receivable or a payable,
never cash. A value that lacks a usable price or exchange rate is withheld with every reason, not estimated.
"""
from fractions import Fraction

from gefi_quant.cash import NumericalError, amount, day, format_money, integer, round_even
from gefi_quant.forecast_common import rows
from gefi_quant.reference_common import decimal, fields, identity, nonnegative, ratio

VERSION = 'paper-ledger-1.0.0'
SPEC = ('reportingCurrency currencies assets openingDate asOf eventsCompleteThrough openingHoldings openingCash events '
        'marks rates maxMarkAgeDays maxRateAgeDays statement')
KINDS = {'trade': 'assetId side quantity unitPriceMinor considerationMinor feeMinor settlesOn settlement',
         'fx': 'sellCurrency sellMinor buyCurrency buyMinor settlesOn settlement',
         'flow': 'currency amountMinor', 'fee': 'currency amountMinor',
         'split': 'assetId newShares oldShares outputShareBasisId',
         'dividend': 'assetId perShareMinor settlesOn settlement'}


def _refuse(code, field):
    raise NumericalError(code, field)


def _keyed(items, key, spec, path):
    """Rows by a unique key."""
    found = {}
    for i, row in enumerate(rows(items, path, 500)):
        fields(row, spec, f'{path}.{i}')
        name = identity(row[key], f'{path}.{i}.{key}')
        if name in found:
            _refuse('DUPLICATE_ROW', f'{path}.{i}.{key}')
        found[name] = row
    return found


def _known(name, table, code, path):
    return name if isinstance(name, str) and name in table else _refuse(code, path)


def _positive(value, path):
    return value if value > 0 else _refuse('POSITIVE_VALUE_REQUIRED', path)


def _settled(event, effective, as_of, receipts, path):
    """Settlement date, or None while the item is still owed. A receipt can settle only one item."""
    if day(event['settlesOn'], f'{path}.settlesOn') < effective:
        _refuse('SETTLEMENT_ORDER', f'{path}.settlesOn')
    receipt = event['settlement']
    if receipt is None:
        return None
    fields(receipt, 'settledOn receiptId', f'{path}.settlement')
    settled = day(receipt['settledOn'], f'{path}.settlement.settledOn')
    if not effective <= settled <= as_of:
        _refuse('SETTLEMENT_OUTSIDE_SNAPSHOT', f'{path}.settlement.settledOn')
    name = identity(receipt['receiptId'], f'{path}.settlement.receiptId')
    if name in receipts:
        _refuse('DUPLICATE_SETTLEMENT_RECEIPT', f'{path}.settlement.receiptId')
    receipts.add(name)
    return settled


def _observed(row, as_of, oldest, max_age, kind):
    """None when the observation can be used, otherwise the reason it cannot."""
    seen, released = day(row['observedOn'], f'{kind}.observedOn'), day(row['availableOn'], f'{kind}.availableOn')
    if released < seen:
        _refuse('PUBLICATION_ORDER', f'{kind}.availableOn')
    if released > as_of:
        return f'{kind}_NOT_AVAILABLE_AT_CUTOFF'
    return f'STALE_{kind}' if (as_of - seen).days > max_age else f'{kind}_BEFORE_SHARE_BASIS' if seen < oldest else None


def _events(config, first, as_of):
    ids, order, due = set(), set(), []
    for i, event in enumerate(rows(config['events'], 'events', 2000)):
        path = f'events.{i}'
        _known(event.get('kind') if isinstance(event, dict) else None, KINDS, 'UNSUPPORTED_EVENT', path)
        fields(event, f"id kind effectiveOn availableOn sequence {KINDS[event['kind']]}", path)
        key, effective = identity(event['id'], f'{path}.id'), day(event['effectiveOn'], f'{path}.effectiveOn')
        place = effective, integer(event['sequence'], 1, 2000, f'{path}.sequence')
        if effective < first or day(event['availableOn'], f'{path}.availableOn') > as_of:
            _refuse('EVENT_OUTSIDE_SNAPSHOT', path)
        if key in ids or place in order:
            _refuse('DUPLICATE_EVENT_OR_SEQUENCE', path)
        ids.add(key), order.add(place)
        if effective <= as_of:
            due.append((place, event, path))
    return [(place[0], event, path) for place, event, path in sorted(due, key=lambda row: row[0])]


def read_ledger(config):
    fields(config, SPEC, 'paperLedger')
    currencies = _keyed(config['currencies'], 'currency', 'currency minorDigits', 'currencies')
    for name, row in currencies.items():
        format_money('0', name, row['minorDigits'])
    assets = _keyed(config['assets'], 'assetId', 'assetId currency openingShareBasisId', 'assets')
    for name, row in assets.items():
        _known(row['currency'], currencies, 'UNKNOWN_CURRENCY', f'assets.{name}.currency')
        identity(row['openingShareBasisId'], f'assets.{name}.openingShareBasisId')
    home = _known(config['reportingCurrency'], currencies, 'UNKNOWN_CURRENCY', 'reportingCurrency')
    first, as_of = day(config['openingDate'], 'openingDate'), day(config['asOf'], 'asOf')
    complete = day(config['eventsCompleteThrough'], 'eventsCompleteThrough')
    if first > as_of or complete > as_of:
        _refuse('LEDGER_CUTOFF', 'asOf')
    mark_age, rate_age = (integer(config[k], 0, 366, k) for k in ('maxMarkAgeDays', 'maxRateAgeDays'))
    common = {'version': VERSION, 'asOf': config['asOf'], 'reportingCurrency': home}
    if complete < as_of:
        return common | {'status': 'unavailable', 'reasons': [{'item': 'events', 'reason': 'EVENT_COVERAGE_INCOMPLETE'}], 'navMinor': None}

    held, earned = dict.fromkeys(assets, Fraction(0)), dict.fromkeys(assets, 0)
    for name, row in _keyed(config['openingHoldings'], 'assetId', 'assetId shares', 'openingHoldings').items():
        held[_known(name, assets, 'UNKNOWN_ASSET', 'openingHoldings')] = _positive(decimal(row['shares'], f'openingHoldings.{name}.shares'), f'openingHoldings.{name}.shares')
    cash = dict.fromkeys(currencies, 0)
    for name, row in _keyed(config['openingCash'], 'currency', 'currency amountMinor', 'openingCash').items():
        cash[_known(name, currencies, 'UNKNOWN_CURRENCY', 'openingCash')] = nonnegative(row['amountMinor'], f'openingCash.{name}.amountMinor')
    basis = {name: (row['openingShareBasisId'], first) for name, row in assets.items()}
    bases, receipts, moves, pending = {row['openingShareBasisId'] for row in assets.values()}, set(), [], []
    totals = {name: {'flowsMinor': 0, 'feesMinor': 0, 'dividendsMinor': 0, 'tradesMinor': 0, 'fxMinor': 0} for name in currencies}

    def book(event, effective, path, group, legs):
        """Post each leg to cash on its settlement date, or leave it owed."""
        settled = _settled(event, effective, as_of, receipts, path) if 'settlement' in event else effective
        for currency, value in legs:
            totals[currency][group] += value
            if settled is None:
                pending.append({'eventId': event['id'], 'currency': currency, 'amountMinor': str(value), 'settlesOn': event['settlesOn'],
                                'overdue': day(event['settlesOn'], path) < as_of})
            else:
                moves.append((settled, currency, value))

    for effective, event, path in _events(config, first, as_of):
        kind = event['kind']
        asset = _known(event['assetId'], assets, 'UNKNOWN_ASSET', f'{path}.assetId') if 'assetId' in event else None
        if kind == 'trade':
            if event['side'] not in ('buy', 'sell'):
                _refuse('INVALID_SIDE', f'{path}.side')
            shares = _positive(decimal(event['quantity'], f'{path}.quantity'), f'{path}.quantity')
            gross, fee = nonnegative(event['considerationMinor'], f'{path}.considerationMinor'), nonnegative(event['feeMinor'], f'{path}.feeMinor')
            if abs(shares * decimal(event['unitPriceMinor'], f'{path}.unitPriceMinor') - gross) > Fraction(1, 2):
                _refuse('CONSIDERATION_NOT_RECONCILED', f'{path}.considerationMinor')
            sign = 1 if event['side'] == 'buy' else -1
            held[asset] += sign * shares
            if held[asset] < 0:
                _refuse('LONG_HOLDING_REQUIRED', path)
            currency = assets[asset]['currency']
            book(event, effective, path, 'tradesMinor', [(currency, -sign * gross - fee)])
            totals[currency]['tradesMinor'] += fee
            totals[currency]['feesMinor'] -= fee
        elif kind == 'fx':
            sold, bought = (_known(event[k], currencies, 'UNKNOWN_CURRENCY', f'{path}.{k}') for k in ('sellCurrency', 'buyCurrency'))
            if sold == bought:
                _refuse('SAME_CURRENCY', path)
            book(event, effective, path, 'fxMinor', [(sold, -_positive(nonnegative(event['sellMinor'], f'{path}.sellMinor'), path)),
                                                     (bought, _positive(nonnegative(event['buyMinor'], f'{path}.buyMinor'), path))])
        elif kind in ('flow', 'fee'):
            currency = _known(event['currency'], currencies, 'UNKNOWN_CURRENCY', f'{path}.currency')
            value = amount(event['amountMinor'], f'{path}.amountMinor') if kind == 'flow' else -nonnegative(event['amountMinor'], f'{path}.amountMinor')
            book(event, effective, path, 'flowsMinor' if kind == 'flow' else 'feesMinor', [(currency, value)])
        elif kind == 'split':
            new, old = (integer(event[k], 1, 1000, f'{path}.{k}') for k in ('newShares', 'oldShares'))
            name = identity(event['outputShareBasisId'], f'{path}.outputShareBasisId')
            if name in bases:
                _refuse('DUPLICATE_SHARE_BASIS', f'{path}.outputShareBasisId')
            bases.add(name)
            held[asset], basis[asset] = held[asset] * Fraction(new, old), (name, effective)
        else:
            due = held[asset] * nonnegative(event['perShareMinor'], f'{path}.perShareMinor')
            value = round_even(due.numerator, due.denominator)
            earned[asset] += value
            book(event, effective, path, 'dividendsMinor', [(assets[asset]['currency'], value)])

    opening = dict(cash)
    for date in sorted({row[0] for row in moves}):
        for _, currency, value in (row for row in moves if row[0] == date):
            cash[currency] += value
        for currency, value in cash.items():
            if value < 0:
                _refuse('CASH_OVERDRAWN', f'{currency}.{date.isoformat()}')
    owed = {name: [int(row['amountMinor']) for row in pending if row['currency'] == name] for name in currencies}
    for name in currencies:
        if cash[name] + sum(owed[name]) != opening[name] + sum(totals[name].values()):
            _refuse('CASH_NOT_RECONCILED', name)

    marks = _keyed(config['marks'], 'assetId', 'assetId unitPriceMinor shareBasisId observedOn availableOn', 'marks')
    rates = _keyed(config['rates'], 'currency', 'currency reportingPerUnit observedOn availableOn', 'rates')
    for name in marks:
        _known(name, assets, 'UNKNOWN_ASSET', 'marks')
    for name in rates:
        if name == home or name not in currencies:
            _refuse('UNEXPECTED_RATE', f'rates.{name}')
    reasons, factor = [], {home: Fraction(1)}
    balances = []
    for name, row in currencies.items():
        payable, receivable = -sum(v for v in owed[name] if v < 0), sum(v for v in owed[name] if v > 0)
        balances.append({'currency': name, 'minorDigits': row['minorDigits'], 'openingMinor': str(opening[name]), 'settledMinor': str(cash[name]), 'receivableMinor': str(receivable),
                         'payableMinor': str(payable), 'availableMinor': str(cash[name] - payable), **{k: str(v) for k, v in totals[name].items()}})
        needed = cash[name] or owed[name] or any(held[a] and assets[a]['currency'] == name for a in assets)
        if name == home or not needed:
            continue
        rate = rates.get(name)
        problem = 'MISSING_RATE' if rate is None else _observed(rate, as_of, day('0001-01-01', 'rate'), rate_age, 'RATE')
        if problem:
            reasons.append({'item': name, 'reason': problem})
        else:
            factor[name] = _positive(decimal(rate['reportingPerUnit'], f'rates.{name}'), f'rates.{name}') * Fraction(10) ** (currencies[home]['minorDigits'] - row['minorDigits'])
    lines, total = [], sum(((cash[n] + sum(owed[n])) * factor[n] for n in currencies if n in factor), Fraction(0))
    for name, shares in held.items():
        line = {'assetId': name, 'currency': assets[name]['currency'], 'shares': ratio(shares), 'shareBasisId': basis[name][0], 'dividendsMinor': str(earned[name]), 'valueMinor': None, 'reportingValueMinor': None}
        lines.append(line)
        mark = marks.get(name)
        if not shares:
            continue
        problem = 'MISSING_MARK' if mark is None else 'MARK_SHARE_BASIS_MISMATCH' if mark['shareBasisId'] != basis[name][0] else _observed(mark, as_of, basis[name][1], mark_age, 'MARK')
        if problem:
            reasons.append({'item': name, 'reason': problem})
            continue
        value = shares * nonnegative(mark['unitPriceMinor'], f'marks.{name}.unitPriceMinor')
        line['valueMinor'] = ratio(value)
        if line['currency'] in factor:
            line['reportingValueMinor'] = ratio(value * factor[line['currency']])
            total += value * factor[line['currency']]
    return common | {'status': 'unavailable' if reasons else 'valued_paper', 'reasons': reasons, 'cash': balances, 'holdings': lines, 'pending': pending,
                     'reportingFactors': {name: ratio(value) for name, value in factor.items()},
                     'navMinor': None if reasons else ratio(total), 'navRoundedMinor': None if reasons else str(round_even(total.numerator, total.denominator)),
                     'reconciliation': _compare(config['statement'], held, cash, assets, currencies)}


def _compare(statement, held, cash, assets, currencies):
    """Differences from a custodian statement, ours less theirs. Nothing is adjusted to make them agree."""
    if statement is None:
        return {'status': 'no_statement', 'differences': []}
    fields(statement, 'statementId holdings settledCash', 'statement')
    theirs = {k: decimal(v['shares'], 'statement.shares') for k, v in _keyed(statement['holdings'], 'assetId', 'assetId shares', 'statement.holdings').items()}
    money = {k: amount(v['amountMinor'], 'statement.amountMinor') for k, v in _keyed(statement['settledCash'], 'currency', 'currency amountMinor', 'statement.settledCash').items()}
    found = [{'item': k, 'kind': 'shares', 'difference': ratio(held.get(k, Fraction(0)) - theirs.get(k, 0))} for k in sorted({*assets, *theirs}) if held.get(k, 0) != theirs.get(k, 0)]
    found += [{'item': k, 'kind': 'settled_cash_minor', 'difference': ratio(Fraction(cash.get(k, 0) - money.get(k, 0)))} for k in sorted({*currencies, *money}) if cash.get(k, 0) != money.get(k, 0)]
    return {'status': 'differences' if found else 'agrees', 'statementId': identity(statement['statementId'], 'statement.statementId'), 'differences': found}
