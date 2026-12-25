"""GF-M62: sizes, ages, partial fills, rounding at its exact boundary and refusals (#1236)."""
from fractions import Fraction as F
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.fx_triangular import fx_triangular as fx_100
from gefi_quant.fx_triangular_110 import fx_triangular as fx_110
from test_m62_fx_triangular import base

PATH = ['USD', 'EUR', 'GBP', 'USD']


def quotes(c=None, **changes):
    c = c or base()
    for q in c['quotes']:
        q.update(changes.get(q['id'], {}))
    return c


def rounded(c, *decimals):
    for q, places in zip(c['quotes'], decimals):
        q['roundedToDecimals'] = places
    return c


def exact(number):
    return F(int(number['exact']['numerator']), int(number['exact']['denominator']))


def cycle(result):
    return next(x for x in result['cycles'] if x['path'] == PATH)


class Refusals(unittest.TestCase):
    def refused(self, code, call, *args):
        with self.assertRaises(NumericalError) as caught:
            call(*args)
        if code:
            self.assertEqual(caught.exception.code, code)


class Cycles(Refusals):
    def test_displayed_sizes_limit_the_start_amount(self):
        # Buying at most 1000 EUR costs 1200 USD. The other sizes would allow more.
        for start, traded in (('5000', 1200), ('1000', 1000)):
            c = {**quotes(eurusd=dict(askSize='1000')), 'startAmount': start}
            found = cycle(fx_100(c))
            self.assertEqual((exact(found['limitingStartNotional']), exact(found['executedStartNotional'])), (1200, traded))

    def test_no_size_is_no_opportunity(self):
        found = cycle(fx_100(quotes(eurusd=dict(askSize='0'), eurgbp=dict(bid='0.76', ask='0.76'))))
        self.assertGreater(found['netBps']['value'], 0)
        self.assertEqual((found['status'], found['executedStartNotional']['value']), ('no_opportunity', 0))

    def test_what_is_not_filled_stays_in_its_currency(self):
        c = {**base(), 'partialFillScenarios': [dict(id='quarter', legFillFractions=['0.25', '1', '1'])]}
        row, = cycle(fx_100(c))['partialFills']
        self.assertEqual(exact(row['residualInventory']['USD']), 750)
        self.assertEqual(exact(row['startCurrencyPnLExcludingResidual']), -750)

    def test_ages(self):
        c = quotes(eurusd=dict(timestampMs=1_100), gbpusd=dict(timestampMs=500), eurgbp=dict(timestampMs=400))  # now is 1100
        result = fx_100(c)
        self.assertEqual((cycle(result)['quoteAgesMs'], cycle(result)['maxQuoteAgeMs']), ([0, 700, 600], 700))
        # Both directions use the two old quotes, and each is refused once.
        self.assertEqual(result['staleRejectionCount'], 2)
        # Quotes are 100 old, so another 400 reaches the limit of 500 and 401 passes it. The declared latency is not added.
        late = cycle(fx_100({**base(), 'latencyMs': 100, 'latencyScenariosMs': [400, 401]}))['latencySensitivity']
        self.assertEqual([row['eligible'] for row in late], [True, False])

    def test_refusals(self):
        for code, c in (
                ('INVALID_CURRENCY', quotes(eurusd=dict(base='EURO'))),
                ('QUOTE_LIMIT', {**base(), 'quotes': base()['quotes'] * 22}),
                ('DUPLICATE_ID', quotes(eurusd=dict(id='gbpusd'))),
                ('SAME_CURRENCY_PAIR', quotes(eurusd=dict(quote='EUR'))),
                ('QUOTE_DOMAIN', quotes(eurusd=dict(bid='0'))),
                ('QUOTE_DOMAIN', quotes(eurusd=dict(bidSize='-1'))),
                ('QUOTE_DOMAIN', quotes(eurusd=dict(feeBps='10000'))),
                ('ZERO_DOMAIN', {**base(), 'startAmount': '0'}),
                ('SCENARIO_LIMIT', {**base(), 'latencyScenariosMs': [1] * 17}),
                ('SCENARIO_LIMIT', {**base(), 'partialFillScenarios': [dict(id=f'p{i}', legFillFractions=['1'] * 3) for i in range(17)]}),
                ('FILL_FRACTIONS', {**base(), 'partialFillScenarios': [dict(id='p', legFillFractions=['1', '1'])]}),
                ('FILL_FRACTIONS', {**base(), 'partialFillScenarios': [dict(id='p', legFillFractions=['1', '1', '1.5'])]})):
            with self.subTest(code=code):
                self.refused(code, fx_100, c)


class Rounding(Refusals):
    def test_either_price_may_be_too_fine(self):
        good = dict(bid='1.1', ask='1.2')
        fx_110(rounded(quotes(eurusd=good), 1, 1, 2))
        for finer in (dict(bid='1.11'), dict(ask='1.21')):
            self.refused('PRICE_FINER_THAN_DECLARED', fx_110, rounded(quotes(eurusd={**good, **finer}), 1, 1, 2))

    def test_an_edge_equal_to_the_minimum_is_refused(self):
        # At one decimal the least favourable prices are 1.25, 1.25 and 1.05: 1 / 1.25 * 1.25 * 1.05 is 500 bps.
        c = quotes(eurusd=dict(bid='1.2', ask='1.2'), eurgbp=dict(bid='1.3', ask='1.3'), gbpusd=dict(bid='1.1', ask='1.1'))
        for minimum, status in (('500', 'rejected_within_rounding'), ('499.999999', 'opportunity')):
            found = cycle(fx_110(rounded({**c, 'minNetBps': minimum}, 1, 1, 1)))
            self.assertEqual((exact(found['leastFavourableNetBps']), found['status']), (500, status))

    def test_fees_still_apply(self):
        c = quotes(eurusd=dict(bid='1.2', ask='1.2'), eurgbp=dict(bid='1.3', ask='1.3', feeBps='1000'), gbpusd=dict(bid='1.1', ask='1.1'))
        # A fee of 10% on one leg leaves 1.05 * 0.9.
        self.assertEqual(exact(cycle(fx_110(rounded(c, 1, 1, 1)))['leastFavourableNetBps']), -550)


if __name__ == '__main__':
    unittest.main()
