import copy
import unittest
from gefi_quant.macro_nowcast import nowcast, evaluate_nowcasts
from gefi_quant.cash import NumericalError

PUB = '2024-01-15T00:00:00Z'


def rel(sid, period, value, published=PUB, vintage=1):
    return dict(seriesId=sid, geography='US', period=period, value=str(value), publishedAt=published, vintage=vintage)


def config():
    releases = []
    for q, (x, y) in enumerate([(1, 3), (2, 5), (3, 8), (4, 9)], start=1):
        for m in range(3 * q - 2, 3 * q + 1):
            releases.append(rel('ism', '2023-%02d' % m, x))
        if q < 4:
            releases.append(rel('gdp', '2023Q%d' % q, y))
    releases += [rel('gdp', '2023Q4', 9, '2024-01-30T00:00:00Z'), rel('gdp', '2023Q4', 11, '2024-03-01T00:00:00Z', 2),
                 rel('ism', '2024-01', 5, '2024-01-20T00:00:00Z'), rel('ism', '2024-02', 6, '2024-02-10T00:00:00Z'),
                 rel('ism', '2024-02', 7, '2024-03-10T00:00:00Z', 2), rel('ism', '2024-03', 9, '2024-04-10T00:00:00Z')]
    return dict(target=dict(id='gdp', kind='gdp_growth', geography='US', transform='qoq_saar', annualisationFactor=4, compounding='compound', unit='percent'),
                indicators=[dict(id='ism', geography='US', frequency='monthly', transform='level')], releases=releases,
                origin='2024-02-15T00:00:00Z', previousOrigin='2024-02-01T00:00:00Z', targetPeriod='2024Q1',
                trainingPeriods=['2023Q1', '2023Q2', '2023Q3', '2023Q4'], intervalLevel='0.8', requestedAssurance='none')


class MacroNowcastTests(unittest.TestCase):
    def test_hand_bridge_regression_on_frozen_vintages(self):
        c = config(); before = copy.deepcopy(c); r = nowcast(c)
        self.assertEqual(c, before)
        # x=1..4, y=3,5,8,9 -> b=10.5/5=2.1, a=6.25-2.1*2.5=1; Q1 partial average (5+6)/2
        self.assertEqual(r['coefficients'], {'intercept': '1.000000000000', 'ism': '2.100000000000'})
        self.assertEqual(r['estimate'], '12.550000000000')
        # |residuals| .1 .2 .4 .7; rank ceil(.8*5)=4 -> .7
        self.assertEqual((r['interval']['lower'], r['interval']['upper']), ('11.850000000000', '13.250000000000'))
        self.assertEqual(r['benchmark']['value'], '9.000000000000')  # Q4 vintage 1; vintage 2 is after origin
        self.assertEqual(r['horizon']['indicatorMonthsAvailable'], {'ism': 2})
        self.assertEqual(r['informationSet']['laterPublicationsIgnored'], 3)
        self.assertEqual(r['experimentStatus'], 'not_run')
        self.assertFalse(r['targetAlreadyReleasedAtOrigin'])

    def test_news_decomposition_is_an_exact_identity(self):
        n = nowcast(config())['news']
        self.assertEqual(n['previousEstimate'], '11.500000000000')
        self.assertEqual(n['revision'], '1.050000000000')
        self.assertEqual(n['indicatorContributions'], {'ism': '1.050000000000'})
        self.assertEqual(n['reestimationEffect'], '0.000000000000')

    def test_revised_training_vintage_changes_estimate_only_after_publication(self):
        c = config(); c['origin'] = '2024-03-05T00:00:00Z'; c['previousOrigin'] = None
        r = nowcast(c)  # Q4 revised to 11 now visible; Feb still vintage 1
        self.assertNotEqual(r['coefficients']['ism'], '2.100000000000')
        self.assertEqual(r['benchmark']['value'], '11.000000000000')

    def test_no_current_quarter_data_is_unavailable_not_extrapolated(self):
        c = config(); c['origin'] = '2024-01-31T00:00:00Z'; c['previousOrigin'] = None
        c['releases'] = [x for x in c['releases'] if not x['period'].startswith('2024')]
        r = nowcast(c)
        self.assertEqual(r['computationStatus'], 'unavailable')
        self.assertIsNone(r['estimate']); self.assertIsNone(r['interval'])

    def test_inconsistent_annualisation_and_transform_rejected(self):
        for change, code in [(dict(annualisationFactor=1), 'INCONSISTENT_ANNUALISATION'), (dict(transform='level'), 'TRANSFORM_FOR_TARGET'),
                             (dict(unit='index'), 'UNIT_FOR_TARGET'), (dict(kind='unemployment'), 'TRANSFORM_FOR_TARGET')]:
            c = config(); c['target'].update(change)
            with self.assertRaises(NumericalError) as e:
                nowcast(c)
            self.assertEqual(e.exception.code, code)

    def test_vintage_validation_and_training_rules(self):
        cases = []
        c = config(); c['releases'][-2]['publishedAt'] = '2024-02-01T00:00:00Z'; cases.append((c, 'VINTAGE_ORDER'))
        c = config(); c['releases'].append(copy.deepcopy(c['releases'][0])); cases.append((c, 'DUPLICATE_VINTAGE'))
        c = config(); c['trainingPeriods'].append('2024Q1'); cases.append((c, 'TRAINING_NOT_BEFORE_TARGET'))
        c = config(); c['trainingPeriods'] = ['2023Q1', '2023Q2']; cases.append((c, 'INSUFFICIENT_TRAINING'))
        c = config(); c['releases'][0]['publishedAt'] = '2024-01-15T00:00:00+01:00'; cases.append((c, 'INVALID_TIMESTAMP'))
        c = config(); c['previousOrigin'] = c['origin']; cases.append((c, 'ORIGIN_ORDER'))
        c = config(); c['indicators'][0]['geography'] = 'EA'; cases.append((c, 'GEOGRAPHY_MISMATCH'))
        c = config(); c['releases'][0]['seriesId'] = 'cpi'; cases.append((c, 'UNDECLARED_SERIES'))
        for c, code in cases:
            with self.assertRaises(NumericalError) as e:
                nowcast(c)
            self.assertEqual(e.exception.code, code)

    def test_proof_required_is_blocked(self):
        c = config(); c['requestedAssurance'] = 'proof_required'
        r = nowcast(c)
        self.assertEqual((r['computationStatus'], r['code'], r['assurance']), ('blocked', 'UNSUPPORTED_CAPABILITY', 'unsupported_complete_workload'))


