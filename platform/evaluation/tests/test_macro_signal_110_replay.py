"""GF-M55 1.1.0 on the frozen release replay. A development check, not a registered attempt: attempt 1 stays failed."""
import unittest

from gefi_quant.macro_signal import macro_signal as macro_100
from gefi_quant.macro_signal_110 import macro_signal
from gfm55_release_replay import load_registered, oracle, project

KEYS = ('themeScores', 'grossScaleFactor', 'positions', 'grossExposure', 'netExposure', 'themeAttribution', 'informationCoefficient')


def misses(entry, data):
    found = []
    for event in data['events']:
        out, reference = entry(project(data, event))['events'][0], oracle(data, event)
        for key in KEYS:
            pairs = [(out[key][k], v) for k, v in reference[key].items()] if isinstance(reference[key], dict) else [(out[key], reference[key])]
            if any(abs(a - float(b)) > 1e-10 for a, b in pairs):
                found.append((event['id'], key))
    return found


class ReplayTests(unittest.TestCase):
    def test_the_exact_version_matches_every_reference_the_old_one_missed(self):
        _, data = load_registered()
        self.assertEqual(misses(macro_100, data), [('2028-07-12', 'informationCoefficient')])
        self.assertEqual(misses(macro_signal, data), [])


if __name__ == '__main__':
    unittest.main()
