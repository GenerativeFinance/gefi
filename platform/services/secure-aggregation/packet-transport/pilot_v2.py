"""Opt-in upstream HPKE candidate over existing mTLS bridges on a trusted host.

Processes and role key directories are separate; UID, kernel and filesystem are
shared. This is synthetic integration, not hostile-code isolation or production
privacy. Only public receipts, frame digests and byte/resource observations leave
the private temporary runtime. The accepted numeric verifier pin is unchanged.
"""
import argparse
import atexit
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import time

import bridge
import pilot as legacy
from build_v2 import PROFILE, PREFLIGHT_PROFILE, PREFLIGHT_PATCH, REVISION, sha


def available_port():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


class Pilot(legacy.Pilot):
    isolated_users = False
    def __init__(self, bins, root, case):
        self.case, self.root, self.bin = case, root, bins
        self.logs = root/'logs'; self.logs.mkdir(mode=0o700)
        self.procs, self.timings, self.observation_files = {}, {}, {}
        self.begin, self.steps, self.revoked = time.monotonic(), [], set()
        self.operator = root/'operator'; self.operator.mkdir(mode=0o700)
        self.master = self.operator/'setup'
        self.run_root(str(bins/'fzkml-run'), 'setup', '--setup', str(self.master), '--validity', '3600')
        self.manifest = json.loads((self.master/'manifest.json').read_text())
        self.hello_keys = self.trusted_hello_keys()
        self.fingerprints = legacy.certificates(self.operator/'tls')
        self.ports = {r: available_port() for r in legacy.SERVERS}
        if len(set(self.ports.values())) != len(self.ports):
            raise RuntimeError('ephemeral port collision; retry a fresh fixture')
        self.uids = {r: (os.getuid(), os.getgid()) for r in legacy.ROLE_HOSTS}
        self.dirs = {r: self.role_dir(r) for r in legacy.ROLE_HOSTS}
        self.ledger = self.dirs['authority']/'ledger.sqlite'
        self.publish = self.dirs['authority']/'published'; self.publish.mkdir(mode=0o700)
        self.run_root(str(bins/'fzkml-run'), 'start', '--setup', str(self.master), '--ledger', str(self.ledger))
        self.operator_sockets = self.operator/'sockets'; self.operator_sockets.mkdir(mode=0o700)
        self.operator_setup = self.operator/'operator-setup'
        self.copy_setup(self.operator_setup, ('operator',))

    def copy_setup(self, dest, roles, owner=None):
        dest.mkdir(mode=0o700)
        for name in ('manifest.json', 'genesis.json', 'anchors.json'):
            shutil.copy2(self.master/name, dest/name)
        for folder in ('credentials', 'enrollments', 'proof-keys'):
            shutil.copytree(self.master/folder, dest/folder)
        (dest/'keys').mkdir(mode=0o700)
        for role in roles:
            names = [role+'.key'] + ([role+'-encryption.key'] if role in legacy.RECIPIENTS else [])
            for name in names:
                shutil.copy2(self.master/'keys'/name, dest/'keys'/name)
        if owner is not None and self.isolated_users:
            for path in (dest, *dest.rglob('*')): os.chown(path, *owner)

    def role_dir(self, role):
        home = self.root/role; home.mkdir(mode=0o700)
        self.copy_setup(home/'setup', (role,))
        (home/'sockets').mkdir(mode=0o700)
        tls = home/'tls'; tls.mkdir(mode=0o700)
        for name in ('ca.pem', role+'.pem', role+'.key'):
            shutil.copy2(self.operator/'tls'/name, tls/name)
        return home

    def as_role(self, role, *argv):
        return list(argv)

    def bridge_config(self, role, sockets, tls, observations):
        config = super().bridge_config(role, sockets, tls, observations)
        config['packetProfile'] = 'fzkml-hpke-v1'
        for peer, value in config['peers'].items():
            value.update(address='127.0.0.1', port=self.ports[peer])
        if config['listen']:
            config['listen'].update(address='127.0.0.1', port=self.ports[role])
        return config

    def start_bridge(self, role):
        home = self.operator if role == 'operator' else self.dirs[role]
        sockets = self.operator_sockets if role == 'operator' else home/'sockets'
        tls = self.operator/'tls' if role == 'operator' else home/'tls'
        observations = home/'bridge.jsonl'; observations.touch(mode=0o600)
        config = home/'bridge.json'
        config.write_text(json.dumps(self.bridge_config(role, sockets, tls, observations)))
        self.observation_files[role] = observations
        proc = self.start('bridge-'+role, role, [sys.executable, str(legacy.HERE/'bridge.py'), '--config', str(config)])
        end = time.monotonic()+15
        while True:
            ready = all((sockets/(p+'.sock')).exists() for p in bridge.DIALS.get(role, ()))
            if ready and role in legacy.SERVERS:
                # A bounded TCP readiness probe carries no upstream frame; its
                # TLS refusal is retained and not counted as a role delivery.
                try:
                    with socket.create_connection(('127.0.0.1', self.ports[role]), timeout=.1):
                        pass
                except OSError:
                    ready = False
            if ready: return proc
            if proc.poll() is not None or time.monotonic() > end:
                raise RuntimeError('bridge startup unavailable')
            time.sleep(.02)

    def trigger(self):
        (self.dirs['coordinator']/'sockets/release.go').write_bytes(b'go')

    def start_coordinator(self, name='coordinator'):
        self.active_coordinator = super().start_coordinator(name)
        return self.active_coordinator

    def cache(self, index):
        path = self.dirs[f'client-{index}']/f'sockets/client-retry/client-{index}/material.json'
        value = json.loads(path.read_text())['value']
        frames = [bytes(f) for f in value['frames']]
        if any(len(f) != 115 or f[:2] != bytes((1, i+1)) for i, f in enumerate(frames)):
            raise RuntimeError('candidate did not produce expected upstream HPKE frames')
        return {'materialSha256': sha(path), 'frameBytes': [len(f) for f in frames],
                'frameSha256': [hashlib.sha256(f).hexdigest() for f in frames]}

    def key_placement(self):
        return all({p.name for p in (home/'setup/keys').iterdir()} ==
                   {role+'.key', *([role+'-encryption.key'] if role in legacy.RECIPIENTS else [])}
                   for role, home in self.dirs.items())

    def accounting(self):
        return json.loads(self.run_root(str(self.bin/'fzkml-run'), 'accounting-rows',
                                       '--setup', str(self.master), '--ledger', str(self.ledger)))

    def receipt(self):
        # Export copies are ephemeral operator material, not durable role state.
        ops = self.operator/'receipt-setup'
        if ops.exists(): shutil.rmtree(ops)
        return super().receipt()


