"""Cash ledger for a paper replay with spread, fee, borrow, turnover and roll costs. Refs #1562.

One currency, fully funded unit-multiplier instruments, supplied quotes, no orders. The gross result is measured at mid
from held positions; every cost is measured where it is charged. The two must add up to the change in equity exactly.
"""
from collections import defaultdict
from fractions import Fraction

from gefi_quant.cash import NumericalError, format_money, integer
from gefi_quant.forecast_common import rows
from gefi_quant.reference_common import decimal, fields, identity, nonnegative, ratio

VERSION = 'replay-cost-ledger-1.0.0'
LIMIT_MS = 2**53 - 1
YEAR_MS = 360 * 86_400_000  # ACT/360
KINDS = {'quote': 'instrumentId bidMinor askMinor bidSize askSize', 'trade': 'instrumentId quantity',
         'roll': 'fromInstrumentId toInstrumentId'}


class _Book:
    def __init__(self, cash, terms):
        self.cash, self.terms = Fraction(cash), terms
        self.position, self.quotes = defaultdict(int), {}
        self.gross, self.turnover = Fraction(0), Fraction(0)
        self.costs = dict.fromkeys(('spread', 'fee', 'borrow'), Fraction(0))
        self.roll_cost = Fraction(0)
        self.clock = None

    def mid(self, key):
        return Fraction(self.quotes[key]['bid'] + self.quotes[key]['ask'], 2)

    def equity(self, liquidation):
        """At mid, or at the prices that would close every position now (bid for a long, ask for a short)."""
        def price(key, held):
            return self.quotes[key]['bid' if held > 0 else 'ask'] if liquidation else self.mid(key)
        return self.cash + sum(held * price(key, held) for key, held in self.position.items() if held)

    def short_value(self):
        return sum(-held * self.quotes[key]['ask'] for key, held in self.position.items() if held < 0)

    def accrue(self, now):
        """Borrow on each short since the last event, at the quote that stood over that interval."""
        if self.clock is not None:
            for key, held in self.position.items():
                if held < 0:
                    fee = -held * self.quotes[key]['ask'] * self.terms['borrow'][key] / 10_000 * Fraction(now - self.clock, YEAR_MS)
                    self.cash -= fee
                    self.costs['borrow'] += fee
        self.clock = now

    def quote(self, key, quote):
        before = self.mid(key) if key in self.quotes else None
        self.quotes[key] = quote
        if before is not None:
            self.gross += self.position[key] * (self.mid(key) - before)

    def refusal(self, legs, now):
        """The first reason these legs cannot all fill, on a copy of the balances. No partial or resized fill."""
        cash, positions, used = self.cash, dict(self.position), defaultdict(int)
        for key, quantity in legs:
            quote = self.quotes.get(key)
            if quote is None or now - quote['at'] > self.terms['age']:
                return 'quote_missing_or_stale'
            if quantity % self.terms['lot']:
                return 'not_a_whole_lot'
            side = 'ask' if quantity > 0 else 'bid'
            used[key, side] += abs(quantity)
            if used[key, side] > quote[f'{side}Size'] - quote[f'{side}Used']:
                return 'displayed_size_exceeded'
            value = quantity * quote[side]
            cash -= value + abs(value) * self.terms['fee'] / 10_000
            positions[key] = positions.get(key, 0) + quantity
            if positions[key] < 0 and self.terms['borrow'].get(key) is None:
                return 'no_borrow'
        # Short-sale proceeds stay pledged against the short at its buy-back price.
        pledged = sum(-held * self.quotes[key]['ask'] for key, held in positions.items() if held < 0)
        return 'unfunded' if cash < pledged else None

    def fill(self, legs):
        spent = Fraction(0)
        for key, quantity in legs:
            side = 'ask' if quantity > 0 else 'bid'
            price, notional = self.quotes[key][side], abs(quantity) * self.quotes[key][side]
            spread, fee = abs(quantity) * abs(price - self.mid(key)), notional * self.terms['fee'] / 10_000
            self.quotes[key][f'{side}Used'] += abs(quantity)
            self.cash -= quantity * price + fee
            self.position[key] += quantity
            self.turnover += notional
            self.costs['spread'] += spread
            self.costs['fee'] += fee
            spent += spread + fee
        return spent


def _terms(config):
    borrow = {}
    for i, row in enumerate(rows(config['instruments'], 'instruments', 100, 1)):
        path = f'instruments.{i}'
        fields(row, 'instrumentId borrowBps', path)
        key = identity(row['instrumentId'], f'{path}.instrumentId')
        if key in borrow:
            raise NumericalError('DUPLICATE_INSTRUMENT', path)
        borrow[key] = decimal(row['borrowBps'], f'{path}.borrowBps') if row['borrowBps'] is not None else None
        if borrow[key] is not None and borrow[key] < 0:
            raise NumericalError('NEGATIVE_DOMAIN', f'{path}.borrowBps')
    fee = decimal(config['feeBps'], 'feeBps')
    if not 0 <= fee <= 10_000:
        raise NumericalError('FEE_DOMAIN', 'feeBps')
    return {'borrow': borrow, 'fee': fee, 'lot': integer(config['lotSize'], 1, 10**12, 'lotSize'),
            'age': integer(config['maxQuoteAgeMs'], 0, LIMIT_MS, 'maxQuoteAgeMs')}


