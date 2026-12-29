"""GF-M09: every retained attempt keeps its failed/inconclusive state on every surface that cites it.

The retained GF-M09 attempts are the development and final incident replays (both `inconclusive`) and the
reviewer-case fixture (`failed`, 35/36). Their state is derived here from the attempt bytes only. The test then
reconciles each surface that cites one of them -- the three GF-M09 model-version declarations, the web read-back
fixture and triage digest, and the two study write-ups -- against that derived state, digest and headline numbers.

Nothing is rescored or rewritten. A new attempt must be added to RETAINED (a retry appends; it never replaces), and a
surface that promotes, drops or misquotes a retained outcome fails here.
"""
import hashlib
import json
import re
import unittest
from pathlib import Path

from cashflow_generator_experiment import canonical, contract_status, criterion_outcome

PLATFORM = Path(__file__).resolve().parents[2]
RESULTS = PLATFORM / 'evaluation/results'
DECLARATIONS = PLATFORM / 'services/quant-engine/declarations'
WEB = PLATFORM / 'apps/web/src/lib/m8'
STATES = {'not_run', 'blocked', 'failed', 'passed', 'inconclusive'}

# path relative to platform/ -> (sha256, state recorded in the bytes)
RETAINED = {
    'evaluation/results/gfm09-vendor-incident-replay/development-attempt-1.json':
        ('09a9113a5acc6d008edbfcf23308d82dfb52f70d0cf0038f714406da3e483d20', 'inconclusive'),
    'evaluation/results/gfm09-vendor-incident-replay/final-attempt-1.json':
        ('a119a084e5f63d697537654e20057cfdc73564e739b41a05a75edd19864c0356', 'inconclusive'),
    'evaluation/results/gfm09-reviewer-case/attempt-1.json':
        ('810528f0034ad81ef417326c4a43271a87ac2f960dae263d2bf8e5cb7250bb69', 'failed'),
}


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def recorded_state(report):
    """The state an attempt recorded for itself: the replay contract's computation state, or the fixture status."""
    if 'contract' in report:
        return report['contract']['states']['computation']
    return report['status']


def load(rel):
    return json.loads((PLATFORM / rel).read_bytes())


def citations(node, trail=()):
    """Yield (trail, dict) for every object in a declaration that cites a retained GF-M09 attempt by path."""
    if isinstance(node, dict):
        if isinstance(node.get('path'), str) and node['path'].startswith('evaluation/results/gfm09-'):
            yield trail, node
        for k, v in node.items():
            yield from citations(v, trail + (k,))
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from citations(v, trail + (i,))


class RetainedAttemptInventoryTests(unittest.TestCase):
    def test_every_retained_attempt_is_listed_unchanged_with_its_recorded_state(self):
        on_disk = {str(p.relative_to(PLATFORM)) for p in RESULTS.glob('gfm09-*/*attempt-*.json')}
        self.assertEqual(on_disk, set(RETAINED), 'a GF-M09 attempt was added or removed; retries append, never replace')
        for rel, (digest, state) in RETAINED.items():
            with self.subTest(attempt=rel):
                self.assertEqual(sha(PLATFORM / rel), digest)
                self.assertIn(state, STATES)
                self.assertEqual(recorded_state(load(rel)), state)

    def test_recorded_states_follow_from_the_retained_observations(self):
        # Replay: the #73 rule recomputed from the retained criteria and metrics gives the recorded state, per
        # criterion and overall. The primary interval straddles 0 (inconclusive); every invariant count is 0.
        for rel in list(RETAINED)[:2]:
            with self.subTest(attempt=rel):
                contract = load(rel)['contract']
                by_id = {m['id']: m for m in contract['metrics']}
                self.assertEqual({c['id']: criterion_outcome(c, by_id.get(c['metricId'])) for c in contract['criteria']},
                                 contract['criterionOutcomes'])
                self.assertEqual(contract_status(contract['criteria'], contract['metrics']), RETAINED[rel][1])
                interval = load(rel)['metrics']['detection-rate-difference']['interval']
                self.assertLess(interval['lower'], 0)
                self.assertGreater(interval['upper'], 0)
                self.assertEqual({k for k, v in contract['criterionOutcomes'].items() if v != 'passed'},
                                 {'detection-rate-difference'})
                self.assertEqual(contract['states']['proof'], 'not_run')
        # Both replays measured the protocol and producer bytes the declaration pins.
        protocol = json.loads((PLATFORM / 'evaluation/protocols/gfm09-vendor-incident-replay-v1.json').read_bytes())
        declared = json.loads((DECLARATIONS / 'vendor-risk-1.0.0.json').read_bytes())['evidence']['incidentReplayStudy']
        for rel in list(RETAINED)[:2]:
            report = load(rel)
            self.assertEqual(report['protocolSha256'], hashlib.sha256(canonical(protocol).encode()).hexdigest())
            self.assertEqual(report['producerSha256']['gefi_quant.vendor_risk'], declared['measuredProducerSha256'])
        # Reviewer fixture: one preregistered check unmet -> failed, never rounded up.
        reviewer = load('evaluation/results/gfm09-reviewer-case/attempt-1.json')
        self.assertEqual((reviewer['checksMatched'], reviewer['checksScored']), (35, 36))
        self.assertEqual([c['id'] for c in reviewer['checks'] if c['matches'] is not True], ['name-baseline'])
        self.assertEqual(len(reviewer['checks']), reviewer['checksScored'])


