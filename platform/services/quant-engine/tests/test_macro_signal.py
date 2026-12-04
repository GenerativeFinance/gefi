import copy
import json
import unittest
from pathlib import Path
from gefi_quant.macro_signal import macro_signal
from gefi_quant.cash import NumericalError
from reference_study import execute, replay


def config():
    return {
        'series': [{'id': 'cpi', 'theme': 'inflation', 'sign': 1, 'scale': '0.1'},
                   {'id': 'payrolls', 'theme': 'growth', 'sign': 1, 'scale': '50'}],
        'releases': [
            {'series': 'cpi', 'period': '2025-12', 'value': '3.2', 'publishedOn': '2026-01-14'},
            {'series': 'payrolls', 'period': '2025-12', 'value': '250', 'publishedOn': '2026-01-09'},
            {'series': 'payrolls', 'period': '2026-01', 'value': '150', 'publishedOn': '2026-02-06'},
            # Revision of December payrolls, published after the first signal date.
            {'series': 'payrolls', 'period': '2025-12', 'value': '100', 'publishedOn': '2026-02-06'},
            {'series': 'cpi', 'period': '2026-01', 'value': '2.9', 'publishedOn': '2026-02-12'}],
        'consensus': [
            {'series': 'cpi', 'period': '2025-12', 'value': '3.0', 'snapshotOn': '2026-01-10'},
            {'series': 'payrolls', 'period': '2025-12', 'value': '200', 'snapshotOn': '2026-01-05'},
            {'series': 'payrolls', 'period': '2026-01', 'value': '200', 'snapshotOn': '2026-02-01'},
            {'series': 'cpi', 'period': '2026-01', 'value': '3.0', 'snapshotOn': '2026-02-08'}],
        'assets': [{'id': 'usd', 'exposures': {'inflation': '1', 'growth': '0.5'}},
                   {'id': 'bonds', 'exposures': {'inflation': '-1', 'growth': '-0.5'}},
                   {'id': 'equities', 'exposures': {'growth': '1'}}],
        'events': [
            {'id': 'jan', 'signalOn': '2026-01-15', 'tradeOn': '2026-01-16',
             'forwardReturns': {'usd': '0.01', 'bonds': '-0.02', 'equities': '0.03'}},
            {'id': 'feb', 'signalOn': '2026-02-14', 'tradeOn': '2026-02-15',
             'forwardReturns': {'usd': '-0.01', 'bonds': '0.01', 'equities': '-0.02'}}],
        'policy': {'tradeLagDays': 1, 'maxStalenessDays': 40, 'positionScale': '0.1', 'maxGrossPosition': '1',
                   'costPerUnitTurnover': '0.001'},
        'baselines': {'unchangedExposure': {'usd': '0.5', 'bonds': '0', 'equities': '0'}, 'simpleSurpriseSeries': 'cpi'},
        'requestedAssurance': 'none'}


