"""GF-M04 yield-curve-forecast-1.0.0 (#117)."""
import copy
from fractions import Fraction as F
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.yield_curve import rolling_forecast
from gefi_quant.yield_curve_forecast import curve_forecast
from test_yield_curve import curve


def flat(levels, start=1, **options):
    """Flat curves: the level factor is the rate, slope and curvature are exactly zero."""
    return [curve([rate] * 4, period=f'2024-{start + i:02d}', **options) for i, rate in enumerate(levels)]


def shaped(count=9):
    """Curves with level, slope and curvature all moving, so every factor has an AR(1)."""
    out = []
    for i in range(count):
        a, b, d = 300 + 7 * i + (i * i) % 5, 40 - 3 * i + (i * 7) % 4, (i * 11) % 6
        out.append(curve([str(a - b), str(a - b // 2 + d), str(a + d), str(a + b)], period=f'2024-{i + 1:02d}', unit='bp'))
    return out


def config(curves=None, **changes):
    return {**dict(curves=curves or shaped(), informationCutoff='2024-12-31T00:00:00Z', horizonMonths=1, lambdaPerMonth='0.0609',
                   minHistory=4, intervalLevel='0.5', requestedAssurance='none'), **changes}


def backtest(curves, **changes):
    c = config(curves, **changes)
    registration = dict(id='r1', registeredAt='2020-01-01T00:00:00Z', splitId='s1', informationCutoff='2020-01-01T00:00:00Z',
                        baselineId='b1', thresholds={'rmse': '1'})
    return rolling_forecast({**{k: c[k] for k in ('curves', 'horizonMonths', 'lambdaPerMonth', 'minHistory', 'intervalLevel')},
                             'registration': registration})


class CurveForecast(unittest.TestCase):
    def refused(self, code, field, c):
        with self.assertRaises(NumericalError) as raised:
            curve_forecast(c)
        self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

    def test_hand_worked_trend(self):
        # Levels 1..5 %: y = x + 1 exactly, so the forecast is 6 %. The three earlier forecasts missed by 100, 100 and
        # 0 bp (two random walks, then the AR(1)); the 50 % rank is ceil(0.5 * 4) = 2, so the band is 100 bp.
        r = curve_forecast(config(flat(['1', '2', '3', '4', '5']), minHistory=2))
        self.assertEqual((r['originPeriod'], r['targetPeriod']), ('2024-05', '2024-06'))
        self.assertEqual(r['factors'], {'level': {'forecastPercent': '6.000000000000', 'method': 'direct_ar1'},
                                        'slope': {'forecastPercent': '0.000000000000', 'method': 'random_walk'},
                                        'curvature': {'forecastPercent': '0.000000000000', 'method': 'random_walk'}})
        self.assertEqual(r['interval'], {'level': '0.500000000000', 'maturedErrors': 3, 'status': 'available'})
        for p in r['points']:
            self.assertEqual((p['forecastRatePercent'], p['intervalLowPercent'], p['intervalHighPercent'], p['changeFromOriginBp'],
                              p['unchangedRatePercent']),
                             ('6.000000000000', '5.000000000000', '7.000000000000', '100.000000000000', '5.000000000000'))
        self.assertEqual(r['points'][0]['forecastDiscountFactor'], '0.943396226415094340')  # 1 / 1.06

    def test_equals_the_back_test_at_the_same_origin(self):
        curves = shaped()
        for h in (1, 2, 3):
            for last in range(4, len(curves) - h + 1):
                with self.subTest(horizon=h, history=last):
                    r = curve_forecast(config(curves[:last], horizonMonths=h))
                    scored = backtest(curves[:last + h], minHistory=last, horizonMonths=h)  # one origin, so RMSE = |error|
                    self.assertEqual(scored['origins'], 1)
                    self.assertEqual([f['method'] for f in r['factors'].values()], scored['factorMethods'][0])
                    for p, actual in zip(r['points'], curves[last + h - 1]['points']):
                        error = abs(F(p['forecastRatePercent']) * 100 - F(actual['rate']))
                        self.assertLess(abs(error - F(scored['byTenor'][str(p['tenorMonths'])]['modelRmseBp'])), F(1, 10 ** 9))

    def test_band_coverage_equals_the_back_test(self):
        curves, h = shaped(), 1
        hits = {m: [] for m in ('12', '24', '60', '120')}
        for last in range(4, len(curves)):
            r = curve_forecast(config(curves[:last]))
            for p, actual in zip(r['points'], curves[last]['points']):
                if p['intervalLowPercent'] is not None:
                    hits[str(p['tenorMonths'])].append(
                        F(p['intervalLowPercent']) <= F(actual['rate']) / 100 <= F(p['intervalHighPercent']))
        scored = backtest(curves, horizonMonths=h)['byTenor']
        for m, seen in hits.items():
            self.assertEqual((len(seen), F(sum(seen), len(seen)).limit_denominator(100)),
                             (scored[m]['intervalOrigins'], F(scored[m]['intervalCoverage']).limit_denominator(100)))

    def test_too_few_matured_errors_leave_the_band_empty(self):
        r = curve_forecast(config(intervalLevel='0.95'))
        self.assertEqual(r['interval']['status'], 'insufficient_matured_errors')
        self.assertTrue(all(p['intervalLowPercent'] is p['intervalHighPercent'] is None for p in r['points']))
        self.assertTrue(all(p['forecastRatePercent'] for p in r['points']))
        self.assertEqual(curve_forecast(config(minHistory=9))['interval']['maturedErrors'], 0)

    def test_comparisons_are_labelled_and_never_extrapolated(self):
        r = curve_forecast(config(horizonMonths=12))
        self.assertEqual(r['comparisons'], 'unchanged_and_forward_implied_are_comparisons_not_forecasts')
        self.assertIsNone(r['points'][-1]['forwardImpliedRatePercent'])  # needs 132 months
        self.assertIsNotNone(r['points'][0]['forwardImpliedRatePercent'])
        self.assertEqual(r['targetPeriod'], '2025-09')

    def test_percent_and_basis_points_agree_and_input_is_unchanged(self):
        c = config(flat(['1', '2', '3', '4', '5']), minHistory=2)
        before = copy.deepcopy(c)
        bp = config(flat(['100', '200', '300', '400', '500'], unit='bp'), minHistory=2)
        self.assertEqual(curve_forecast(c)['points'], curve_forecast(bp)['points'])
        self.assertEqual(c, before)

    def test_negative_rates_are_forecast(self):
        r = curve_forecast(config(flat(['1', '0.5', '0', '-0.5', '-1']), minHistory=2))
        self.assertEqual(r['points'][0]['forecastRatePercent'], '-1.500000000000')

    def test_nothing_published_after_the_cutoff_is_used(self):
        self.refused('CURVE_AFTER_CUTOFF', 'curves.8.asOf', config(informationCutoff='2024-09-28T20:59:59Z'))
        self.assertEqual(curve_forecast(config(informationCutoff='2024-09-28T21:00:00Z'))['originPeriod'], '2024-09')

    def test_typed_refusals(self):
        self.refused('INSUFFICIENT_HISTORY', 'curves', config(minHistory=10))
        self.refused('FORECAST_OUT_OF_DOMAIN', 'tenorMonths.12', config(flat(['10', '20', '40', '80', '100']), minHistory=2))
        c = config(); del c['curves'][3]
        self.refused('NON_CONSECUTIVE_PERIODS', 'curves.3.period', c)
        c = config(); c['curves'][2]['constructionVersion'] = 'zero-v2'
        self.refused('CURVE_CONVENTION_CHANGE', 'curves.2', c)
        c = config(); c['curves'][2]['asOf'] = c['curves'][1]['asOf']
        self.refused('CURVE_AVAILABILITY_ORDER', 'curves.2.asOf', c)
        c = config(flat(['1', '1', '1']), minHistory=3)
        for i, x in enumerate(c['curves']):
            x.update(period=f'9999-{10 + i}', asOf=f'9999-{10 + i}-28T21:00:00Z')
        c['informationCutoff'] = '9999-12-31T00:00:00Z'
        self.refused('DATE_RANGE', 'horizonMonths', c)

    def test_proof_required_is_blocked(self):
        r = curve_forecast(config(requestedAssurance='proof_required'))
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))


if __name__ == '__main__':
    unittest.main()
