"""yield-curve-1.0.0 declaration: closed contract for the unchanged GF-M04 curve_snapshot producer, bound to its retained evidence."""
import copy
from decimal import Decimal
import hashlib
import json
from pathlib import Path
import subprocess
import unittest

from jsonschema import Draft202012Validator, ValidationError

from gefi_quant.cash import NumericalError
from gefi_quant.yield_curve import VERSION, curve_snapshot

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / 'services/quant-engine'


def sha(path):
    return hashlib.sha256((PLATFORM / path).read_bytes()).hexdigest()


class YieldCurveDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads((QUANT / 'declarations' / f'{VERSION}.json').read_bytes())
        cls.example = json.loads((QUANT / 'declarations' / f'{VERSION}-example.json').read_bytes())
        cls.iv, cls.ov = Draft202012Validator(cls.d['inputSchema']), Draft202012Validator(cls.d['outputSchema'])

    def run_valid(self, c):
        self.iv.validate(c)
        out = curve_snapshot(copy.deepcopy(c))
        self.ov.validate(out)
        return out

    def with_points(self, rates, tenors=(12, 24, 60, 120), **curve):
        c = copy.deepcopy(self.example['input'])
        c['curve'] |= {'points': [{'tenorMonths': t, 'rate': r} for t, r in zip(tenors, rates)]} | curve
        return c

    def test_identity_and_every_declared_field(self):
        for key in ('inputSchema', 'outputSchema', 'units', 'horizon', 'rounding', 'missingValues', 'permittedUse', 'limitations'):
            self.assertTrue(self.d[key], key)
        for key in ('inputSchema', 'outputSchema'):
            Draft202012Validator.check_schema(self.d[key])
        self.assertEqual((self.d['experimentId'], self.d['modelDefinitionId'], self.d['issue']), ('GF-M04', 'model-yield-curve-forecaster', 117))
        catalogue = json.loads((PLATFORM / 'packages/schemas/src/domain/catalogue.v1.json').read_bytes())
        self.assertIn(self.d['modelDefinitionId'], json.dumps(catalogue))
        self.assertEqual(self.d['producer']['modelVersionId'], 'yield-curve-1_0_0')
        self.assertEqual(self.d['producer']['entry'], 'gefi_quant.yield_curve.curve_snapshot')

    def test_worked_example_reproduces_with_declared_units(self):
        out = self.run_valid(self.example['input'])
        self.assertEqual(out, self.example['output'])
        for point, given in zip(out['points'], self.example['input']['curve']['points']):
            self.assertEqual(Decimal(point['ratePercent']), Decimal(given['rate']))  # unit percent in, ratePercent out
            years = Decimal(point['tenorMonths']) / 12  # months/12, annual compounding
            self.assertAlmostEqual(float(Decimal(point['discountFactor'])), float((1 + Decimal(given['rate']) / 100) ** -years), places=15)
        bp = self.run_valid(self.with_points(['400', '500', '550', '600'], unit='bp'))
        self.assertEqual(bp['points'], out['points'])
        self.assertEqual(bp['nelsonSiegel'], out['nelsonSiegel'])

    def test_forward_implied_is_a_no_extrapolation_comparison(self):
        out = self.run_valid(self.example['input'])['forwardImplied']
        self.assertEqual(out['label'], 'forward_implied_comparison_not_a_forecast')
        self.assertIsNone(out['ratesPercent']['120'])  # 12 + 120 months is beyond the last knot
        self.assertTrue(all(v is not None for k, v in out['ratesPercent'].items() if k != '120'))
        spot = self.run_valid({**self.example['input'], 'horizonMonths': 0})['forwardImplied']['ratesPercent']
        self.assertEqual([spot[str(p['tenorMonths'])] for p in self.example['output']['points']], [p['ratePercent'] for p in self.example['output']['points']])
        # 1y -> 2y forward from (1.04)^-1 and (1.05)^-2: 1.05^2 / 1.04 - 1
        self.assertAlmostEqual(float(Decimal(out['ratesPercent']['12'])), (1.05 ** 2 / 1.04 - 1) * 100, places=9)
        far = self.run_valid({**self.example['input'], 'horizonMonths': 120})['forwardImplied']['ratesPercent']
        self.assertTrue(all(v is None for v in far.values()))
        # short end: the first knot's 4% is held flat to 6 months; 18 months is log-DF interpolated between 12 and 24,
        # so DF(18) = sqrt(1.04^-1 * 1.05^-2) and the 6 -> 18 forward is exactly 1.04^-0.5 / DF(18) - 1 = 5%
        short = self.run_valid({**self.example['input'], 'horizonMonths': 6})['forwardImplied']['ratesPercent']
        self.assertEqual(short['12'], '5.000000000000')

    def test_pins_bind_the_bytes_the_retained_joint_scenario_attempts_ran(self):
        ev = self.d['evidence']
        pins = [self.d['producer'], *self.d['producer']['dependencies'], *(v for v in ev.values() if isinstance(v, dict))]
        for pin in pins:
            self.assertEqual(sha(pin['path']), pin['sha256'], pin['path'])
        harness = (PLATFORM / ev['jointScenarioHarness']['path']).read_text()
        self.assertIn('from gefi_quant.yield_curve import forward_implied, parse_curve', harness)
        revisions = []
        for name in ('developmentAttempt', 'finalAttempt'):
            attempt = json.loads((PLATFORM / ev[name]['path']).read_bytes())
            self.assertEqual(attempt['protocolSha256'], ev['jointScenarioProtocol']['sha256'])
            self.assertEqual(attempt['status'], 'passed')
            revisions.append(attempt['sourceRevision'])
        self.assertEqual(ev['producerUnchangedAtSourceRevisions'], revisions)
        for revision in revisions:
            for pin in [self.d['producer'], *self.d['producer']['dependencies']]:
                then = subprocess.run(['git', 'show', f'{revision}:platform/{pin["path"]}'], cwd=PLATFORM, capture_output=True)
                if then.returncode:  # shallow clone without that revision: the builder recorded the check
                    self.skipTest(f'{revision} not available')
                self.assertEqual(hashlib.sha256(then.stdout).hexdigest(), pin['sha256'], (revision, pin['path']))
        self.assertEqual((ev['sharedAdmission'], ev['fullModelExperimentStatus']), ('not_admitted', 'not_run'))

    def test_declared_refusals_and_blocked_request(self):
        blocked = self.run_valid({**self.example['input'], 'requestedAssurance': 'proof_required'})
        self.assertEqual((blocked['computationStatus'], blocked['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        refusals = {
            'TENOR_ORDER': self.with_points(['4', '5', '5.5', '6'], tenors=(12, 24, 24, 120)),
            'INSUFFICIENT_TENORS': self.with_points(['4', '5', '6'], tenors=(12, 24, 120)),
            'INVALID_PERIOD': self.with_points(['4', '5', '5.5', '6'], period='2024-13'),
        }
        for code, c in refusals.items():
            with self.assertRaises(NumericalError) as error:
                curve_snapshot(copy.deepcopy(c))
            self.assertEqual(error.exception.code, code)
        with self.assertRaises(NumericalError):
            curve_snapshot(self.with_points(['4', '5', '5.5', '101']))  # outside [-20%, 100%]
        negative = self.run_valid(self.with_points(['-0.5', '-0.25', '0', '0.5']))
        self.assertEqual(negative['points'][0]['ratePercent'], '-0.500000000000')
        for bad in ({**self.example['input'], 'extra': 1}, {**self.example['input'], 'horizonMonths': 121},
                    self.with_points(['4', '5', '6'], tenors=(12, 24, 120))):
            with self.assertRaises(ValidationError):
                self.iv.validate(bad)


if __name__ == '__main__':
    unittest.main()
