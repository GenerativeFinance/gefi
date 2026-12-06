"""Real-process harness: the mTLS coordinator under Session01's durable transport grants (#79/#76, #419).

`prepare` creates ephemeral mTLS credentials and prints the exact trusted context a grant must bind.
`scenario` runs actual coordinator, participant and recipient processes for one named schedule against an
already issued grant and writes what each recipient observed and what the coordinator recorded. The caller
(packages/db/tests/transport-coordinator.integration.ts) owns PostgreSQL, the ledger and the grant route, and checks
the durable state independently. Public artifact bytes only.

With --topology (topology.py), every role process runs in its own network namespace at its own address and verifies
the coordinator by hostname; the grant service is reached over HTTPS under a separate private CA. Without it, all
roles share one loopback (the original one-host profile).
"""
import argparse
import base64
import json
import os
from pathlib import Path
import platform
import socket
import ssl
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from pilot import certs  # noqa: E402
from role import digest, sha  # noqa: E402

RECIPIENTS = ('recipient-1', 'recipient-2', 'recipient-3')


def context_for(fingerprints, artifact):
    enrollment = {fingerprints[n]: n for n in fingerprints if n not in ('coordinator', 'unenrolled')}
    context = {'profile': 'public-artifact-transport-component-v1', 'roundId': 'public-round-1', 'artifactDigest': sha(artifact),
               'rosterDigest': digest(enrollment), 'relation': 'transported_bytes_only_unverified_relation',
               'policyDigest': digest({'participants': 3, 'recipients': 3, 'threshold': 2, 'allowRelease': True})}
    return enrollment, context


def grant_service_certificate(root, topology):
    """A separate private CA for the grant service's HTTPS identity, distinct from the role mTLS CA."""
    root.mkdir(mode=0o700)
    def run(args):
        subprocess.run(['openssl', *args], cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=True, timeout=10)
    service = topology['grantService']
    run(['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', 'api-ca.key', '-out', 'api-ca.pem',
         '-subj', '/CN=GeFi grant service ephemeral CA', '-days', '1', '-sha256',
         '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign',
         '-addext', 'subjectKeyIdentifier=hash', '-addext', 'authorityKeyIdentifier=keyid:always'])
    run(['req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', 'grants.key', '-out', 'grants.csr',
         '-subj', '/CN=' + service['hostname']])
    (root / 'grants.ext').write_text('basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid:always\nextendedKeyUsage=serverAuth\n'
                                     f"subjectAltName=DNS:{service['hostname']},IP:{service['address']}\n")
    run(['x509', '-req', '-in', 'grants.csr', '-CA', 'api-ca.pem', '-CAkey', 'api-ca.key', '-CAcreateserial', '-out', 'grants.pem',
         '-days', '1', '-sha256', '-extfile', 'grants.ext'])
    run(['verify', '-x509_strict', '-purpose', 'sslserver', '-verify_hostname', service['hostname'],
         '-CAfile', 'api-ca.pem', 'grants.pem'])
    for name in ('api-ca.key', 'grants.key'):
        (root/name).chmod(0o600)
    return {'ca': str(root / 'api-ca.pem'), 'cert': str(root / 'grants.pem'), 'key': str(root / 'grants.key'),
            'hostname': service['hostname'], 'address': service['address']}


def prepare(root, artifact_path, topology=None):
    artifact = artifact_path.read_bytes()
    if len(artifact) != 128:
        raise SystemExit('public artifact must be exactly 128 bytes')
    root.mkdir(parents=True, exist_ok=False)
    sans = None if topology is None else {role: f"DNS:{spec['hostname']},IP:{spec['address']}" for role, spec in topology['roles'].items()}
    fingerprints = certs(root / 'keys', sans)
    enrollment, context = context_for(fingerprints, artifact)
    prepared = {'artifactPath': str(artifact_path.resolve()), 'artifactDigest': sha(artifact), 'fingerprints': fingerprints,
                'context': context, 'contextDigest': digest(context),
                # The grant binding fields the coordinator recomputes for each recipient (ledgerReleaseId added by the ledger).
                'bindings': {r: {'profile': context['profile'], 'transportRoundId': context['roundId'], 'contextDigest': digest(context),
                                 'rosterDigest': context['rosterDigest'], 'policyDigest': context['policyDigest'],
                                 'coordinatorFingerprint': fingerprints['coordinator'], 'recipientRole': r,
                                 'recipientFingerprint': fingerprints[r], 'relation': context['relation'],
                                 'transportReleaseId': 'public-transport-delivery-v1'} for r in RECIPIENTS}}
    if topology is not None:
        prepared['topology'] = topology
        prepared['grantService'] = grant_service_certificate(root / 'grant-service', topology)
    (root / 'prepared.json').write_text(json.dumps(prepared, indent=2))
    return prepared


