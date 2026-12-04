"""Actual recipient-side TLS trust schedules; public fixtures only."""
import json
from pathlib import Path
import ssl
import subprocess
import sys
import tempfile
import time
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pilot import Run, certs
from role import sha
from test_transport_config import TLS_OBSERVATIONS


def command(keys, *args):
    result = subprocess.run(['openssl', *args], cwd=keys, capture_output=True, text=True, timeout=10)
    if result.returncode:
        raise RuntimeError(result.stderr)


def signer(keys):
    (keys/'index').write_text('')
    (keys/'serial').write_text('1000\n')
    (keys/'index.attr').write_text('unique_subject = no\n')
    (keys/'ca.conf').write_text(
        '[ca]\ndefault_ca=test\n[test]\ndatabase=index\nserial=serial\nnew_certs_dir=.\n'
        'certificate=ca.pem\nprivate_key=ca.key\ndefault_md=sha256\npolicy=policy\n'
        '[policy]\ncommonName=supplied\n'
        '[server]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n'
        'extendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost,IP:127.0.0.1\n'
        '[client]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n'
        'extendedKeyUsage=clientAuth\nsubjectAltName=DNS:localhost,IP:127.0.0.1\n')


def telemetry(active):
    path = active.root/'coordinator-report.json'
    for _ in range(100):
        try:
            value = json.loads(path.read_text())
            if value['events']:
                return value
        except (FileNotFoundError, json.JSONDecodeError):
            pass
        time.sleep(.01)
    raise AssertionError('coordinator did not record transport outcome')


def cleanup(active):
    if active and active.process.poll() is None:
        active.process.terminate()
        active.process.wait(timeout=5)
        active.process.stderr.close()


class RecipientTrustTests(unittest.TestCase):
    def test_recipient_rejects_coordinator_dates_and_wrong_purpose_before_message(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); keys = root/'keys'; fingerprints = certs(keys); signer(keys)
            original = (keys/'coordinator.pem').read_bytes()
            for name, start, end, purpose, reason in [
                ('expired','20000101000000Z','20010101000000Z','server','certificate has expired'),
                ('future','20990101000000Z','20990102000000Z','server','certificate is not yet valid'),
                ('wrong-purpose',None,None,'client','unsuitable certificate purpose'),
            ]:
                with self.subTest(name=name):
                    args = ['ca','-batch','-config','ca.conf','-in','coordinator.csr','-out',name+'.pem','-extensions',purpose,'-notext']
                    args += ['-startdate',start,'-enddate',end] if start else ['-days','1']
                    command(keys, *args)
                    certificate = (keys/(name+'.pem')).read_bytes()
                    (keys/'coordinator.pem').write_bytes(certificate)
                    # Approve the exact fingerprint so the certificate's TLS
                    # validity/purpose, rather than a pin mismatch, is tested.
                    approved = {**fingerprints,'coordinator':sha(ssl.PEM_cert_to_DER_cert(certificate.decode()))}
                    active = None
                    try:
                        active = Run(root/name, keys, approved, bytes(128))
                        with self.assertRaises(RuntimeError) as failed:
                            active.invoke('recipient-1','ready')
                        self.assertIn('CERTIFICATE_VERIFY_FAILED', str(failed.exception))
                        self.assertIn(reason, str(failed.exception))
                        observed = telemetry(active)
                        self.assertEqual(observed['application_bytes_received'], 0)
                        self.assertEqual(observed['recipients_ready'], 0)
                        self.assertFalse(observed['public_delivery_observed'])
                        TLS_OBSERVATIONS.append({'case':'recipient_rejects_coordinator_'+name,'stage':'recipient_tls_verification',
                                                 'reason':reason,'applicationBytesReceived':0,'publicDeliveryObserved':False})
                        TLS_OBSERVATIONS.append(active.finish()); active = None
                    finally:
                        cleanup(active)
            (keys/'coordinator.pem').write_bytes(original)

    def test_coordinator_rotation_requires_new_pin_and_rejects_old_epoch(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); keys = root/'keys'; fingerprints = certs(keys); signer(keys)
            active = None
            try:
                active = Run(root/'baseline', keys, fingerprints, bytes(128))
                self.assertEqual(active.invoke('recipient-1','ready')['code'],'recipient_ready')
                old_epoch = active.ready['epoch']
                TLS_OBSERVATIONS.append(active.finish()); active = None
                command(keys,'req','-new','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes','-keyout','new-server.key','-out','new-server.csr','-subj','/CN=coordinator-rotation')
                command(keys,'ca','-batch','-config','ca.conf','-in','new-server.csr','-out','new-server.pem','-extensions','server','-days','1','-notext')
                certificate = (keys/'new-server.pem').read_bytes()
                (keys/'coordinator.pem').write_bytes(certificate)
                (keys/'coordinator.key').write_bytes((keys/'new-server.key').read_bytes())
                active = Run(root/'rotated', keys, dict(fingerprints), bytes(128))
                with self.assertRaisesRegex(RuntimeError,'coordinator_not_enrolled'):
                    active.invoke('recipient-1','ready')
                self.assertEqual(telemetry(active)['application_bytes_received'],0)
                TLS_OBSERVATIONS.append({'case':'old_coordinator_pin_after_rotation','stage':'recipient_authenticated_pin_check','applicationBytesReceived':0})
                # Explicit test-operator approval, not certificate auto-enrollment.
                active.fingerprints['coordinator'] = sha(ssl.PEM_cert_to_DER_cert(certificate.decode()))
                self.assertEqual(active.invoke('recipient-1','ready',epoch=old_epoch)['code'],'epoch_mismatch')
                self.assertEqual(active.invoke('recipient-1','ready')['code'],'recipient_ready')
                TLS_OBSERVATIONS.append({'case':'approved_coordinator_rotation','stage':'authenticated_protocol','oldEpochCode':'epoch_mismatch','newEpochCode':'recipient_ready'})
                TLS_OBSERVATIONS.append(active.finish()); active = None
            finally:
                cleanup(active)

    def test_revoked_recipient_cannot_prepare_or_release_and_authorized_peer_recovers(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); keys = root/'keys'; fingerprints = certs(keys)
            active = None
            try:
                active = Run(root/'revoked-recipient',keys,fingerprints,bytes(128),revoked=['recipient-1'])
                for i in (1,2,3):
                    self.assertEqual(active.invoke(f'participant-{i}','contribute')['code'],'public_artifact_staged')
                for i in (2,3):
                    self.assertEqual(active.invoke(f'recipient-{i}','ready')['code'],'recipient_ready')
                for op in ('ready','release'):
                    self.assertEqual(active.invoke('recipient-1',op)['code'],'unenrolled_or_revoked_peer')
                self.assertFalse(telemetry(active)['public_delivery_observed'])
                result = active.invoke('recipient-2','release')
                self.assertEqual(result['code'],'public_transport_delivery')
                self.assertEqual(result['artifactDigest'],sha(bytes(128)))
                TLS_OBSERVATIONS.append({'case':'revoked_recipient_release_denied','stage':'authenticated_enrollment','authorizedPeerRecovery':'public_transport_delivery'})
                TLS_OBSERVATIONS.append(active.finish()); active = None
            finally:
                cleanup(active)


if __name__ == '__main__':
    unittest.main()