class LinuxPilot(Pilot):
    """Same upstream codec with the existing Unix-user/netns isolation."""
    __init__ = legacy.Pilot.__init__
    as_role = legacy.Pilot.as_role
    role_dir = legacy.Pilot.role_dir
    start_bridge = legacy.Pilot.start_bridge
    trigger = legacy.Pilot.trigger
    isolated_users = True

    def bridge_config(self, role, sockets, tls, observations):
        config = legacy.Pilot.bridge_config(self, role, sockets, tls, observations)
        config['packetProfile'] = 'fzkml-hpke-v1'
        return config


def reject_changed_setup(pilot, name):
    legacy.full_roles(pilot)
    changed = pilot.dirs['client-1']/'changed'
    shutil.copytree(pilot.dirs['client-1']/'setup', changed)
    path = changed/'manifest.json'; manifest = json.loads(path.read_text())
    if name == 'changed-context': manifest['context']['round'] += 1
    else: manifest['context']['recipients'].reverse()
    path.write_text(json.dumps(manifest))
    if isinstance(pilot, LinuxPilot):
        for file in (changed, *changed.rglob('*')): os.chown(file, *pilot.uids['client-1'])
    bad = pilot.run_client(1, name='client-1-changed', setup=changed)
    controls = {str(i): pilot.run_client(i) for i in (2, 3)}
    cancelled = pilot.operator_request('cancel')
    return {'passed': bad['exit'] != 0 and all(c['exit'] == 0 for c in controls.values())
            and cancelled.get('phase') == 'aborted' and legacy.released(pilot) is None,
            'changedClient': bad, 'validControls': controls,
            'rejectionBoundary': 'upstream_manifest_context_before_participant_delivery', 'cancel': cancelled}


def reject_recipient_key(pilot):
    pilot.start_bridges(); pilot.start_authority()
    for i in (1, 3): pilot.start_recipient(i)
    pilot.start_coordinator()
    target = pilot.dirs['recipient-2']/'setup/keys/recipient-2-encryption.key'
    shutil.copy2(pilot.master/'keys/recipient-3-encryption.key', target)
    if isinstance(pilot, LinuxPilot): os.chown(target, *pilot.uids['recipient-2'])
    process = pilot.start('recipient-2-invalid-key', 'recipient-2', pilot.fzkml('recipient-2', 'recipient', '--index', '2', '--durable'))
    code = process.wait()
    clients = {str(i): pilot.run_client(i) for i in (1, 2, 3)}
    cancelled = pilot.operator_request('cancel')
    return {'passed': code != 0 and all(c['exit'] != 0 for c in clients.values())
            and legacy.released(pilot) is None and cancelled.get('phase') == 'aborted',
            'recipientExit': code, 'clients': clients, 'cancel': cancelled,
            'rejectionBoundary': 'upstream_recipient_key_role_and_manifest_binding_before_listen'}