class Coordinator:
    """One actual coordinator process with a dispatch configuration."""

    def __init__(self, root, name, prepared, dispatch, fault=None):
        self.topology = prepared.get('topology')
        self.root = root / 'cases' / f'{os.getpid()}-{name}'
        self.root.mkdir(parents=True)
        keys = root / 'keys'
        self.prepared = prepared
        self.keys = keys
        enrollment, context = context_for(prepared['fingerprints'], Path(prepared['artifactPath']).read_bytes())
        config = {'ca': str(keys / 'ca.pem'), 'cert': str(keys / 'coordinator.pem'), 'key': str(keys / 'coordinator.key'),
                  'enrollment': enrollment, 'revoked': [], 'allowRelease': True, 'expectedArtifactDigest': prepared['artifactDigest'],
                  'context': context, 'contextDigest': digest(context), 'dispatch': dispatch}
        if self.topology:
            config['listen'] = {'host': self.topology['roles']['coordinator']['address'], 'port': 0}
        env = dict(os.environ)
        if fault:
            config['testFault'] = fault
            env['GEFI_TRANSPORT_TEST_FAULTS'] = '1'
        else:
            env.pop('GEFI_TRANSPORT_TEST_FAULTS', None)
        self.ready_path = self.root / 'ready.json'
        self.report_path = self.root / 'coordinator-report.json'
        (self.root / 'coordinator.json').write_text(json.dumps(config))
        self.process = subprocess.Popen([*self.prefix('coordinator'), sys.executable, str(HERE / 'role.py'), 'coordinator', '--config', str(self.root / 'coordinator.json'),
                                         '--ready', str(self.ready_path), '--report', str(self.report_path)],
                                        stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, env=env)
        for _ in range(500):
            if self.ready_path.exists():
                break
            if self.process.poll() is not None:
                raise RuntimeError(self.process.stderr.read().decode())
            time.sleep(.01)
        else:
            raise TimeoutError('coordinator start')
        self.ready = json.loads(self.ready_path.read_text())
        self.calls = []
        self.counter = 0

    def prefix(self, role):
        return ['ip', 'netns', 'exec', self.topology['roles'][role]['namespace']] if self.topology else []

    def invoke(self, identity, op, deadline_ms=None, server_name=None):
        self.counter += 1
        prefix = self.root / f'{self.counter:02d}-{identity}-{op}'
        config = {'ca': str(self.keys / 'ca.pem'), 'cert': str(self.keys / f'{identity}.pem'), 'key': str(self.keys / f'{identity}.key'),
                  'port': self.ready['port'], 'serverFingerprint': self.prepared['fingerprints']['coordinator']}
        if self.topology:
            name = self.topology['roles']['coordinator']['hostname']
            config.update({'host': name, 'serverName': server_name or name})
        if deadline_ms is not None:
            config.update({'deadlineMs': deadline_ms, 'expectedArtifactDigest': self.prepared['artifactDigest']})
        message = {'identity': identity, 'op': op, 'contextDigest': self.prepared['contextDigest'], 'epoch': self.ready['epoch']}
        if op == 'contribute':
            message['artifact'] = base64.b64encode(Path(self.prepared['artifactPath']).read_bytes()).decode()
        if op == 'release':
            message['releaseId'] = 'public-transport-delivery-v1'
        for suffix, value in (('.config.json', config), ('.message.json', message)):
            prefix.with_suffix(suffix).write_text(json.dumps(value))
        started = time.time()
        done = subprocess.run([*self.prefix(identity), sys.executable, str(HERE / 'role.py'), 'client', '--config', str(prefix.with_suffix('.config.json')),
                               '--message', str(prefix.with_suffix('.message.json')), '--report', str(prefix.with_suffix('.report.json'))],
                              capture_output=True, text=True, timeout=30)
        if done.returncode:
            # The recipient's own observation of an interrupted exchange: no response line arrived.
            observation = {'identity': identity, 'op': op, 'clientExitCode': done.returncode, 'response': None,
                           'clientError': done.stderr.strip().splitlines()[-1] if done.stderr.strip() else None, 'startedAt': started}
        else:
            report = json.loads(prefix.with_suffix('.report.json').read_text())
            response = report['response']
            observation = {'identity': identity, 'op': op, 'clientExitCode': 0, 'response': response, 'startedAt': started,
                           'clientPid': report['pid'], 'tls': report['tls']}
            for key in ('endpoint', 'localAddress', 'peerAddress', 'receipt', 'deadlineMs', 'requestSentMs', 'receivedMs', 'processing', 'closeError'):
                if key in report:
                    observation[key] = report[key]
            if op == 'release' and response and response.get('status') == 'passed':
                delivered = base64.b64decode(response['artifact'], validate=True)
                observation['receivedArtifactSha256'] = sha(delivered)
                observation['receivedArtifactBytes'] = len(delivered)
                del response['artifact']  # the bytes are public, but the digest is what the report needs
        self.calls.append(observation)
        return observation

    def prepare_round(self):
        for i in (1, 2, 3):
            assert self.invoke(f'participant-{i}', 'contribute')['response']['status'] == 'passed'
        for r in ('recipient-1', 'recipient-2'):
            assert self.invoke(r, 'ready')['response']['status'] == 'passed'

    def wait_fault(self, timeout=20):
        marker = Path(str(self.ready_path) + '.fault')
        for _ in range(int(timeout * 100)):
            if marker.exists():
                return json.loads(marker.read_text())
            time.sleep(.01)
        raise TimeoutError('coordinator did not reach its interruption point')

    def telemetry(self):
        try:
            return json.loads(self.report_path.read_text())
        except (FileNotFoundError, json.JSONDecodeError):
            return None

    def finish(self, kill=False):
        if kill:
            self.process.kill()
        else:
            self.process.terminate()
        self.process.wait(timeout=10)
        self.process.stderr.close()
        return {'pid': self.ready['pid'], 'epoch': self.ready['epoch'], 'exitCode': self.process.returncode,
                'termination': 'SIGKILL' if kill else 'SIGTERM', 'telemetry': self.telemetry(), 'recipientObservations': self.calls}


