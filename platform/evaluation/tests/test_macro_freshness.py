"""GF-M01 1.1.0: old inputs are calculated and marked (#1238). Ages are counted by hand.

The fixture's origin is 15 March 2024. Its newest indicator is February 2024, which ended 14 days before the 15th counted
from 1 March. Its newest target is 2023Q4, which ended 74 days before (31 January + 29 February + 14 March).
"""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator

from gefi_quant.cash import NumericalError
from gefi_quant.macro_factor_bridge import factor_nowcast
from gefi_quant.macro_freshness import (CALENDAR_VERSION, FACTOR_VERSION, NOWCAST_VERSION, factor_nowcast_with_freshness,
                                        nowcast_calendar_with_freshness, nowcast_with_freshness)
from gefi_quant.macro_nowcast import nowcast
from gefi_quant.macro_release_calendar import nowcast_release_calendar
from test_leakage_conformance import M01_SETTINGS, m01_find, m01_rel, m01_request, m01_without

DECLARATIONS = Path(__file__).resolve().parents[2] / 'services/quant-engine/declarations'
LIMITS = {'gdp': 74, 'ism': 14}


def direct(request):
    return nowcast_with_freshness(request)


def calendar(request):
    return nowcast_calendar_with_freshness({'calendarVersion': CALENDAR_VERSION, 'nowcast': request})['forecast']


def factor(request):
    return factor_nowcast_with_freshness({**request, 'settings': dict(M01_SETTINGS)})


ROUTES = {
    'direct': (direct, nowcast, NOWCAST_VERSION),
    'calendar': (calendar, lambda r: nowcast_release_calendar({'calendarVersion': 'macro-release-calendar-1.0.0', 'nowcast': r})['forecast'],
                 NOWCAST_VERSION),
    'factor': (factor, lambda r: factor_nowcast({**r, 'settings': dict(M01_SETTINGS)}), FACTOR_VERSION),
}


def request(limits=None, **changes):
    return {**m01_request(), 'maxAgeDays': dict(LIMITS if limits is None else limits), **changes}


def ages(result):
    return [(s['seriesId'], s['latestPeriod'], s['ageDays'], s['status']) for s in result['dataFreshness']['series']]


