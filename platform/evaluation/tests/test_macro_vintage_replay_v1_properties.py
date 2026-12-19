"""#1245 part A: two properties of the GF-M01 vintage replay v1 generator, documented as they are.

Test-only. macro_vintage_replay.py, protocols/gfm01-vintage-replay-v1.json and results/gfm01-vintage-replay/
are not changed. These record today's v1 behaviour for a reader and for any successor; they are not desired
behaviour for a v2 study, whose protocol must key parameters by target ID and name the stressed targets.
"""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import unittest

from macro_vintage_replay import PROTOCOL, calendar, quarter, run

RESULTS = Path(__file__).resolve().parents[1] / 'results/gfm01-vintage-replay'
PROTOCOL_SHA256 = '354db135a2a62e1d998416e6cfa5e778079593372fb1301064d5c7e83ad45291'
REGISTERED_ORDER = ('gdp_growth', 'inflation', 'unemployment')


def hundredths(text):
    sign = -1 if text.startswith('-') else 1
    whole, frac = text.lstrip('-').split('.')
    return sign * (int(whole) * 100 + int(frac))


class VintageReplayV1Properties(unittest.TestCase):
    def setUp(self):
        self.protocol = json.loads(PROTOCOL.read_bytes())

    def test_registered_protocol_and_final_attempt_are_unchanged(self):
        self.assertEqual(sha256(PROTOCOL.read_bytes()).hexdigest(), PROTOCOL_SHA256)
        self.assertEqual(json.loads((RESULTS / 'final-attempt-1.json').read_bytes())['status'], 'failed')
        self.assertEqual(tuple(self.protocol['targets']), REGISTERED_ORDER)

    def test_known_property_v1_stress_reaches_every_target_from_quarter_16(self):
        # The protocol text says the shift "is applied to the first target"; the generator shifts all three.
        p = self.protocol
        unstressed = deepcopy(p)
        unstressed['syntheticParameters']['stressHundredthsByGeography'] = [0, 0]
        # The stress is added after every random draw, so zeroing it changes nothing else in the calendar.
        self.assertEqual(p['syntheticParameters']['stressFromQuarterIndex'], 16)
        self.assertEqual(p['syntheticParameters']['stressHundredthsByGeography'], [75, -75])
        last = max(p['finalQuarterIndices'])
        shifted = {}
        for target in p['targets']:
            for g, geography in enumerate(p['geographies']):
                _, labels, _, _ = calendar(p, geography, target, last)
                _, base, _, _ = calendar(unstressed, geography, target, last)
                for q in p['finalQuarterIndices']:
                    period = quarter(p['firstSyntheticYear'], q)
                    delta = hundredths(labels[period]['value']) - hundredths(base[period]['value'])
                    expected = (75, -75)[g] if q >= 16 else 0
                    self.assertEqual(delta, expected, (target, geography, q))
                    if delta:
                        shifted.setdefault(target, 0)
                        shifted[target] += 1
        self.assertEqual(shifted, {'gdp_growth': 8, 'inflation': 8, 'unemployment': 8})  # 24 labels

    def test_known_property_v1_parameters_follow_target_key_order(self):
        # The generator takes each target's seed offset, cycle shift, intercept and slope by its key position.
        # Reordering the keys in memory (registered parameter lists unchanged) changes the development forecasts.
        def forecasts(protocol):
            report = run(protocol, 'development')
            return {(target, row['geography'], row['horizon'], row['forecastOrigin']): (row['forecast'], row['actual'])
                    for target, model in report['targets'].items() for row in model['observations']}

        registered = forecasts(self.protocol)
        self.assertEqual(len(registered), 48)
        changed = {}
        from itertools import permutations
        for order in permutations(REGISTERED_ORDER):
            reordered = {**self.protocol, 'targets': {t: self.protocol['targets'][t] for t in order}}
            observed = forecasts(reordered)
            self.assertEqual(set(observed), set(registered))
            changed[order] = (sum(observed[k][0] != registered[k][0] for k in registered),
                              sum(observed[k][1] != registered[k][1] for k in registered))
        # (forecasts changed, label rows changed) of 48, as in #1245; every order still runs.
        self.assertEqual(changed, {
            ('gdp_growth', 'inflation', 'unemployment'): (0, 0),
            ('gdp_growth', 'unemployment', 'inflation'): (32, 32),
            ('inflation', 'gdp_growth', 'unemployment'): (32, 32),
            ('inflation', 'unemployment', 'gdp_growth'): (48, 48),
            ('unemployment', 'gdp_growth', 'inflation'): (48, 48),
            ('unemployment', 'inflation', 'gdp_growth'): (32, 32),
        })


if __name__ == '__main__':
    unittest.main()
