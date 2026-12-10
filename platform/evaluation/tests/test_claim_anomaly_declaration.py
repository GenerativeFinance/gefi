"""claim-anomaly-1.0.0 (GF-M12, #125): the declaration pins the measured producer, its example is hand-derived, and
missing metadata and invalid input are handled as declared. The retained failed GF-M12 attempts are cited unchanged."""
import ast
import copy
from datetime import date
from fractions import Fraction as F
import hashlib
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
Q = ROOT / 'services/quant-engine'
sys.path.insert(0, str(Q))
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.claim_anomaly import VERSION, check_split_leakage, evaluate_screening, screen_claims  # noqa: E402

D = json.loads((Q / 'declarations' / f'{VERSION}.json').read_bytes())
E = json.loads((Q / 'declarations' / f'{VERSION}-example.json').read_bytes())


def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def frac(r):
    return F(int(r['numerator']), int(r['denominator']))


class ClaimAnomalyDeclaration(unittest.TestCase):
    def test_schemas_example_and_blocked_output(self):
        for key in ('inputSchema', 'outputSchema', 'splitLeakageInputSchema', 'evaluationInputSchema'):
            Draft202012Validator.check_schema(D[key])
        Draft202012Validator(D['inputSchema']).validate(E['input'])
        out = screen_claims(copy.deepcopy(E['input']))
        self.assertEqual(out, E['output'])
        Draft202012Validator(D['outputSchema']).validate(out)
        blocked = screen_claims({**copy.deepcopy(E['input']), 'requestedAssurance': 'proof_required'})
        Draft202012Validator(D['outputSchema']).validate(blocked)
        self.assertEqual((blocked['computationStatus'], blocked['code'], 'referralQueue' in blocked), ('blocked', 'UNSUPPORTED_CAPABILITY', False))
        self.assertEqual((D['producer']['version'], D['producer']['modelVersionId'], D['experimentId']), (VERSION, 'claim-anomaly-1_0_0', 'GF-M12'))
        self.assertEqual((out['decisionAuthority'], out['automatedDenial'], out['visionModel']), ('human_investigator', 'not_supported', 'none_metadata_rules_only'))

    def test_hand_derivation_from_the_inputs(self):
        # Re-derived from the input only, with the declared rules; the producer is not called here.
        c = E['input']
        as_of = c['asOf']
        claims = {k['id']: k for k in c['claims']}
        admitted = {k for k, v in claims.items() if v['reportedAt'] <= as_of}  # same-format UTC strings sort as times
        self.assertEqual(sorted(admitted), ['K1', 'K2', 'K3', 'K5', 'K6'])
        images = {m['id']: m for m in c['images'] if m['claimId'] in admitted and m['uploadedAt'] <= as_of}
        self.assertEqual(sorted(images), ['I1', 'I2', 'I3', 'I4', 'I5'])  # I6 (claim K4) and I7 (uploaded 07-02) withheld
        screened = {k: m for k, m in images.items() if m['byteSize'] <= c['maxImageBytes']}
        self.assertNotIn('I5', screened)  # 9,000,000 bytes > 5,000,000
        hashed = sorted(k for k, m in screened.items() if m['perceptualHash'])
        d = {(a, b): bin(int(screened[a]['perceptualHash'], 16) ^ int(screened[b]['perceptualHash'], 16)).count('1')
             for i, a in enumerate(hashed) for b in hashed[i + 1:]}
        close = {p: v for p, v in d.items() if v <= c['nearDuplicateThreshold']}
        self.assertEqual(close, {('I1', 'I2'): 2, ('I3', 'I4'): 1})  # I1/I2 cross-claim; I3/I4 both on K3
        i3, k3 = screened['I3'], claims['K3']
        self.assertLess(date.fromisoformat(i3['captureTimestamp'][:10]), date.fromisoformat(k3['lossDate']))
        self.assertGreater(i3['modifiedAt'], k3['reportedAt'])
        peers = sorted(int(claims[k]['amountMinor']) for k in admitted if k != 'K3' and claims[k]['peerGroup'] == 'auto')
        median = F(peers[len(peers) // 2])
        self.assertEqual((peers, median), ([100000, 110000, 120000], F(110000)))
        self.assertGreater(int(k3['amountMinor']), F(c['peerGroups'][0]['outlierMultiple']) * median)
        for k in ('K1', 'K2', 'K5'):  # no other auto claim exceeds twice its leave-one-out median
            p = sorted(int(claims[o]['amountMinor']) for o in admitted if o != k and claims[o]['peerGroup'] == 'auto')
            self.assertLessEqual(int(claims[k]['amountMinor']), 2 * (F(p[1]) if len(p) % 2 else F(p[1] + p[2], 2)))
        out = E['output']
        q = {r['claimId']: r for r in out['referralQueue']}
        # Ordered by distinct reason kinds desc, then amount desc: K3 (3 kinds), K2 (1, 120000), K1 (1, 100000).
        self.assertEqual([r['claimId'] for r in out['referralQueue']], ['K3', 'K2', 'K1'])
        self.assertEqual(q['K3']['reasonKinds'], ['photo_before_loss_date', 'edited_after_report', 'amount_outlier'])
        outlier = q['K3']['reasons'][-1]
        self.assertEqual((frac(outlier['peerMedianMinor']), frac(outlier['ratioToPeerMedian'])), (median, F(500000) / median))
        self.assertEqual(frac(outlier['ratioToPeerMedian']), F(50, 11))
        self.assertEqual([(r['imageId'], r['otherImageId'], r['hammingDistance']) for r in q['K1']['reasons'] + q['K2']['reasons']],
                         [('I1', 'I2', 2), ('I2', 'I1', 2)])
        self.assertEqual(out['withinClaimDuplicates'], [{'imageIds': ['I3', 'I4'], 'claimId': 'K3', 'hammingDistance': 1}])
        self.assertEqual(sorted(a['kind'] for a in q['K3']['abstentions']), ['capture_time_missing', 'exif_absent', 'modified_time_missing'])
        self.assertEqual([(a['kind'], a['imageId']) for a in q['K2']['abstentions']], [('modified_time_missing', 'I2'), ('image_size_limit', 'I5')])
        self.assertEqual((out['admission']['withheldClaimIds'], out['admission']['withheldImageIds'], out['admission']['screenedImages']), (['K4'], ['I6', 'I7'], 4))
        self.assertEqual({r['claimId']: [a['kind'] for a in r['abstentions']] for r in out['notReferred']}, {'K5': [], 'K6': ['insufficient_peers']})
        self.assertTrue(all(r['status'] == 'no_rule_triggered_not_cleared' for r in out['notReferred']))

    def test_missing_metadata_never_creates_or_clears_a_reason(self):
        c = copy.deepcopy(E['input'])
        for m in c['images']:
            if m['id'] == 'I1':
                m['perceptualHash'] = None
            if m['id'] == 'I3':
                m.update(captureTimestamp=None, modifiedAt=None, exifPresent=False)
        out = screen_claims(c)
        Draft202012Validator(D['outputSchema']).validate(out)
        q = {r['claimId']: r for r in out['referralQueue']}
        # Without I1's hash there is no reuse pair, so K1 and K2 are not referred, and neither is cleared.
        self.assertEqual((out['reusePairs'], sorted(q)), ([], ['K3']))
        nr = {r['claimId']: [(a['kind'], a.get('imageId')) for a in r['abstentions']] for r in out['notReferred']}
        self.assertEqual(nr['K1'], [('hash_missing', 'I1')])
        self.assertIn(('modified_time_missing', 'I2'), nr['K2'])
        self.assertTrue(all(r['status'] == 'no_rule_triggered_not_cleared' for r in out['notReferred']))
        # K3 keeps only the amount rule; the two timeline reasons become abstentions, never a different reason.
        self.assertEqual(q['K3']['reasonKinds'], ['amount_outlier'])
        self.assertEqual(sorted(a['kind'] for a in q['K3']['abstentions'] if a['imageId'] == 'I3'), ['capture_time_missing', 'exif_absent', 'modified_time_missing'])
        self.assertEqual(out['abstentionCounts']['hash_missing'], 1)

    def test_typed_refusals(self):
        def refused(mutate):
            c = copy.deepcopy(E['input'])
            mutate(c)
            with self.assertRaises(NumericalError) as ctx:
                screen_claims(c)
            return ctx.exception.code, ctx.exception.field
        self.assertEqual(refused(lambda c: c['claims'][0].update(lossDate='2026-06-03')), ('LOSS_AFTER_REPORT', 'claims.lossDate'))
        self.assertEqual(refused(lambda c: c['images'][0].update(uploadedAt='2026-06-02T08:00:00Z')), ('UPLOAD_BEFORE_REPORT', 'images.uploadedAt'))
        self.assertEqual(refused(lambda c: c['images'][0].update(perceptualHash='ffff')), ('INVALID_HASH', 'images.perceptualHash'))
        self.assertEqual(refused(lambda c: c.update(nearDuplicateThreshold=17)), ('INVALID_INTEGER', 'nearDuplicateThreshold'))
        self.assertEqual(refused(lambda c: c['claims'][0].update(peerGroup='boat')), ('UNKNOWN_PEER_GROUP', 'claims.peerGroup'))
        self.assertEqual(refused(lambda c: c['peerGroups'][0].update(outlierMultiple='1')), ('OUTLIER_MULTIPLE_RANGE', 'peerGroups.outlierMultiple'))

    def test_research_entry_schemas(self):
        leak = {'images': [{'id': 'a', 'claimantId': 'P1', 'deviceId': 'd1', 'perceptualHash': 'ffff0000ffff0000', 'partition': 'train'},
                           {'id': 'b', 'claimantId': 'P2', 'deviceId': None, 'perceptualHash': 'ffff0000ffff0003', 'partition': 'test'}],
                'hashBits': 64, 'nearDuplicateThreshold': 2, 'requestedAssurance': 'none'}
        Draft202012Validator(D['splitLeakageInputSchema']).validate(leak)
        out = check_split_leakage(leak)
        self.assertEqual((out['status'], out['nearDuplicatePairs'][0]['hammingDistance']), ('leakage_detected', 2))
        ev = {'cases': [{'id': 'x', 'input': copy.deepcopy(E['input']), 'claimLabels': {'K1': True, 'K2': True, 'K3': False, 'K5': False},
                         'reusePairs': [['I1', 'I2']]}], 'requestedAssurance': 'none'}
        Draft202012Validator(D['evaluationInputSchema']).validate(ev)
        r = evaluate_screening(ev)
        self.assertEqual((r['retrieval']['rules']['labelledPairsFound'], r['retrieval']['exact_hash_baseline']['labelledPairsFound']), (1, 0))

    def test_pins_cover_the_import_closure_and_retained_evidence(self):
        pins = {p['path']: p['sha256'] for p in [D['producer'], *D['producer']['dependencies']]}
        visited = set()

        def walk(name):
            path = f'services/quant-engine/gefi_quant/{name}.py'
            if path in visited:
                return
            visited.add(path)
            source = (ROOT / path).read_bytes()
            self.assertEqual(hashlib.sha256(source).hexdigest(), pins[path], path)
            for node in ast.walk(ast.parse(source)):
                if isinstance(node, ast.ImportFrom) and node.level == 1:
                    if node.module:
                        walk(node.module.split('.')[0])
                    else:
                        for alias in node.names:
                            walk(alias.name)
        walk('claim_anomaly')
        walk('__init__')
        self.assertEqual(set(pins), visited)
        study = D['evidence']['claimImageReuseStudy']
        self.assertEqual(sha(study['protocol']), study['protocolSha256'])
        self.assertEqual(study['measuredProducerSha256'], D['producer']['sha256'])
        for key in ('developmentAttempt', 'finalAttempt'):
            attempt = study[key]
            self.assertEqual(sha(attempt['path']), attempt['sha256'])
            report = json.loads((ROOT / attempt['path']).read_bytes())
            self.assertEqual((report['contract']['states']['computation'], attempt['recordedStatus']), ('failed', 'failed'))
            self.assertEqual(report['producerSha256']['gefi_quant.claim_anomaly'], D['producer']['sha256'])
        trace = D['evidence']['developmentTrace']
        self.assertEqual(sha(trace['protocol']), trace['protocolSha256'])
        for attempt in trace['attempts']:
            self.assertEqual(sha(attempt['path']), attempt['sha256'])
            report = json.loads((ROOT / attempt['path']).read_bytes())
            self.assertEqual((report['contract']['states']['computation'], report['producerVersion']), (attempt['recordedStatus'], VERSION))
        self.assertEqual(D['evidence']['productAvailability'], 'planned')


if __name__ == '__main__':
    unittest.main()
