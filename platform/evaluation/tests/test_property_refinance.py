import json
from pathlib import Path
import unittest
from property_refinance import ROOT, RESULT, run, pin

class Refinance(unittest.TestCase):
    def test_fixed_controls_replay_and_retained_input_output_are_exact(self):
        saved=json.loads(RESULT.read_text())
        self.assertEqual(run()['cases'],saved['cases'])
        for source in saved['sources']:
            self.assertEqual(pin(ROOT/source['path']),source)

    def test_late_financing_changes_only_financing_not_property_operations(self):
        cases=json.loads(RESULT.read_text())['cases']
        original,late=cases[0]['outcome']['output'],cases[2]['outcome']['output']
        self.assertEqual(original['propertyCashFlows'],late['propertyCashFlows'])
        self.assertEqual([p['noiMinor'] for p in original['periods']],[p['noiMinor'] for p in late['periods']])
        self.assertEqual(late['periods'][1]['fundingShortfallMinor'],'560')
        self.assertEqual(late['investorIrr']['status'],'unavailable')

    def test_missing_terms_never_have_a_computed_output(self):
        row=json.loads(RESULT.read_text())['cases'][1]
        self.assertEqual(row['outcome'],{'state':'unavailable','code':'INPUT_FIELDS'})
        self.assertNotIn('ratePath',row['input']['facilities'][1])

if __name__=='__main__':unittest.main()
