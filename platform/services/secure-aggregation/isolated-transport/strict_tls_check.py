"""Actual strict-X.509 grant HTTPS checks; no proof, ledger or private aggregation."""
import argparse
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import platform
import ssl
import subprocess
import sys
import tempfile
import threading
import time
from uuid import uuid4

from dispatch_harness import grant_service_certificate
from pilot import certs
from role import Dispatch, DispatchRefused

HERE = Path(__file__).resolve().parent


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify_command(*args):
    result = subprocess.run(['openssl', 'verify', '-x509_strict', *args],
                            capture_output=True, text=True, timeout=10)
    return {'exit': result.returncode, 'diagnostic': (result.stdout+result.stderr).strip()}


def run(root):
    results = []
    role_root = root/'roles'
    fingerprints = certs(role_root)
    checks = [verify_command('-purpose', 'sslserver' if name == 'coordinator' else 'sslclient',
                             '-CAfile', str(role_root/'ca.pem'), str(role_root/(name+'.pem')))
              for name in fingerprints]
    results.append({'case': 'role_chains_strict', 'passed': all(c['exit'] == 0 for c in checks),
                    'certificates': len(checks), 'checks': checks})
    spec = {'grantService': {'hostname': 'grants.gefi.test', 'address': '127.0.0.1'}}
    grant = grant_service_certificate(root/'grant', spec)
    other = grant_service_certificate(root/'other-grant', spec)
    token = root/'worker.token'; token.write_text('a'*64); token.chmod(0o600)
    received = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            received.append({'authorizedFixtureToken': self.headers.get('Authorization') == 'Bearer '+'a'*64,
                             'command': body.get('command'), 'tls': self.connection.version()})
            data = json.dumps({'received': True, 'tls': self.connection.version()}).encode()
            self.send_response(201); self.send_header('Content-Length', str(len(data)))
            self.end_headers(); self.wfile.write(data)

    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_3
    context.load_cert_chain(grant['cert'], grant['key'])
    server.socket = context.wrap_socket(server.socket, server_side=True)
    thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
    grant_id = str(uuid4())

    def client(host, ca):
        dispatch = Dispatch({'dispatch': {'apiUrl': f'https://{host}:{server.server_port}',
                             'apiCa': ca, 'tokenFile': str(token), 'ledgerReleaseId': str(uuid4()),
                             'grants': {'recipient-1': grant_id}, 'timeoutSeconds': 2}}, {})
        # Reproduce strict certificate verification independently of interpreter
        # defaults. Never clear strict/hostname/trust flags to accept the fixture.
        dispatch.api_tls.verify_flags |= ssl.VERIFY_X509_STRICT
        return dispatch

    def observe(name, host, ca, expected_code=None):
        before = len(received)
        try:
            dispatch = client(host, ca)
            status, body = dispatch.call(grant_id, {'command': 'scope-probe'})
            result = {'case': name, 'status': status, 'body': body,
                      'passed': expected_code is None and status == 201
                                and body.get('tls') == 'TLSv1.3' and len(received) == before+1
                                and received[-1]['authorizedFixtureToken']}
        except DispatchRefused as error:
            cause = getattr(error.__cause__, 'reason', error.__cause__)
            code = getattr(cause, 'verify_code', None)
            result = {'case': name, 'dispatchError': str(error), 'verifyCode': code,
                      'verifyMessage': getattr(cause, 'verify_message', str(cause)),
                      'passed': expected_code is not None and isinstance(cause, ssl.SSLCertVerificationError)
                                and (expected_code == 'any_certificate_error' or code == expected_code)
                                and len(received) == before}
        result['httpRequestsReachedService'] = len(received)-before
        results.append(result)

    try:
        observe('strict_https_valid_control', '127.0.0.1', grant['ca'])
        observe('wrong_service_name_refused_before_http', 'localhost', grant['ca'], 62)
        observe('foreign_ca_refused_before_http', '127.0.0.1', other['ca'], 'any_certificate_error')
    finally:
        server.shutdown(); server.server_close(); thread.join(timeout=5)
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    sources = [HERE/name for name in ('strict_tls_check.py', 'pilot.py', 'dispatch_harness.py', 'role.py')]
    revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=HERE, text=True).strip()
    if subprocess.check_output(['git', 'status', '--porcelain', '--', *map(str, sources)], cwd=HERE, text=True).strip():
        parser.error('commit checked source before retaining evidence')
    args.out.mkdir(parents=True, exist_ok=False)
    started = time.monotonic()
    with tempfile.TemporaryDirectory(prefix='gefi-strict-grant-') as temp:
        results = run(Path(temp))
    report = {'profile': 'strict-grant-https-component-v1', 'sourceRevision': revision,
              'sourceSha256': {p.name: sha(p) for p in sources}, 'cases': results,
              'status': 'passed' if all(r['passed'] for r in results) else 'failed', 'skipped': 0,
              'runtime': {'python': platform.python_version(), 'ssl': ssl.OPENSSL_VERSION,
                          'defaultVerifyFlags': int(ssl.create_default_context().verify_flags),
                          'strictByDefault': bool(ssl.create_default_context().verify_flags & ssl.VERIFY_X509_STRICT),
                          'opensslCli': subprocess.check_output(['openssl', 'version'], text=True).strip(),
                          'platform': platform.platform(), 'wallSeconds': time.monotonic()-started},
              'scope': 'real HTTPS Dispatch.call and X.509 verification; one trusted host/process plus server thread',
              'python313Executed': sys.version_info[:2] == (3, 13),
              'nativeProofVerification': 'not_run', 'privacy': 'not_run',
              'durableLedger': 'not_run', 'isolatedRolePilot': 'not_run'}
    (args.out/'report.json').write_text(json.dumps(report, indent=2)+'\n')
    print(json.dumps({'status': report['status'], 'cases': len(results), 'skipped': 0}))
    return 0 if report['status'] == 'passed' else 1


if __name__ == '__main__':
    raise SystemExit(main())
