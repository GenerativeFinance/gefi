"""Rounding phantoms in GF-M62 and negative forward variance in GF-M63 (#174, #175)."""
from decimal import Decimal, ROUND_HALF_UP, localcontext
from fractions import Fraction as F
import math
import random
import unittest

from arbitrage_input_checks import calendar_check, rounding_check
from gefi_quant.calendar_spread import calendar_spread
from gefi_quant.fx_triangular import fx_triangular


def quote(name, base, term, bid, ask=None, fee='0'):
    return {'id': name, 'base': base, 'quote': term, 'bid': bid, 'ask': ask or bid, 'bidSize': '1000000', 'askSize': '1000000',
            'timestampMs': 1000, 'feeBps': fee, 'sourceId': 'synthetic'}


def cycle(quotes, threshold='0'):
    return {'startCurrency': 'USD', 'startAmount': '1000', 'asOfTimestampMs': 1000, 'latencyMs': 0, 'maxQuoteAgeMs': 500, 'minNetBps': threshold,
            'quotes': quotes, 'latencyScenariosMs': [], 'partialFillScenarios': [], 'requestedAssurance': 'none'}


def shown(value, places):
    with localcontext() as context:
        context.prec = 60
        return str((Decimal(value.numerator) / value.denominator).quantize(Decimal(1).scaleb(-places), ROUND_HALF_UP))


def option(near_vol, far_vol, near_price='4', far_price='6', far_forward='100', near_discount='1', far_discount='1'):
    def leg(name, expiry, quantity, price, vol, forward, discount):
        return {'contractId': name, 'expiryDate': expiry, 'multiplier': '1', 'quantity': quantity, 'price': price, 'priceBasis': 'tradable_contract_price',
                'sourceId': 's', 'optionType': 'call', 'strike': '100', 'forward': forward, 'discountFactor': discount, 'volatility': vol}
    return {'currency': 'USD', 'minorDigits': 2, 'contractType': 'option', 'underlyingId': 'u', 'valuationDate': '2027-01-01', 'rollDaysBeforeDelivery': 5,
            'near': leg('n', '2027-04-02', -1, near_price, near_vol, '100', near_discount), 'far': leg('f', '2027-07-02', 1, far_price, far_vol, far_forward, far_discount),
            'carry': None, 'scenarios': [], 'requestedAssurance': 'none'}


class RoundingCheckTests(unittest.TestCase):
    def test_hand_cycle(self):
        # 1000 USD buys 0.5 EUR per USD, sells at 4 and buys USD at 1.9: 2/1.9. At one decimal, worst is 3.95/(2.05*1.95).
        quotes = [quote('a', 'EUR', 'USD', '2'), quote('b', 'EUR', 'GBP', '4'), quote('c', 'USD', 'GBP', '1.9')]
        row = next(r for r in rounding_check(cycle(quotes), dict.fromkeys('abc', 1)) if r['path'][1] == 'EUR')
        self.assertEqual(row['netBps'], (F(4) / 2 / F('1.9') - 1) * 10_000)
        self.assertEqual(row['leastFavourableNetBps'], (F('3.95') / F('2.05') / F('1.95') - 1) * 10_000)
        self.assertEqual(row['status'], 'within_rounding')

    def test_consistent_markets_never_survive_rounding(self):
        rng, phantoms = random.Random(174), 0
        for _ in range(300):
            eurusd, usdjpy = F(rng.randint(8000, 14000), 10_000) + F(1, 77_777), F(rng.randint(90_000, 170_000), 1000) + F(1, 7777)
            places = rng.randint(3, 6)
            pairs = (('a', 'EUR', 'USD', eurusd), ('b', 'EUR', 'JPY', eurusd * usdjpy), ('c', 'JPY', 'USD', 1 / usdjpy))
            supplied = cycle([quote(name, base, term, shown(rate, places)) for name, base, term, rate in pairs])
            rows, output = rounding_check(supplied, dict.fromkeys('abc', places)), fx_triangular(supplied)
            reported = {tuple(c['path']): c for c in output['cycles']}
            self.assertEqual(len(rows), len(reported))
            for row in rows:
                other = reported[tuple(row['path'])]
                exact = other['netBps']['exact']
                self.assertEqual(row['netBps'], F(int(exact['numerator']), int(exact['denominator'])))
                self.assertNotEqual(row['status'], 'survives_rounding')
                self.assertEqual(row['status'] == 'within_rounding', other['status'] == 'opportunity')
                phantoms += row['status'] == 'within_rounding'
        self.assertGreater(phantoms, 200)

    def test_real_edge_fee_and_threshold(self):
        quotes = [quote('a', 'EUR', 'USD', '1.2000', '1.2001'), quote('b', 'EUR', 'GBP', '0.7600', '0.7601'), quote('c', 'GBP', 'USD', '1.6000', '1.6001')]
        def status(fee='0', threshold='0'):
            rows = rounding_check(cycle([{**q, 'feeBps': fee} for q in quotes], threshold), dict.fromkeys('abc', 4))
            return next(r for r in rows if r['path'][1] == 'EUR')
        edge = status()
        self.assertEqual(edge['status'], 'survives_rounding')
        self.assertEqual(status(fee='50')['status'], 'below_threshold')
        self.assertEqual(status(threshold='500')['status'], 'below_threshold')
        charged = fx_triangular(cycle([{**q, 'feeBps': '5'} for q in quotes]))['cycles']
        exact = next(c for c in charged if c['path'][1] == 'EUR')['netBps']['exact']
        self.assertEqual(status(fee='5')['netBps'], F(int(exact['numerator']), int(exact['denominator'])))
        self.assertEqual(status(threshold=str(math.ceil(edge['leastFavourableNetBps'])))['status'], 'within_rounding')

    def test_tradable_prices_lose_nothing_and_decimals_are_declared(self):
        quotes = [quote('a', 'EUR', 'USD', '2'), quote('b', 'EUR', 'GBP', '4'), quote('c', 'USD', 'GBP', '1.9')]
        for row in rounding_check(cycle(quotes), dict.fromkeys('abc')):
            self.assertEqual(row['netBps'], row['leastFavourableNetBps'])
        for decimals in ({'a': 1}, dict.fromkeys('abc', -1), dict.fromkeys('abc', True)):
            with self.assertRaisesRegex(ValueError, 'decimals'):
                rounding_check(cycle(quotes), decimals)


