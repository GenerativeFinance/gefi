import copy
import unittest
from unittest.mock import patch

import gfm_experiments as gfm


def outcomes_with(corrupt):
    """Run GF-M63 with each computed engine output passed through `corrupt` (the measure must catch it)."""
    real = gfm.Runner.__init__

    def broken(self, spec):
        real(self, spec)
        model = self.function

        def wrapped(data):
            out = model(data)
            return corrupt(copy.deepcopy(out)) if out.get('computationStatus') == 'computed_provisional' else out
        self.function = wrapped
    with patch.object(gfm.Runner, '__init__', broken):
        return gfm.run_experiment('GF-M63')


class GfM63Tests(unittest.TestCase):
    def test_registered_outcome_and_unavailable_market_metrics(self):
        report = gfm.run_experiment('GF-M63')
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        metrics = {m['id']: m for m in report['metrics']}
        self.assertEqual(metrics['reference-check-agreement']['value'], 20)
        self.assertEqual(metrics['controlled-refusal-mismatch-count']['denominator'], 14)
        for name in ('market-fair-spread-error', 'market-roll-pnl', 'out-of-sample-spread-stability'):
            self.assertIsNone(metrics[name]['value'])
            self.assertEqual(report['unavailableMetrics'][name]['source'], 'protocol')

    def test_a_wrong_futures_position_value_fails_the_exact_criterion(self):
        def corrupt(out):
            if out['contractType'] == 'futures':
                out['positionValue']['exact']['numerator'] = str(int(out['positionValue']['exact']['numerator']) + 1)
            return out
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['futures-exact-mismatch-count'], 'failed')
        self.assertEqual(report['status'], 'failed')

    def test_a_carry_drift_beyond_tolerance_fails_the_carry_criterion(self):
        def corrupt(out):
            if out['contractType'] == 'futures':
                out['carry']['fairFarPrice'] *= 1 + 1e-9
            return out
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['futures-carry-mismatch-count'], 'failed')

    def test_a_roll_date_off_by_one_day_fails_the_roll_criterion(self):
        def corrupt(out):
            out['rollSchedule']['daysUntilRoll'] += 1
            return out
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['roll-schedule-mismatch-count'], 'failed')

    def test_a_mispriced_option_leg_fails_valuation_and_parity(self):
        def corrupt(out):
            if out['contractType'] == 'option':
                out['modelLegValuesPerUnit']['far'] += 1e-3
                if out['input']['near']['optionType'] == 'put':
                    out['modelLegValuesPerUnit']['near'] += 1e-3
            return out
        report = outcomes_with(corrupt)
        self.assertEqual(report['criterionOutcomes']['option-valuation-mismatch-count'], 'failed')
        self.assertEqual(report['criterionOutcomes']['put-call-parity-violation-count'], 'failed')


if __name__ == '__main__':
    unittest.main()
