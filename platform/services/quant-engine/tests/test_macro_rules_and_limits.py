"""GF-M55: signs, theme means, the cap, first vintages, baselines and refusals, in both versions (#1236)."""
import copy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.macro_signal import macro_signal as macro_100
from gefi_quant.macro_signal_110 import macro_signal as macro_110

VERSIONS = (macro_100, macro_110)


def config():
    release = lambda s, value, on, period='2026-01': dict(series=s, period=period, value=value, publishedOn=on)  # noqa: E731
    return copy.deepcopy(dict(
        series=[dict(id='s1', theme='X', sign=1, scale='1'), dict(id='s2', theme='X', sign=-1, scale='2'), dict(id='s3', theme='Y', sign=-1, scale='1')],
        # s1 is revised from 3 to 10 before the signal.
        releases=[release('s1', '3', '2026-02-01'), release('s1', '10', '2026-02-03'), release('s2', '2', '2026-02-01'), release('s3', '4', '2026-02-01')],
        consensus=[dict(series=s, period='2026-01', value=v, snapshotOn='2026-01-31') for s, v in (('s1', '1'), ('s2', '1'), ('s3', '3'))],
        assets=[dict(id='a', exposures={'X': '1'}), dict(id='b', exposures={'X': '1', 'Y': '1'}), dict(id='c', exposures={'Y': '0.5'})],
        events=[dict(id='e1', signalOn='2026-02-05', tradeOn='2026-02-06', forwardReturns=dict(a='0.1', b='0.2', c='0.3'))],
        policy=dict(tradeLagDays=1, maxStalenessDays=10, positionScale='1', maxGrossPosition='1', costPerUnitTurnover='0.01'),
        baselines=dict(unchangedExposure=dict(a='0', b='0', c='0'), simpleSurpriseSeries='s3'), requestedAssurance='none'))


LATER = dict(id='e2', signalOn='2026-04-05', tradeOn='2026-04-06', forwardReturns=dict(a='0.1', b='0.2', c='0.3'))


class MacroRules(unittest.TestCase):
    def near(self, found, expected):
        self.assertEqual(set(found), set(expected))
        for key, value in expected.items():
            self.assertAlmostEqual(found[key], value, delta=1e-12, msg=key)

    def test_one_event_by_hand(self):
        # Surprises from first vintages: s1 (3 - 1) / 1 = 2, s2 (2 - 1) / 2 = 0.5 and s3 (4 - 3) / 1 = 1.
        # X is the mean of 2 and -0.5. Y is -1. Positions 0.75, -0.25 and -0.5 are cut by 2/3 to a gross exposure of 1.
        for model in VERSIONS:
            with self.subTest(model=model.__module__):
                event, = model(config())['events']
                self.near(event['themeScores'], dict(X=.75, Y=-1))
                self.near(event['positions'], dict(a=1 / 2, b=-1 / 6, c=-1 / 3))
                self.near(event['themeAttribution'], dict(X=.15, Y=-.7 / 3))
                self.near({k: event[k] for k in ('grossScaleFactor', 'turnover', 'grossReturn', 'netReturn', 'informationCoefficient')}, dict(
                    grossScaleFactor=2 / 3, turnover=1, grossReturn=-.25 / 3, netReturn=-.25 / 3 - .01, informationCoefficient=-1))
                # s3 rose and counts against, so b is -1 and c is -0.5, with 1.5 traded.
                self.near(event['baselines'], dict(unchangedExposure=0, simpleSurprise=-.35 - .015))

    def test_a_series_without_a_consensus_or_a_release_is_left_out(self):
        for model in VERSIONS:
            c = config()
            del c['consensus'][1]
            event, = model(c)['events']
            self.near(event['themeScores'], dict(X=2, Y=-1))
            c = config()
            del c['releases'][3], c['consensus'][2]
            event, = model(c)['events']
            self.near(event['themeScores'], dict(X=.75, Y=0))
            self.assertEqual(event['baselines']['simpleSurprise'], 0)

    def test_rank_correlation_counts(self):
        for model in VERSIONS:
            # All releases are too old for the second event, so nothing is held and there is no correlation.
            c = config()
            c['events'].append(LATER)
            r = model(c)
            self.assertEqual([e['informationCoefficient'] is None for e in r['events']], [False, True])
            self.assertAlmostEqual(r['summary']['meanInformationCoefficient'], -1, delta=1e-12)
            # Two assets are too few.
            c = config()
            c['assets'].pop()
            for row in (c['events'][0]['forwardReturns'], c['baselines']['unchangedExposure']):
                del row['c']
            self.assertIsNone(model(c)['events'][0]['informationCoefficient'])

    def test_equal_positions_tie_where_binary64_differs(self):
        # Both themes score 1. The exposures 0.1 + 0.2 and 0.3 are equal, but not in binary64.
        c = config()
        c['series'] = [dict(id='s1', theme='X', sign=1, scale='2'), dict(id='s3', theme='Y', sign=1, scale='1')]
        for key in ('releases', 'consensus'):
            c[key] = [row for row in c[key] if row['series'] != 's2']
        c['assets'] = [dict(id='a', exposures={'X': '0.1', 'Y': '0.2'}), dict(id='b', exposures={'X': '0.3'}), dict(id='c', exposures={'X': '0.1'})]
        # Ranks 2.5, 2.5, 1 against 1, 2, 3: covariance -1.5 over the root of 1.5 * 2.
        self.assertAlmostEqual(macro_110(c)['events'][0]['informationCoefficient'], -1.5 / 3 ** .5, delta=1e-12)
        self.assertAlmostEqual(macro_100(c)['events'][0]['informationCoefficient'], -1, delta=1e-12)  # ranks 3, 2, 1

    def test_refusals(self):
        def edit(path, value):
            def change(c):
                *keys, last = path
                for key in keys:
                    c = c[key]
                if last == '+':
                    c.append(value)
                else:
                    c[last] = value
            return change
        first = config()
        cases = (
            ('UNKNOWN_SERIES', edit(('releases', 0, 'series'), 's9')),
            ('UNKNOWN_SERIES', edit(('baselines', 'simpleSurpriseSeries'), 's9')),
            ('SERIES_SIGN', edit(('series', 0, 'sign'), True)),
            ('DUPLICATE_ID', edit(('series', '+'), first['series'][0])),
            ('DUPLICATE_CONSENSUS', edit(('consensus', '+'), first['consensus'][0])),
            # After the first vintage, although before the second.
            ('CONSENSUS_NOT_BEFORE_RELEASE', edit(('consensus', 0, 'snapshotOn'), '2026-02-02')),
            ('ASSET_EXPOSURES', edit(('assets', '+'), first['assets'][0])),
            ('BASELINE_EXPOSURE', edit(('baselines', 'unchangedExposure'), dict(a='0', b='0'))),
            ('EVENTS_NOT_CHRONOLOGICAL', edit(('events', '+'), {**first['events'][0], 'id': 'again'})),
            ('TRADE_LAG_MISMATCH', edit(('events', 0, 'tradeOn'), '2026-02-07')),
        )
        for model in VERSIONS:
            for code, change in cases:
                c = config()
                change(c)
                with self.subTest(model=model.__module__, code=code), self.assertRaises(NumericalError) as caught:
                    model(c)
                self.assertEqual(caught.exception.code, code)


if __name__ == '__main__':
    unittest.main()
