"""GF-M01 nowcast boundaries that neither the original tests nor the later regression tests pin.

Each case targets one plausible off-by-one, sign or inclusivity fault in macro_nowcast. Expected
values are worked by hand in the comments, not read back from the producer. Standard library only:
the calc package also discovers this folder with GEFI_PYTHON or a plain python3, so the factor
bridge's NumPy-backed calendar boundaries live in evaluation/tests/test_gfm01_factor_calendar_boundaries.py.
Which entry points should reject foreign or early-published observations is an open policy
question, so the direct path's current acceptance of them is deliberately not asserted here.
"""
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.macro_nowcast import evaluate_nowcasts, nowcast

PUB = '2024-01-15T00:00:00Z'


def rel(sid, period, value, published=PUB, vintage=1):
    return dict(seriesId=sid, geography='US', period=period, value=str(value), publishedAt=published, vintage=vintage)


def request(**changes):
    # Indicator quarter averages x=1..4 and first-release GDP y=3,5,8,9 give y = 1 + 2.1x;
    # residuals y - fit are -0.1, -0.2, +0.7, -0.4. At the 15 Feb origin the 2024Q1 average is (5+6)/2.
    releases = []
    for q, (x, y) in enumerate([(1, 3), (2, 5), (3, 8), (4, 9)], start=1):
        releases += [rel('ism', '2023-%02d' % m, x) for m in range(3 * q - 2, 3 * q + 1)]
        releases.append(rel('gdp', '2023Q%d' % q, y, '2024-01-30T00:00:00Z' if q == 4 else PUB))
    releases += [rel('gdp', '2023Q4', 11, '2024-03-01T00:00:00Z', 2), rel('ism', '2024-01', 5, '2024-01-20T00:00:00Z'),
                 rel('ism', '2024-02', 6, '2024-02-10T00:00:00Z'), rel('ism', '2024-02', 7, '2024-03-10T00:00:00Z', 2),
                 rel('ism', '2024-03', 9, '2024-04-10T00:00:00Z')]
    c = dict(target=dict(id='gdp', kind='gdp_growth', geography='US', transform='qoq_saar', annualisationFactor=4,
                         compounding='compound', unit='percent'),
             indicators=[dict(id='ism', geography='US', frequency='monthly', transform='level')], releases=releases,
             origin='2024-02-15T00:00:00Z', previousOrigin=None, targetPeriod='2024Q1',
             trainingPeriods=['2023Q1', '2023Q2', '2023Q3', '2023Q4'], intervalLevel='0.8', requestedAssurance='none')
    c.update(changes)
    return c


def code(call, *args, **kwargs):
    try:
        call(*args, **kwargs)
    except NumericalError as error:
        return error.code
    return None


class NowcastIntervalRankTests(unittest.TestCase):
    def test_order_statistic_uses_n_plus_one_exact_level_and_absolute_residuals(self):
        # Sorted |residuals| .1 .2 .4 .7 (n=4); the width is the ceil(level*(n+1))-th, unavailable past n.
        cases = [
            ('0.5', ('12.150000000000', '12.950000000000')),  # ceil(2.5)=3 -> .4 (ceil(.5*4)=2 would give .2)
            ('0.8', ('11.850000000000', '13.250000000000')),  # ceil(4.0)=4 -> .7
            # Exactly 4.000000000000000005 -> rank 5 > n. A binary float level rounds to 0.8 and rank 4,
            # and clamping the rank to n would also publish the .7 interval.
            ('0.800000000000000001', None),
        ]
        for level, interval in cases:
            with self.subTest(level=level):
                r = nowcast(request(intervalLevel=level))
                self.assertEqual(r['estimate'], '12.550000000000')
                got = r['interval'] and (r['interval']['lower'], r['interval']['upper'])
                self.assertEqual(got, interval)

    def test_three_training_rows_are_enough_for_one_indicator(self):
        # Minimum is indicators + 2 = 3 rows. x=2,3,4 and y=5,8,9 give b=4/2=2, a=22/3-6=4/3,
        # estimate 4/3 + 2*5.5 = 37/3 and |residuals| 1/3, 1/3, 2/3.
        c = request(trainingPeriods=['2023Q2', '2023Q3', '2023Q4'])
        r = nowcast(c)
        self.assertEqual(r['coefficients'], {'intercept': '1.333333333333', 'ism': '2.000000000000'})
        self.assertEqual(r['estimate'], '12.333333333333')
        self.assertEqual(r['informationSet']['trainingRows'], 3)
        self.assertIsNone(r['interval'])  # ceil(.8*4)=4 > 3 rows
        r = nowcast(dict(c, intervalLevel='0.5'))  # ceil(.5*4)=2 -> 1/3
        self.assertEqual((r['interval']['lower'], r['interval']['upper']), ('12.000000000000', '12.666666666667'))
        self.assertEqual(code(nowcast, dict(c, trainingPeriods=['2023Q3', '2023Q4'])), 'INSUFFICIENT_TRAINING')


class NowcastBenchmarkTests(unittest.TestCase):
    def test_last_release_benchmark_excludes_the_target_quarter_once_released(self):
        # After 2024Q1 is published the forecast is a backcast; the benchmark is still the latest
        # earlier quarter (2023Q4 vintage 2 = 11), never the target's own outcome.
        c = request(origin='2024-04-15T00:00:00Z')
        c['releases'].append(rel('gdp', '2024Q1', 50, '2024-04-12T00:00:00Z'))
        r = nowcast(c)
        self.assertTrue(r['targetAlreadyReleasedAtOrigin'])
        self.assertEqual(r['benchmark']['value'], '11.000000000000')
        # y=3,5,8,11 gives y = 2.7x; 2024Q1 average (5+7+9)/3 = 7.
        self.assertEqual(r['estimate'], '18.900000000000')


def evaluation(rows):
    reg = dict(id='m01-gaps', registeredAt='2024-01-01T00:00:00Z', splitId='rolling-2024',
               informationCutoff='2024-01-31T00:00:00Z', baselineId='last_release', thresholds=dict(maxRelativeMae='1'))
    common = dict(actualPublishedAt='2024-04-30T00:00:00Z', forecastOrigin='2024-02-15T00:00:00Z', horizon='m1')
    return dict(registration=reg, rows=[dict(common, **row) for row in rows])


class NowcastEvaluationBoundaryTests(unittest.TestCase):
    def test_mean_absolute_revision_ignores_direction(self):
        # Revisions +0.5 (US) and -0.75 (EA): mean |revision| 0.625; a signed mean would be -0.125,
        # and measuring the previous forecast against the actual would give (0.5 + 1.25)/2.
        r = evaluate_nowcasts(evaluation([
            dict(geography='US', forecast='2', lower='1', upper='3', baseline='0', actual='1', previousForecast='1.5'),
            dict(geography='EA', forecast='1', lower='0', upper='2', baseline='2', actual='3', previousForecast='1.75')]))
        self.assertEqual(r['overall']['meanAbsoluteRevision'], '0.625000000000')
        self.assertEqual(r['byGeography']['EA']['meanAbsoluteRevision'], '0.750000000000')
        self.assertEqual(r['byGeography']['US']['meanAbsoluteRevision'], '0.500000000000')


if __name__ == '__main__':
    unittest.main()
