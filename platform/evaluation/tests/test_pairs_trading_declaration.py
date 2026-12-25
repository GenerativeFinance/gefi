"""pairs-trading-1.0.0 declaration: closed contract for the unchanged GF-M58 producer, bound to its retained evidence."""
import copy
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, ValidationError

from gefi_quant.cash import NumericalError
from gefi_quant.pairs_trading import VERSION, pairs_trading

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / 'services/quant-engine'


def sha(path):
    return hashlib.sha256((PLATFORM / path).read_bytes()).hexdigest()


def compare(case, expected, actual):
    if isinstance(expected, float) and isinstance(actual, (int, float)) and not isinstance(actual, bool):
        case.assertTrue(math.isclose(expected, actual, rel_tol=1e-12, abs_tol=1e-13), (expected, actual))
    elif isinstance(expected, dict):
        case.assertEqual(set(expected), set(actual))
        for k in expected:
            compare(case, expected[k], actual[k])
    elif isinstance(expected, list):
        case.assertEqual(len(expected), len(actual))
        for a, b in zip(expected, actual):
            compare(case, a, b)
    else:
        case.assertEqual(expected, actual)


class PairsTradingDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads((QUANT / 'declarations' / f'{VERSION}.json').read_bytes())
        cls.example = json.loads((QUANT / 'declarations' / f'{VERSION}-example.json').read_bytes())
        cls.iv, cls.ov = Draft202012Validator(cls.d['inputSchema']), Draft202012Validator(cls.d['outputSchema'])

    def run_valid(self, c):
        self.iv.validate(c)
        out = pairs_trading(copy.deepcopy(c))
        self.ov.validate(out)
        return out

    def test_identity_and_every_declared_field(self):
        for key in ('inputSchema', 'outputSchema', 'units', 'horizon', 'rounding', 'missingValues', 'permittedUse', 'limitations'):
            self.assertTrue(self.d[key], key)
        for key in ('inputSchema', 'outputSchema'):
            Draft202012Validator.check_schema(self.d[key])
        self.assertEqual((self.d['experimentId'], self.d['modelDefinitionId'], self.d['issue']),
                         ('GF-M58', 'model-pairs-trading-engine', 170))
        self.assertEqual((self.d['producer']['version'], self.d['producer']['modelVersionId']), (VERSION, 'pairs-trading-1_0_0'))
        registry = json.loads((PLATFORM / 'packages/schemas/src/domain/catalogue.v1.json').read_bytes())
        self.assertEqual(next(m for m in registry if m['id'] == self.d['modelDefinitionId'])['experimentId'], 'GF-M58')
        self.assertIn('binary64', self.d['rounding']['arithmetic'])

    def test_builder_check_matches_committed_files(self):
        builder = QUANT / 'tests/build_pairs_trading_declaration.py'
        result = subprocess.run([sys.executable, str(builder), '--check'], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_observed_example_reproduces_and_stays_not_run(self):
        out = self.run_valid(self.example['input'])
        compare(self, self.example['output'], out)
        self.assertEqual((out['experimentStatus'], out['assurance'], out['computationStatus']),
                         ('not_run', 'unsupported_complete_workload', 'computed_provisional'))
        trade = out['heldOut']['trades'][0]
        self.assertEqual((trade['direction'], trade['entryBar'] - trade['decisionBar']), ('short_spread', 1))
        blocked = self.run_valid({**self.example['input'], 'requestedAssurance': 'proof_required'})
        self.assertEqual((blocked['computationStatus'], blocked['code'], blocked['experimentStatus']),
                         ('blocked', 'UNSUPPORTED_CAPABILITY', 'not_run'))

    def test_committed_reference_cases_fit_the_schemas(self):
        cases = json.loads((PLATFORM / self.d['evidence']['referenceInputs']['path']).read_bytes())['cases']
        self.assertEqual({c['id'] for c in cases},
                         {'spike_short_spread_delayed_fill', 'evaluation_overlapping_formation_rejected', 'proof_required_blocked'})
        for case in cases:
            self.iv.validate(case['input'])
            if case['id'] == 'evaluation_overlapping_formation_rejected':
                with self.assertRaises(NumericalError) as raised:
                    pairs_trading(copy.deepcopy(case['input']))
                self.assertEqual(raised.exception.code, 'EVALUATION_BEFORE_FORMATION_END')
            else:
                self.ov.validate(pairs_trading(copy.deepcopy(case['input'])))

    def test_fills_are_delayed_and_inside_the_evaluation_range(self):
        for delay in (1, 3):
            c = {**copy.deepcopy(self.example['input']), 'fillDelayBars': delay}
            out = self.run_valid(c)
            self.assertTrue(out['heldOut']['trades'])
            for trade in out['heldOut']['trades']:
                self.assertEqual(trade['entryBar'] - trade['decisionBar'], delay)
                self.assertTrue(c['evaluation']['start'] <= trade['decisionBar'] < c['evaluation']['end'] - delay)
                self.assertTrue(trade['entryBar'] < trade['exitBar'] <= c['evaluation']['end'] - 1)

    def test_tampered_or_extra_fields_rejected(self):
        for mutate in (lambda c: c.update(extra=1), lambda c: c.pop('controlPairs'), lambda c: c['evaluation'].update(extra=True),
                       lambda c: c.update(fillDelayBars=True), lambda c: c.update(lookbackBars=4), lambda c: c['y'].__setitem__(3, None),
                       lambda c: c['x'].__setitem__(3, 101.5), lambda c: c['y'].__setitem__(3, '-1'),
                       lambda c: c['thresholds'].update(entryZ=2), lambda c: c.update(requestedAssurance='proof')):
            c = copy.deepcopy(self.example['input'])
            mutate(c)
            with self.assertRaises(ValidationError):
                self.iv.validate(c)
        for mutate in (lambda r: r.update(experimentStatus='passed'), lambda r: r.update(computationStatus='computed'),
                       lambda r: r.update(executionStatus='live'), lambda r: r['heldOut'].update(sharpe=3),
                       lambda r: r['heldOut']['trades'][0].update(liveOrderId='invented'),
                       lambda r: r['heldOut']['trades'][0].update(exitReason='borrow_recalled'),
                       lambda r: r.update(permittedUse='execution'), lambda r: r.update(assurance='proved')):
            r = copy.deepcopy(self.example['output'])
            mutate(r)
            with self.assertRaises(ValidationError):
                self.ov.validate(r)

    def test_pins_equal_current_bytes_and_existing_evidence_pins(self):
        producer = self.d['producer']
        for pin in [producer, *producer['dependencies'], *(v for v in self.d['evidence'].values() if isinstance(v, dict))]:
            self.assertEqual(sha(pin['path']), pin['sha256'], pin['path'])
        spec = importlib.util.spec_from_file_location('pairs_trading_closure', PLATFORM / 'ci/import_closure.py')
        closure = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(closure)
        self.assertEqual(closure.closure(QUANT, PLATFORM / producer['path']),
                         sorted(p['path'].removeprefix('services/quant-engine/') for p in producer['dependencies']))
        receipt = json.loads((PLATFORM / self.d['evidence']['unwindReceipt']['path']).read_bytes())
        self.assertEqual(receipt['sourcePins']['platform/' + producer['path']], producer['sha256'])
        attempt = json.loads((PLATFORM / self.d['evidence']['frozenPairsAttempt']['path']).read_bytes())
        self.assertEqual(attempt['versions']['positions'], VERSION)
        for pin in [producer, *producer['dependencies']]:
            name = pin['path'].rsplit('/', 1)[1]
            if name in attempt['producerSourceSha256']:
                self.assertEqual(attempt['producerSourceSha256'][name], pin['sha256'], name)
        plans = json.loads((PLATFORM / 'ci/financial-owner-reference-plans.json').read_bytes())
        plan = next(p for p in plans if p['id'] == 'pairs-trading-2026-12-04')
        self.assertEqual((plan['producer'], plan['modelDefinitionId'], plan['unitBinding']['algorithmVersion'],
                          plan['unitBinding']['experimentId']), (producer['entry'], self.d['modelDefinitionId'], VERSION, 'GF-M58'))

    def test_retained_outcomes_are_preserved_not_promoted(self):
        attempt = json.loads((PLATFORM / self.d['evidence']['frozenPairsAttempt']['path']).read_bytes())
        contract = json.loads((PLATFORM / self.d['evidence']['frozenPairsContract']['path']).read_bytes())
        low, high = attempt['bootstrap95PercentileInterval']
        self.assertTrue(low <= 0 < high)  # strict > 0 on the lower bound fails: neither passed nor failed
        self.assertEqual((attempt['syntheticOutcome'], attempt['registeredEmpiricalExperiment'], contract['registeredStatus']),
                         ('inconclusive', 'not_run', 'inconclusive'))
        self.assertEqual((self.d['evidence']['frozenPairsOutcome'], self.d['evidence']['fullModelExperimentStatus']),
                         ('inconclusive', 'not_run'))


if __name__ == '__main__':
    unittest.main()
