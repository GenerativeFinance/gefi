"""The registered experiment of l2-replay-exact-clock-1.0.0 (#178): it passes, and it fails for an engine that is wrong."""
from copy import deepcopy
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import gfm_protocol_versions as versions
from gefi_quant import hft_exact_clock as engine

EXAMPLE = Path(__file__).resolve().parents[2] / 'services/quant-engine/declarations/l2-replay-exact-clock-1.0.0-example.json'


def failed(change=None):
    true = engine.hft_exact_clock

    def other(data):
        out = deepcopy(true(data))
        if 'signalByDelay' in out:
            change(out)
        return out
    with patch.object(engine, 'hft_exact_clock', other if change else true):
        report = versions.run_experiment('GF-M66')
    return report, {criterion for criterion, outcome in report['criterionOutcomes'].items() if outcome != 'passed'}


class ExactClockExperiment(unittest.TestCase):
    def test_it_passes_as_recorded(self):
        report, wrong = failed()
        self.assertEqual((report['status'], report['experimentVersion'], wrong), ('passed', 'v3', set()))

    def test_a_label_after_the_end_of_the_records_fails(self):
        guess = {'horizonNs': '100', 'midChange': {'exact': {'numerator': '0', 'denominator': '1'}, 'value': 0.0}, 'forecast': {'exact': {'numerator': '0', 'denominator': '1'}, 'value': 0.0}}

        def unchanged(out):
            for block in out['signalByDelay']:
                for row in block['samples']:
                    if row.get('labelStatus') == 'unavailable_declared_coverage_end':
                        row.update(label=guess, labelStatus='observed_horizon_inside_declared_coverage')
        self.assertLessEqual({'reference-check-agreement', 'declared-coverage-violation-count'}, failed(unchanged)[1])

    def test_a_time_as_a_number_fails(self):
        def number(out):
            out['signalByDelay'][0]['observationDelayNs'] = int(out['signalByDelay'][0]['observationDelayNs'])
        self.assertEqual(failed(number)[1], {'exact-clock-mismatch-count'})

    def test_the_worked_example_is_what_the_engine_returns(self):
        example = json.loads(EXAMPLE.read_text())
        self.assertEqual(engine.hft_exact_clock(deepcopy(example['input'])), example['output'])


if __name__ == '__main__':
    unittest.main()