def reject_transport_identity(pilot):
    legacy.full_roles(pilot)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    context.minimum_version = ssl.TLSVersion.TLSv1_3
    tls = pilot.operator/'tls'
    context.load_verify_locations(tls/'ca.pem')
    context.load_cert_chain(tls/'client-2.pem', tls/'client-2.key')
    body = json.dumps({'type': 'hello', 'hello': {'role': 'client',
                      'key': list(bytes.fromhex(pilot.hello_keys['client-1']))}}, separators=(',', ':')).encode()
    address = legacy.address('coordinator') if isinstance(pilot, LinuxPilot) else '127.0.0.1'
    port = legacy.PORT if isinstance(pilot, LinuxPilot) else pilot.ports['coordinator']
    with socket.create_connection((address, port), timeout=5) as raw:
        with context.wrap_socket(raw, server_hostname=legacy.hostname('coordinator')) as stream:
            stream.sendall(len(body).to_bytes(4, 'big')+body)
            try: stream.recv(1)
            except OSError: pass
    end = time.monotonic()+3
    while time.monotonic() < end and not any(r.get('outcome') == 'hello-identity-mismatch' for r in pilot.observations()):
        time.sleep(.02)
    rejected = any(r.get('outcome') == 'hello-identity-mismatch' for r in pilot.observations())
    cancelled = pilot.operator_request('cancel')
    return {'passed': rejected and cancelled.get('phase') == 'aborted',
            'rejectionBoundary': 'bridge_tls_role_to_enrolled_hello_key', 'cancel': cancelled}



PROBE = r"""
import json, socket, ssl, sys
spec = json.loads(sys.argv[1])
context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
context.minimum_version = ssl.TLSVersion.TLSv1_3
context.verify_flags |= ssl.VERIFY_X509_STRICT
context.load_verify_locations(spec['ca'])
context.load_cert_chain(spec['cert'], spec['key'])
out = {}
try:
    with socket.create_connection((spec['address'], spec['port']), timeout=5) as raw:
        with context.wrap_socket(raw, server_hostname=spec['hostname']) as tls:
            out['clientTLS'] = tls.version()
            tls.settimeout(5)
            tls.sendall(len(b'{}').to_bytes(4, 'big') + b'{}')
            out['reply'] = len(tls.recv(64))
except (OSError, ssl.SSLError) as error:
    out['clientError'] = type(error).__name__
print(json.dumps(out))
"""


def issue_probe_certificates(pilot, directory):
    """Client certificates signed by the real CA (or a foreign one) that differ from client-1's only as named."""
    tls = pilot.operator/'tls'
    def run(*args): legacy.sh('openssl', *args, cwd=directory, timeout=20)
    base = ('basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n'
            f'subjectAltName=DNS:{legacy.hostname("client-1")},IP:{legacy.address("client-1")}\n')
    variants = {'missing-aki': 'extendedKeyUsage=clientAuth\nauthorityKeyIdentifier=none\n',
                'wrong-purpose': 'extendedKeyUsage=serverAuth\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid:always\n'}
    for name, extra in variants.items():
        (directory/f'{name}.ext').write_text(base+extra)
        run('x509', '-req', '-in', str(tls/'client-1.csr'), '-CA', str(tls/'ca.pem'), '-CAkey', str(tls/'ca.key'),
            '-CAserial', str(tls/'ca.srl'), '-out', f'{name}.pem', '-days', '1', '-sha256', '-extfile', f'{name}.ext')
        shutil.copy2(tls/'client-1.key', directory/f'{name}.key')
    foreign = directory/'foreign'
    legacy.certificates(foreign)
    for suffix in ('pem', 'key'):
        shutil.copy2(foreign/f'client-1.{suffix}', directory/f'foreign-ca.{suffix}')
    shutil.rmtree(foreign)
    shutil.copy2(tls/'ca.pem', directory/'ca.pem')
    for path in directory.glob('*.key'): os.chmod(path, 0o600)