def dispatch_config(args, grants, min_lease=None):
    value = {'apiUrl': args.api_url, 'tokenFile': args.token_file, 'ledgerReleaseId': args.release_id, 'grants': grants, 'timeoutSeconds': 8}
    if args.api_ca:
        value['apiCa'] = args.api_ca
    if min_lease is not None:
        value['minLeaseMs'] = min_lease
    return value


def release_once(root, name, prepared, dispatch, recipient='recipient-1', fault=None, repeat=1):
    c = Coordinator(root, name, prepared, dispatch, fault)
    try:
        c.prepare_round()
        for _ in range(repeat):
            c.invoke(recipient, 'release')
    finally:
        result = c.finish(kill=False) if c.process.poll() is None else None
    return result


def interrupted(root, prepared, args, grants, stage, lease_seconds, deadline_ms=None):
    """Kill the coordinator at `stage`, restart it, retry inside the lease, then after it."""
    runs = []
    first = Coordinator(root, f'{stage}-killed', prepared, dispatch_config(args, grants), fault=stage)
    first.prepare_round()
    # The recipient is a separate process; for after-open it waits for a response that never arrives.
    proc_started = time.time()
    observation = {}

    def recipient():
        observation.update(first.invoke('recipient-1', 'release', deadline_ms))
    import threading
    thread = threading.Thread(target=recipient)
    thread.start()
    fault = first.wait_fault()
    if stage == 'after-send':
        thread.join(timeout=30)
    killed_at = time.time()
    runs.append({**first.finish(kill=True), 'fault': fault, 'killedAfterSeconds': killed_at - proc_started})
    thread.join(timeout=30)
    # Restarted coordinator within the lease: the prior attempt is still in flight, so nothing is sent.
    early = Coordinator(root, f'{stage}-restart-in-lease', prepared, dispatch_config(args, grants))
    early.prepare_round()
    early.invoke('recipient-1', 'release', deadline_ms)
    runs.append(early.finish())
    time.sleep(lease_seconds + 1.5)
    late = Coordinator(root, f'{stage}-restart-after-lease', prepared, dispatch_config(args, grants))
    late.prepare_round()
    late.invoke('recipient-1', 'release', deadline_ms)
    runs.append(late.finish())
    return runs


def deadline_case(root, prepared, args, grants, name, fault=None):
    """Recipient deadline expires while dispatch is delayed, then the recipient asks once more.

    deadline-delayed-open: the grant service answers open_attempt late (the caller delays it); deadline-late-send: the
    coordinator stalls (test fault) after its departure check and before sendall."""
    c = Coordinator(root, name, prepared, dispatch_config(args, grants), fault)
    try:
        c.prepare_round()
        c.invoke('recipient-1', 'release', args.deadline_ms)
        time.sleep(3)  # let the delayed attempt finish and record its outcome before the second request
        c.invoke('recipient-1', 'release', args.deadline_ms)
    finally:
        result = c.finish()
    return [result]


