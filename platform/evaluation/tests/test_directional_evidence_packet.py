"""GF-M51/GF-M53/GF-M54 evidence packet (#163, #165, #166): regenerates exactly and refuses changed or promoted records."""
import ast
import json
import unittest

import directional_evidence_packet as packet
from directional_evidence_packet import PLATFORM, PacketError, build_packet, recompute, render, sha

FINAL_51 = 'evaluation/results/gfm51-trend-following/final-attempt-1.json'
ATTEMPT_53 = 'evaluation/results/gfm53-event-replay/attempt-1.json'
REFERENCE_311 = 'evaluation/results/gfm54-purged-replay/reference-python311.json'
DECLARATION_51 = 'services/quant-engine/declarations/trend-following-1.0.0.json'
DECLARATION_53 = 'services/quant-engine/declarations/breakout-1.0.0.json'


def tampered(changes):
    """A reader over the real bytes with JSON edits applied. Declarations that pin an edited file are re-pinned, and so
    are the packet's own pins, so that only the check under test can refuse the record."""
    files = {}

    def load(rel):
        if rel not in files:
            files[rel] = (PLATFORM / rel).read_bytes()
        return files[rel]

    for rel, mutate in changes.items():
        value = json.loads(load(rel))
        mutate(value)
        files[rel] = json.dumps(value).encode()
    pins = dict(packet.PINNED)
    for model in packet.MODELS:
        declaration = json.loads(load(model['declaration']))
        evidence = [v for v in declaration['evidence'].values() if isinstance(v, dict)]
        touched = False
        for pin in evidence:
            if pin['path'] in changes:
                pin['sha256'], touched = sha(files[pin['path']]), True
        if touched or model['declaration'] in changes:
            files[model['declaration']] = json.dumps(declaration).encode()
    for rel in pins:
        if rel in files:
            pins[rel] = sha(files[rel])
    return load, pins


class DirectionalEvidencePacketTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.packet = build_packet()
        cls.models = {m['experimentId']: m for m in cls.packet['models']}

    def test_committed_packet_regenerates_byte_identically(self):
        committed = (PLATFORM / packet.PACKET_PATH).read_bytes()
        self.assertEqual(render(self.packet), committed)
        self.assertEqual(render(build_packet()), committed)
        self.assertEqual(packet.main(['--verify']), 0)

    def test_retained_outcomes_are_carried_not_promoted(self):
        m51, m53, m54 = (self.models[k] for k in ('GF-M51', 'GF-M53', 'GF-M54'))
        self.assertEqual([a['recordedStatus'] for a in m51['attempts']], ['inconclusive', 'inconclusive'])
        primary = next(p for p in m51['properties'] if p['id'] == 'primary-sharpe-difference')
        self.assertEqual({r['recordedOutcome'] for r in primary['retained']}, {'inconclusive'})
        final = next(r for r in primary['retained'] if r['attempt'] == FINAL_51)
        self.assertEqual((final['interval']['lower'], final['interval']['upper']), (-0.16637651784937882, 0.29085863921150834))
        for model in (m51, m53, m54):
            self.assertEqual(model['declaration']['sharedAdmission'], 'not_admitted')
            self.assertEqual({a['admission'] for a in model['attempts']}, {'not_admitted'})
            self.assertIn('registered-empirical-study', model['blockers'])
            self.assertIn('shared-admission-registry-activation', model['blockers'])
        for model in (m53, m54):
            self.assertEqual(model['declaration']['fullModelExperimentStatus'], 'not_run')
            self.assertEqual(model['attempts'][0]['fullModelExperimentStatus'], 'not_run')
        reference = m54['carried'][0]
        self.assertEqual((reference['path'], reference['recordedStatus']), (REFERENCE_311, 'failed'))
        self.assertEqual([d['path'] for d in reference['differences']], [
            '.1.observed.evaluation.baselines.trainingBaseRateBrier', '.1.observed.evaluation.brierScore',
            '.1.observed.evaluation.calibration.0.meanProbability'])
        self.assertIn('gfm51-final-per-market-rows', m51['blockers'])
        self.assertIn('gfm54-python311-reference', m54['blockers'])

    def test_named_properties_map_to_their_registered_criteria(self):
        expected = {
            'GF-M51': {'position-lag': {'replay-mismatch-count', 'lookahead-violation-count'}},
            'GF-M53': {'confirmation-lag': {'timing-errors'}, 'duplicate-events': {'duplicate-errors'},
                       'prior-only-levels': {'prior-level-errors'}},
            'GF-M54': {'purged-partitions': {'purge-errors'}, 'label-availability': {'label-reference-errors'},
                       'feature-provenance': {'feature-provenance-errors'}, 'future-controls': {'future-control-errors'}},
        }
        for experiment, properties in expected.items():
            found = {p['id']: p for p in self.models[experiment]['properties']}
            for prop, criteria in properties.items():
                retained = found[prop]['retained']
                self.assertEqual({r['criterion'] for r in retained}, criteria, (experiment, prop))
                for record in retained:
                    self.assertEqual((record['recordedOutcome'], record['recomputedOutcome'], record['value']), ('passed', 'passed', 0))
                    self.assertGreater(record['denominator'], 0)

    def test_every_named_test_is_collected(self):
        for model in self.packet['models']:
            for prop in model['properties']:
                self.assertTrue(prop['collectedTests'], prop['id'])
                for test in prop['collectedTests']:
                    tree = ast.parse((PLATFORM / test['file']).read_text())
                    _, cls, method = test['id'].split('.')
                    classes = {n.name: n for n in tree.body if isinstance(n, ast.ClassDef)}
                    self.assertIn(cls, classes, test)
                    methods = {n.name for n in classes[cls].body if isinstance(n, ast.FunctionDef)}
                    self.assertIn(method, methods, test)
                    self.assertTrue(method.startswith('test_'), test)
            for readback in model['sharedReadbacks']:
                self.assertIn(json.dumps(readback['test']), (PLATFORM / readback['file']).read_text(), readback)

    def test_every_declared_pin_is_recomputed(self):
        for model in self.packet['models']:
            declaration = json.loads((PLATFORM / model['declaration']['path']).read_bytes())
            self.assertEqual(model['declaration']['sha256'], packet.PINNED[model['declaration']['path']])
            pins = [declaration['producer'], *declaration['producer']['dependencies'],
                    *(v for v in declaration['evidence'].values() if isinstance(v, dict))]
            recorded = {p['path']: p['sha256'] for p in [*model['producerPins'], *model['evidencePins'].values()]}
            self.assertEqual(recorded, {p['path']: p['sha256'] for p in pins})
            for path, digest in recorded.items():
                self.assertEqual(sha((PLATFORM / path).read_bytes()), digest, path)

    def test_changed_pinned_byte_is_refused(self):
        producer = 'services/quant-engine/gefi_quant/breakout.py'
        for rel in (producer, FINAL_51, REFERENCE_311, 'evaluation/protocols/gfm54-purged-replay-v1.json'):
            def read(path, rel=rel):
                data = (PLATFORM / path).read_bytes()
                return data + b' ' if path == rel else data
            with self.assertRaisesRegex(PacketError, f'pin_mismatch:{rel}'):
                build_packet(read)

    def test_missing_file_is_refused(self):
        for rel in (ATTEMPT_53, REFERENCE_311, DECLARATION_51):
            def read(path, rel=rel):
                if path == rel:
                    raise FileNotFoundError(path)
                return (PLATFORM / path).read_bytes()
            with self.assertRaisesRegex(PacketError, f'missing_file:{rel}'):
                build_packet(read)

    def test_failed_reference_relabelled_as_passed_is_refused(self):
        def relabel(value):
            value['status'] = 'passed'
        read, pins = tampered({REFERENCE_311: relabel})
        with self.assertRaisesRegex(PacketError, 'retained_status_changed:.*reference-python311.json:status'):
            build_packet(read, pins)

        def erase(value):
            value['differences'] = []
        read, pins = tampered({REFERENCE_311: erase})
        with self.assertRaisesRegex(PacketError, 'retained_status_changed:.*differences'):
            build_packet(read, pins)

    def test_inconclusive_and_not_admitted_are_never_promoted(self):
        def promote(value):
            value['contract']['states']['computation'] = 'passed'
        read, pins = tampered({FINAL_51: promote})
        with self.assertRaisesRegex(PacketError, 'retained_status_changed:.*final-attempt-1.json:status'):
            build_packet(read, pins)

        def outcome_only(value):
            value['contract']['criterionOutcomes']['sharpe-difference'] = 'passed'
        read, pins = tampered({FINAL_51: outcome_only})
        with self.assertRaisesRegex(PacketError, 'outcome_contradiction:.*sharpe-difference:passed!=inconclusive'):
            build_packet(read, pins)

        def admit(value):
            value['admission'] = 'admitted'
        read, pins = tampered({ATTEMPT_53: admit})
        with self.assertRaisesRegex(PacketError, 'retained_status_changed:.*gfm53-event-replay/attempt-1.json:admission'):
            build_packet(read, pins)

        def run_full(value):
            value['fullModelExperimentStatus'] = 'passed'
        read, pins = tampered({ATTEMPT_53: run_full})
        with self.assertRaisesRegex(PacketError, 'fullModelExperimentStatus'):
            build_packet(read, pins)

        def admit_declaration(value):
            value['evidence']['sharedAdmission'] = 'admitted'
        read, pins = tampered({DECLARATION_53: admit_declaration})
        with self.assertRaisesRegex(PacketError, 'retained_status_changed:.*breakout-1.0.0.json:sharedAdmission'):
            build_packet(read, pins)

    def test_registered_rules_recompute_outcomes(self):
        eq = {'id': 'duplicate-errors', 'operator': 'eq', 'threshold': 0}
        self.assertEqual(recompute(eq, {'value': 0}), 'passed')
        self.assertEqual(recompute(eq, {'value': 1}), 'failed')
        self.assertEqual(recompute(eq, {'value': None}), 'inconclusive')
        primary = {'id': 'sharpe-difference', 'operator': 'gte', 'threshold': 5e-324}
        self.assertEqual(recompute(primary, {'value': 0.05, 'interval': {'lower': -0.1, 'upper': 0.2}}), 'inconclusive')
        self.assertEqual(recompute(primary, {'value': 0.05, 'interval': {'lower': 0.0, 'upper': 0.2}}), 'inconclusive')
        self.assertEqual(recompute(primary, {'value': 0.05, 'interval': {'lower': 1e-9, 'upper': 0.2}}), 'passed')
        self.assertEqual(recompute(primary, {'value': -0.1, 'interval': {'lower': -0.2, 'upper': 0.0}}), 'failed')
        with self.assertRaisesRegex(PacketError, 'criterion_unsupported'):
            recompute({'id': 'other', 'operator': 'lt', 'threshold': 0}, {'value': 0})


if __name__ == '__main__':
    unittest.main()