def evaluation():
    reg = dict(id='m01-reg', registeredAt='2024-01-01T00:00:00Z', splitId='rolling-2024', informationCutoff='2024-01-31T00:00:00Z',
               baselineId='last_release', thresholds=dict(maxRelativeMae='1'))
    row = dict(geography='US', horizon='m1', forecast='2', lower='1', upper='3', baseline='0', actual='1', previousForecast='1.5',
               actualPublishedAt='2024-04-30T00:00:00Z', forecastOrigin='2024-02-15T00:00:00Z')
    return dict(registration=reg, rows=[row, dict(row, geography='EA', forecast='1', lower='0', upper='2', baseline='2', actual='3', previousForecast=None)])


class MacroEvaluationTests(unittest.TestCase):
    def test_hand_metrics_by_geography_and_horizon(self):
        r = evaluate_nowcasts(evaluation())
        o = r['overall']
        self.assertEqual((o['model']['mae'], o['model']['rmse']), ('1.500000000000', '1.581138830084'))  # sqrt(2.5)
        self.assertEqual((o['baseline']['mae'], o['baseline']['rmse']), ('1.000000000000', '1.000000000000'))
        self.assertEqual(o['intervalCoverage'], '0.500000000000')
        self.assertEqual(o['meanAbsoluteRevision'], '0.500000000000')
        self.assertEqual(o['relativeMae'], '1.500000000000')
        self.assertEqual(sorted(r['byGeography']), ['EA', 'US'])
        self.assertEqual(r['byGeography']['US']['model']['mae'], '1.000000000000')
        self.assertFalse(r['criteria']['met'])
        self.assertEqual(r['experimentStatus'], 'not_run')

    def test_leakage_and_post_hoc_thresholds_rejected(self):
        cases = []
        c = evaluation(); c['rows'][0]['actualPublishedAt'] = c['rows'][0]['forecastOrigin']; cases.append((c, 'FUTURE_PUBLICATION_LEAK'))
        c = evaluation(); c['registration']['registeredAt'] = '2024-05-01T00:00:00Z'; cases.append((c, 'THRESHOLD_AFTER_OUTCOME'))
        c = evaluation(); c['rows'][0]['forecastOrigin'] = '2024-01-20T00:00:00Z'; cases.append((c, 'HOLDOUT_BEFORE_CUTOFF'))
        c = evaluation(); del c['registration']['baselineId']; cases.append((c, 'REGISTRATION_REQUIRED'))
        c = evaluation(); c['rows'][0]['lower'] = '2.5'; cases.append((c, 'INTERVAL_ORDER'))
        for c, code in cases:
            with self.assertRaises(NumericalError) as e:
                evaluate_nowcasts(c)
            self.assertEqual(e.exception.code, code)


