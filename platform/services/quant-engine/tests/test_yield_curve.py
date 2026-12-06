import copy
import unittest
from fractions import Fraction as F
from gefi_quant.yield_curve import curve_snapshot, rolling_forecast, discount, rate_from_discount, parse_curve, interpolated_df
from gefi_quant.cash import NumericalError


def curve(rates, tenors=(12, 24, 60, 120), period='2024-01', compounding='annual', unit='percent', regime='calm'):
    return dict(curveId='ust-zero', geography='US', asOf=period + '-28T21:00:00Z', period=period, constructionVersion='zero-v1',
                compounding=compounding, unit=unit, regime=regime,
                points=[dict(tenorMonths=t, rate=r) for t, r in zip(tenors, rates)])


def snapshot_config():
    return dict(curve=curve(['4', '5', '5.5', '6']), horizonMonths=12, lambdaPerMonth='0.0609', requestedAssurance='none')


class YieldCurveConventionTests(unittest.TestCase):
    def test_hand_discount_factors_by_compounding(self):
        cases = [(F(5, 100), 24, 'annual', 1 / 1.05 ** 2), (F(5, 100), 12, 'continuous', 0.951229424500714),
                 (F(4, 100), 6, 'simple', 1 / 1.02), (F(6, 100), 12, 'semiannual', 1 / 1.03 ** 2), (F(-5, 1000), 12, 'annual', 1 / 0.995)]
        for r, m, comp, expected in cases:
            df = discount(r, m, comp)
            self.assertAlmostEqual(float(df), expected, places=14)
            self.assertLess(abs(F(rate_from_discount(df, m, comp)) - r), F(1, 10 ** 30))

    def test_negative_yields_allowed_but_nonpositive_base_rejected(self):
        self.assertGreater(float(discount(F(-1, 100), 60, 'continuous')), 1)
        with self.assertRaises(NumericalError) as e:
            parse_curve(curve(['-20', '-20'], tenors=(12, 600), compounding='simple'))
        self.assertEqual(e.exception.code, 'NONPOSITIVE_DISCOUNT_BASE')

    def test_units_are_explicit_percent_or_bp(self):
        a, b = parse_curve(curve(['4', '5', '5.5', '6'])), parse_curve(curve(['400', '500', '550', '600'], unit='bp'))
        self.assertEqual(a['points'], b['points'])

    def test_forward_implied_curve_is_labelled_and_hand_checked(self):
        r = curve_snapshot(snapshot_config())
        f = r['forwardImplied']
        self.assertEqual(f['label'], 'forward_implied_comparison_not_a_forecast')
        self.assertEqual(f['ratesPercent']['12'], '6.009615384615')  # 1.05^2/1.04 - 1
        self.assertIsNone(f['ratesPercent']['120'])  # needs 132 months: no extrapolation
        self.assertEqual(r['points'][1]['discountFactor'], '0.907029478458049887')
        self.assertEqual(r['experimentStatus'], 'not_run')

    def test_log_discount_interpolation_and_short_end(self):
        cur = parse_curve(curve(['4', '5', '5.5', '6']))
        mid = interpolated_df(cur, 18)
        self.assertAlmostEqual(float(mid), (float(cur['dfs'][0]) * float(cur['dfs'][1])) ** 0.5, places=14)
        self.assertAlmostEqual(float(interpolated_df(cur, 6)), 1.04 ** -0.5, places=14)
        self.assertIsNone(interpolated_df(cur, 121))

    def test_nelson_siegel_recovers_constructed_factors(self):
        from gefi_quant.yield_curve import ns_rate
        beta, lam = [F(5, 100), F(-2, 100), F(1, 100)], F(609, 10000)
        rates = ['%.15f' % float(ns_rate(beta, m, lam) * 100) for m in (3, 12, 24, 60, 120, 360)]
        c = snapshot_config(); c['curve'] = curve(rates, tenors=(3, 12, 24, 60, 120, 360))
        ns = curve_snapshot(c)['nelsonSiegel']
        self.assertAlmostEqual(float(ns['level']), 5, places=9)
        self.assertAlmostEqual(float(ns['slope']), -2, places=9)
        self.assertAlmostEqual(float(ns['curvature']), 1, places=9)
        self.assertLess(float(ns['fitRmseBp']), 1e-6)

    def test_validation(self):
        cases = []
        c = snapshot_config(); c['curve']['points'][1]['tenorMonths'] = 12; cases.append((c, 'TENOR_ORDER'))
        c = snapshot_config(); c['curve']['unit'] = 'decimal'; cases.append((c, 'UNSUPPORTED_OPTION'))
        c = snapshot_config(); c['curve']['points'] = c['curve']['points'][:3]; cases.append((c, 'INSUFFICIENT_TENORS'))
        c = snapshot_config(); c['curve']['points'][0]['rate'] = '101'; cases.append((c, 'DECIMAL_RANGE'))
        for c, code in cases:
            with self.assertRaises(NumericalError) as e:
                curve_snapshot(c)
            self.assertEqual(e.exception.code, code)
        c = snapshot_config(); c['requestedAssurance'] = 'proof_required'
        self.assertEqual(curve_snapshot(c)['code'], 'UNSUPPORTED_CAPABILITY')