def _legs(book, event, path):
    if event['kind'] == 'trade':
        quantity = event['quantity']
        if type(quantity) is not int or not 0 < abs(quantity) <= 10**12:
            raise NumericalError('INVALID_INTEGER', f'{path}.quantity')
        return [(event['instrumentId'], quantity)]
    held = book.position[event['fromInstrumentId']]
    if event['fromInstrumentId'] == event['toInstrumentId']:
        raise NumericalError('ROLL_TO_ITSELF', path)
    return [(event['fromInstrumentId'], -held), (event['toInstrumentId'], held)] if held else []


def replay_cost_ledger(config):
    """Replay time-ordered events. A leg that cannot fill in full is refused; nonpositive equity ends the replay."""
    fields(config, 'currency minorDigits openingCashMinor feeBps lotSize maxQuoteAgeMs instruments events', 'replay')
    format_money('0', config['currency'], config['minorDigits'])
    opening = nonnegative(config['openingCashMinor'], 'openingCashMinor')
    if not opening:
        raise NumericalError('NONPOSITIVE_OPENING_EQUITY', 'openingCashMinor')
    book = _Book(opening, _terms(config))
    steps, exhausted = [], None
    events = rows(config['events'], 'events', 10_000, 1)
    for i, event in enumerate(events):
        path = f'events.{i}'
        if not isinstance(event, dict) or event.get('kind') not in KINDS:
            raise NumericalError('EVENT_KIND', path)
        fields(event, f"atMs kind {KINDS[event['kind']]}", path)
        now = integer(event['atMs'], 0, LIMIT_MS, f'{path}.atMs')
        if book.clock is not None and now < book.clock:
            raise NumericalError('EVENT_ORDER', path)
        for name in ('instrumentId', 'fromInstrumentId', 'toInstrumentId'):
            if name in event and event[name] not in book.terms['borrow']:
                raise NumericalError('UNKNOWN_INSTRUMENT', f'{path}.{name}')
        book.accrue(now)
        step = {'index': i, 'atMs': now, 'kind': event['kind'], 'status': 'applied'}
        if event['kind'] == 'quote':
            bid, ask = (nonnegative(event[k], f'{path}.{k}') for k in ('bidMinor', 'askMinor'))
            if not 0 < bid <= ask:
                raise NumericalError('CROSSED_OR_NONPOSITIVE_QUOTE', path)
            sizes = {f'{side}Size': integer(event[f'{side}Size'], 0, 10**12, f'{path}.{side}Size') for side in ('bid', 'ask')}
            book.quote(event['instrumentId'], {'bid': bid, 'ask': ask, 'at': now, 'bidUsed': 0, 'askUsed': 0, **sizes})
        else:
            legs = _legs(book, event, path)
            reason = book.refusal(legs, now) if legs else 'nothing_to_roll'
            if reason:
                step.update(status='refused', reason=reason)
            else:
                spent = book.fill(legs)
                if event['kind'] == 'roll':
                    book.roll_cost += spent
        equity = book.equity(liquidation=True)
        steps.append({**step, 'cashMinor': ratio(book.cash), 'liquidationEquityMinor': ratio(equity)})
        if equity <= 0:
            exhausted = i
            break
    at_mid = book.equity(liquidation=False)
    if at_mid - opening != book.gross - sum(book.costs.values()):
        raise ArithmeticError('replay costs do not reconcile with cash and positions')
    closing = book.equity(liquidation=True)
    return {'version': VERSION, 'scope': 'synthetic_paper_only', 'liveOrderCount': 0, 'currency': config['currency'], 'minorDigits': config['minorDigits'],
            'status': 'equity_exhausted' if exhausted is not None else 'complete', 'exhaustedAtEvent': exhausted,
            'excludedEvents': len(events) - len(steps), 'steps': steps, 'openingEquityMinor': str(opening),
            'grossAtMidMinor': ratio(book.gross), 'costsMinor': {k: ratio(v) for k, v in book.costs.items()},
            # Roll cost is the part of spread and fee spent rolling. It is never charged a second time.
            'rollCostIncludedMinor': ratio(book.roll_cost), 'closingEquityAtMidMinor': ratio(at_mid),
            'closingLiquidationEquityMinor': ratio(closing), 'cashMinor': ratio(book.cash), 'pledgedToShortsMinor': ratio(book.short_value()),
            'turnoverMinor': ratio(book.turnover), 'turnoverToOpeningEquity': ratio(book.turnover / opening),
            # The return of an exhausted account is not a number to rank.
            'netReturn': ratio(closing / opening - 1) if exhausted is None else None,
            'positions': {key: held for key, held in sorted(book.position.items()) if held}}
