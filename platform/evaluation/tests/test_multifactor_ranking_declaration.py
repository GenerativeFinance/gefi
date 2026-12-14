"""multifactor-ranking-1.0.0 declaration: closed contract for the unchanged GF-M67 producer, bound to its retained evidence."""
import copy
from fractions import Fraction
import hashlib
import json
import math
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, ValidationError

from gefi_quant.cash import NumericalError
from gefi_quant.multifactor_ranking import VERSION, multifactor_ranking

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / 'services/quant-engine'


def sha(path):
    return hashlib.sha256((PLATFORM / path).read_bytes()).hexdigest()


def fraction(r):
    return Fraction(int(r['numerator']), int(r['denominator']))


class MultifactorRankingDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads((QUANT / 'declarations' / f'{VERSION}.json').read_bytes())
        cls.example = json.loads((QUANT / 'declarations' / f'{VERSION}-example.json').read_bytes())
        cls.cases = {c['id']: c for c in json.loads((PLATFORM / cls.d['evidence']['archivedObservations']['path']).read_bytes())['cases']}
        cls.iv, cls.ov = Draft202012Validator(cls.d['inputSchema']), Draft202012Validator(cls.d['outputSchema'])

    def run_valid(self, c):
        self.iv.validate(c)
        out = multifactor_ranking(copy.deepcopy(c))
        self.ov.validate(out)
        return out

    def test_identity_and_every_declared_field(self):
        for key in ('inputSchema', 'outputSchema', 'units', 'horizon', 'rounding', 'missingValues', 'permittedUse', 'limitations'):
            self.assertTrue(self.d[key], key)
        for key in ('inputSchema', 'outputSchema'):
            Draft202012Validator.check_schema(self.d[key])
        self.assertEqual((self.d['experimentId'], self.d['modelDefinitionId'], self.d['issue']), ('GF-M67', 'model-multifactor-ranking-engine', 179))
        catalogue = json.loads((PLATFORM / 'packages/schemas/src/domain/catalogue.v1.json').read_bytes())
        self.assertIn(self.d['modelDefinitionId'], json.dumps(catalogue))
        self.assertEqual(self.d['producer']['modelVersionId'], 'multifactor-ranking-1_0_0')

    def test_worked_example_reproduces_and_its_contributions_add_up(self):
        out = self.run_valid(self.example['input'])
        self.assertEqual(out, self.example['output'])
        renormalised = 0
        for row in out['ranking']:
            self.assertEqual(math.fsum(row['contributions'].values()), row['score'])
            self.assertEqual(sum(fraction(w) for w in row['effectiveWeights'].values()), 1)
            renormalised += row['coverage']['available'] < row['coverage']['required']
        self.assertGreater(renormalised, 0)

    def test_pins_bind_the_bytes_the_retained_walk_forward_measured(self):
        ev = self.d['evidence']
        for pin in [self.d['producer'], *self.d['producer']['dependencies'], *(v for v in ev.values() if isinstance(v, dict))]:
            self.assertEqual(sha(pin['path']), pin['sha256'], pin['path'])
        for name in ('developmentAttempt', 'finalAttempt'):
            attempt = json.loads((PLATFORM / ev[name]['path']).read_bytes())
            self.assertEqual(attempt['protocolSha256'], ev['walkForwardProtocol']['sha256'])
            recorded = attempt['sourceSha256']
            for pin in [self.d['producer'], *self.d['producer']['dependencies'], ev['walkForwardHarness']]:
                base = Path(pin['path']).name
                if base in recorded:
                    self.assertEqual(recorded[base], pin['sha256'], (name, base))
            self.assertIn('multifactor_ranking.py', recorded)
            self.assertEqual(attempt['status'], {'developmentAttempt': 'inconclusive', 'finalAttempt': 'passed'}[name])

    def test_every_archived_reference_case_matches_the_contract(self):
        refused = 0
        for case in self.cases.values():
            self.iv.validate(case['input'])
            if 'errorCode' in case['observed']:
                with self.assertRaises(NumericalError) as error:
                    multifactor_ranking(copy.deepcopy(case['input']))
                self.assertEqual((error.exception.code, error.exception.field), (case['observed']['errorCode'], case['observed']['field']))
                refused += 1
                continue
            self.assertEqual(self.run_valid(case['input']), case['observed'], case['id'])
        self.assertEqual((len(self.cases), refused), (9, 2))

    def test_declared_normalisation_runs_before_coverage_exclusion(self):
        c = copy.deepcopy(self.cases['missing-factor-excluded']['input'])
        out = self.run_valid(c)
        self.assertIn('B', [e['id'] for e in out['excluded'] if e['reason'] == 'insufficient_factor_coverage'])
        value = next(n for n in out['normalisation'] if n['factor'] == 'value')
        self.assertEqual(value['count'], 5)
        without = copy.deepcopy(c)
        without['observations'] = [o for o in c['observations'] if o['securityId'] != 'B']
        scores = {r['id']: r['score'] for r in self.run_valid(without)['ranking']}
        self.assertNotEqual(scores['A'], next(r['score'] for r in out['ranking'] if r['id'] == 'A'))

    def test_declared_visibility_window(self):
        c = copy.deepcopy(self.cases['aligned-factors']['input'])
        base = self.run_valid(c)
        late = copy.deepcopy(c)
        late['observations'].append({**c['observations'][0], 'value': '99', 'periodEnd': '2027-02-28', 'publishedDate': '2027-03-02'})
        out = self.run_valid(late)
        self.assertEqual(out['ranking'], base['ranking'])
        self.assertEqual(out['coverage']['lookAheadObservationsExcluded'], 1)
        old = copy.deepcopy(c)
        old['observations'].append({**c['observations'][0], 'value': '99', 'periodEnd': '2025-01-01', 'publishedDate': '2025-01-02'})
        self.assertEqual(self.run_valid(old)['coverage']['staleObservationsExcluded'], 1)

    def test_blocked_and_refusals(self):
        c = copy.deepcopy(self.example['input'])
        blocked = self.run_valid({**c, 'requestedAssurance': 'proof_required'})
        self.assertEqual((blocked['computationStatus'], blocked['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        with self.assertRaises(NumericalError) as error:
            multifactor_ranking({**c, 'evaluation': {'forwardReturns': {}, 'buckets': 2, 'roundTripCost': '0', 'outcomeStartDate': c['asOfDate']}})
        self.assertEqual(error.exception.code, 'OUTCOME_NOT_AFTER_AS_OF')
        with self.assertRaises(ValidationError):
            self.iv.validate({**c, 'extra': 1})
        with self.assertRaises(ValidationError):
            self.iv.validate({**c, 'policy': {**c['policy'], 'standardization': 'percentile'}})


if __name__ == '__main__':
    unittest.main()
