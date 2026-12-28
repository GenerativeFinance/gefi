"""GF-M62 1.1.0: an edge that rounding could explain is not an opportunity."""
from fractions import Fraction as F
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.fx_triangular_110 import fx_triangular
from test_m62_fx_triangular import base


def priced(decimals, **quotes):
    c = base()
    for q in c['quotes']:
        q.update(roundedToDecimals=decimals, **quotes.get(q['id'], {}))
    return c


def worst(c, path):
    """The cycle at the unrounded prices that hurt most, straight from the quotes."""
    value = F(1)
    for source, target in zip(path, path[1:]):
        q = next(q for q in c['quotes'] if {q['base'], q['quote']} == {source, target})
        half = F(0) if q['roundedToDecimals'] is None else F(1, 2 * 10 ** q['roundedToDecimals'])
        value = value * (F(q['bid']) - half) if source == q['base'] else value / (F(q['ask']) + half)
    return float((value - 1) * 10_000)


class RoundingTests(unittest.TestCase):
    def test_same_quotes_with_coarse_fine_and_exact_prices(self):
        better = {'eurgbp': dict(bid='0.76', ask='0.76')}  # 133 bps as displayed
        for decimals, status in ((2, 'rejected_within_rounding'), (4, 'opportunity'), (None, 'opportunity')):
            with self.subTest(decimals=decimals):
                c = priced(decimals, **better)
                result = fx_triangular(c)
                cycle = next(x for x in result['cycles'] if x['netBps']['value'] > 0)
                self.assertEqual(cycle['status'], status)
                self.assertAlmostEqual(cycle['leastFavourableNetBps']['value'], worst(c, cycle['path']), delta=1e-9)
                self.assertEqual((result['opportunityCount'], result['roundingRejectionCount']), (1, 0) if status == 'opportunity' else (0, 1))

    def test_the_minimum_edge_must_survive_rounding(self):
        c = priced(4, eurgbp=dict(bid='0.76', ask='0.76'))
        cycle = next(x for x in fx_triangular(c)['cycles'] if x['status'] == 'opportunity')
        floor = cycle['leastFavourableNetBps']['value']
        for minimum, status in ((floor - .01, 'opportunity'), (floor + .01, 'rejected_within_rounding')):
            c['minNetBps'] = f'{minimum:.6f}'
            self.assertIn(status, [x['status'] for x in fx_triangular(c)['cycles']])

    def test_rounded_markets_without_arbitrage_never_show_one(self):
        rng, phantom = random.Random(5), 0
        for _ in range(200):
            eur, gbp = rng.uniform(1, 1.4), rng.uniform(1.2, 1.7)
            quotes = {k: dict(bid=f'{v:.4f}', ask=f'{v:.4f}') for k, v in (('eurusd', eur), ('gbpusd', gbp), ('eurgbp', eur / gbp))}
            result = fx_triangular(priced(4, **quotes))
            self.assertEqual(result['opportunityCount'], 0)
            phantom += result['roundingRejectionCount']
        self.assertGreater(phantom, 100)

    def test_stale_stays_stale_and_bad_precision_is_refused(self):
        c = priced(2, eurgbp=dict(bid='0.76', ask='0.76', timestampMs=0))
        self.assertEqual({x['status'] for x in fx_triangular(c)['cycles']}, {'rejected_stale_quote'})
        with self.assertRaisesRegex(NumericalError, 'PRICE_FINER_THAN_DECLARED'):
            fx_triangular(priced(1))
        for value in (-1, 13, True, '2'):
            with self.subTest(value=value), self.assertRaises(NumericalError):
                fx_triangular(priced(value))
        with self.assertRaisesRegex(NumericalError, 'INPUT_FIELDS'):
            fx_triangular(base())
        self.assertEqual(fx_triangular({**priced(2), 'requestedAssurance': 'proof_required'})['computationStatus'], 'blocked')


if __name__ == '__main__':
    unittest.main()