def endpoint_checks(root, prepared, args, grants):
    """Distinct-address checks: wrong verified name, wrong grant-service trust, then a normal delivery."""
    runs = []
    c = Coordinator(root, 'endpoint-checks', prepared, dispatch_config(args, grants))
    try:
        c.prepare_round()
        c.invoke('recipient-1', 'release', server_name=prepared['topology']['grantService']['hostname'])
        c.invoke('recipient-1', 'release', args.deadline_ms)
    finally:
        runs.append(c.finish())
    wrong = dict(vars(args), api_ca=str(Path(root) / 'keys' / 'ca.pem'))
    c = Coordinator(root, 'endpoint-wrong-api-trust', prepared, dispatch_config(argparse.Namespace(**wrong), grants))
    try:
        c.prepare_round()
        c.invoke('recipient-2', 'release', args.deadline_ms)
    finally:
        runs.append(c.finish())
    return runs


def scenario(args):
    root = Path(args.root)
    prepared = json.loads((root / 'prepared.json').read_text())
    grants = json.loads(args.grants)
    started = time.time()
    name = args.name
    if name == 'normal':
        runs = [release_once(root, name, prepared, dispatch_config(args, grants), repeat=2)]
    elif name == 'stale-lease':
        runs = [release_once(root, name, prepared, dispatch_config(args, grants, min_lease=args.min_lease))]
    elif name in ('wrong-binding', 'revoked-worker', 'unconfigured-recipient'):
        runs = [release_once(root, name, prepared, dispatch_config(args, grants))]
    elif name == 'send-error':
        # Injected: sendall raises once (test fault). Then an ordinary coordinator retries without waiting for a lease.
        runs = [release_once(root, 'send-error-injected', prepared, dispatch_config(args, grants), fault='send-raises'),
                release_once(root, 'send-error-retry', prepared, dispatch_config(args, grants))]
    elif name in ('after-open', 'after-send'):
        runs = interrupted(root, prepared, args, grants, name, args.lease_seconds, args.deadline_ms)
    elif name == 'deadline-delayed-open':
        runs = deadline_case(root, prepared, args, grants, name)
    elif name == 'deadline-late-send':
        runs = deadline_case(root, prepared, args, grants, name, fault='late-send')
    elif name == 'endpoint-checks':
        runs = endpoint_checks(root, prepared, args, grants)
    else:
        raise SystemExit('unknown scenario')
    deliveries = [o for run in runs for o in run['recipientObservations']
                  if o['op'] == 'release' and o.get('receivedArtifactSha256')]
    report = {'scenario': name, 'label': args.label, 'grants': grants, 'runs': runs,
              'physicalDeliveries': [{'coordinatorPid': run['pid'], 'coordinatorEpoch': run['epoch'], 'recipient': o['identity'],
                                      'artifactSha256': o['receivedArtifactSha256'], 'bytes': o['receivedArtifactBytes'],
                                      'dispatchAttempt': o['response'].get('dispatchAttempt')}
                                     for run in runs for o in run['recipientObservations']
                                     if o['op'] == 'release' and o.get('receivedArtifactSha256')],
              'deliveryCount': len(deliveries), 'wallSeconds': time.time() - started,
              'topology': {'hosts': 1, 'hostname': socket.gethostname(), 'separateProcesses': True,
                           'networkNamespaces': None if 'topology' not in prepared else
                           {role: spec['namespace'] for role, spec in prepared['topology']['roles'].items()},
                           'coordinatorProcesses': len(runs),
                           'clientProcesses': sum(len(run['recipientObservations']) for run in runs)},
              'runtime': {'python': platform.python_version(), 'ssl': ssl.OPENSSL_VERSION, 'platform': platform.platform()}}
    Path(args.out).write_text(json.dumps(report, indent=2))
    print(json.dumps({'scenario': name, 'deliveryCount': report['deliveryCount']}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    p = sub.add_parser('prepare')
    p.add_argument('--root', type=Path, required=True)
    p.add_argument('--artifact', type=Path, required=True)
    p.add_argument('--topology', type=Path, help='topology.json from topology.py setup')
    s = sub.add_parser('scenario')
    s.add_argument('--root', required=True)
    s.add_argument('--name', required=True)
    s.add_argument('--label', default='')
    s.add_argument('--api-url', required=True)
    s.add_argument('--token-file', required=True)
    s.add_argument('--release-id', required=True)
    s.add_argument('--grants', required=True, help='JSON {recipientRole: grantId}')
    s.add_argument('--lease-seconds', type=float, default=3)
    s.add_argument('--min-lease', type=int, default=None)
    s.add_argument('--api-ca', default=None, help='private CA bundle for the HTTPS grant service')
    s.add_argument('--deadline-ms', type=int, default=None, help='recipient deadline for release requests')
    s.add_argument('--out', required=True)
    args = parser.parse_args()
    if args.command == 'prepare':
        topology = json.loads(args.topology.read_text()) if args.topology else None
        print(json.dumps(prepare(args.root, args.artifact, topology)['bindings']['recipient-1']))
    else:
        scenario(args)


if __name__ == '__main__':
    main()