class CalendarCheckTests(unittest.TestCase):
    def test_falling_total_variance_is_priced_by_the_producer_and_flagged_here(self):
        # 91 and 182 days: 0.4^2 * 91 = 14.56 against 0.2^2 * 182 = 7.28. Over the 91 days between, 0.04*2 - 0.16 = -0.08.
        supplied = option('0.4', '0.2')
        result = calendar_check(supplied)
        self.assertEqual((result['status'], result['reason'], result['forwardVariance']), ('calendar_arbitrage', 'volatilities', F(-8, 100)))
        values = calendar_spread(supplied)['modelLegValuesPerUnit']
        self.assertLess(values['far'], values['near'])

    def test_flat_variance_is_the_boundary(self):
        self.assertEqual(calendar_check(option('0.2', '0.2'))['forwardVariance'], F(4, 100))
        # 0.4^2 * 91 = 0.2828...^2 * 182, so a hair above that is allowed and a hair below is not.
        self.assertEqual(calendar_check(option('0.4', '0.28285'))['status'], 'consistent')
        self.assertEqual(calendar_check(option('0.4', '0.28284'))['status'], 'calendar_arbitrage')

    def test_quoted_prices_are_checked_after_discounting(self):
        self.assertEqual(calendar_check(option('0.2', '0.2', '6', '5'))['reason'], 'quoted_prices')
        # 6 today against 5.9 discounted at 0.98 is 6.02 forward: no arbitrage.
        self.assertEqual(calendar_check(option('0.2', '0.2', '6', '5.9', far_discount='0.98'))['status'], 'consistent')
        self.assertEqual(calendar_check(option('0.2', '0.2', '6', '6'))['status'], 'consistent')
        self.assertEqual(calendar_check(option('0.4', '0.2', '6', '5'))['reason'], 'volatilities_and_quoted_prices')

    def test_different_moneyness_is_not_called_consistent(self):
        result = calendar_check(option('0.4', '0.2', far_forward='101'))
        self.assertEqual((result['status'], result['forwardVariance']), ('not_comparable', None))

    def test_flag_agrees_with_model_prices_on_random_volatilities(self):
        rng, flagged = random.Random(175), 0
        for _ in range(300):
            supplied = option(f'{rng.randint(5, 90) / 100:.2f}', f'{rng.randint(5, 90) / 100:.2f}')
            values = calendar_spread(supplied)['modelLegValuesPerUnit']
            arbitrage = calendar_check(supplied)['status'] == 'calendar_arbitrage'
            self.assertEqual(arbitrage, values['far'] < values['near'])
            flagged += arbitrage
        self.assertTrue(30 < flagged < 270)

    def test_unsupported_shapes(self):
        futures = {**option('0.2', '0.2'), 'contractType': 'futures'}
        swapped = option('0.2', '0.2')
        swapped['near'], swapped['far'] = swapped['far'], swapped['near']
        strikes = option('0.2', '0.2')
        strikes['far']['strike'] = '101'
        for supplied, code in ((futures, 'option_calendar_only'), (swapped, 'expiry_order'), (strikes, 'strike_or_type')):
            with self.assertRaisesRegex(ValueError, code):
                calendar_check(supplied)


if __name__ == '__main__':
    unittest.main()