def reject_nonstrict_chain(pilot):
    """From client-1's own user and namespace, dial recipient-1's listener with certificates the strict bridge must
    refuse during the handshake, then with client-1's enrolled certificate as the control."""
    legacy.full_roles(pilot)
    directory = pilot.dirs['client-1']/'strict-probe'; directory.mkdir(mode=0o700)
    issue_probe_certificates(pilot, directory)
    if isinstance(pilot, LinuxPilot):
        for path in (directory, *directory.rglob('*')): os.chown(path, *pilot.uids['client-1'])
    target = 'recipient-1'
    linux = isinstance(pilot, LinuxPilot)
    endpoint = {'address': legacy.address(target) if linux else '127.0.0.1',
                'port': legacy.PORT if linux else pilot.ports[target], 'hostname': legacy.hostname(target)}
    own = pilot.dirs['client-1']/'tls'
    probes = {'missing-aki': directory, 'wrong-purpose': directory, 'foreign-ca': directory, 'enrolled-control': None}
    results = {}
    for name, folder in probes.items():
        cert = (folder/f'{name}.pem', folder/f'{name}.key') if folder else (own/'client-1.pem', own/'client-1.key')
        spec = {**endpoint, 'ca': str(own/'ca.pem'), 'cert': str(cert[0]), 'key': str(cert[1])}
        seen = [r for r in pilot.observations() if r['direction'] == 'inbound' and r['role'] == target]
        run = legacy.sh(*pilot.as_role('client-1', sys.executable, '-I', '-c', PROBE, json.dumps(spec)), check=False)
        end = time.monotonic()+5
        while time.monotonic() < end:
            fresh = [r for r in pilot.observations() if r['direction'] == 'inbound' and r['role'] == target][len(seen):]
            if fresh: break
            time.sleep(.02)
        results[name] = {'client': json.loads(run.stdout) if run.returncode == 0 else {'error': run.stderr[-300:]},
                         'listener': [{k: r.get(k) for k in ('edge', 'outcome', 'error', 'detail', 'from', 'tls',
                                                             'sentBytes', 'receivedBytes')} for r in fresh]}
    cancelled = pilot.operator_request('cancel')
    shutil.rmtree(directory)
    def refused(name):
        listener = results[name]['listener']
        return (len(listener) == 1 and listener[0]['outcome'] == 'tls-refused'
                and not listener[0].get('sentBytes') and not listener[0].get('receivedBytes'))
    control = results['enrolled-control']['listener']
    expected_from = legacy.address('client-1') if linux else '127.0.0.1'
    return {'passed': (all(refused(n) for n in ('missing-aki', 'wrong-purpose', 'foreign-ca'))
                       and 'authority key identifier' in (results['missing-aki']['listener'][0].get('detail') or '').lower()
                       and len(control) == 1 and control[0]['edge'] == 'client-1->'+target
                       and control[0]['tls'] == 'TLSv1.3' and control[0]['outcome'] not in ('tls-refused', 'spliced')
                       and all(r['from'] == expected_from for v in results.values() for r in v['listener'])
                       and cancelled.get('phase') == 'aborted' and legacy.released(pilot) is None),
            'probes': results, 'dialedFrom': 'client-1', 'target': target,
            'rejectionBoundary': 'listener_bridge_strict_tls_handshake', 'cancel': cancelled}


ROGUE = r"""
import json, socket, ssl, sys
spec = json.loads(sys.argv[1])
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.minimum_version = ssl.TLSVersion.TLSv1_3
context.verify_mode = ssl.CERT_OPTIONAL
context.load_verify_locations(spec['ca'])
context.load_cert_chain(spec['cert'], spec['key'])
listener = socket.socket()
listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
listener.bind((spec['address'], spec['port'])); listener.listen(1); listener.settimeout(15)
print('ready', flush=True)
out = {'received': 0}
try:
    raw, _ = listener.accept()
    try:
        with context.wrap_socket(raw, server_side=True) as tls:
            out['serverTLS'] = tls.version()
            tls.settimeout(3)
            try:
                while True:
                    data = tls.recv(4096)
                    if not data: break
                    out['received'] += len(data)
            except (OSError, ssl.SSLError):
                pass
    except (OSError, ssl.SSLError) as error:
        out['handshakeError'] = type(error).__name__
except OSError as error:
    out['acceptError'] = type(error).__name__
print(json.dumps(out), flush=True)
"""

DIAL = r"""
import json, socket, sys
s = socket.socket(socket.AF_UNIX)
s.connect(sys.argv[1]); s.sendall(b'strict-server-probe\n')
s.settimeout(5)
try:
    data = s.recv(64)
except OSError:
    data = b''
print(json.dumps({'reply': len(data)}))
"""


