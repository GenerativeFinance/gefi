from copy import deepcopy
from fractions import Fraction
import unittest

from gefi_quant.reference_common import NumericalError
from gefi_quant.signal_composition import compose_signals
from gefi_quant.strategy_construction import construct_strategy


def observation(asset, source, score, published='2030-01-03T11:00:00Z', observed='2030-01-02', horizon=20):
    return {'assetId': asset, 'sourceId': source, 'score': score, 'asOf': observed, 'publishedAt': published,
            'horizonDays': horizon}


def worked_config():
    return {
        'decisionCutoff': '2030-01-03T12:00:00Z', 'horizonDays': 20, 'maxSignalAgeDays': 3,
        'scoreUnit': 'standardized_score', 'assetIds': ['B', 'A'], 'requestedAssurance': 'none',
        'sources': [
            {'sourceId': 'alpha', 'modelVersionId': 'alpha-1_0_0', 'snapshotId': 'alpha-vintages',
             'scoreUnit': 'standardized_score', 'weightPpm': 750000},
            {'sourceId': 'beta', 'modelVersionId': 'beta-3_1_0', 'snapshotId': 'beta-vintages',
             'scoreUnit': 'standardized_score', 'weightPpm': 250000},
        ],
        'observations': [
            observation('A', 'alpha', '0.2', '2030-01-03T09:00:00Z'),
            observation('A', 'alpha', '1', '2030-01-03T12:00:00Z'),
            observation('A', 'alpha', '-100', '2030-01-03T12:00:01Z'),
            observation('A', 'beta', '-1', observed='2030-01-01'),
            observation('B', 'alpha', '-1'),
            observation('B', 'beta', '1'),
        ],
    }


def constructor_input(composed):
    assets = ['A', 'B']
    return {
        'decisionDate': composed['decisionDate'], 'signalPolicy': composed['signalPolicy'], 'signals': composed['signals'],
        'portfolio': {
            'currency': 'USD', 'navMinor': '10000', 'positions': [
                {'assetId': asset, 'priceMinor': '100', 'lotSize': 1, 'currentShares': '0'} for asset in assets
            ],
        },
        'riskModel': {'modelId': 'vol-fixture', 'version': '1', 'annualisedVol': dict.fromkeys(assets, '0.2')},
        'targetGross': '1',
        'constraints': {'lower': dict.fromkeys(assets, '-0.8'), 'upper': dict.fromkeys(assets, '0.8'),
                        'maxGross': '1', 'minNet': '0', 'maxNet': '0'},
        'costModel': {'modelId': 'cost-fixture', 'version': '1', 'proportionalRate': '0.01',
                      'impactCoefficient': '0', 'advShares': dict.fromkeys(assets, '100')},
        'objective': {'alphaScale': '0.1', 'riskAversion': '1'}, 'requestedAssurance': 'none',
    }


def exact(value):
    return Fraction(int(value['numerator']), int(value['denominator']))


