"""macro-signal-1.0.0 declaration: closed contract for the unchanged GF-M55 producer, bound to its retained (failed) evidence."""
import copy
import hashlib
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, ValidationError

from gefi_quant.cash import NumericalError
from gefi_quant.macro_signal import VERSION, macro_signal

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / 'services/quant-engine'


def sha(path):
    return hashlib.sha256((PLATFORM / path).read_bytes()).hexdigest()


class MacroSignalDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads((QUANT / 'declarations' / f'{VERSION}.json').read_bytes())
        cls.example = json.loads((QUANT / 'declarations' / f'{VERSION}-example.json').read_bytes())
        cls.cases = {c['id']: c for c in json.loads((PLATFORM / cls.d['evidence']['independentInputs']['path']).read_bytes())['cases']}
        cls.iv, cls.ov = Draft202012Validator(cls.d['inputSchema']), Draft202012Validator(cls.d['outputSchema'])

    def run_valid(self, c):
        self.iv.validate(c)
        out = macro_signal(copy.deepcopy(c))
        self.ov.validate(out)
        return out

    def test_identity_and_every_declared_field(self):
        for key in ('inputSchema', 'outputSchema', 'units', 'horizon', 'rounding', 'missingValues', 'permittedUse', 'limitations'):
            self.assertTrue(self.d[key], key)
        for key in ('inputSchema', 'outputSchema'):
            Draft202012Validator.check_schema(self.d[key])
        self.assertEqual((self.d['experimentId'], self.d['modelDefinitionId'], self.d['issue']),
                         ('GF-M55', 'model-global-macro-signal-engine', 167))
        self.assertEqual(self.d['producer']['modelVersionId'], 'macro-signal-1_0_0')

    def test_worked_example_reproduces_and_attribution_reconciles(self):
        out = self.run_valid(self.example['input'])
        self.assertEqual(out, self.example['output'])
        for event in out['events']:
            self.assertAlmostEqual(sum(event['themeAttribution'].values()), event['grossReturn'], places=12)
            self.assertAlmostEqual(event['netReturn'], event['grossReturn'] - event['cost'], places=12)
            for used in event['inputsUsed']:
                self.assertLessEqual(used['latestVintageOn'], event['signalOn'])

    def test_pins_bind_the_bytes_the_retained_attempt_measured_and_keep_its_failure(self):
        for pin in [self.d['producer'], *self.d['producer']['dependencies'], *(v for v in self.d['evidence'].values() if isinstance(v, dict))]:
            self.assertEqual(sha(pin['path']), pin['sha256'], pin['path'])
        attempt = json.loads((PLATFORM / self.d['evidence']['finalAttempt']['path']).read_bytes())
        for pin in [self.d['producer'], *self.d['producer']['dependencies']]:
            self.assertEqual(attempt['sources']['platform/' + pin['path']], pin['sha256'], pin['path'])
        self.assertEqual((attempt['status'], attempt['fullModelExperimentStatus'], attempt['admission']), ('failed', 'not_run', 'not_admitted'))
        failed = sorted(k for k, v in attempt['criterionOutcomes'].items() if v == 'failed')
        self.assertEqual((self.d['evidence']['finalOutcome'], self.d['evidence']['failedCriteria']), ('failed', failed))
        diagnostic = json.loads((PLATFORM / self.d['evidence']['rankDiagnostic']['path']).read_bytes())
        self.assertEqual(diagnostic['sourceAttemptSha256'], self.d['evidence']['finalAttempt']['sha256'])

    def test_reference_cases_fit_the_schemas_or_are_refused(self):
        self.run_valid(self.cases['two_event_replay']['input'])
        blocked = self.run_valid(self.cases['proof_required_blocked']['input'])
        self.assertEqual((blocked['computationStatus'], blocked['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        late = self.cases['consensus_after_release_rejected']['input']
        self.iv.validate(late)
        with self.assertRaises(NumericalError):
            macro_signal(copy.deepcopy(late))

    def test_later_vintages_and_stale_series_do_not_move_the_signal(self):
        c = copy.deepcopy(self.example['input'])
        base = self.run_valid(c)['events'][0]
        revised = copy.deepcopy(c)
        revised['releases'].append({'series': 'cpi', 'period': '2025-12', 'value': '9.9', 'publishedOn': '2026-12-31'})
        self.assertEqual(self.run_valid(revised)['events'][0]['positions'], base['positions'])
        stale = copy.deepcopy(c)
        stale['policy']['maxStalenessDays'] = 3  # cpi first released 1 day before, payrolls 6 days before
        out = self.run_valid(stale)['events'][0]
        self.assertEqual((out['coverage'], [u['series'] for u in out['inputsUsed']]), (0.5, ['cpi']))
        self.assertEqual(out['themeScores']['growth'], 0.0)

    def test_refusals(self):
        c = copy.deepcopy(self.example['input'])
        lagged = copy.deepcopy(c)
        lagged['policy']['tradeLagDays'] = 2
        with self.assertRaises(NumericalError):
            macro_signal(lagged)
        backwards = copy.deepcopy(c)
        backwards['events'].reverse()
        with self.assertRaises(NumericalError):
            macro_signal(backwards)
        with self.assertRaises(ValidationError):
            self.iv.validate({**c, 'extra': 1})


if __name__ == '__main__':
    unittest.main()
