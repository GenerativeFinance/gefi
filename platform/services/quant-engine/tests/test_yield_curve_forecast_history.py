"""Six rules of yield-curve-forecast-1.0.0 that no test checked before (#117)."""
import math
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.yield_curve_forecast import curve_forecast
from test_yield_curve_forecast import config


class ForecastHistory(unittest.TestCase):
    def test_a_changed_curve_is_refused(self):
        for change in (lambda x: x.update(geography='DE'), lambda x: x.update(compounding='simple'),
                       lambda x: x['points'][3].update(tenorMonths=121)):
            c = config()
            change(c['curves'][2])
            with self.assertRaises(NumericalError) as raised:
                curve_forecast(c)
            self.assertEqual((raised.exception.code, raised.exception.field), ('CURVE_CONVENTION_CHANGE', 'curves.2'))

    def test_publication_times(self):
        for first, second in (('2024-02-28T21:00:00Z', '2024-02-28T21:00:00Z'),   # February out with January
                              ('2024-01-28T21:00:00Z', '2024-01-31T00:00:00Z')):  # February out in January
            c = config()
            c['curves'][0]['asOf'], c['curves'][1]['asOf'] = first, second
            with self.assertRaises(NumericalError) as raised:
                curve_forecast(c)
            self.assertEqual((raised.exception.code, raised.exception.field), ('CURVE_AVAILABILITY_ORDER', 'curves.1.asOf'))

    def test_the_residual_is_that_of_a_least_squares_fit_of_the_last_curve(self):
        c = config()
        gap = [float(p['originFitResidualBp']) for p in curve_forecast(c)['points']]
        rates = [float(p['rate']) for p in c['curves'][-1]['points']]  # in basis points
        decay = [math.exp(-0.0609 * m) for m in (12, 24, 60, 120)]
        slope = [(1 - e) / (0.0609 * m) for e, m in zip(decay, (12, 24, 60, 120))]
        for loading in ([1] * 4, slope, [s - e for s, e in zip(slope, decay)]):
            self.assertAlmostEqual(sum(g * x for g, x in zip(gap, loading)), 0, places=8)
        self.assertAlmostEqual(sum(g * r for g, r in zip(gap, rates)), -sum(g * g for g in gap), places=6)
        self.assertGreater(max(map(abs, gap)), 0.1)


if __name__ == '__main__':
    unittest.main()
