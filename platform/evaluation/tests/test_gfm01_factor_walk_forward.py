"""Development-only mechanics. Never execute either registered stage seed in CI."""
from copy import deepcopy
from fractions import Fraction as F
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from gfm01_factor_walk_forward import PROTOCOL, digest, run, summarize
from synthetic_macro_factor_calendar import generate, hundredths, request_at, stamp


class FactorStudyTests(unittest.TestCase):
    def setUp(self):
        self.protocol = json.loads(PROTOCOL.read_bytes())
        self.protocol['seeds']['development'] = 999
        self.protocol['developmentQuarterIndices'] = [8]

    def test_generator_deterministic_role_streams_and_signed_hundredths(self):
        population = generate(self.protocol, 999)
        self.assertEqual(population, generate(self.protocol, 999))
        self.assertNotEqual(digest(population), digest(generate(self.protocol, 998)))
        altered = deepcopy(self.protocol)
        altered['targets']['inflation']['loadingHundredths'] = 1
        other = generate(altered, 999)
        for geo in population:
            self.assertEqual(population[geo]['latentFactorInteger'], other[geo]['latentFactorInteger'])
            self.assertEqual([r for r in population[geo]['releases'] if r['seriesId'] != 'inflation'],
                             [r for r in other[geo]['releases'] if r['seriesId'] != 'inflation'])
        self.assertEqual([hundredths(n) for n in (-105, -1, 0, 1, 105)], ['-1.05', '-0.01', '0.00', '0.01', '1.05'])

    def test_publication_lags_missingness_and_first_release(self):
        records = generate(self.protocol, 999)['SYN-A']['releases']
        first = next(r for r in records if r['seriesId'] == 'activity' and r['period'] == '2040-01' and r['vintage'] == 1)
        revised = next(r for r in records if r['seriesId'] == 'activity' and r['period'] == '2040-01' and r['vintage'] == 2)
        self.assertEqual(first['publishedAt'], '2040-02-10T00:00:00Z')
        self.assertEqual(revised['publishedAt'], '2040-05-10T00:00:00Z')
        self.assertFalse(any(r['seriesId'] == 'survey' and r['period'] == '2040-03' for r in records))
        target = next(r for r in records if r['seriesId'] == 'gdp_growth' and r['period'] == '2040Q1' and r['vintage'] == 1)
        self.assertEqual(target['publishedAt'], '2040-04-20T00:00:00Z')
        self.assertEqual(stamp(self.protocol, 12, 15), '2041-01-15T00:00:00Z')

    def test_integer_process_against_separately_rounded_formula(self):
        from synthetic_macro_factor_calendar import stream
        population = generate(self.protocol, 999)
        for geo, sign in [('SYN-A', 1), ('SYN-B', -1)]:
            rng = stream(999, geo, 'factor'); value = 0
            for m, observed in enumerate(population[geo]['latentFactorInteger']):
                value = round((F(3, 4) if m < 60 else F(-1, 5)) * value) + rng.randint(-10000, 10000) + (sign * 10000 if m >= 60 else 0)
                self.assertEqual(value, observed)

    def test_request_is_separate_target_and_causal_rolling_window(self):
        population = generate(self.protocol, 999)
        request = request_at(self.protocol, population, 'SYN-A', 'gdp_growth', 8, 'month2')
        self.assertEqual(request['trainingPeriods'], [f'{2040+i//4}Q{i%4+1}' for i in range(8)])
        self.assertEqual(request['targetPeriod'], '2042Q1')
        self.assertEqual(request['origin'], '2042-02-15T00:00:00Z')
        self.assertEqual(request['previousOrigin'], '2042-01-15T00:00:00Z')
        self.assertEqual({r['seriesId'] for r in request['releases']}, {'gdp_growth', 'activity', 'survey'})
        request['releases'][0]['value'] = '999'
        self.assertNotEqual(request['releases'][0]['value'], population['SYN-A']['releases'][0]['value'])

    def test_shared_evaluation_metrics_and_direction_exclusions(self):
        registration = dict(id='test', registeredAt='2026-01-01T00:00:00Z', splitId='test',
                            informationCutoff='2040-01-01T00:00:00Z', baselineId='last_release', thresholds={'maxRelativeMae': '1'})
        rows = []
        for forecast, actual in [('2', '3'), ('0', '1'), ('1', '1')]:
            rows.append(dict(geography='SYN-A', horizon='month2', forecast=forecast, lower='0', upper='4', baseline='1',
                             actual=actual, previousForecast='1', actualPublishedAt='2040-04-20T00:00:00Z', forecastOrigin='2040-02-15T00:00:00Z'))
        result = summarize(rows, registration)
        self.assertEqual(result['overall']['model']['mae'], '0.666666666667')
        self.assertEqual(result['overall']['baseline']['mae'], '0.666666666667')
        self.assertEqual(result['coverageMinusNominal'], '0.200000000000')
        self.assertEqual(result['directionalChange']['denominator'], 1)
        self.assertEqual(result['directionalChange']['excludedZeroActualChanges'], 2)
        self.assertEqual(result['directionalChange']['accuracy'], '1.000000000000')

    def test_small_unregistered_fixture_counts_and_canaries(self):
        report = run(self.protocol, 'development', '2026-01-01T00:00:00Z')
        self.assertEqual(report['population']['retainedOrigins'], 12)
        self.assertEqual(report['population']['producerCallsIncludingCanaries'], 24)
        self.assertEqual(sum(report['integrityFailures'].values()), 0)
        self.assertEqual(report['population']['scoredOrigins'] + report['population']['unavailableOrigins'], 12)
        self.assertTrue(all(r['futureCanaryPassed'] and r['futureCanaryChanged'] > 0 for r in report['observations']))
        self.assertEqual(report['sharedAdmission'], 'pending_existing_owner_contract')
        self.assertEqual(report['privacy'], 'not_run')

    def test_canary_failure_is_a_failed_attempt(self):
        from gfm01_factor_walk_forward import factor_nowcast
        def leaky(request):
            result = factor_nowcast(request)
            result['plantedFutureDependency'] = next(r['value'] for r in request['releases'] if r['publishedAt'] > request['origin'])
            return result
        with patch('gfm01_factor_walk_forward.factor_nowcast', side_effect=leaky):
            report = run(self.protocol, 'development', '2026-01-01T00:00:00Z')
        self.assertEqual(report['status'], 'failed')
        self.assertEqual(report['integrityFailures']['canary'], 12)


if __name__ == '__main__':
    unittest.main()
