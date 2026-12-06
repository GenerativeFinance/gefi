import json
import unittest

from macro_vintage_replay import PROTOCOL, calendar, run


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
