"""breakout-1.1.0: old bars are replayed and the result is marked (#1238). Ages are counted by hand.

The example's newest bar is 9 February 2027.
"""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator

from gefi_quant.breakout import breakout_signals
from gefi_quant.breakout_freshness import VERSION, breakout_signals_with_freshness
from gefi_quant.cash import NumericalError

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / 'services/quant-engine/declarations'
DECLARATION = json.loads((DECLARATIONS / f'{VERSION}.json').read_text())
EXAMPLE = json.loads((DECLARATIONS / f'{VERSION}-example.json').read_text())
INPUT, OUTPUT = (Draft202012Validator(DECLARATION[key]) for key in ('inputSchema', 'outputSchema'))


def request(decision='2027-02-13', limit=4, **changes):
    return {**deepcopy(EXAMPLE['input']), 'decisionDate': decision, 'maxAgeDays': limit, **changes}


def run(supplied):
    INPUT.validate(supplied)
    result = json.loads(json.dumps(breakout_signals_with_freshness(supplied)))
    OUTPUT.validate(result)
    return result


class BreakoutFreshness(unittest.TestCase):
    def refused(self, supplied, code, field):
        with self.assertRaises(NumericalError) as raised:
            breakout_signals_with_freshness(supplied)
        self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

    def test_the_events_are_those_of_1_0_0(self):
        supplied = request('2028-02-09', 0); original = deepcopy(supplied)
        result = run(supplied)
        self.assertEqual(supplied, original)
        self.assertEqual(result['dataFreshness']['ageDays'], 365)
        old = breakout_signals({k: v for k, v in supplied.items() if k not in ('decisionDate', 'maxAgeDays')})
        self.assertEqual(old.keys() ^ result.keys(), {'dataFreshness', 'warnings'})
        for key in old.keys() - {'modelVersion', 'configurationSha256'}:
            self.assertEqual(result[key], old[key], key)
        self.assertEqual(result['modelVersion'], 'breakout-1.1.0')

    def test_a_bar_at_the_limit_is_fresh_and_one_day_more_is_stale(self):
        for decision, age, status in (('2027-02-09', 0, 'fresh'), ('2027-02-13', 4, 'fresh'), ('2027-02-14', 5, 'stale'),
                                      ('2027-03-01', 20, 'stale')):  # 19 days to 28 February, then one more
            result = run(request(decision))
            self.assertEqual(result['dataFreshness'], {'status': status, 'measuredFrom': 'date_of_newest_bar_used', 'newestBar': '2027-02-09',
                                                       'decisionDate': decision, 'ageDays': age, 'maxAgeDays': 4})
            self.assertEqual(result['warnings'], ['stale_source_observation'] if status == 'stale' else [])

    def test_age_follows_the_last_bar_that_was_used(self):
        result = run(request('2027-02-09', 0, asOfIndex=6))
        self.assertEqual((result['asOf'], result['dataFreshness']['newestBar']), ('2027-02-07', '2027-02-07'))
        self.assertEqual((result['dataFreshness']['ageDays'], result['dataFreshness']['status']), (2, 'stale'))

    def test_a_bar_dated_after_the_decision_is_refused(self):
        self.refused(request('2027-02-08'), 'BAR_AFTER_DECISION', 'decisionDate')
        self.assertEqual(run(request('2027-02-08', asOfIndex=7))['dataFreshness']['ageDays'], 0)

    def test_the_date_and_the_limit_have_no_default(self):
        for key in ('decisionDate', 'maxAgeDays'):
            supplied = request(); del supplied[key]
            self.refused(supplied, 'INPUT_FIELDS', 'breakout')
            self.assertFalse(INPUT.is_valid(supplied))
        for value in (-1, 3661, 1.0, True, '4', None):
            self.refused(request(limit=value), 'INVALID_INTEGER', 'maxAgeDays')
        for value in ('2027-02-30', '20270213', None):
            self.refused(request(value), 'INVALID_DATE', 'decisionDate')

    def test_1_0_0_refusals_and_the_blocked_answer_are_kept(self):
        supplied = request(); supplied['bars'][3]['close'] = '99'
        with self.assertRaisesRegex(NumericalError, 'BAR_RANGE'):
            breakout_signals_with_freshness(supplied)
        result = run(request(requestedAssurance='proof_required'))
        self.assertEqual((result['computationStatus'], result['modelVersion']), ('blocked', VERSION))

    def test_declaration_example_pins_and_hidden_mark(self):
        for schema in (DECLARATION['inputSchema'], DECLARATION['outputSchema']):
            Draft202012Validator.check_schema(schema)
        self.assertEqual(run(EXAMPLE['input']), EXAMPLE['output'])
        self.assertEqual(EXAMPLE['output']['dataFreshness']['status'], 'stale')
        for pin in [DECLARATION['producer'], *DECLARATION['producer']['dependencies'], DECLARATION['evidence']['historical']]:
            self.assertEqual(hashlib.sha256((PLATFORM / pin['path']).read_bytes()).hexdigest(), pin['sha256'], pin['path'])
        for decision, wrong in (('2027-02-13', ['stale_source_observation']), ('2027-02-14', [])):
            self.assertFalse(OUTPUT.is_valid({**run(request(decision)), 'warnings': wrong}))


if __name__ == '__main__':
    unittest.main()
