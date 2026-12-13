"""Trusted public profile validation and actual TLS credential schedules."""
import copy
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from role import Coordinator, digest, sha, unique_object
from pilot import Run, certs
from test_policy import trusted_config

TLS_OBSERVATIONS = []


class TrustedConfigTests(unittest.TestCase):
    def test_duplicate_json_fingerprint_cannot_be_silently_overwritten(self):
        with self.assertRaisesRegex(ValueError, 'duplicate_trusted_configuration_key'):
            json.loads('{"enrollment":{"same":"participant-1","same":"participant-2"}}', object_pairs_hook=unique_object)

    def reject(self, config, code):
        with self.assertRaisesRegex(ValueError, code):
            Coordinator(config)

    def test_exact_cardinality_and_roles(self):
        for change in ['missing', 'extra', 'duplicate_role', 'unknown_role']:
            c = trusted_config()
            if change == 'missing': c['enrollment'].pop(next(iter(c['enrollment'])))
            if change == 'extra': c['enrollment']['f'*64] = 'participant-4'
            if change == 'duplicate_role': c['enrollment'][sha(b'participant-2')] = 'participant-1'
            if change == 'unknown_role': c['enrollment'][sha(b'participant-2')] = 'coordinator'
            self.reject(c, 'fixed_role_enrollment')

    def test_malformed_fingerprints_and_role_values(self):
        for value in ['', 'a'*63, 'A'*64, 'a'*64+'\n']:
            c = trusted_config(); name = c['enrollment'].pop(sha(b'participant-1')); c['enrollment'][value] = name
            self.reject(c, 'fixed_role_enrollment')
        c = trusted_config(); c['enrollment'][sha(b'participant-1')] = ['participant-1']
        self.reject(c, 'fixed_role_enrollment')

    def test_revocation_is_unique_known_role_list(self):
        for value in [None, 'participant-1', [True], ['unknown'], ['participant-1']*2]:
            c = trusted_config(); c['revoked'] = value
            self.reject(c, 'revocation_inputs')

    def test_context_is_derived_from_trusted_roster_policy_and_artifact(self):
        for field in ['profile', 'artifactDigest', 'rosterDigest', 'policyDigest', 'relation', 'roundId']:
            c = trusted_config(); c['context'][field] = 'wrong' if field != 'roundId' else ''
            c['contextDigest'] = digest(c['context'])
            self.reject(c, 'context_binding')
        c = trusted_config(); c['context']['extra'] = 'value'; self.reject(c, 'context_binding')
        c = trusted_config(); c['contextDigest'] = 'a'*64; self.reject(c, 'context_binding')
        c = trusted_config(); c['allowRelease'] = False; self.reject(c, 'context_binding')

    def test_invalid_config_process_never_advertises_listener(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); c = trusted_config(); c['revoked'] = 'participant-1'
            # Pass the synthetic enrollment through a pipe, never a plaintext file.
            config = Path('/dev/stdin')
            result = subprocess.run([sys.executable, str(Path(__file__).resolve().parents[1]/'role.py'), 'coordinator', '--config', str(config), '--ready', str(root/'ready'), '--report', str(root/'report')], input=json.dumps(c), capture_output=True, text=True, timeout=5)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('invalid_revocation_inputs', result.stderr)
            self.assertFalse((root/'ready').exists())

    def test_real_tls_dates_purpose_rotation_and_old_context(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); keys = root/'keys'; fingerprints = certs(keys)
            def openssl(*args):
                subprocess.run(['openssl', *args], cwd=keys, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=10)
            # Sign public ephemeral credentials with explicit validity and EKU.
            (keys/'index').write_text(''); (keys/'serial').write_text('1000\n')
            (keys/'index.attr').write_text('unique_subject = no\n')
            (keys/'ca.conf').write_text('[ca]\ndefault_ca=test\n[test]\ndatabase=index\nserial=serial\nnew_certs_dir=.\ncertificate=ca.pem\nprivate_key=ca.key\ndefault_md=sha256\npolicy=policy\n[policy]\ncommonName=supplied\n[client]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=clientAuth\n[server]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n')
            original_cert = (keys/'participant-1.pem').read_bytes()
            original_key = (keys/'participant-1.key').read_bytes()
            active = None
            try:
                active = Run(root/'valid', keys, fingerprints, bytes(128))
                self.assertEqual(active.invoke('participant-1', 'contribute')['code'], 'public_artifact_staged')
                for name, start, end, purpose in [('expired','20000101000000Z','20010101000000Z','client'), ('future','20990101000000Z','20990102000000Z','client'), ('wrong-purpose',None,None,'server')]:
                    args = ['ca','-batch','-config','ca.conf','-in','participant-1.csr','-out',name+'.pem','-extensions',purpose,'-notext']
                    if start: args += ['-startdate',start,'-enddate',end]
                    else: args += ['-days','1']
                    openssl(*args)
                    (keys/'participant-1.pem').write_bytes((keys/(name+'.pem')).read_bytes())
                    with self.assertRaises(RuntimeError): active.invoke('participant-1','contribute')
                    for _ in range(100):
                        telemetry = json.loads((active.root/'coordinator-report.json').read_text())
                        event = telemetry['events'][-1]
                        if event.get('certificateVerifyCode') == {'expired':10,'future':9,'wrong-purpose':26}[name]:
                            break
                        time.sleep(.01)
                    self.assertEqual(event.get('certificateVerifyCode'), {'expired':10,'future':9,'wrong-purpose':26}[name])
                    self.assertEqual(telemetry['participants_staged'], 1)
                    TLS_OBSERVATIONS.append({'case':name,'stage':'tls_handshake','application_response':False,'server_event':event})
                (keys/'participant-1.pem').write_bytes(original_cert)
                old_context = copy.deepcopy(active.context)
                TLS_OBSERVATIONS.append(active.finish()); active = None
                # Issue a fresh key/cert and explicitly approve its fingerprint.
                openssl('req','-new','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes','-keyout','rotation.key','-out','rotation.csr','-subj','/CN=participant-1-rotation')
                openssl('ca','-batch','-config','ca.conf','-in','rotation.csr','-out','rotation.pem','-extensions','client','-days','1','-notext')
                import ssl
                rotated_cert = (keys/'rotation.pem').read_bytes(); rotated_key = (keys/'rotation.key').read_bytes()
                approved = {**fingerprints, 'participant-1':sha(ssl.PEM_cert_to_DER_cert(rotated_cert.decode()))}
                active = Run(root/'rotation', keys, approved, bytes(128))
                self.assertEqual(active.invoke('participant-1','contribute')['code'], 'unenrolled_or_revoked_peer')
                TLS_OBSERVATIONS.append({'case':'old_certificate_after_rotation','stage':'authenticated_enrollment','code':'unenrolled_or_revoked_peer'})
                (keys/'participant-1.pem').write_bytes(rotated_cert); (keys/'participant-1.key').write_bytes(rotated_key)
                self.assertEqual(active.invoke('participant-1','contribute',context=old_context)['code'], 'context_mismatch')
                self.assertEqual(active.invoke('participant-1','contribute')['code'], 'public_artifact_staged')
                TLS_OBSERVATIONS.append({'case':'approved_rotation_new_context','stage':'authenticated_enrollment','code':'public_artifact_staged'})
                TLS_OBSERVATIONS.append(active.finish()); active = None
            finally:
                if active and active.process.poll() is None:
                    active.process.terminate(); active.process.wait(timeout=5)
                    active.process.stderr.close()


if __name__ == '__main__':
    unittest.main()
