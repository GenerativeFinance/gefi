import json
from hashlib import sha256
import unittest
from portfolio_transition import ROOT, EXIT, FIXTURE, WEB, extract, exit_record

class PortfolioTransition(unittest.TestCase):
    def test_web_extract_matches_original_pinned_sources(self):
        self.assertEqual(extract(), json.loads(WEB.read_text()))

    def test_actual_new_exit_matches_retained_observation_and_preregistered_equations(self):
        observed = exit_record()
        retained = json.loads(EXIT.read_text())
        self.assertEqual(observed['input'], retained['input'])
        self.assertEqual(observed['observed'], retained['observed'])
        self.assertEqual(observed['observed']['weights'][0]['exposureMinor'], {'numerator':'0','denominator':'1'})
        self.assertEqual(observed['observed']['weights'][1]['exposureMinor'], {'numerator':'1300','denominator':'1'})

    def test_preregistered_notional_and_prior_study_bytes_preserved(self):
        fixture = json.loads(FIXTURE.read_text())
        self.assertEqual(fixture['expected']['oneWayTurnoverMinor'], '650')
        self.assertEqual(extract()['cases'][0]['output']['oneWayTurnover'], {'numerator':'1','denominator':'10'})
        final = ROOT / 'evaluation/results/gfm02-min-variance/final-attempt-1.json'
        self.assertEqual(sha256(final.read_bytes()).hexdigest(),
                         'ad9d5bed23ae15146e6d496f834b9d98b4d05ce56dc37b8d93b0ac239202f9e0')

if __name__ == '__main__':
    unittest.main()