class NowcastBoundaryTests(unittest.TestCase):
    def test_training_and_indicator_revisions_arrive_together(self):
        before = "2024-03-01T09:29:59Z"
        at = "2024-03-01T09:30:00Z"
        after = "2024-03-01T09:30:01Z"
        c = config()
        # The training target 9 -> 11 and February indicator 6 -> 7 change at the same instant.
        for row in c["releases"]:
            if row["vintage"] == 2:
                row["publishedAt"] = at
        c["releases"].append(rel("ism", "2024-02", 13, after, 3))
        # Direct regression lines from x=1..4 and y=(3,5,8,9) or (3,5,8,11)
        # are y=1+2.1x and y=2.7x. The available indicator averages are 5.5, 6 and 9.
        cases = [
            (before, "12.550000000000", "9.000000000000", 4),
            (at, "16.200000000000", "11.000000000000", 2),
            (after, "24.300000000000", "11.000000000000", 1),
        ]
        for tape in (c["releases"], c["releases"][::-1]):
            for origin, estimate, baseline, ignored in cases:
                with self.subTest(origin=origin, first=tape[0]["period"]):
                    r = nowcast(dict(c, releases=tape, origin=origin, previousOrigin=None))
                    self.assertEqual(r["estimate"], estimate)
                    self.assertEqual(r["benchmark"]["value"], baseline)
                    self.assertEqual(r["informationSet"]["laterPublicationsIgnored"], ignored)
            # Isolate the revision of the input from the simultaneous refit using the new slope.
            news = nowcast(dict(c, releases=tape, origin=at, previousOrigin=before))["news"]
            self.assertEqual(news["previousEstimate"], "12.550000000000")
            self.assertEqual(news["revision"], "3.650000000000")
            self.assertEqual(news["indicatorContributions"], {"ism": "1.350000000000"})
            self.assertEqual(news["reestimationEffect"], "2.300000000000")

    def test_two_vintages_of_the_same_observation_require_distinct_times(self):
        c = config()
        c["releases"].append(rel("ism", "2024-02", 13, "2024-03-10T00:00:00Z", 3))
        with self.assertRaises(NumericalError) as caught:
            nowcast(c)
        self.assertEqual(caught.exception.code, "VINTAGE_ORDER")

    def test_cutoff_origin_and_registration_must_strictly_precede_eligible_data(self):
        c = evaluation()
        c["rows"][0]["forecastOrigin"] = "2024-01-31T00:00:01Z"
        c["registration"]["registeredAt"] = "2024-04-29T23:59:59Z"
        self.assertEqual(evaluate_nowcasts(c)["overall"]["model"]["count"], 2)
        c = evaluation()
        c["rows"][1]["forecastOrigin"] = c["registration"]["informationCutoff"]
        with self.assertRaises(NumericalError) as cutoff:
            evaluate_nowcasts(c)
        self.assertEqual(cutoff.exception.code, "HOLDOUT_BEFORE_CUTOFF")
        c = evaluation()
        c["registration"]["registeredAt"] = c["rows"][1]["actualPublishedAt"]
        with self.assertRaises(NumericalError) as registration:
            evaluate_nowcasts(c)
        self.assertEqual(registration.exception.code, "THRESHOLD_AFTER_OUTCOME")

    def test_exact_relative_error_controls_the_threshold(self):
        c = evaluation()
        c["rows"] = c["rows"][:1]
        # Equal one-unit errors meet the limit. The next forecast still displays a ratio of 1.
        self.assertTrue(evaluate_nowcasts(c)["criteria"]["met"])
        c["rows"][0]["forecast"] = "2.000000000000000001"
        result = evaluate_nowcasts(c)
        self.assertEqual(result["overall"]["relativeMae"], "1.000000000000")
        self.assertFalse(result["criteria"]["met"])



if __name__ == '__main__':
    unittest.main()