def reject_nonstrict_server(pilot):
    """Replace recipient-1's listener bridge by a listener inside recipient-1's own user and namespace that presents a
    server certificate the strict client bridge must refuse; drive client-1's real outbound bridge to dial it."""
    legacy.full_roles(pilot)
    target = 'recipient-1'
    linux = isinstance(pilot, LinuxPilot)
    tls = pilot.operator/'tls'
    directory = pilot.dirs[target]/'strict-server-probe'; directory.mkdir(mode=0o700)
    def run(*args): legacy.sh('openssl', *args, cwd=directory, timeout=20)
    san = f'subjectAltName=DNS:{legacy.hostname(target)},IP:{legacy.address(target)}\n'
    variants = {'missing-aki': 'extendedKeyUsage=serverAuth\nauthorityKeyIdentifier=none\n' + san,
                'wrong-name': ('extendedKeyUsage=serverAuth\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid:always\n'
                               f'subjectAltName=DNS:wrong.{legacy.DOMAIN}\n')}
    for name, extra in variants.items():
        (directory/f'{name}.ext').write_text('basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n' + extra)
        run('x509', '-req', '-in', str(tls/f'{target}.csr'), '-CA', str(tls/'ca.pem'), '-CAkey', str(tls/'ca.key'),
            '-CAserial', str(tls/'ca.srl'), '-out', f'{name}.pem', '-days', '1', '-sha256', '-extfile', f'{name}.ext')
        shutil.copy2(tls/f'{target}.key', directory/f'{name}.key')
    shutil.copy2(tls/f'{target}.pem', directory/'enrolled-control.pem')
    shutil.copy2(tls/f'{target}.key', directory/'enrolled-control.key')
    shutil.copy2(tls/'ca.pem', directory/'ca.pem')
    for path in directory.glob('*.key'): os.chmod(path, 0o600)
    if linux:
        for path in (directory, *directory.rglob('*')): os.chown(path, *pilot.uids[target])
    pilot.procs[f'bridge-{target}'].kill()
    pilot.mark(f'killed bridge-{target} for strict server probe')
    endpoint = {'address': legacy.address(target) if linux else '127.0.0.1',
                'port': legacy.PORT if linux else pilot.ports[target]}
    local = pilot.dirs['client-1']/'sockets'/f'{target}.sock'
    results = {}
    for name in ('missing-aki', 'wrong-name', 'enrolled-control'):
        spec = {**endpoint, 'ca': str(directory/'ca.pem'), 'cert': str(directory/f'{name}.pem'),
                'key': str(directory/f'{name}.key')}
        rogue = subprocess.Popen(pilot.as_role(target, sys.executable, '-I', '-c', ROGUE, json.dumps(spec)),
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        if rogue.stdout.readline().strip() != 'ready':
            rogue.kill(); raise RuntimeError(f'rogue listener did not start: {rogue.stderr.read()[-300:]}')
        seen = [r for r in pilot.observations() if r['direction'] == 'outbound' and r['edge'] == f'client-1->{target}']
        dial = legacy.sh(*pilot.as_role('client-1', sys.executable, '-I', '-c', DIAL, str(local)), check=False)
        try:
            out, err = rogue.communicate(timeout=30)
        except subprocess.TimeoutExpired:
            rogue.kill(); out, err = rogue.communicate()
        end = time.monotonic()+5
        while time.monotonic() < end:
            fresh = [r for r in pilot.observations() if r['direction'] == 'outbound'
                     and r['edge'] == f'client-1->{target}'][len(seen):]
            if fresh: break
            time.sleep(.02)
        results[name] = {'listener': json.loads(out.strip().splitlines()[-1]) if out.strip() else {'error': err[-300:]},
                         'dialer': json.loads(dial.stdout) if dial.returncode == 0 else {'error': dial.stderr[-300:]},
                         'clientBridge': [{k: r.get(k) for k in ('edge', 'outcome', 'error', 'detail', 'tls', 'sentBytes')}
                                          for r in fresh]}
    cancelled = pilot.operator_request('cancel')
    shutil.rmtree(directory)
    def refused(name, reason):
        bridge_records, listener = results[name]['clientBridge'], results[name]['listener']
        return (len(bridge_records) == 1 and bridge_records[0]['outcome'] == 'dial-failed'
                and reason in (bridge_records[0].get('detail') or '').lower()
                and listener.get('received') == 0 and 'serverTLS' not in listener)
    control = results['enrolled-control']
    return {'passed': (refused('missing-aki', 'authority key identifier')
                       and refused('wrong-name', 'hostname mismatch')
                       and len(control['clientBridge']) == 1 and control['clientBridge'][0]['outcome'] == 'spliced'
                       and control['clientBridge'][0]['tls'] == 'TLSv1.3'
                       and control['listener'].get('received', 0) > 0
                       and cancelled.get('phase') == 'aborted' and legacy.released(pilot) is None),
            'probes': results, 'dialer': 'client-1 outbound bridge', 'listenerRole': target,
            'rejectionBoundary': 'dialing_bridge_strict_tls_handshake', 'cancel': cancelled}


def reject_revocation(pilot, name):
    if name == 'revoked-transport':
        return legacy.case_revoked_participant(pilot)
    legacy.full_roles(pilot)
    count = 3 if name == 'revoked-before-freeze' else 2
    clients = {str(i): pilot.run_client(i) for i in range(1, count+1)}
    if not all(c['exit'] == 0 for c in clients.values()):
        raise RuntimeError('valid revocation controls failed')
    admissions = pilot.submissions()
    # This candidate has an operator CLI, not GeFi's identity API. Reap the
    # authority before acquiring its fenced writer, then restart the real role.
    pilot.kill_role('authority', 'authority')
    revocation = json.loads(pilot.run_root(str(pilot.bin/'fzkml-run'), 'revoke',
                            '--setup', str(pilot.master), '--ledger', str(pilot.ledger), '--index', '3'))
    pilot.start_authority(name='authority-after-revocation')
    result = {'clients': clients, 'operatorRevocation': revocation,
              'admissionsBeforeRevocation': admissions,
              'admissionsAfterRevocation': pilot.submissions()}
    if name == 'revoked-before-admission':
        result['revokedClient'] = pilot.run_client(3)
        inbound = [r for r in pilot.edges() if r['observedBy'] == 'inbound'
                   and r['edge'].startswith('client-3->recipient-')]
        result['recipientFramesFromRevoked'] = sum(r['frameMarkerSent'] or r['frameMarkerReceived'] for r in inbound)
        refused = result['revokedClient']['exit'] != 0 and result['recipientFramesFromRevoked'] == 0
        result['requiredRejectionBoundary'] = 'native_authority_credential_revocation_before_packet_delivery'
        result['observedRejectionBoundary'] = ('native_authority_submission_after_packet_delivery'
                    if result['recipientFramesFromRevoked'] else 'native_authority_before_packet_delivery')
    else:
        pilot.trigger()
        result['coordinatorExit'] = pilot.active_coordinator.wait()
        refused = result['coordinatorExit'] != 0
        result['rejectionBoundary'] = 'native_authority_revocation_before_freeze'
    result['statusBeforeCancel'] = pilot.operator_request('status')
    result['cancel'] = pilot.operator_request('cancel')
    result['accountingAfter'] = pilot.accounting()
    result['passed'] = (refused and legacy.released(pilot) is None
                        and result['admissionsBeforeRevocation']['submissions']
                        == result['admissionsAfterRevocation']['submissions']
                        and result['cancel']['phase'] == 'aborted'
                        and result['cancel']['disclosure_class'] == 'none')
    return result


def exercise(pilot, name):
    if name.startswith('revoked-'): return reject_revocation(pilot, name)
    if name in ('changed-context', 'changed-roster'): return reject_changed_setup(pilot, name)
    if name == 'wrong-recipient-key': return reject_recipient_key(pilot)
    if name == 'transport-identity': return reject_transport_identity(pilot)
    if name == 'strict-chain-refusal': return reject_nonstrict_chain(pilot)
    if name == 'strict-server-refusal': return reject_nonstrict_server(pilot)
    record = {}
    recipients = (1,) if name == 'insufficient-recipients' else (1, 2, 3)
    legacy.full_roles(pilot, recipients)
    count = 2 if name in ('participant-dropout', 'coordinator-restart', 'duplicate-delivery') else 3
    record['clients'] = {str(i): pilot.run_client(i) for i in range(1, count+1)}
    if not all(x['exit'] == 0 for x in record['clients'].values()) and name != 'insufficient-recipients':
        raise RuntimeError('genuine client failed')
    caches = {str(i): pilot.cache(i) for i in range(1, count+1)}
    record['sealedMaterial'] = caches
    if name in ('participant-dropout', 'insufficient-recipients'):
        record['cancel'] = pilot.operator_request('cancel')
        record['passed'] = (record['cancel'].get('phase') == 'aborted' and legacy.released(pilot) is None
                            and (name != 'insufficient-recipients'
                                 or all(c['exit'] != 0 for c in record['clients'].values())))
        return record
    before_recovery = pilot.accounting()
    if name == 'coordinator-restart':
        record['admissionsBeforeRestart'] = pilot.submissions()
        pilot.kill_role('coordinator', 'coordinator'); pilot.start_coordinator(name='coordinator-restarted')
        record['admissionsAfterRestart'] = pilot.submissions()
        record['retry'] = {str(i): pilot.run_client(i, name=f'client-{i}-retry') for i in (1, 2)}
        record['cacheUnchanged'] = all(pilot.cache(i) == caches[str(i)] for i in (1, 2))
        record['clients']['3'] = pilot.run_client(3)
        record['admissionsRetained'] = (record['admissionsBeforeRestart']['submissions']
                                        == record['admissionsAfterRestart']['submissions'])
    if name == 'duplicate-delivery':
        record['retry'] = {'1': pilot.run_client(1, name='client-1-retry')}
        record['cacheUnchanged'] = pilot.cache(1) == caches['1']
        record['clients']['3'] = pilot.run_client(3)
    if name == 'recipient-dropout': pilot.procs['recipient-3'].kill()
    if name == 'threshold-failure':
        for role in ('recipient-2', 'recipient-3'): pilot.procs[role].kill()
    if name == 'recipient-restart':
        pilot.kill_role('recipient-2', 'recipient-2'); pilot.start_recipient(2, name='recipient-2-restarted')
    if name == 'authority-restart':
        pilot.kill_role('authority', 'authority'); pilot.start_authority(name='authority-restarted')
    # Keep the old process in history, but wait for the current coordinator.
    # Waiting on the killed predecessor would race receipt export and cleanup.
    before = pilot.operator_request('status')
    record['statusBeforeTrigger'] = {k: before.get(k) for k in ('phase', 'disclosure_class', 'release')}
    pilot.trigger()
    record['coordinatorExit'] = pilot.active_coordinator.wait()
    result = legacy.released(pilot)
    expected = legacy.reference_release()
    record['independentReference'] = expected
    record['released'] = ({k: result[k] for k in ('weighted_sum', 'denominator', 'model')} if result else None)
    record['matchesReference'] = bool(result) and all(result[k] == expected[k] for k in ('weighted_sum', 'denominator', 'model'))
    record['statusAfter'] = pilot.operator_request('status')
    if name == 'threshold-failure':
        record['rowsBeforeCancel'] = pilot.accounting()
        record['cancel'] = pilot.operator_request('cancel')
        record['rowsAfterCancel'] = pilot.accounting()
        record['passed'] = (result is None and record['coordinatorExit'] != 0
                            and record['cancel'].get('phase') == 'aborted'
                            and record['cancel'].get('disclosure_class') == 'possibly-exposed-clean-sum'
                            and bool(record['rowsBeforeCancel']['rows'])
                            and all(row in record['rowsAfterCancel']['rows']
                                    for row in record['rowsBeforeCancel']['rows']))
    else:
        record['receipt'] = pilot.receipt()
        record['passed'] = (record['matchesReference'] and record['coordinatorExit'] == 0
                            and all(c['exit'] == 0 for c in record['clients'].values())
                            and record['statusBeforeTrigger']['disclosure_class'] == 'none'
                            and record['statusAfter']['phase'] == 'released'
                            and record['receipt']['verifierExit'] == 0
                            and record.get('cacheUnchanged', True)
                            and record.get('admissionsRetained', True)
                            and all(x['exit'] == 0 for x in record.get('retry', {}).values()))
    record['accountingBeforeRecovery'] = before_recovery
    record['accountingAfter'] = pilot.accounting()
    if name == 'postrelease-restart':
        previous_rows = record['accountingAfter']
        previous_receipt = record['receipt']['receiptSha256']
        pilot.kill_role('authority', 'authority'); pilot.start_authority(name='authority-released-restart')
        record['accountingAfterReleasedRestart'] = pilot.accounting()
        record['receiptAfterReleasedRestart'] = pilot.receipt()
        record['passed'] = (record['passed'] and record['accountingAfterReleasedRestart'] == previous_rows
                            and record['receiptAfterReleasedRestart']['receiptSha256'] == previous_receipt
                            and record['receiptAfterReleasedRestart']['verifierExit'] == 0)
    return record


CASES = ('release', 'recipient-dropout', 'insufficient-recipients', 'participant-dropout',
         'threshold-failure', 'duplicate-delivery', 'recipient-restart', 'authority-restart', 'coordinator-restart',
         'changed-context', 'changed-roster', 'wrong-recipient-key', 'transport-identity', 'strict-chain-refusal',
         'strict-server-refusal',
         'postrelease-restart', 'revoked-transport',
         'revoked-before-admission', 'revoked-before-freeze')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bin', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--allow-unreviewed-upstream', action='store_true')
    parser.add_argument('--native-profile', choices=(PROFILE, PREFLIGHT_PROFILE), default=PROFILE)
    parser.add_argument('--case', choices=CASES, action='append')
    parser.add_argument('--topology', choices=('trusted-processes', 'linux-users-netns'), default='trusted-processes')
    args = parser.parse_args()
    if not args.allow_unreviewed_upstream: parser.error('explicit candidate opt-in required')
    if args.topology == 'linux-users-netns' and (sys.platform != 'linux' or os.geteuid() != 0):
        parser.error('required Linux/root isolation unavailable; no topology fallback')
    source_revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip()
    sources = [legacy.HERE/n for n in ('pilot_v2.py', 'pilot.py', 'bridge.py', 'build_v2.py')]
    if args.native_profile == PREFLIGHT_PROFILE: sources.append(PREFLIGHT_PATCH)
    if subprocess.check_output(['git', 'status', '--porcelain', '--', *map(str, sources)], text=True).strip():
        parser.error('commit integration source before retaining candidate evidence')
    source_hashes = {p.name: sha(p) for p in sources}
    try:
        bins = args.bin.resolve(strict=True)
        provenance = json.loads((bins/'provenance.json').read_text())
        if provenance['revision'] != REVISION or provenance['profile'] != args.native_profile:
            raise ValueError('candidate identity mismatch')
        if args.native_profile == PREFLIGHT_PROFILE and provenance.get('overlaySha256') != sha(PREFLIGHT_PATCH):
            raise ValueError('credential preflight overlay identity mismatch')
        for name in ('fzkml-run', 'fzkml-verify'):
            if sha(bins/name) != provenance['binarySha256'][name]: raise ValueError('binary substitution')
    except (OSError, ValueError, KeyError):
        parser.error('required exact native candidate unavailable; no skips or fallback')
    args.out.mkdir(parents=True, exist_ok=False)
    if args.topology == 'linux-users-netns':
        atexit.register(legacy.topology_down)
        legacy.topology_up()
    results = []
    for name in args.case or CASES:
        with tempfile.TemporaryDirectory(prefix='gv2-') as temp:
            pilot = None
            try:
                root = Path(temp)
                if args.topology == 'linux-users-netns':
                    root.chmod(0o711)
                    root = root/'runtime'
                pilot = (LinuxPilot if args.topology == 'linux-users-netns' else Pilot)(bins, root, name)
                result = exercise(pilot, name)
            except Exception as error:
                result = {'passed': False, 'error': type(error).__name__+': '+str(error)[:300]}
            finally:
                if pilot: pilot.stop()
            if pilot:
                edges = pilot.edges()
                forbidden = [e['edge'] for e in edges if (e['frameMarkerSent'] or e['frameMarkerReceived'])
                             and not (e['edge'].startswith('client-') and '->recipient-' in e['edge'])]
                result.update(edges=edges, onlyOwnRoleKeysPlaced=pilot.key_placement(),
                              forbiddenPacketEdges=forbidden,
                              processes=[{**p.report(), 'rssUnits': 'bytes' if sys.platform == 'darwin' else 'KiB'}
                                         for p in pilot.procs.values()])
                result['passed'] = result['passed'] and not forbidden and result['onlyOwnRoleKeysPlaced']
                case_dir = args.out/name; case_dir.mkdir()
                for log in pilot.logs.glob('*.log'):
                    shutil.copy2(log, case_dir/log.name)
                if (pilot.operator/'receipt.json').exists():
                    shutil.copy2(pilot.operator/'receipt.json', case_dir/'receipt.json')
                    shutil.copy2(pilot.master/'anchors.json', case_dir/'anchors.json')
            result['case'] = name; results.append(result)
            (args.out/'progress.json').write_text(json.dumps(results, indent=2)+'\n')
    passed = all(r['passed'] for r in results)
    if any(sha(p) != source_hashes[p.name] for p in sources): passed = False
    if args.topology == 'linux-users-netns': legacy.topology_down()
    report = {'profile': args.native_profile, 'upstreamRevision': REVISION,
              'sourceRevision': source_revision, 'sourceSha256': source_hashes,
              'status': 'passed' if passed else 'failed', 'cases': results, 'skipped': 0,
              'runtime': {'python': platform.python_version(), 'platform': platform.platform()},
              'topology': {'profile': args.topology, 'separateRoleProcesses': True, 'oneTrustedHost': True,
                           'sameUid': args.topology == 'trusted-processes',
                           'unixUserOrNetworkNamespaceIsolation': args.topology == 'linux-users-netns',
                           'operatorHoldsBootstrapKeys': True},
              'cryptographicReview': 'not_established', 'productionRelease': 'unavailable',
              'applicationAcceptance': 'not_integrated', 'differentialPrivacy': 'not_run',
              'provenance': provenance}
    (args.out/'report.json').write_text(json.dumps(report, indent=2)+'\n')
    print(json.dumps({'status': report['status'], 'cases': len(results), 'skipped': 0}))
    return 0 if passed else 1


if __name__ == '__main__':
    raise SystemExit(main())
