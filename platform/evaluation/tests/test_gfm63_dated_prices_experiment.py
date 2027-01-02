"""The registered experiments of calendar-spread-1.2.0 and 1.3.0 (#175): the first fails, the second passes, and it fails for an engine that is wrong."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import gfm_protocol_versions as versions
from gefi_quant import calendar_spread_110 as variance_rule, calendar_spread_120 as earlier, calendar_spread_130 as engine


def failed():
    outcomes = versions.run_experiment('GF-M63')['criterionOutcomes']
    return {name for name, outcome in outcomes.items() if outcome != 'passed'}


class DatedPricesExperiment(unittest.TestCase):
    def altered(self, change):
        true = engine.calendar_spread

        def other(data):
            out = deepcopy(true(data))
            if 'priceFreshness' in out:
                change(out)
            return out
        with patch.object(engine, 'calendar_spread', other):
            return failed()

    def test_it_passes_as_recorded(self):
        report = versions.run_experiment('GF-M63')
        self.assertEqual((report['status'], report['experimentVersion']), ('passed', 'v3'))
        found = {m['id']: (m['value'], m['denominator']) for m in report['metrics']}
        # Version 1.0.1 would have valued these pairs of options.
        self.assertEqual(found['falling-variance-refusal-count'], (10, 64))
        self.assertEqual(found['stale-price-result-count'], (88, 444))

    def test_the_difference_step_of_the_earlier_version_fails(self):
        report = versions.run_experiment('GF-M63', 'v2')
        wrong = {name for name, outcome in report['criterionOutcomes'].items() if outcome != 'passed'}
        self.assertEqual((report['status'], wrong), ('failed', {'option-sensitivity-mismatch-count'}))
        self.assertIn(('option-sensitivity-mismatch-count', 3, 290), [(m['id'], m['value'], m['denominator']) for m in report['metrics']])
        with patch.object(engine, 'calendar_spread', lambda data: {**earlier.calendar_spread(data), 'modelVersion': engine.VERSION}):
            self.assertEqual(failed(), {'option-sensitivity-mismatch-count', 'reference-check-agreement'})

    def test_volatilities_that_contradict_each_other_must_be_refused(self):
        with patch.object(variance_rule, '_variance_order', lambda c: {'status': 'not_comparable', 'reason': 'forwards_differ', 'forwardVariance': None}):
            self.assertLessEqual({'variance-order-mismatch-count', 'calendar-arbitrage-count', 'reference-check-agreement'}, failed())

    def test_an_old_price_must_be_marked(self):
        self.assertIn('price-age-mismatch-count', self.altered(lambda out: out.update(warnings=[])))

    def test_the_age_may_not_change_an_amount(self):
        def dearer(out):
            if out['warnings']:
                out['positionValue']['value'] += 1
        self.assertEqual(self.altered(dearer), {'price-age-changed-amount-count', 'earlier-version-difference-count'})


if __name__ == '__main__':
    unittest.main()
