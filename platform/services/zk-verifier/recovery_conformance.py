"""Public synthetic root-executable/broker conformance; no application acceptance."""
import argparse
import base64
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import platform
import socket
import subprocess
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request
from wire_measurements import CountedIO, Meter, measured_opener

SERVICE_TOKEN = 'a' * 64
BROKER_TOKEN = 'b' * 64
VERSION = 'gefi.verifier.v2'


def timestamp(seconds):
    return (datetime.now(timezone.utc) + timedelta(seconds=seconds)).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--binary', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--mode', choices=['research_loopback', 'research_linux_process'], default='research_loopback')
    args = parser.parse_args()
    binary = args.binary.resolve(strict=True)
    here = Path(__file__).resolve().parent
    root = Path(subprocess.check_output(['git', 'rev-parse', '--show-toplevel'], cwd=here, text=True).strip())
    source = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
    if subprocess.check_output(['git', 'status', '--porcelain', '--', 'platform/services/zk-verifier'], cwd=root, text=True).strip():
        raise SystemExit('commit service source before retaining executable evidence')
    args.out.mkdir(parents=True, exist_ok=False)
    fixtures = json.loads((root / 'platform/contracts/v2/fixtures.json').read_text())
    request = deepcopy(next(f['value'] for f in fixtures if f['name'] == 'structural-request-no-proof-claim'))
    # This independently configured authority is not writable by caller HTTP.
    state = {'records': {}, 'available': True}
    lock = threading.Lock()
    meter = Meter()
    opener = measured_opener(meter)
    http_calls, service_starts = [], []

    class Broker(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def setup(self):
            super().setup()
            self.rfile = CountedIO(self.rfile, meter, 'brokerRequestBytes')
            self.wfile = CountedIO(self.wfile, meter, 'brokerResponseBytes')

        def do_GET(self):
            if self.headers.get('authorization') != 'Bearer ' + BROKER_TOKEN:
                self.send_error(401)
                return
            with lock:
                record = next((deepcopy(r) for identity, r in state['records'].items()
                               if self.path == '/internal/verifier/admissions/' + identity), None)
                available = state['available']
            if not available:
                code, body = 503, {'schemaVersion': VERSION, 'requestId': None,
                                  'status': 'blocked', 'verified': False, 'code': 'backend_unavailable'}
            elif record is None:
                self.send_error(404)
                return
            else:
                code, body = 200, record
            data = json.dumps(body, allow_nan=False).encode()
            self.send_response(code)
            self.send_header('content-type', 'application/json')
            self.send_header('content-length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    broker = ThreadingHTTPServer(('127.0.0.1', 0), Broker)
    broker_thread = threading.Thread(target=broker.serve_forever, daemon=True)
    broker_thread.start()
    cases = []

    def add(name, status, body, boundary):
        cases.append({'name': name, 'status': status, 'response': body, 'boundary': boundary})

    def call(base, path, value=None, token=SERVICE_TOKEN):
        headers = {'content-type': 'application/json', 'authorization': 'Bearer ' + token}
        payload = None if value is None else json.dumps(value, allow_nan=False).encode()
        before, began = meter.snapshot(), time.perf_counter()
        try:
            response = opener.open(Request(base + path, data=payload, headers=headers), timeout=5)
        except HTTPError as error:
            response = error
        with response:
            data = response.read(16 * 1024 + 1)
            if len(data) > 16 * 1024:
                raise RuntimeError('oversized response')
            after = meter.snapshot()
            http_calls.append({'path': path, 'status': response.status,
                               'requestMessageBytes': after['clientRequestBytes'] - before['clientRequestBytes'],
                               'responseMessageBytes': after['clientResponseBytes'] - before['clientResponseBytes'],
                               'wallSeconds': time.perf_counter() - began})
            return response.status, json.loads(data) if path != '/health' else data.decode()

    def reserve():
        with socket.socket() as listener:
            listener.bind(('127.0.0.1', 0))
            return listener.getsockname()[1]

    def start(mode):
        began = time.perf_counter()
        port = reserve()
        environment = {'PATH': os.environ.get('PATH', ''), 'ZK_VERIFIER_BIND': f'127.0.0.1:{port}'}
        if mode is None:
            environment['GEFI_MODE'] = 'demo'
        else:
            environment.update(GEFI_GENUINE_VERIFIER_MODE=mode, GEFI_VERIFIER_SERVICE_TOKEN=SERVICE_TOKEN,
                               GEFI_VERIFIER_BROKER_TOKEN=BROKER_TOKEN,
                               GEFI_VERIFIER_BROKER_URL=f'http://127.0.0.1:{broker.server_port}/',
                               GEFI_VERIFIER_SOURCE_REVISION=source)
        log = open(args.out / ('service-' + (mode or 'unconfigured') + '.stderr.txt'), 'wb')
        child = subprocess.Popen([str(binary)], env=environment, stdout=subprocess.DEVNULL, stderr=log)
        base = f'http://127.0.0.1:{port}'
        until = time.monotonic() + 12
        while True:
            try:
                if call(base, '/health')[0] == 200:
                    service_starts.append({'mode': mode or 'demo',
                                           'spawnToHealthSeconds': time.perf_counter() - began})
                    return child, log, base
            except (URLError, TimeoutError, ConnectionError):
                pass
            if child.poll() is not None or time.monotonic() > until:
                child.kill()
                child.wait()
                log.close()
                raise RuntimeError('actual verifier executable unavailable')
            time.sleep(.02)

    def stop(child, log):
        child.terminate()
        try:
            child.wait(timeout=5)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()
        log.close()

    child = log = None
    started = time.perf_counter()
    try:
        child, log, base = start(args.mode)
        status, ready = call(base, '/ready')
        assert status == 200 and ready['proofVerification'] == 'numeric_statement_only' and ready['productionReady'] is False
        add('configured_readiness_is_numeric_only', status, ready, 'runtime_capability')
        status, key = call(base, '/v2/key-context')
        assert status == 200
        status, proof = call(base, '/v2/prove/numeric-statement', request['statement'])
        assert status == 200 and proof['encoding'] == 'base64'
        proof_bytes = base64.b64decode(proof['bytes'], validate=True)
        assert len(proof_bytes) == 128
        request['proof'] = proof
        request['expected']['key'] = key
        request['expected']['proofArtifact']['sha256'] = hashlib.sha256(proof_bytes).hexdigest()
        request['deadlineAt'] = timestamp(120)
        record = {'requestId': request['requestId'], 'expected': deepcopy(request['expected']),
                  'activeKey': deepcopy(key), 'admissionExpiresAt': timestamp(180)}
        with lock:
            state['records'][record['expected']['admissionContextId']] = deepcopy(record)
        status, result = call(base, '/v2/verify/numeric-statement', request)
        assert status == 200 and result['verified'] is True and result['verifierSourceRevision'] == source
        assert result['verificationScope'] == 'numeric_statement_only' and result['applicationBinding'] == 'not_proven'
        add('actual_executable_genuine_numeric_positive', status, result, 'native_verification')
        (args.out / 'proof.bin').write_bytes(proof_bytes)
        for name, value in [('statement.json', request['statement']), ('request.json', request), ('admission.json', record)]:
            (args.out / name).write_text(json.dumps(value, indent=2) + '\n')
        status, body = call(base, '/v2/verify/numeric-statement', request, 'c' * 64)
        assert status == 401 and body['code'] == 'unauthorized'
        add('wrong_service_credential', status, body, 'service_authentication')
        changed = deepcopy(request)
        changed['expected']['application']['roundId'] += '-changed'
        status, body = call(base, '/v2/verify/numeric-statement', changed)
        assert status == 422 and body['code'] == 'context_mismatch'
        add('caller_round_cannot_change_independent_authority', status, body, 'authenticated_admission')
        changed = deepcopy(request)
        altered = bytearray(proof_bytes)
        altered[0] ^= 1
        changed['proof']['bytes'] = base64.b64encode(altered).decode()
        changed['expected']['proofArtifact']['sha256'] = hashlib.sha256(altered).hexdigest()
        changed['requestId'] += '-altered-proof'
        changed['expected']['admissionContextId'] += '-altered-proof'
        with lock:
            state['records'][changed['expected']['admissionContextId']] = {
                'requestId': changed['requestId'], 'expected': deepcopy(changed['expected']),
                'activeKey': deepcopy(key), 'admissionExpiresAt': timestamp(180)}
        status, body = call(base, '/v2/verify/numeric-statement', changed)
        assert status == 200 and body['verified'] is False and body['reason'] == 'proof_rejected'
        add('independently_bound_altered_proof_fails_native', status, body, 'native_verification')
        with lock:
            state['available'] = False
        status, body = call(base, '/v2/verify/numeric-statement', request)
        assert status == 503 and body['code'] == 'backend_unavailable'
        add('actual_broker_unavailable', status, body, 'authenticated_admission_availability')
        with lock:
            state['available'] = True
        status, body = call(base, '/v2/verify/numeric-statement', request)
        assert status == 200 and body['verified'] is True
        add('genuine_recovery_after_broker_failure', status, body, 'native_verification')
        status, body = call(base, '/v1/verify/client-update', {'schemaVersion': 'gefi.contracts.v1',
                            'publicInputsHash': 'a' * 64, 'proofUri': 'r2://public-fixture/proof'})
        assert status == 503
        add('v1_never_upgrades_to_proof_success', status, body, 'unsupported_v1_boundary')
        stop(child, log)
        child = log = None
        child, log, base = start(None)
        status, body = call(base, '/ready')
        assert status == 200 and body['proofVerification'] == 'unavailable' and body['productionReady'] is False
        add('explicit_demo_remains_unavailable', status, body, 'runtime_capability')
        status, body = call(base, '/v2/key-context')
        assert status == 503 and body['verified'] is False
        add('unconfigured_v2_fails_closed', status, body, 'native_availability')
    finally:
        if child is not None:
            stop(child, log)
        broker.shutdown()
        broker.server_close()
    report = {'sourceRevision': source, 'binarySha256': hashlib.sha256(binary.read_bytes()).hexdigest(),
              'upstreamRevision': '1a8192fb1552ae4e124ef305841e81f540079d43', 'selectedMode': args.mode,
              'python': platform.python_version(), 'platform': platform.platform(), 'wallSeconds': time.perf_counter() - started,
              'workflowMeasurements': {
                  'httpMessageBytes': meter.snapshot(), 'httpCalls': http_calls, 'serviceStarts': service_starts,
                  'scope': 'Actual HTTP message bytes consumed/written, including status lines, headers and bodies; two distinct edges, not double-counted endpoints. Includes readiness and negative cases. Excludes TCP/IP/TLS overhead, failed partial writes, child stdio and unrelated transport. No payloads or credentials retained by the meter.',
                  'keys': {'lifetime': 'resident native context at pinned upstream; digests retained in receipts',
                           'serializedVerifyingKeyBytes': None, 'serializedProvingParametersBytes': None,
                           'reason': 'pinned ResearchSession keeps keys private and exports only identity digests; no alternate encoding added'},
                  'perJobCpuSeconds': None, 'costMicros': None,
                  'memory': 'Use separately attributed supervisor RSS observations and enforced per-process virtual-address limits; this HTTP meter imposes no memory limit.'},
              'cases': cases, 'skipped': 0, 'status': 'passed',
              'limits': 'Independent synthetic broker, real root executable and native public proof; no PostgreSQL, private aggregation, DP or accepted application state. Python adds no canonical statement serializer.'}
    (args.out / 'report.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'sourceRevision': source, 'status': 'passed', 'cases': len(cases), 'skipped': 0}))


if __name__ == '__main__':
    main()