class MacroSignalTests(unittest.TestCase):
    def test_hand_reference_surprises_positions_attribution_and_ic(self):
        r = macro_signal(config())
        jan, feb = r['events']
        z = {u['series']: u['standardisedSurprise'] for u in jan['inputsUsed']}
        self.assertAlmostEqual(z['cpi'], 2.0, places=12)
        self.assertAlmostEqual(z['payrolls'], 1.0, places=12)
        self.assertAlmostEqual(jan['positions']['usd'], 0.25, places=12)
        self.assertAlmostEqual(jan['positions']['bonds'], -0.25, places=12)
        self.assertAlmostEqual(jan['positions']['equities'], 0.1, places=12)
        self.assertAlmostEqual(jan['grossReturn'], 0.0105, places=12)
        self.assertAlmostEqual(jan['netReturn'], 0.0099, places=12)
        self.assertAlmostEqual(jan['themeAttribution']['inflation'], 0.006, places=12)
        self.assertAlmostEqual(jan['themeAttribution']['growth'], 0.0045, places=12)
        self.assertAlmostEqual(jan['informationCoefficient'], 0.5, places=12)
        self.assertAlmostEqual(jan['baselines']['unchangedExposure'], 0.0045, places=12)
        self.assertAlmostEqual(jan['baselines']['simpleSurprise'], 0.028, places=12)
        self.assertAlmostEqual(feb['grossReturn'], 0.005, places=12)
        self.assertAlmostEqual(feb['turnover'], 1.0, places=12)
        self.assertAlmostEqual(feb['netReturn'], 0.004, places=12)
        self.assertAlmostEqual(r['summary']['signal']['total'], 0.0139, places=12)

    def test_revisions_published_after_signal_are_invisible(self):
        c = config()
        jan = macro_signal(c)['events'][0]
        # Changing the future revision value cannot change the January signal.
        c['releases'][3]['value'] = '-999'
        self.assertEqual(macro_signal(c)['events'][0], jan)
        pay = [u for u in jan['inputsUsed'] if u['series'] == 'payrolls'][0]
        self.assertEqual(pay['latestVintageOn'], '2026-01-09')
        # February uses the January payrolls period, not the revised December value.
        feb = macro_signal(config())['events'][1]
        pay = [u for u in feb['inputsUsed'] if u['series'] == 'payrolls'][0]
        self.assertEqual((pay['period'], pay['firstReleaseValue']), ('2026-01', 150.0))
        # Moving the revision before the January signal updates the latest vintage, not the first-release surprise.
        c = config()
        c['releases'][3]['publishedOn'] = '2026-01-12'
        pay = [u for u in macro_signal(c)['events'][0]['inputsUsed'] if u['series'] == 'payrolls'][0]
        self.assertEqual((pay['latestVintageOn'], pay['firstReleaseValue']), ('2026-01-12', 250.0))

    def test_consensus_after_release_lag_mismatch_and_staleness(self):
        c = config()
        c['consensus'][0]['snapshotOn'] = '2026-01-14'
        with self.assertRaises(NumericalError) as e:
            macro_signal(c)
        self.assertEqual(e.exception.code, 'CONSENSUS_NOT_BEFORE_RELEASE')
        c = config()
        c['events'][0]['tradeOn'] = '2026-01-15'
        with self.assertRaises(NumericalError) as e:
            macro_signal(c)
        self.assertEqual(e.exception.code, 'TRADE_LAG_MISMATCH')
        c = config()
        c['policy']['maxStalenessDays'] = 2
        jan = macro_signal(c)['events'][0]
        self.assertEqual([u['series'] for u in jan['inputsUsed']], ['cpi'])
        self.assertEqual(jan['coverage'], 0.5)

    def test_gross_cap_scaling_keeps_attribution_identity(self):
        c = config()
        c['policy']['maxGrossPosition'] = '0.3'
        jan = macro_signal(c)['events'][0]
        self.assertAlmostEqual(jan['grossScaleFactor'], 0.5, places=12)
        self.assertAlmostEqual(jan['grossExposure'], 0.3, places=12)
        self.assertAlmostEqual(sum(jan['themeAttribution'].values()), jan['grossReturn'], places=14)

    def test_invalid_inputs_proof_and_immutability(self):
        for mutate in (lambda c: c['events'].reverse(), lambda c: c['series'][0].update(sign=2),
                       lambda c: c['releases'].append(dict(c['releases'][0])),
                       lambda c: c['assets'][0]['exposures'].update(rates='1'),
                       lambda c: c['events'][0]['forwardReturns'].pop('usd')):
            c = config()
            mutate(c)
            with self.assertRaises(NumericalError):
                macro_signal(c)
        c = config()
        before = copy.deepcopy(c)
        macro_signal(c)
        self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(macro_signal(c)['code'], 'UNSUPPORTED_CAPABILITY')

    def test_independent_versioned_reference_outputs(self):
        spec = json.loads(Path(__file__).with_name('reference_studies').joinpath('macro-signal-2026-12-04-inputs.json').read_text())
        self.assertEqual(len(execute(spec)), len(spec['cases']))
        self.assertEqual(len(replay('macro-signal-2026-12-04')), len(spec['cases']))


if __name__ == '__main__':
    unittest.main()