class CitingSurfaceTests(unittest.TestCase):
    def assertQuoted(self, text, document, name):
        self.assertTrue(text in document, '%s does not state: %s' % (name, text))

    def test_gfm09_declarations_cite_retained_attempts_with_their_digest_and_state(self):
        declarations = [p for p in sorted(DECLARATIONS.glob('*.json'))
                        if not p.name.endswith('-example.json') and json.loads(p.read_bytes()).get('experimentId') == 'GF-M09']
        self.assertEqual({p.name for p in declarations},
                         {'vendor-risk-1.0.0.json', 'vendor-risk-1.1.0.json', 'vendor-risk-1.2.0.json',
                          'vendor-identity-review-1.0.0.json',
                          'vendor-dependencies-1.0.0.json', 'vendor-identity-eval-merges-1.0.0.json',
                          'vendor-identity-eval-alias-replay-1.0.0.json'})
        cited = set()
        for p in declarations:
            for trail, ref in citations(json.loads(p.read_bytes())):
                with self.subTest(declaration=p.name, at='.'.join(map(str, trail))):
                    self.assertIn(ref['path'], RETAINED)
                    digest, state = RETAINED[ref['path']]
                    self.assertEqual(ref['sha256'], digest)
                    if 'recordedStatus' in ref:
                        self.assertEqual(ref['recordedStatus'], state)
                    else:
                        # A citation without a status field must still name the retained state in its disposition.
                        self.assertIn(state, ref['disposition'])
                    for word in STATES - {state}:
                        self.assertNotIn(word, ref.get('disposition', '').split(), word)
                    cited.add(ref['path'])
        # The final replay and the reviewer fixture are the outcomes every reader relies on.
        self.assertLessEqual({list(RETAINED)[1], list(RETAINED)[2]}, cited)

    def test_web_readback_fixture_and_triage_digest_match_the_retained_bytes(self):
        source = json.loads((WEB / 'vendor-alert-fixture.json').read_bytes())['source']
        reviewer = RETAINED['evaluation/results/gfm09-reviewer-case/attempt-1.json']
        final = RETAINED['evaluation/results/gfm09-vendor-incident-replay/final-attempt-1.json']
        self.assertEqual((source['attemptSha256'], source['studyStatus']), reviewer)
        self.assertEqual((source['originalIncidentStudy']['sha256'], source['originalIncidentStudy']['status']), final)
        triage = (WEB / 'vendor-case-triage.ts').read_text()
        self.assertEqual(re.findall(r"vendorCaseAttemptSha256 = '([0-9a-f]{64})'", triage), [reviewer[0]])

    def test_study_write_ups_quote_the_retained_states_and_numbers(self):
        dev = load('evaluation/results/gfm09-vendor-incident-replay/development-attempt-1.json')
        fin = load('evaluation/results/gfm09-vendor-incident-replay/final-attempt-1.json')
        name = 'GFM09-VENDOR-INCIDENT-REPLAY.md'
        doc = ' '.join((PLATFORM / 'evaluation' / name).read_text().split())

        def signed(x):
            return ('+' if x >= 0 else '\u2212') + '%.3f' % abs(x)

        f, d = fin['metrics']['detection-rate-difference'], dev['metrics']['detection-rate-difference']
        self.assertEqual(f['denominator'], 147)
        for text in ('Final attempt 1 has status `%s`.' % recorded_state(fin),
                     'The registered detection-rate difference is **%s**.' % signed(f['value']).lstrip('+'),
                     'interval is **%s to %s**' % (signed(f['interval']['lower']), signed(f['interval']['upper'])),
                     '%d material incidents' % f['denominator'],
                     'the final seed is %d.' % fin['seed'],
                     'It ran on development seed %d under the same protocol' % dev['seed'],
                     'Its difference was %s, interval [%s, %s], status `%s`.' % (
                         signed(d['value']), signed(d['interval']['lower']), signed(d['interval']['upper']),
                         recorded_state(dev)),
                     'Protocol sha256: `%s`.' % fin['protocolSha256']):
            self.assertQuoted(text, doc, name)

        name = 'results/gfm09-reviewer-case/README.md'
        readme = ' '.join((PLATFORM / 'evaluation' / name).read_text().split())
        final_digest, final_state = RETAINED['evaluation/results/gfm09-vendor-incident-replay/final-attempt-1.json']
        for text in ('[Attempt 1](attempt-1.json) matched 35 of 36 checks and retains its **failed** disposition.',
                     'retains digest `%s` and **%s** status' % (final_digest, final_state)):
            self.assertQuoted(text, readme, name)

if __name__ == '__main__':
    unittest.main()
