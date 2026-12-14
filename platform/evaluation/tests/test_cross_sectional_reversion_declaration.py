"""cross-sectional-reversion-1.0.0 declaration: closed contract for the unchanged GF-M52 producer, bound to its evidence."""
import copy
from datetime import date, timedelta
import hashlib
import json
from fractions import Fraction as F
from pathlib import Path
import random
import unittest

from jsonschema import Draft202012Validator, ValidationError

from gefi_quant.cash import NumericalError
from gefi_quant.cross_sectional_reversion import VERSION, cross_sectional_reversion

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / 'services/quant-engine'


def sha(path):
    return hashlib.sha256((PLATFORM / path).read_bytes()).hexdigest()


def panel(n, seed, unborrowable=()):
    rng, rows = random.Random(seed), []
    ids = [(f'S{g}_{i}', f'G{g}') for g in range(3) for i in range(5)]
    for t in range(n):
        rows.append({'date': (date(2026, 1, 1) + timedelta(days=t)).isoformat(), 'assets': [
            {'id': a, 'group': g, 'status': 'active', 'returnSincePrior': None if t == 0 else f'{rng.uniform(-0.04, 0.04):.6f}',
             'borrowable': a not in unborrowable, 'factorLoadings': {'beta': f'{0.5 + k % 4 / 4:.2f}'}} for k, (a, g) in enumerate(ids)]})
    return rows


class CrossSectionalReversionDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads((QUANT / 'declarations' / f'{VERSION}.json').read_bytes())
        cls.example = json.loads((QUANT / 'declarations' / f'{VERSION}-example.json').read_bytes())
        cls.iv, cls.ov = Draft202012Validator(cls.d['inputSchema']), Draft202012Validator(cls.d['outputSchema'])

    def run_valid(self, c):
        self.iv.validate(c)
        out = cross_sectional_reversion(copy.deepcopy(c))
        self.ov.validate(out)
        return out

    def config(self, rows, **kw):
        c = copy.deepcopy(self.example['input'])
        c.update({'panel': rows, 'walkForward': None, 'halfLife': None, **kw})
        return c

    def test_identity_and_every_declared_field(self):
        for key in ('inputSchema', 'outputSchema', 'units', 'horizon', 'rounding', 'missingValues', 'permittedUse', 'limitations'):
            self.assertTrue(self.d[key], key)
        for key in ('inputSchema', 'outputSchema'):
            Draft202012Validator.check_schema(self.d[key])
        self.assertEqual((self.d['experimentId'], self.d['modelDefinitionId'], self.d['issue']),
                         ('GF-M52', 'model-cross-sectional-mean-reversion', 164))
        self.assertEqual(self.d['producer']['modelVersionId'], 'cross-sectional-reversion-1_0_0')

    def test_worked_example_reproduces_with_its_flags(self):
        out = self.run_valid(self.example['input'])
        self.assertEqual(out, self.example['output'])
        first = out['rebalances'][0]
        self.assertIn({'group': 'G2', 'state': 'no_neutral_pair'}, first['flags'])
        self.assertEqual((out['halfLife']['status'], out['halfLife']['halfLifeDates']), ('flagged_insufficient_observations', None))

    def test_pins_bind_the_bytes_the_retained_attempt_measured(self):
        for pin in [self.d['producer'], *self.d['producer']['dependencies'], *(v for v in self.d['evidence'].values() if isinstance(v, dict))]:
            self.assertEqual(sha(pin['path']), pin['sha256'], pin['path'])
        attempt = json.loads((PLATFORM / self.d['evidence']['finalAttempt']['path']).read_bytes())
        for pin in [self.d['producer'], *self.d['producer']['dependencies']]:
            self.assertEqual(attempt['sources']['platform/' + pin['path']], pin['sha256'], pin['path'])
        self.assertEqual((attempt['status'], attempt['fullModelExperimentStatus'], attempt['admission']), ('passed', 'not_run', 'not_admitted'))

    def test_hand_fixtures_fit_the_schemas(self):
        for case in json.loads((PLATFORM / self.d['evidence']['independentInputs']['path']).read_bytes())['cases']:
            self.run_valid(case['input'])

    def test_every_rebalance_is_group_neutral_with_unit_gross(self):
        out = self.run_valid(self.config(panel(60, 52, {'S1_0', 'S2_3'}), lookbackDates=5, holdingDates=3, costBpsPerUnitTurnover=5,
                                         borrowFeeBpsPerDate=1, halfLife={'minimumObservations': 10, 'tStatisticThreshold': '-2'}))
        self.assertGreater(len(out['rebalances']), 10)
        for row in out['rebalances']:
            self.assertTrue(all(F(v) == 0 for v in row['groupNetExposure'].values()))
            self.assertIn(F(row['grossExposure']), (0, 1))
            self.assertTrue(all(F(row['weights'][a]) >= 0 for a in ('S1_0', 'S2_3') if a in row['weights']))

    def test_trades_are_lagged_and_formation_ignores_later_returns(self):
        rows = panel(30, 7)
        for lag in (1, 3):
            base = self.run_valid(self.config(rows, lookbackDates=4, holdingDates=5, signalToTradeLagDates=lag))
            dates = [r['date'] for r in rows]
            for row in base['rebalances']:
                self.assertEqual(dates.index(row['tradeDate']) - dates.index(row['formationDate']), lag)
            first = base['rebalances'][0]
            cut = dates.index(first['formationDate'])
            later = copy.deepcopy(rows)
            for snap in later[cut + 1:]:
                for a in snap['assets']:
                    a['returnSincePrior'] = '0.5'
            moved = self.run_valid(self.config(later, lookbackDates=4, holdingDates=5, signalToTradeLagDates=lag))
            self.assertEqual(moved['rebalances'][0]['weights'], first['weights'])

    def test_blocked_and_refusals(self):
        c = self.config(panel(10, 3))
        self.ov.validate(cross_sectional_reversion({**c, 'requestedAssurance': 'proof_required'}))
        broken = copy.deepcopy(c)
        broken['panel'][2]['assets'][0].update(status='delisted', returnSincePrior='-0.5')
        with self.assertRaises(NumericalError):
            cross_sectional_reversion(broken)  # the delisted asset reappears on later dates
        with self.assertRaises(ValidationError):
            self.iv.validate({**c, 'extra': 1})


if __name__ == '__main__':
    unittest.main()
