"""momentum-screener-1.0.0 and momentum-pit-availability-1.0.0 declarations: closed contracts for the unchanged GF-M68
producer and its availability guard, bound to the retained point-in-time replay (date-only arm failed, guarded arm passed)."""
import copy
import hashlib
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, ValidationError

from gefi_quant import momentum_point_in_time as guard
from gefi_quant.cash import NumericalError
from gefi_quant.momentum_screener import VERSION, momentum_screener

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / 'services/quant-engine'


def sha(path):
    return hashlib.sha256((PLATFORM / path).read_bytes()).hexdigest()


def load(name):
    return json.loads((QUANT / 'declarations' / name).read_bytes())


class MomentumScreenerDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d, cls.g = load(f'{VERSION}.json'), load(f'{guard.VERSION}.json')
        cls.example, cls.guard_example = load(f'{VERSION}-example.json'), load(f'{guard.VERSION}-example.json')
        cls.cases = {c['id']: c for c in json.loads((PLATFORM / cls.d['evidence']['archivedObservations']['path']).read_bytes())['cases']}
        cls.iv, cls.ov = Draft202012Validator(cls.d['inputSchema']), Draft202012Validator(cls.d['outputSchema'])
        cls.giv, cls.gov = Draft202012Validator(cls.g['inputSchema']), Draft202012Validator(cls.g['outputSchema'])

    def screen(self, c):
        self.iv.validate(c)
        out = momentum_screener(copy.deepcopy(c))
        self.ov.validate(out)
        return out

    def prepare(self, args):
        self.giv.validate(args)
        config, decisions = guard.prepare(copy.deepcopy(args['collections']), args['cutoff'], copy.deepcopy(args['engine']))
        self.gov.validate([config, decisions])
        return config, decisions

    def test_identity_and_every_declared_field(self):
        catalogue = json.dumps(json.loads((PLATFORM / 'packages/schemas/src/domain/catalogue.v1.json').read_bytes()))
        for d, version in ((self.d, VERSION), (self.g, guard.VERSION)):
            for key in ('inputSchema', 'outputSchema', 'units', 'horizon', 'rounding', 'missingValues', 'permittedUse', 'limitations'):
                self.assertTrue(d[key], (version, key))
            for key in ('inputSchema', 'outputSchema'):
                Draft202012Validator.check_schema(d[key])
            self.assertEqual((d['experimentId'], d['modelDefinitionId'], d['issue']), ('GF-M68', 'model-momentum-factor-screener', 180))
            self.assertIn(d['modelDefinitionId'], catalogue)
            self.assertEqual(d['producer']['version'], version)
            self.assertEqual(d['producer']['modelVersionId'], version.replace('.', '_'))
        self.assertEqual(self.g['producer']['entry'], 'gefi_quant.momentum_point_in_time.prepare')

    def test_pins_bind_the_bytes_the_replay_measured(self):
        for d in (self.d, self.g):
            for pin in [d['producer'], *d['producer']['dependencies'], *(v for v in d['evidence'].values() if isinstance(v, dict))]:
                self.assertEqual(sha(pin['path']), pin['sha256'], pin['path'])
        ev = self.d['evidence']
        manifest = json.loads((PLATFORM / ev['replayManifest']['path']).read_bytes())
        for key, arm, status in (('legacyDateOnlyAttempt', 'legacy-date-only', 'failed'), ('availabilityGuardedAttempt', 'availability-guarded', 'passed')):
            attempt = json.loads((PLATFORM / ev[key]['path']).read_bytes())
            self.assertEqual(attempt['arm'], arm)
            self.assertEqual(attempt['protocolSha256'], ev['replayProtocol']['sha256'])
            outcomes = attempt['contract']['criterionOutcomes']
            self.assertEqual('failed' in outcomes.values(), status == 'failed', key)
            self.assertEqual(next(a['status'] for a in manifest['attempts'] if a['arm'] == arm), status)
            pins = attempt['artifacts']['sourcePins']
            for pin in [self.d['producer'], *self.d['producer']['dependencies']]:
                if 'platform/' + pin['path'] in pins:
                    self.assertEqual(pins['platform/' + pin['path']], pin['sha256'], pin['path'])
            self.assertIn('platform/' + self.d['producer']['path'], pins)
        guarded = json.loads((PLATFORM / ev['availabilityGuardedAttempt']['path']).read_bytes())['artifacts']
        self.assertEqual((guarded['adapterVersion'], guarded['adapterSha256']), (guard.VERSION, self.g['producer']['sha256']))
        failed = [k for k, v in json.loads((PLATFORM / ev['legacyDateOnlyAttempt']['path']).read_bytes())['contract']['criterionOutcomes'].items() if v == 'failed']
        self.assertEqual(len(failed), 8)
        self.assertIn('FAILED eight of fifteen', self.d['limitations'][0])

    def test_screener_reference_cases_and_example_reproduce(self):
        for case in self.cases.values():
            self.assertEqual(self.screen(case['input']), case['observed'], case['id'])
        self.assertEqual(self.screen(self.example['input']), self.example['output'])
        leaky = self.example['output']
        self.assertGreater(leaky['coverage']['postAnnouncementSnapshotsExcluded'], 0)

    def test_declared_date_only_visibility_admits_a_late_revision(self):
        """What the screener declares it does not guard: a revision dated before asOf is visible whatever its publication."""
        from datetime import date, timedelta
        c = copy.deepcopy(self.cases['reference-screen']['input'])
        base = self.screen(c)
        row = next(r for r in base['securities'] if r['surpriseSource'])
        source = row['surpriseSource']
        day_before = (date.fromisoformat(source['announcementDate']) - timedelta(days=1)).isoformat()
        self.assertLess(source['expectationSnapshotDate'], day_before)
        # A snapshot dated the day before the announcement but, in reality, published after it: the screener has no
        # publication time to refuse it, so it becomes the selected consensus.
        c['expectations'].append({'securityId': row['id'], 'fiscalPeriod': source['fiscalPeriod'], 'snapshotDate': day_before,
                                  'consensusEps': '-5', 'dispersion': '1', 'sourceId': 'revised-after-the-fact'})
        out = self.screen(c)
        chosen = next(r for r in out['securities'] if r['id'] == row['id'])['surpriseSource']['expectationSourceId']
        self.assertEqual(chosen, 'revised-after-the-fact')

    def test_guard_example_reproduces_and_feeds_the_screener(self):
        config, decisions = self.prepare(self.guard_example['input'])
        self.assertEqual([config, decisions], self.guard_example['output'])
        out = self.screen(config)
        self.assertEqual(out['computationStatus'], 'computed_provisional')
        reasons = {e['reason'] for e in decisions['excluded']}
        self.assertTrue(reasons & {'unavailable_at_cutoff', 'superseded_available_revision', 'not_available_strictly_before_announcement'})

    def test_guard_drops_an_expectation_available_only_after_the_announcement(self):
        args = copy.deepcopy(self.guard_example['input'])
        earning = next(r for r in args['collections']['earnings'] if r['availableAt'] <= args['cutoff'])
        p = earning['payload']
        late = {'recordId': 'late-consensus', 'publishedAt': earning['announcedAt'], 'availableAt': earning['announcedAt'],
                'payload': {'securityId': p['securityId'], 'fiscalPeriod': p['fiscalPeriod'], 'snapshotDate': p['announcementDate'][:8] + '01',
                            'consensusEps': '1', 'dispersion': '1', 'sourceId': 'late-consensus'}}
        args['collections']['expectations'].append(late)
        _, decisions = self.prepare(args)
        self.assertIn({'recordId': 'late-consensus', 'reason': 'not_available_strictly_before_announcement'}, decisions['excluded'])

    def test_refusals(self):
        c = copy.deepcopy(self.example['input'])
        blocked = self.screen({**c, 'requestedAssurance': 'proof_required'})
        self.assertEqual((blocked['computationStatus'], blocked['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        with self.assertRaises(NumericalError):
            momentum_screener({**c, 'skipDays': c['lookbackDays']})
        with self.assertRaises(ValidationError):
            self.iv.validate({**c, 'extra': 1})
        args = copy.deepcopy(self.guard_example['input'])
        with self.assertRaises(ValueError):
            guard.prepare(args['collections'], args['cutoff'][:10], args['engine'])
        with self.assertRaises(ValidationError):
            self.giv.validate({**args, 'cutoff': args['cutoff'][:10]})


if __name__ == '__main__':
    unittest.main()