class SignalCompositionTests(unittest.TestCase):
    def test_inclusive_cutoff_future_revision_invariance_and_later_selection(self):
        config = worked_config()
        first = compose_signals(config)
        self.assertEqual(first['signals'], [
            {'assetId': 'A', 'score': '0.5', 'asOf': '2030-01-01', 'horizonDays': 20},
            {'assetId': 'B', 'score': '-0.5', 'asOf': '2030-01-02', 'horizonDays': 20},
        ])
        self.assertTrue(all(asset['opposingEligibleSources'] for asset in first['assets']))
        self.assertEqual(first['assets'][0]['components'][0]['observation']['publishedAt'], config['decisionCutoff'])
        self.assertEqual(first['assets'][0]['components'][0]['source']['modelVersionId'], 'alpha-1_0_0')
        config['observations'][2]['score'] = '999999'
        second = compose_signals(config)
        self.assertEqual(second['selectedLineageSha256'], first['selectedLineageSha256'])
        self.assertNotEqual(second['configurationSha256'], first['configurationSha256'])
        config['decisionCutoff'] = '2030-01-03T12:00:01Z'
        self.assertEqual(compose_signals(config)['signals'][0]['score'], '749999')

    def test_selection_refuses_to_substitute_or_renormalize_unusable_sources(self):
        for changes, removal, status in [
            ({'score': None}, False, 'missing_score'),
            ({'horizonDays': 19}, False, 'incompatible_horizon'),
            ({'asOf': '2029-12-29'}, False, 'stale_signal'),
            ({}, True, 'no_published_observation'),
        ]:
            config = worked_config()
            if status == 'stale_signal':
                config['observations'][0]['asOf'] = '2029-12-28'
            config['observations'][1].update(changes)
            if removal:
                config['observations'] = [row for row in config['observations'] if row['assetId'] != 'A'
                                          or row['sourceId'] != 'alpha']
            result = compose_signals(config)
            asset = result['assets'][0]
            self.assertEqual(asset['components'][0]['status'], status)
            self.assertEqual(asset['status'], 'unavailable_required_source')
            self.assertIsNone(asset['exactScore'])
            self.assertEqual([row['assetId'] for row in result['signals']], ['B'])

    def test_no_eligible_asset_returns_no_constructor_rows(self):
        config = worked_config()
        config['observations'] = []
        result = compose_signals(config)
        self.assertEqual(result['computationStatus'], 'unavailable')
        self.assertEqual(result['signals'], [])
        self.assertTrue(all(asset['exactScore'] is None for asset in result['assets']))

    def test_exact_opposition_and_deterministic_half_even_bridge(self):
        config = worked_config()
        for source in config['sources']:
            source['weightPpm'] = 500000
        first = compose_signals(config)
        self.assertEqual([row['score'] for row in first['signals']], ['0', '0'])
        self.assertTrue(all(asset['opposingEligibleSources'] for asset in first['assets']))
        config['observations'] = [
            observation('A', 'alpha', '0.000000000001'), observation('A', 'beta', '0'),
            observation('B', 'alpha', '-0.000000000003'), observation('B', 'beta', '0'),
        ]
        second = compose_signals(config)
        self.assertEqual([row['score'] for row in second['signals']], ['0', '-0.000000000002'])
        self.assertEqual(exact(second['assets'][0]['exactScore']), Fraction(1, 2 * 10**12))
        self.assertEqual(exact(second['assets'][1]['exactScore']), Fraction(-3, 2 * 10**12))

    def test_order_independence_and_lineage_pins_model_and_snapshot(self):
        config = worked_config()
        before = deepcopy(config)
        first = compose_signals(config)
        self.assertEqual(config, before)
        for key in ('assetIds', 'sources', 'observations'):
            config[key].reverse()
        reversed_result = compose_signals(config)
        self.assertEqual(first['assets'], reversed_result['assets'])
        self.assertEqual(first['selectedLineageSha256'], reversed_result['selectedLineageSha256'])
        config['sources'][0]['snapshotId'] = 'new-snapshot'
        revised = compose_signals(config)
        self.assertEqual(first['signals'], revised['signals'])
        self.assertNotEqual(first['selectedLineageSha256'], revised['selectedLineageSha256'])

    def test_existing_constructor_sizes_and_charges_once_at_final_trades(self):
        composed = compose_signals(worked_config())
        config = constructor_input(composed)
        result = construct_strategy(config)
        self.assertEqual(result['computationStatus'], 'computed_provisional')
        self.assertEqual({row['assetId']: row['targetShares'] for row in result['targets']}, {'A': 50, 'B': -50})
        self.assertEqual(exact(result['stages']['sizing']['finalGross']), 1)
        self.assertEqual(exact(result['stages']['sizing']['finalNet']), 0)
        self.assertEqual(exact(result['stages']['sizing']['budgetIdentityResidualMinor']), 0)
        self.assertEqual(exact(result['objective']['net']), Fraction(1, 50))
        self.assertEqual([exact(stage['costChargedMinor']) for stage in result['stages'].values()], [0, 0, 0, 0, 100])
        config['constraints'].update(lower={'A': '0.6', 'B': '0.6'}, maxGross='1')
        refused = construct_strategy(config)
        self.assertEqual(refused['computationStatus'], 'infeasible_constraints')
        self.assertIsNone(refused['targets'])
        self.assertEqual(exact(refused['stages']['costs']['costChargedMinor']), 0)

    def test_invalid_weights_units_ambiguous_vintage_and_utc_refused(self):
        cases = [
            ('WEIGHT_SUM', lambda c: c['sources'][0].update(weightPpm=10000)),
            ('SCORE_UNIT_MISMATCH', lambda c: c['sources'][1].update(scoreUnit='percent_return')),
            ('AMBIGUOUS_SIGNAL_VINTAGE', lambda c: c['observations'].append(dict(c['observations'][1], score='2'))),
            ('UTC_TIMESTAMP', lambda c: c.update(decisionCutoff='2030-01-03T12:00:00+02:00')),
            ('OBSERVATION_AFTER_PUBLICATION', lambda c: c['observations'][0].update(asOf='2030-01-04')),
            ('UNKNOWN_SIGNAL_BINDING', lambda c: c['observations'][0].update(sourceId='unbound')),
        ]
        for code, mutate in cases:
            config = worked_config()
            mutate(config)
            with self.subTest(code=code), self.assertRaisesRegex(NumericalError, code):
                compose_signals(config)
