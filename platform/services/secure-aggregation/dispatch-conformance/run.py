"""Exercise the real mTLS coordinator against a controlled grant-reply fixture.

This is service reply validation, not PostgreSQL/ledger or release authorization
validation. The accepted #430 real-database schedules remain separate evidence.
"""
import argparse
from datetime import datetime, timedelta, timezone
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import platform
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time

HERE = Path(__file__).resolve().parent
TRANSPORT = HERE.parent/'isolated-transport'
sys.path.insert(0, str(TRANSPORT))
from dispatch_harness import Coordinator, prepare
from role import canonical, sha

GRANT = '11111111-1111-4111-8111-111111111111'
RELEASE = '22222222-2222-4222-8222-222222222222'


class ReplyFixture(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, prepared):
        super().__init__(('127.0.0.1', 0), Handler)
        self.prepared = prepared
        self.requests = []
        self.mode = 'valid'
        binding = {**prepared['bindings']['recipient-1'], 'artifactDigest':prepared['artifactDigest'], 'ledgerReleaseId':RELEASE}
        self.binding_hash = sha(canonical(binding).encode())


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['content-length'])))
        if self.path != '/internal/v1/transport-grants/'+GRANT or self.headers.get('authorization') != 'Bearer '+'f'*64:
            self.send_error(403); return
        if body['command'] == 'record_outcome':
            self.server.requests.append(body)
            status = 503 if self.server.mode == 'outcome_unavailable' else 201
            self.reply(status, {'error':'fixture_unavailable'} if status == 503 else {'outcome':body['outcome']})
            return
        expected = self.server.prepared
        if (body.get('command') != 'open_attempt' or body.get('bindingHash') != self.server.binding_hash
                or body.get('contextDigest') != expected['contextDigest']
                or body.get('recipientFingerprint') != expected['fingerprints']['recipient-1']):
            self.reply(409, {'error':'fixture_request_binding_mismatch'}); return
        self.server.requests.append(body)
        value = {'grantId':GRANT,'attemptNumber':1,'bindingHash':self.server.binding_hash,
                 'recipientFingerprint':expected['fingerprints']['recipient-1'], 'artifactDigest':expected['artifactDigest'],
                 'transportEpoch':body['transportEpoch'], 'leaseUntil':(datetime.now(timezone.utc)+timedelta(seconds=10)).isoformat(),
                 'releaseState':'possible','replay':False,'accountingEffect':'fixture_only_no_ledger'}
        mode = self.server.mode
        if mode.startswith('http_'):
            self.reply(int(mode[5:]), {'error':'fixture_refused'}); return
        if mode == 'disconnect':
            self.connection.shutdown(socket.SHUT_RDWR); self.connection.close(); return
        if mode == 'malformed_json':
            self.reply(201, b'{broken', raw=True); return
        if mode == 'oversized_json':
            self.reply(201, json.dumps({**value,'padding':'x'*70000}).encode(), raw=True); return
        changes = {'wrong_binding':('bindingHash','a'*64),'wrong_recipient':('recipientFingerprint','a'*64),
                   'wrong_artifact':('artifactDigest','a'*64),'wrong_epoch':('transportEpoch','a'*32),
                   'wrong_grant':('grantId','33333333-3333-4333-8333-333333333333'),
                   'replay':('replay',True),'boolean_attempt':('attemptNumber',True),
                   'zero_attempt':('attemptNumber',0),'negative_attempt':('attemptNumber',-1),'high_attempt':('attemptNumber',6),
                   'reserved_release':('releaseState','reserved'),'naive_lease':('leaseUntil','2099-01-01T00:00:00'),
                   'expired_lease':('leaseUntil','2000-01-01T00:00:00+00:00')}
        if mode in changes:
            key, item = changes[mode]; value[key] = item
        if mode == 'missing_lease': value.pop('leaseUntil')
        self.reply(200 if mode == 'success_status_200' else 201, value)

    def reply(self, status, value, raw=False):
        data = value if raw else json.dumps(value).encode()
        try:
            self.send_response(status); self.send_header('content-type','application/json')
            self.send_header('content-length',str(len(data))); self.end_headers(); self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    if sys.flags.optimize: raise SystemExit('enabled assertions required')
    root = Path(subprocess.check_output(['git','rev-parse','--show-toplevel'],cwd=HERE,text=True).strip())
    source = subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()
    paths = [HERE/'run.py', TRANSPORT/'role.py', TRANSPORT/'dispatch_harness.py', TRANSPORT/'pilot.py']
    if subprocess.check_output(['git','status','--porcelain','--',*[str(p.relative_to(root)) for p in paths]],cwd=root,text=True).strip():
        raise SystemExit('commit conformance source before retaining evidence')
    args.out.mkdir(parents=True,exist_ok=False)
    cases = []
    modes = ['valid','wrong_binding','wrong_recipient','wrong_artifact','wrong_epoch','wrong_grant','replay',
             'boolean_attempt','zero_attempt','negative_attempt','high_attempt','reserved_release','naive_lease',
             'missing_lease','expired_lease','success_status_200','http_401','http_403','http_404','http_409','http_422',
             'http_503','malformed_json','oversized_json','disconnect','outcome_unavailable']
    started = time.monotonic()
    with tempfile.TemporaryDirectory(prefix='gefi-public-grant-replies-') as temporary:
        directory = Path(temporary); artifact = directory/'public.bin'; artifact.write_bytes(bytes(128))
        prepared = prepare(directory/'transport',artifact)
        fixture = ReplyFixture(prepared)
        thread = threading.Thread(target=fixture.serve_forever,daemon=True); thread.start()
        token = directory/'token'; token.write_text('f'*64); token.chmod(0o600)
        config = {'apiUrl':f'http://127.0.0.1:{fixture.server_port}','tokenFile':str(token), 'ledgerReleaseId':RELEASE,
                  'grants':{'recipient-1':GRANT},'minLeaseMs':100,'timeoutSeconds':1}
        try:
            for mode in modes:
                fixture.mode = mode; fixture.requests = []
                active = None
                try:
                    active = Coordinator(directory/'transport',mode,prepared,config)
                    active.prepare_round()
                    observation = active.invoke('recipient-1','release')
                    run = active.finish(); active = None
                    response = observation.get('response') or {}
                    delivered = observation.get('receivedArtifactBytes') == 128
                    positive = mode in ('valid','outcome_unavailable')
                    outcomes = [r for r in fixture.requests if r['command']=='record_outcome']
                    passed = (delivered and observation.get('receivedArtifactSha256') == prepared['artifactDigest']) if positive else (
                        not delivered and response.get('code')=='dispatch_refused' and 'artifact' not in response
                        and not run['telemetry']['public_delivery_observed']
                        and all(r['outcome']=='not_sent' for r in outcomes))
                    if mode == 'valid': passed = passed and [r['outcome'] for r in outcomes] == ['handed_off']
                    if mode == 'outcome_unavailable':
                        events = run['telemetry']['events']
                        passed = passed and any(e.get('dispatchOutcome',{}).get('recorded') is None and e.get('recipientProcessing')=='unconfirmed' for e in events)
                    cases.append({'name':mode,'expectedOutcomeSatisfied':passed,'actualArtifactDelivery':delivered,
                                  'rejectionStage':None if positive else ('coordinator_dispatch_reply_before_artifact_send' if passed else 'expected_rejection_not_observed'),
                                  'recipient':observation,'ownerFixtureCommands':list(fixture.requests),'processRun':run})
                finally:
                    if active and active.process.poll() is None: active.finish(kill=True)
                (args.out/'progress.json').write_text(json.dumps({'sourceRevision':source,'cases':cases},indent=2)+'\n')
        finally:
            fixture.shutdown(); fixture.server_close(); thread.join(timeout=2)
    failed = [r['name'] for r in cases if not r['expectedOutcomeSatisfied']]
    report = {'sourceRevision':source,'status':'failed' if failed else 'passed','cases':cases,'failedCases':failed,'skipped':0,
              'sourceSha256':{str(p.relative_to(root)):sha(p.read_bytes()) for p in paths},
              'runtime':{'python':platform.python_version(),'ssl':ssl.OPENSSL_VERSION,'platform':platform.platform(),
                         'certificateTool':subprocess.check_output(['openssl','version'],text=True).strip()},
              'wallSeconds':time.monotonic()-started,'artifactSha256':sha(bytes(128)),
              'scope':'Actual coordinator and clients over loopback TLS, controlled HTTP grant-reply fixture, public bytes only.',
              'durableLedgerValidation':'not_run','nativeProofVerification':'not_run','privacySampler':'blocked_sampler_unavailable',
              'limitations':['The HTTP fixture deliberately supplies invalid replies; it does not issue grants or model PostgreSQL state.',
                             'A locally completed send with unavailable outcome acknowledgement remains unconfirmed, not recipient processing confirmation.',
                             'Separate processes share one trusted host; private aggregation, independent-host deployment and payment approval are not established.']}
    (args.out/'report.json').write_text(json.dumps(report,indent=2)+'\n')
    (args.out/'artifacts.sha256.json').write_text(json.dumps({p.name:sha(p.read_bytes()) for p in args.out.iterdir() if p.is_file()},indent=2)+'\n')
    print(json.dumps({'sourceRevision':source,'status':report['status'],'cases':len(cases),'failedCases':failed,'skipped':0}))
    return 1 if failed else 0


if __name__ == '__main__':
    raise SystemExit(main())
