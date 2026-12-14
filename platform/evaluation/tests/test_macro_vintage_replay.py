from copy import deepcopy
import json
import unittest
from unittest.mock import patch

import macro_vintage_replay as replay
from macro_vintage_replay import PROTOCOL, calendar, run


def forecast_fields(output):
    # These two provenance fields necessarily change when later rows are deleted.
    # Compare every other field, including the news at the previous origin.
    result = deepcopy(output)
    del result['configurationSha256']
    del result['informationSet']['laterPublicationsIgnored']
    return result


class MacroVintageReplayTests(unittest.TestCase):
    def test_calendar_first_release_is_separate_from_revision(self):
        protocol = json.loads(PROTOCOL.read_bytes())
        rows, labels, _, _ = calendar(protocol, 'SYN-A', 'gdp_growth', 11)
        label = labels['2032Q4']
        latest = next(r for r in rows if r['period'] == '2032Q4' and r['vintage'] == 2)
        self.assertEqual(label['publishedAt'], '2033-01-20T00:00:00Z')
        self.assertEqual(latest['publishedAt'], '2033-04-20T00:00:00Z')
        self.assertEqual(label['vintage'], 1)

    def test_development_is_stratified_and_rejects_future_canaries(self):
        report = run(json.loads(PROTOCOL.read_bytes()), 'development')
        self.assertEqual(set(report['targets']), {'gdp_growth', 'inflation', 'unemployment'})
        for model in report['targets'].values():
            self.assertEqual(model['scoredOrigins'], 16)
            self.assertEqual(model['futureReleaseCanaryMismatches'], 0)
            self.assertEqual(model['releasedTargetsAtOrigin'], 0)
            self.assertEqual(set(model['metrics']['byHorizon']), {'m1', 'm2'})
            self.assertEqual(set(model['metrics']['byGeography']), {'SYN-A', 'SYN-B'})

    def assert_prefix_invariant(self, producer, request):
        # The v1 calendar uses fixed-width UTC dates. A release at the origin is visible.
        visible = [row for row in request['releases'] if row['publishedAt'] <= request['origin']]
        removed = len(request['releases']) - len(visible)
        self.assertGreater(removed, 0)
        full = producer(deepcopy(request))
        prefix = producer(deepcopy({**request, 'releases': visible}))
        self.assertNotEqual(full['configurationSha256'], prefix['configurationSha256'])
        self.assertEqual(full['informationSet']['laterPublicationsIgnored'], removed)
        self.assertEqual(prefix['informationSet']['laterPublicationsIgnored'], 0)
        self.assertEqual(forecast_fields(full), forecast_fields(prefix), 'future-row dependence')

    def test_development_ignores_unpublished_rows(self):
        protocol = json.loads(PROTOCOL.read_bytes())
        engine = replay.nowcast
        checked = {}

        def observe(request):
            key = (request['target']['kind'], request['target']['geography'], request['origin'])
            # Exercise both the real synthetic tape and the existing value canary.
            with self.subTest(origin=key):
                self.assert_prefix_invariant(engine, request)
            checked[key] = checked.get(key, 0) + 1
            return engine(request)

        with patch.object(replay, 'nowcast', observe):
            run(protocol, 'development')
        expected = {
            (target, geo, replay.timestamp(protocol['firstSyntheticYear'], 3 * q + month, 15))
            for target in protocol['targets'] for geo in protocol['geographies']
            for q in protocol['developmentQuarterIndices'] for month in protocol['horizons'].values()
        }
        self.assertEqual(len(expected), 48)
        self.assertEqual(checked, {key: 2 for key in expected})

    def test_prefix_comparison_detects_future_count_and_value_dependence(self):
        # Deliberately faulty producers change a forecast field only when future rows exist.
        # Use an actual development request, without changing any replay results.
        engine = replay.nowcast
        with patch.object(replay, 'nowcast', wraps=engine) as observed:
            run(json.loads(PROTOCOL.read_bytes()), 'development')
        request = observed.call_args_list[0].args[0]
        self.assert_prefix_invariant(engine, request)

        def depends_on_count(config):
            output = engine(config)
            output['estimate'] = str(len(config['releases']))
            return output

        def depends_on_future_value(config):
            output = engine(config)
            for row in config['releases']:
                if row['publishedAt'] > config['origin']:
                    output['estimate'] = row['value']
                    break
            return output

        for producer in (depends_on_count, depends_on_future_value):
            with self.subTest(producer=producer.__name__):
                with self.assertRaisesRegex(AssertionError, 'future-row dependence'):
                    self.assert_prefix_invariant(producer, request)
