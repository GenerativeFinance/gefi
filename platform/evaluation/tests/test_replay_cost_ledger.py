"""Hand arithmetic for the replay cost ledger (#1562). Amounts are USD cents."""
from copy import deepcopy
from fractions import Fraction as F
import random
import unittest

from gefi_quant.cash import NumericalError
from replay_cost_ledger import replay_cost_ledger

DAY = 86_400_000


def quote(at, key, bid, ask, size=10**6):
    return {'atMs': at, 'kind': 'quote', 'instrumentId': key, 'bidMinor': str(bid), 'askMinor': str(ask), 'bidSize': size, 'askSize': size}


def trade(at, key, quantity):
    return {'atMs': at, 'kind': 'trade', 'instrumentId': key, 'quantity': quantity}


def config(events, **changes):
    return {'currency': 'USD', 'minorDigits': 2, 'openingCashMinor': '10000000', 'feeBps': '10', 'lotSize': 1, 'maxQuoteAgeMs': 500,
            'instruments': [{'instrumentId': 'A', 'borrowBps': '360'}, {'instrumentId': 'B', 'borrowBps': None}], 'events': events, **changes}


def value(ratio):
    return F(int(ratio['numerator']), int(ratio['denominator']))


class ReplayCostLedgerTests(unittest.TestCase):
    def test_thousand_shares_are_unfunded_and_999_leave_ten_cents(self):
        # 100,000 opening, price 100, 10 bps: 1,000 cost 100,100; 999 cost 99,999.90.
        result = replay_cost_ledger(config([quote(0, 'A', 10000, 10000), trade(0, 'A', 1000), trade(0, 'A', 999)]))
        self.assertEqual([(s['status'], s.get('reason')) for s in result['steps']], [('applied', None), ('refused', 'unfunded'), ('applied', None)])
        self.assertEqual((value(result['cashMinor']), result['positions']), (10, {'A': 999}))

    def test_round_trip_pays_the_spread_once_and_each_fee(self):
        # Buy 100 at 101, sell at 99, mid flat at 100: spread 200.00, fees 10.10 + 9.90, turnover 20,000.
        result = replay_cost_ledger(config([quote(0, 'A', 9900, 10100), trade(0, 'A', 100), trade(1, 'A', -100)]))
        self.assertEqual({k: value(v) for k, v in result['costsMinor'].items()}, {'spread': 20000, 'fee': 2000, 'borrow': 0})
        self.assertEqual((value(result['grossAtMidMinor']), value(result['cashMinor'])), (0, 10_000_000 - 22000))
        self.assertEqual((value(result['turnoverMinor']), value(result['turnoverToOpeningEquity'])), (2_000_000, F(1, 5)))
        self.assertEqual(value(result['netReturn']), F(-22, 10000))

    def test_short_pays_dated_borrow_and_pledges_its_proceeds(self):
        # Short 100 at 100. 3.6% ACT/360 for 10 days on 10,000 is 10.00. Then the price falls to 90.
        events = [quote(0, 'A', 10000, 10000), trade(0, 'A', -100), quote(10 * DAY, 'A', 9000, 9000)]
        result = replay_cost_ledger(config(events, feeBps='0'))
        self.assertEqual((value(result['costsMinor']['borrow']), value(result['grossAtMidMinor'])), (1000, 100_000))
        self.assertEqual((value(result['pledgedToShortsMinor']), value(result['closingLiquidationEquityMinor'])), (900_000, 10_099_000))
        # Proceeds of a full-size short cannot buy anything else.
        full = [quote(0, 'A', 10000, 10000), quote(0, 'B', 10000, 10000), trade(0, 'A', -1000), trade(0, 'B', 1001)]
        self.assertEqual(replay_cost_ledger(config(full, feeBps='0'))['steps'][-1]['reason'], 'unfunded')
        full[-1] = trade(0, 'B', 1000)
        self.assertEqual(replay_cost_ledger(config(full, feeBps='0'))['steps'][-1]['status'], 'applied')

    def test_roll_cost_is_reported_and_not_charged_twice(self):
        # Hold 10 A; roll at A 99/101 and B 109/111: spread 10 + 10, fees 0.99 + 1.11.
        roll = {'atMs': 0, 'kind': 'roll', 'fromInstrumentId': 'A', 'toInstrumentId': 'B'}
        result = replay_cost_ledger(config([quote(0, 'A', 9900, 10100), quote(0, 'B', 10900, 11100), trade(0, 'A', 10), roll]))
        self.assertEqual((value(result['rollCostIncludedMinor']), result['positions']), (2210, {'B': 10}))
        self.assertEqual(value(result['costsMinor']['spread']) + value(result['costsMinor']['fee']), 2210 + 1101)
        # Both legs or neither: with no size on B, A is still held.
        thin = replay_cost_ledger(config([quote(0, 'A', 9900, 10100), quote(0, 'B', 10900, 11100, 9), trade(0, 'A', 10), roll]))
        self.assertEqual((thin['steps'][-1]['reason'], thin['positions']), ('displayed_size_exceeded', {'A': 10}))
        self.assertEqual(replay_cost_ledger(config([quote(0, 'A', 1, 1), roll]))['steps'][-1]['reason'], 'nothing_to_roll')

    def test_nonpositive_equity_stops_the_replay(self):
        for ask, status in ((19999, 'complete'), (20000, 'equity_exhausted')):
            events = [quote(0, 'A', 10000, 10000), trade(0, 'A', -1000), quote(0, 'A', ask, ask), quote(0, 'A', 1, 1)]  # no time passes, so no borrow
            result = replay_cost_ledger(config(events, feeBps='0'))
            self.assertEqual(result['status'], status)
            self.assertEqual(value(result['steps'][2]['liquidationEquityMinor']), (20000 - ask) * 1000)
            if status == 'equity_exhausted':
                # The later fall to 0.01 cannot revive the account.
                self.assertEqual((result['exhaustedAtEvent'], result['excludedEvents'], result['netReturn']), (2, 1, None))

    def test_availability_refusals(self):
        for events, reason in (
            ([trade(0, 'A', 1)], 'quote_missing_or_stale'),
            ([quote(0, 'A', 100, 100), trade(501, 'A', 1)], 'quote_missing_or_stale'),
            ([quote(0, 'A', 100, 100), trade(500, 'A', 1)], None),
            ([quote(0, 'A', 100, 100, 5), trade(0, 'A', 5), trade(0, 'A', 1)], 'displayed_size_exceeded'),
            ([quote(0, 'B', 100, 100), trade(0, 'B', -1)], 'no_borrow'),
        ):
            with self.subTest(reason=reason):
                self.assertEqual(replay_cost_ledger(config(events))['steps'][-1].get('reason'), reason)
        lots = replay_cost_ledger(config([quote(0, 'A', 100, 100), trade(0, 'A', 99), trade(0, 'A', 100)], lotSize=100))
        self.assertEqual([s.get('reason') for s in lots['steps']], [None, 'not_a_whole_lot', None])

    def test_future_events_do_not_change_past_steps(self):
        events = [quote(0, 'A', 9990, 10010), trade(1, 'A', -50), quote(DAY, 'A', 10100, 10120), trade(DAY, 'A', 20), quote(2 * DAY, 'A', 9000, 9010)]
        steps = replay_cost_ledger(config(events))['steps']
        for cut in range(1, len(events)):
            self.assertEqual(replay_cost_ledger(config(events[:cut]))['steps'], steps[:cut])
            mutated = deepcopy(events)
            for event in mutated[cut:]:
                event.update({'bidMinor': '1', 'askMinor': '99999'} if event['kind'] == 'quote' else {'quantity': 7})
            self.assertEqual(replay_cost_ledger(config(mutated))['steps'][:cut], steps[:cut])

    def test_random_paths_against_a_separate_cash_ledger(self):
        """Rebuild cash from the applied fills alone. The module's identity uses mid moves instead."""
        rng, applied = random.Random(1562), 0
        for _ in range(100):
            at, last, events = 0, {}, []
            for key in 'AB':
                bid = rng.randint(50, 200)
                last[key] = (bid, bid + rng.randint(0, 5))
                events.append(quote(0, key, *last[key]))
            for _ in range(30):
                at += rng.choice([0, 100, DAY])
                key = rng.choice('AB')
                if rng.random() < 0.6:
                    bid = rng.randint(50, 200)
                    events.append(quote(at, key, bid, bid + rng.randint(0, 5)))
                else:
                    events.append(trade(at, key, rng.choice([-1, 1]) * rng.randint(1, 60)))
            result = replay_cost_ledger(config(events, openingCashMinor='20000', maxQuoteAgeMs=2 * DAY))
            cash, held, book, clock = F(20000), {'A': 0, 'B': 0}, {}, 0
            for step, event in zip(result['steps'], events):
                if held['A'] < 0:
                    cash += held['A'] * book['A'][1] * F(360, 10_000) * F(event['atMs'] - clock, 360 * DAY)
                clock = event['atMs']
                if event['kind'] == 'quote':
                    book[event['instrumentId']] = (int(event['bidMinor']), int(event['askMinor']))
                elif step['status'] == 'applied':
                    bid, ask = book[event['instrumentId']]
                    n = event['quantity']
                    cash -= F(1001, 1000) * n * ask if n > 0 else F(999, 1000) * n * bid
                    held[event['instrumentId']] += n
                    applied += 1
                equity = cash + sum(n * book[k][0 if n > 0 else 1] for k, n in held.items() if n)
                self.assertEqual((value(step['cashMinor']), value(step['liquidationEquityMinor'])), (cash, equity))
            self.assertEqual(result['positions'], {k: n for k, n in held.items() if n})
        self.assertGreater(applied, 200)

    def test_invalid_input_is_refused(self):
        good = quote(0, 'A', 100, 100)
        for changes, code in (
            ({'events': [quote(0, 'A', 101, 100)]}, 'CROSSED_OR_NONPOSITIVE_QUOTE'), ({'events': [quote(0, 'A', 0, 1)]}, 'CROSSED_OR_NONPOSITIVE_QUOTE'),
            ({'events': [quote(1, 'A', 1, 1), good]}, 'EVENT_ORDER'), ({'events': [quote(0, 'C', 1, 1)]}, 'UNKNOWN_INSTRUMENT'),
            ({'events': [{'atMs': 0, 'kind': 'order'}]}, 'EVENT_KIND'), ({'events': [trade(0, 'A', 0)]}, 'INVALID_INTEGER'),
            ({'events': [{'atMs': 0, 'kind': 'roll', 'fromInstrumentId': 'A', 'toInstrumentId': 'A'}]}, 'ROLL_TO_ITSELF'),
            ({'openingCashMinor': '0'}, 'NONPOSITIVE_OPENING_EQUITY'), ({'feeBps': '10001'}, 'FEE_DOMAIN'),
            ({'instruments': [{'instrumentId': 'A', 'borrowBps': '-1'}]}, 'NEGATIVE_DOMAIN'), ({'live': True}, 'INPUT_FIELDS'),
        ):
            with self.subTest(code=code), self.assertRaisesRegex(NumericalError, code):
                replay_cost_ledger(config([good], **changes) if 'events' not in changes else {**config([]), **changes})


if __name__ == '__main__':
    unittest.main()
