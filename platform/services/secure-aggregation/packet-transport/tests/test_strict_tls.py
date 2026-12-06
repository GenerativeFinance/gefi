"""Actual Packet bridge mTLS handshakes; no native backend or private outputs."""
from pathlib import Path
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bridge
import pilot


class StrictPacketTLS(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(prefix='gefi-packet-cert-')
        cls.addClassCleanup(cls.temp.cleanup)
        cls.root = Path(cls.temp.name)
        cls.tls = cls.root / 'tls'
        cls.roles = pilot.certificates(cls.tls)
        cls.foreign = cls.root / 'foreign'
        pilot.certificates(cls.foreign)

    def config(self, role, root=None):
        root = root or self.tls
        return {k: str(root / v) for k, v in
                {'ca': 'ca.pem', 'cert': role+'.pem', 'key': role+'.key'}.items()}

    def exchange(self, client, server, hostname=None):
        left, right = socket.socketpair()
        left.settimeout(3)
        right.settimeout(3)
        result = {'delivered': b''}

        def receive():
            try:
                with bridge.server_context(server).wrap_socket(left, server_side=True) as tls:
                    result['serverTLS'] = tls.version()
                    result['delivered'] = tls.recv(4)
                    tls.sendall(b'ack')
            except (OSError, ssl.SSLError) as error:
                result['serverError'] = error
            finally:
                left.close()

        worker = threading.Thread(target=receive, daemon=True)
        worker.start()
        try:
            with bridge.client_context(client).wrap_socket(
                    right, server_hostname=hostname or pilot.hostname('coordinator')) as tls:
                result['clientTLS'] = tls.version()
                tls.sendall(b'ping')
                result['reply'] = tls.recv(3)
        except (OSError, ssl.SSLError) as error:
            result['clientError'] = error
        finally:
            right.close()
            worker.join(5)
        self.assertFalse(worker.is_alive())
        return result

    def test_all_role_chains_and_both_contexts_are_strict(self):
        self.assertEqual(len(self.roles), 10)
        for context in (bridge.client_context(self.config('client-1')),
                        bridge.server_context(self.config('coordinator'))):
            self.assertTrue(context.verify_flags & ssl.VERIFY_X509_STRICT)
            self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(bridge.client_context(self.config('client-1')).check_hostname)
        for name in ('ca', *self.roles):
            self.assertEqual((self.tls / (name+'.key')).stat().st_mode & 0o777, 0o600)

    def test_real_mutual_tls13_control(self):
        result = self.exchange(self.config('client-1'), self.config('coordinator'))
        self.assertEqual(result['delivered'], b'ping')
        self.assertEqual(result['reply'], b'ack')
        self.assertEqual(result['clientTLS'], 'TLSv1.3')
        self.assertEqual(result['serverTLS'], 'TLSv1.3')

    def test_wrong_server_name_refused_before_payload(self):
        result = self.exchange(self.config('client-1'), self.config('coordinator'), 'wrong.gefi.test')
        self.assertIsInstance(result['clientError'], ssl.SSLCertVerificationError)
        self.assertEqual(result['clientError'].verify_code, 62)
        self.assertEqual(result['delivered'], b'')

    def test_foreign_ca_refused_before_payload(self):
        result = self.exchange(self.config('client-1'), self.config('coordinator', self.foreign))
        self.assertIsInstance(result['clientError'], ssl.SSLCertVerificationError)
        self.assertEqual(result['delivered'], b'')

    def test_server_rejects_wrong_client_purpose_before_payload(self):
        result = self.exchange(self.config('recipient-1'), self.config('coordinator'))
        self.assertIsInstance(result['serverError'], ssl.SSLCertVerificationError)
        self.assertEqual(result['serverError'].verify_code, 26)
        self.assertEqual(result['delivered'], b'')

    def test_signed_server_missing_aki_refused_before_payload(self):
        # Correct trusted issuer, key, name and purpose; only strict chain
        # constraints distinguish this from the valid control.
        extension = self.root / 'missing-aki.ext'
        extension.write_text('basicConstraints=critical,CA:FALSE\n'
                             'keyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n'
                             'authorityKeyIdentifier=none\n'
                             f'subjectAltName=DNS:{pilot.hostname("coordinator")}\n')
        certificate = self.root / 'missing-aki.pem'
        subprocess.run(['openssl', 'x509', '-req', '-in', str(self.tls/'coordinator.csr'),
                        '-CA', str(self.tls/'ca.pem'), '-CAkey', str(self.tls/'ca.key'),
                        '-CAserial', str(self.tls/'ca.srl'), '-out', str(certificate),
                        '-days', '1', '-sha256', '-extfile', str(extension)],
                       check=True, capture_output=True)
        server = self.config('coordinator')
        server['cert'] = str(certificate)
        result = self.exchange(self.config('client-1'), server)
        self.assertIsInstance(result['clientError'], ssl.SSLCertVerificationError)
        self.assertEqual(result['clientError'].verify_code, 85)
        self.assertEqual(result['delivered'], b'')


if __name__ == '__main__':
    unittest.main()
