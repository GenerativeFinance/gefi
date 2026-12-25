"""GF-M63 1.1.0: option volatilities whose total variance falls with expiry are refused."""
import unittest

from gefi_quant.calendar_spread import calendar_spread as calendar_101
from gefi_quant.calendar_spread_110 import calendar_spread
from gefi_quant.cash import NumericalError
from test_m63_calendar_spread import futures, options


def quoted(near, far, **far_leg):
    c = options()
    c['near']['volatility'] = near
    c['far'].update(volatility=far, **far_leg)
    return c


class VarianceOrderTests(unittest.TestCase):
    def test_boundary(self):
        # 73 and 146 days, so total variance is equal when the far volatility is the near one over the square root of 2.
        self.assertEqual(calendar_spread(quoted('0.2', '0.2'))['varianceOrder'],
                         {'status': 'consistent', 'reason': None, 'forwardVariance': {'numerator': '1', 'denominator': '25'}})
        flat = calendar_spread(quoted('1', '0.707106781187'))['varianceOrder']  # just above 1/sqrt(2)
        self.assertEqual(flat['status'], 'consistent')
        with self.assertRaisesRegex(NumericalError, 'TOTAL_VARIANCE_FALLS'):
            calendar_spread(quoted('1', '0.707106781186'))

    def test_not_applied_where_it_is_not_an_arbitrage(self):
        self.assertEqual(calendar_spread(quoted('0.9', '0.1', forward='101'))['varianceOrder']['reason'], 'forwards_differ')
        self.assertEqual(calendar_spread(futures())['varianceOrder']['status'], 'not_applicable')

    def test_the_rest_is_1_0_1(self):
        for c in (options(), futures()):
            old, new = calendar_101(c), calendar_spread(c)
            new.pop('varianceOrder')
            self.assertEqual({**old, 'modelVersion': None}, {**new, 'modelVersion': None})
        self.assertEqual(calendar_spread({**options(), 'requestedAssurance': 'proof_required'})['computationStatus'], 'blocked')


if __name__ == '__main__':
    unittest.main()