class MacroFreshnessTests(unittest.TestCase):
    def test_every_route_keeps_the_1_0_0_numbers_and_adds_the_age(self):
        for name, (run, before, version) in ROUTES.items():
            with self.subTest(route=name):
                supplied = request(); original = deepcopy(supplied)
                result = run(supplied)
                self.assertEqual(supplied, original)
                self.assertEqual((result['modelVersion'], result['warnings']), (version, []))
                self.assertEqual(result['dataFreshness']['status'], 'fresh')
                self.assertEqual(ages(result), [('gdp', '2023Q4', 74, 'fresh'), ('ism', '2024-02', 14, 'fresh')])
                old = before(m01_request())
                for key in old.keys() - {'modelVersion', 'configurationSha256'}:
                    self.assertEqual(result[key], old[key], key)

    def test_one_day_over_the_limit_is_calculated_and_marked(self):
        for name, (run, before, _) in ROUTES.items():
            for limits, stale in (({'gdp': 73, 'ism': 14}, 'gdp'), ({'gdp': 74, 'ism': 13}, 'ism')):
                with self.subTest(route=name, stale=stale):
                    result = run(request(limits))
                    self.assertEqual(result['estimate'], before(m01_request())['estimate'])
                    self.assertIsNotNone(result['estimate'])
                    self.assertEqual((result['dataFreshness']['status'], result['warnings']), ('stale', ['stale_source_observation']))
                    self.assertEqual([s['seriesId'] for s in result['dataFreshness']['series'] if s['status'] == 'stale'], [stale])

    def test_a_late_revision_of_an_old_period_is_not_fresh_data(self):
        # January 2024 is revised on 14 March, a day before the origin, and February was never published.
        supplied = request()
        supplied['releases'] = [r for r in supplied['releases'] if r['period'] != '2024-02']
        supplied['releases'].append(m01_rel('ism', '2024-01', 5.5, '2024-03-14T00:00:00Z', 2))
        self.assertEqual(ages(direct(supplied))[1], ('ism', '2024-01', 43, 'stale'))  # 29 February + 14 March

    def test_data_published_after_the_origin_does_not_count(self):
        # March 2024 is in the tape but was published on 10 April. An early estimate of the current month has age 0.
        supplied = request()
        self.assertEqual(ages(direct(supplied))[1][1], '2024-02')
        supplied['releases'][m01_find(supplied, '2024-03', 1)]['publishedAt'] = '2024-03-15T00:00:00Z'
        self.assertEqual(ages(direct(supplied))[1], ('ism', '2024-03', 0, 'fresh'))

    def test_a_series_never_published_is_marked(self):
        supplied = request({**LIMITS, 'pmi': 3660})
        supplied['indicators'].append({**supplied['indicators'][0], 'id': 'pmi'})
        supplied['releases'].append(m01_rel('pmi', '2024-03', 1, '2024-04-10T00:00:00Z'))
        with self.assertRaisesRegex(NumericalError, 'INSUFFICIENT_TRAINING'):
            direct(supplied)  # the regression needs every indicator
        result = factor(supplied)  # the factor model leaves the series out, so the mark is the only sign
        self.assertEqual(ages(result)[2], ('pmi', None, None, 'no_observation'))
        self.assertEqual((result['computationStatus'], result['warnings']), ('completed', ['stale_source_observation']))

    def test_year_end_and_the_ends_of_the_calendar(self):
        supplied = request({'gdp': 0, 'ism': 0}, origin='2024-01-01T00:00:00Z', targetPeriod='2024Q1')
        supplied['releases'] = [{**r, 'publishedAt': '2024-01-01T00:00:00Z'} for r in supplied['releases']
                                if r['period'] < '2024' and r['vintage'] == 1]
        self.assertEqual([a[1:3] for a in ages(direct(supplied))], [('2023Q4', 0), ('2023-12', 0)])
        far = request(); far['releases'].append(m01_rel('ism', '9999-12', 1))
        self.assertEqual(ages(direct(far))[1][1:3], ('9999-12', 0))

    def test_limits_name_every_series_once_and_have_no_default(self):
        for limits in ({}, {'gdp': 1}, {**LIMITS, 'other': 1}, [74, 14], None):
            with self.subTest(limits=limits), self.assertRaises(NumericalError) as raised:
                direct({**m01_request(), 'maxAgeDays': limits})
            self.assertEqual(raised.exception.code, 'AGE_LIMIT_SERIES')
        for value in (-1, 3661, 1.0, True, '14', None):
            with self.subTest(value=value), self.assertRaises(NumericalError) as raised:
                direct(request({**LIMITS, 'ism': value}))
            self.assertEqual((raised.exception.code, raised.exception.field), ('INVALID_INTEGER', 'maxAgeDays.ism'))
        for run in (direct, calendar, factor):
            with self.assertRaisesRegex(NumericalError, 'INPUT_FIELDS'):
                run(m01_request())

    def test_each_route_keeps_its_own_refusals(self):
        foreign = request(); foreign['releases'][0]['geography'] = 'EA'
        for run in (calendar, factor):
            with self.assertRaisesRegex(NumericalError, 'GEOGRAPHY_MISMATCH'):
                run(foreign)
        with self.assertRaisesRegex(NumericalError, 'CALENDAR_VERSION'):
            nowcast_calendar_with_freshness({'calendarVersion': 'macro-release-calendar-1.0.0', 'nowcast': request()})
        for run in (direct, calendar, factor):
            self.assertEqual(run(request(requestedAssurance='proof_required'))['computationStatus'], 'blocked')

    def test_declarations_accept_their_results_and_refuse_a_hidden_mark(self):
        for version, run in ((NOWCAST_VERSION, direct), (FACTOR_VERSION, factor),
                             (CALENDAR_VERSION, lambda r: nowcast_calendar_with_freshness({'calendarVersion': CALENDAR_VERSION, 'nowcast': r}))):
            declaration = json.loads((DECLARATIONS / f'{version}.json').read_text())
            schema = Draft202012Validator(declaration['outputSchema'])
            empty = request(); empty['releases'] = [r for r in empty['releases'] if r['period'] < '2024' or r['seriesId'] == 'gdp']
            for supplied in (request(), request({'gdp': 0, 'ism': 0}), request(requestedAssurance='proof_required'), empty):
                result = json.loads(json.dumps(run(supplied)))
                with self.subTest(version=version, status=str(result)[:40]):
                    schema.validate(result)
                    inner = result.get('forecast', result)
                    if inner['computationStatus'] != 'blocked':
                        inner['warnings'] = [] if inner['warnings'] else ['stale_source_observation']
                        self.assertFalse(schema.is_valid(result))
            example = json.loads((DECLARATIONS / f'{version}-example.json').read_text())
            Draft202012Validator(declaration['inputSchema']).validate(example['input'])
            missing = deepcopy(example['input']); del missing.get('nowcast', missing)['maxAgeDays']
            self.assertFalse(Draft202012Validator(declaration['inputSchema']).is_valid(missing))

    def test_examples_replay(self):
        for version, run in ((NOWCAST_VERSION, nowcast_with_freshness), (FACTOR_VERSION, factor_nowcast_with_freshness),
                             (CALENDAR_VERSION, nowcast_calendar_with_freshness)):
            with self.subTest(version=version):
                example = json.loads((DECLARATIONS / f'{version}-example.json').read_text())
                self.assertEqual(json.loads(json.dumps(run(deepcopy(example['input'])))), example['output'])


if __name__ == '__main__':
    unittest.main()