def rolling(step='0.1', n=6):
    curves = []
    for k in range(n):
        level = '%.4f' % float(F(5) + F(step) * k)
        curves.append(curve([level] * 4, period='2024-%02d' % (k + 1), regime='stressed' if k == n - 1 else 'calm'))
    reg = dict(id='m04-reg', registeredAt='2024-01-01T00:00:00Z', splitId='rolling', informationCutoff='2024-02-28T00:00:00Z',
               baselineId='unchanged_curve', thresholds=dict(maxRmseRatio='1'))
    return dict(registration=reg, curves=curves, horizonMonths=1, lambdaPerMonth='0.0609', minHistory=3, intervalLevel='0.5')


class YieldCurveRollingTests(unittest.TestCase):
    def test_parallel_trend_ar_beats_unchanged_by_hand(self):
        c = rolling(); before = copy.deepcopy(c); r = rolling_forecast(c)
        self.assertEqual(c, before)
        self.assertEqual(r['origins'], 3)
        t = r['byTenor']['24']
        self.assertEqual(t['unchangedRmseBp'], '10.000000000000')  # each month +10bp
        self.assertEqual(t['forwardImpliedRmseBp'], '10.000000000000')  # flat annual curve: forwards equal spot
        # first origin has two AR pairs -> random walk (10bp); later origins exact AR -> 0: sqrt(100/3)
        self.assertEqual(t['modelRmseBp'], '5.773502691896')
        self.assertEqual((t['intervalOrigins'], t['intervalCoverage']), (2, '1.000000000000'))
        self.assertEqual(r['byTenor']['120']['forwardImpliedUnavailable'], 3)
        self.assertEqual(r['factorMethods'][0], ['random_walk'] * 3)
        self.assertEqual(r['factorMethods'][1], ['direct_ar1', 'random_walk', 'random_walk'])
        self.assertEqual(r['factorRmseBp']['level'], '5.773502691896')
        self.assertEqual(sorted(r['byRegime']), ['calm', 'stressed'])
        self.assertEqual(r['experimentStatus'], 'not_run')

    def test_flat_unchanged_curves_are_zero_error(self):
        r = rolling_forecast(rolling('0'))
        self.assertEqual(r['byTenor']['12']['unchangedRmseBp'], '0.000000000000')
        self.assertEqual(r['factorMethods'][0], ['random_walk'] * 3)

    def test_long_horizon_intervals_only_use_matured_errors(self):
        c = rolling(n=8)
        c["horizonMonths"] = 2
        result = rolling_forecast(c)
        self.assertEqual(result["evaluationVersion"], "yield-curve-evaluation-1.1.0")
        self.assertEqual(result["maturedIntervalErrorsByOrigin"], [0, 0, 1, 2])
        self.assertEqual(result["byTenor"]["24"]["intervalOrigins"], 2)

    def test_curve_geography_and_availability_must_be_consistent(self):
        for field, value, expected in [
            ("geography", "GB", "CURVE_CONVENTION_CHANGE"),
            ("asOf", "2024-03-28T21:00:00Z", "CURVE_AVAILABILITY_ORDER"),
            ("asOf", "2024-01-31T00:00:00Z", "CURVE_AVAILABILITY_ORDER"),
        ]:
            with self.subTest(field=field, value=value):
                c = rolling()
                c["curves"][1][field] = value
                with self.assertRaisesRegex(NumericalError, expected):
                    rolling_forecast(c)

    def test_convention_and_calendar_checks(self):
        cases = []
        c = rolling(); c['curves'][2]['compounding'] = 'continuous'; cases.append((c, 'CURVE_CONVENTION_CHANGE'))
        c = rolling(); c['curves'][2]['period'] = '2024-04'; cases.append((c, 'NON_CONSECUTIVE_PERIODS'))
        c = rolling(); c['registration']['registeredAt'] = '2024-05-01T00:00:00Z'; cases.append((c, 'THRESHOLD_AFTER_OUTCOME'))
        c = rolling(); c['minHistory'] = 6; cases.append((c, 'NO_EVALUATION_ORIGINS'))
        for c, code in cases:
            with self.assertRaises(NumericalError) as e:
                rolling_forecast(c)
            self.assertEqual(e.exception.code, code)


if __name__ == '__main__':
    unittest.main()
