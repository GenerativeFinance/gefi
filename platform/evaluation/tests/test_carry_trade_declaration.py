"""carry-trade-1.0.0 declaration: closed contract for the unchanged GF-M56 producer, bound to its retained evidence."""
import copy
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, ValidationError

from gefi_quant.carry_trade import VERSION, carry_trade
from gefi_quant.cash import NumericalError
from gefi_quant.strategy_common import cumulative, max_drawdown

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / 'services/quant-engine'


def sha(path):
    return hashlib.sha256((PLATFORM / path).read_bytes()).hexdigest()


def fraction(r):
    return Fraction(int(r['numerator']), int(r['denominator']))


class CarryTradeDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads((QUANT / 'declarations' / f'{VERSION}.json').read_bytes())
        cls.example = json.loads((QUANT / 'declarations' / f'{VERSION}-example.json').read_bytes())
        cls.cases = {c['id']: c for c in json.loads((PLATFORM / cls.d['evidence']['independentInputs']['path']).read_bytes())['cases']}
        cls.attempt = json.loads((PLATFORM / cls.d['evidence']['finalAttempt']['path']).read_bytes())
        cls.iv, cls.ov = Draft202012Validator(cls.d['inputSchema']), Draft202012Validator(cls.d['outputSchema'])

    def run_valid(self, c):
        self.iv.validate(c)
        out = carry_trade(copy.deepcopy(c))
        self.ov.validate(out)
        return out

    def test_identity_and_every_declared_field(self):
        for key in ('inputSchema', 'outputSchema', 'units', 'horizon', 'rounding', 'missingValues', 'permittedUse', 'limitations'):
            self.assertTrue(self.d[key], key)
        for key in ('inputSchema', 'outputSchema'):
            Draft202012Validator.check_schema(self.d[key])
        self.assertEqual((self.d['experimentId'], self.d['modelDefinitionId'], self.d['issue']), ('GF-M56', 'model-carry-trade-optimizer', 168))
        self.assertEqual(self.d['producer']['modelVersionId'], 'carry-trade-1_0_0')
        self.assertIn('drawdown', self.d['horizon'])

    def test_worked_example_reproduces_and_decomposes(self):
        out = self.run_valid(self.example['input'])
        self.assertEqual(out, self.example['output'])
        r = out['realised']
        self.assertEqual(fraction(r['decompositionResidual']), 0)
        self.assertAlmostEqual(r['totalNetPnl'], r['accruedCarry'] - r['fundingCost'] + r['markToMarket'] - r['entryCost'] - r['exitCost'], places=6)
        self.assertTrue(out['cip']['withinTolerance'])

    def test_pins_bind_the_bytes_the_retained_attempt_measured(self):
        for pin in [self.d['producer'], *self.d['producer']['dependencies'], *(v for v in self.d['evidence'].values() if isinstance(v, dict))]:
            self.assertEqual(sha(pin['path']), pin['sha256'], pin['path'])
        for pin in [self.d['producer'], *self.d['producer']['dependencies']]:
            self.assertEqual(self.attempt['sources']['platform/' + pin['path']], pin['sha256'], pin['path'])
        self.assertEqual((self.attempt['status'], self.attempt['fullModelExperimentStatus'], self.attempt['admission']),
                         ('passed', 'not_run', 'not_admitted'))

    def test_declared_drawdown_is_the_pre_exit_path_not_the_all_in_path(self):
        gaps = 0
        for row in self.attempt['observations']:
            if 'errorCode' in row['observed']:
                with self.assertRaises(NumericalError) as refused:
                    carry_trade(copy.deepcopy(row['input']))
                self.assertEqual((refused.exception.code, refused.exception.field), (row['observed']['errorCode'], row['observed']['field']))
                continue
            out = self.run_valid(row['input'])
            self.assertEqual(out, row['observed'], row['id'])
            if out['computationStatus'] != 'computed_provisional':
                continue
            r = out['realised']
            pre_exit = max_drawdown([0.0] + cumulative([-r['entryCost'] + r['daily'][0]['pnl']] + [d['pnl'] for d in r['daily'][1:]]))
            self.assertAlmostEqual(r['maxDrawdown'], pre_exit, delta=1e-6 * max(1.0, pre_exit))
            ref = row['reference']
            self.assertAlmostEqual(r['maxDrawdown'], float(fraction(ref['legacyPreExitDrawdownQuote'])), delta=1e-6 * max(1.0, pre_exit))
            gaps += fraction(ref['drawdownScopeGapQuote']) != 0
        self.assertGreater(gaps, 0)

    def test_reference_cases_and_unavailable_statuses(self):
        self.assertEqual(self.run_valid(self.cases['aud_jpy_two_marks']['input'])['computationStatus'], 'computed_provisional')
        stale = self.run_valid(self.cases['stale_quote_unavailable']['input'])
        self.assertEqual((stale['computationStatus'], stale['result']), ('unavailable_stale_quote', None))
        lever = self.run_valid(self.cases['leverage_bound_infeasible']['input'])
        self.assertEqual((lever['computationStatus'], lever['result']), ('infeasible_leverage', None))
        blocked = self.run_valid(self.cases['proof_required_blocked']['input'])
        self.assertEqual((blocked['computationStatus'], blocked['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_refusals(self):
        c = copy.deepcopy(self.example['input'])
        with self.assertRaises(NumericalError):
            carry_trade({**c, 'pair': {'base': 'AUD', 'quote': 'AUD'}})
        late = copy.deepcopy(c)
        late['marks'][-1]['date'] = '2026-04-02'
        with self.assertRaises(NumericalError):
            carry_trade(late)
        rate = copy.deepcopy(c)
        rate['quote']['quoteRate'] = '-0.2'
        with self.assertRaises(NumericalError):
            carry_trade(rate)
        with self.assertRaises(ValidationError):
            self.iv.validate({**c, 'extra': 1})


if __name__ == '__main__':
    unittest.main()
