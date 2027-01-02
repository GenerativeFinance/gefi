"""The registered experiment of mbo-1.1.0 (#137): it passes, and it fails for an engine that is wrong."""
from copy import deepcopy
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import gfm_protocol_versions as versions
from gefi_quant import mbo as engine

EXAMPLE = Path(__file__).resolve().parents[2] / 'services/quant-engine/declarations/mbo-1.1.0-example.json'


def failed(name=None, other=None):
    with patch.object(engine, name or 'mbo_dated_vesting', other or engine.mbo_dated_vesting):
        report = versions.run_experiment('GF-M24')
    return report, {criterion for criterion, outcome in report['criterionOutcomes'].items() if outcome != 'passed'}


class DatedVestingExperiment(unittest.TestCase):
    def test_it_passes_as_recorded(self):
        report, wrong = failed()
        self.assertEqual((report['status'], report['experimentVersion'], wrong), ('passed', 'v2', set()))

    def test_an_award_on_the_day_of_the_exit_that_is_not_earned_fails(self):
        true = engine._vesting_as_of

        def strict(schedule, opening, exit_date):
            vested, rows = true(schedule, opening, exit_date)
            for row in rows:
                if row['vestDate'] == exit_date.isoformat():
                    row['vestedAtExit'] = False
                    vested -= row['awardPpm']
            return vested, rows
        self.assertLessEqual({'reference-check-agreement', 'vesting-recompute-mismatch-count'}, failed('_vesting_as_of', strict)[1])

    def test_a_unit_moved_from_the_sponsor_to_the_managers_fails(self):
        true = engine.mbo_dated_vesting

        def moved(data):
            out = deepcopy(true(data))
            paid = out['stakeholderPayouts']
            if paid and int(paid['sponsor']) > 1:
                paid.update(sponsor=str(int(paid['sponsor']) - 1), managementCommon=str(int(paid['managementCommon']) + 1))
            return out
        self.assertLessEqual({'payout-recompute-mismatch-count', 'earlier-version-difference-count'}, failed('mbo_dated_vesting', moved)[1])

    def test_the_worked_example_is_what_the_engine_returns(self):
        example = json.loads(EXAMPLE.read_text())
        self.assertEqual(engine.mbo_dated_vesting(deepcopy(example['input'])), example['output'])


if __name__ == '__main__':
    unittest.main()
