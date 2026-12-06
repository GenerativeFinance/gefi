"""Private Packet transport between isolated roles for #79, using the pinned upstream FZKML role processes.

    sudo python3 pilot.py --bin DIR --out DIR [--case NAME ...]

`--bin` holds `fzkml-run` and `fzkml-verify` built by build.sh from FZKML 301d56cbc97da6090a3755f90a954dce71c9e184.
Requires root, iproute2, setpriv, useradd and openssl.

Each upstream role (authority, coordinator, recipient-1..3, client-1..3) runs:
* in its own Linux network namespace with its own address on a private bridge;
* as its own Unix user, with a 0700 directory holding its own socket directory and a setup copy containing only
  its own role key (plus the public manifest, credentials, enrollments and Groth16 key files);
* behind bridge.py, which is the only path to another role: mutual TLS 1.3 with exact certificate pinning and
  upstream's own call graph as the allow-list.

Upstream's protocol, its signed hellos and its packet frame are unchanged. A participant's packet for recipient i
travels participant -> recipient i only. The coordinator and authority never receive packet frames, and the
bridges check that on every connection.

What this is not: the packet frame is upstream's unencrypted OS-28 (#216) stand-in, so confidentiality between
roles comes only from the TLS channel; all roles share one kernel, clock and filesystem (no independent hosts);
inputs are upstream's synthetic fixture; nothing here is a protected production release or a DP mechanism.
"""
import argparse
from fractions import Fraction
import hashlib
import json
import os
from pathlib import Path
import pwd
import shutil
import signal
import socket
import ssl
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
UPSTREAM_REVISION = '301d56cbc97da6090a3755f90a954dce71c9e184'
SUBNET = '10.78.0'
BRIDGE = 'gefi-pk0'
DOMAIN = 'packet.gefi.test'
PORT = 7443
OPERATOR_ADDRESS = f'{SUBNET}.1'
ROLE_HOSTS = {'authority': 9, 'coordinator': 10, 'client-1': 11, 'client-2': 12, 'client-3': 13,
              'recipient-1': 21, 'recipient-2': 22, 'recipient-3': 23}
SERVERS = ('authority', 'coordinator', 'recipient-1', 'recipient-2', 'recipient-3')
CLIENTS = ('client-1', 'client-2', 'client-3')
RECIPIENTS = ('recipient-1', 'recipient-2', 'recipient-3')
# Upstream synthetic fixture (fzkml-run roles.rs FIXTURE), parent model 8, context weights (1, 2, 1).
FIXTURE = ((16, 16), (-8, -16), (24, 8))
WEIGHTS = (1, 2, 1)
GENESIS_MODEL = 8
LIMIT = 300


def sh(*args, check=True, **kw):
    return subprocess.run(args, check=check, capture_output=True, text=True, **kw)


def round_even(value, divisor):
    """Round value/divisor half to even, exactly."""
    q = Fraction(value, divisor)
    floor = q.numerator // q.denominator
    rest = q - floor
    if rest > Fraction(1, 2) or (rest == Fraction(1, 2) and floor % 2):
        return floor + 1
    return floor


def reference_release():
    """Independent recomputation of the round from upstream's documented update rule (crypto.rs local_update)."""
    updates = []
    for x, y in FIXTURE:
        w = GENESIS_MODEL
        prediction = round_even(w * x, 16)
        gradient = round_even((prediction - y) * x, 16)
        updates.append(w - round_even(gradient, 4))
    weighted = sum(u * k for u, k in zip(updates, WEIGHTS))
    denominator = sum(WEIGHTS)
    return {'updates': updates, 'weighted_sum': weighted, 'denominator': denominator,
            'model': round_even(weighted, denominator)}


def sha(data):
    return hashlib.sha256(data).hexdigest()


# ------------------------------------------------------------------------------------------------ topology

def namespace(role):
    return 'gefi-pk-' + role.replace('recipient-', 'r').replace('client-', 'c').replace('coordinator', 'coord').replace('authority', 'auth')


def address(role):
    return OPERATOR_ADDRESS if role == 'operator' else f'{SUBNET}.{ROLE_HOSTS[role]}'


def hostname(role):
    return f'{role}.{DOMAIN}'


def topology_down():
    for role in ROLE_HOSTS:
        sh('ip', 'netns', 'del', namespace(role), check=False)
        etc = Path('/etc/netns') / namespace(role)
        if etc.exists():
            shutil.rmtree(etc)
    for i in range(len(ROLE_HOSTS)):
        sh('ip', 'link', 'del', f'gefi-pkh{i}', check=False)
    sh('ip', 'link', 'del', BRIDGE, check=False)


def topology_up():
    topology_down()
    sh('ip', 'link', 'add', BRIDGE, 'type', 'bridge')
    sh('ip', 'addr', 'add', f'{OPERATOR_ADDRESS}/24', 'dev', BRIDGE)
    sh('ip', 'link', 'set', BRIDGE, 'up')
    hosts = '127.0.0.1 localhost\n' + ''.join(f'{address(r)} {hostname(r)}\n' for r in ('operator', *ROLE_HOSTS))
    for i, role in enumerate(ROLE_HOSTS):
        ns, host_side, ns_side = namespace(role), f'gefi-pkh{i}', f'gefi-pkn{i}'
        sh('ip', 'netns', 'add', ns)
        sh('ip', 'link', 'add', host_side, 'type', 'veth', 'peer', 'name', ns_side)
        sh('ip', 'link', 'set', host_side, 'master', BRIDGE, 'up')
        sh('ip', 'link', 'set', ns_side, 'netns', ns)
        sh('ip', '-n', ns, 'addr', 'add', f'{address(role)}/24', 'dev', ns_side)
        sh('ip', '-n', ns, 'link', 'set', ns_side, 'up')
        sh('ip', '-n', ns, 'link', 'set', 'lo', 'up')
        etc = Path('/etc/netns') / ns
        etc.mkdir(parents=True, exist_ok=True)
        (etc / 'hosts').write_text(hosts)


# ------------------------------------------------------------------------------------------------ identities

def user(role):
    name = 'gefi-pk-' + role
    try:
        entry = pwd.getpwnam(name)
    except KeyError:
        sh('useradd', '--system', '--no-create-home', '--shell', '/usr/sbin/nologin', name)
        entry = pwd.getpwnam(name)
    return entry.pw_uid, entry.pw_gid


def certificates(root):
    """Ephemeral CA and one certificate per role; returns exact SHA-256 fingerprints of the DER certificates."""
    root.mkdir(mode=0o700)
    def run(*args):
        sh('openssl', *args, cwd=root, timeout=20)
    run('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', 'ca.key',
        '-out', 'ca.pem', '-subj', '/CN=GeFi packet-transport ephemeral CA', '-days', '1', '-sha256',
        '-addext', 'basicConstraints=critical,CA:TRUE',
        '-addext', 'keyUsage=critical,keyCertSign,cRLSign',
        '-addext', 'subjectKeyIdentifier=hash', '-addext', 'authorityKeyIdentifier=keyid:always')
    os.chmod(root / 'ca.key', 0o600)
    usage = {'authority': 'serverAuth', 'coordinator': 'serverAuth,clientAuth', 'operator': 'clientAuth',
             **{r: 'serverAuth' for r in RECIPIENTS}, **{c: 'clientAuth' for c in CLIENTS}, 'unenrolled': 'clientAuth'}
    prints = {}
    for name, eku in usage.items():
        san = f'DNS:{hostname(name)},IP:{address(name)}' if name != 'unenrolled' else f'DNS:unenrolled.{DOMAIN}'
        run('req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', f'{name}.key',
            '-out', f'{name}.csr', '-subj', f'/CN={name}')
        (root / f'{name}.ext').write_text('basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n'
                                         'subjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid:always\n'
                                         f'extendedKeyUsage={eku}\nsubjectAltName={san}\n')
        run('x509', '-req', '-in', f'{name}.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial',
            '-out', f'{name}.pem', '-days', '1', '-sha256', '-extfile', f'{name}.ext')
        os.chmod(root / f'{name}.key', 0o600)
        for purpose in ('sslserver', 'sslclient'):
            if ('serverAuth' if purpose == 'sslserver' else 'clientAuth') in eku:
                run('verify', '-x509_strict', '-purpose', purpose, '-CAfile', 'ca.pem', f'{name}.pem')
        prints[name] = sha(ssl.PEM_cert_to_DER_cert((root / f'{name}.pem').read_text()))
    return prints


# ------------------------------------------------------------------------------------------------ processes

class Proc:
    """A role process; rusage comes from wait4 on the exec'd role (ip netns exec and setpriv both exec)."""
    def __init__(self, name, argv, log):
        self.name, self.log = name, log
        self.out = log.open('wb')
        self.started = time.monotonic()
        self.popen = subprocess.Popen(argv, stdout=self.out, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                                      env={'PATH': '/usr/bin:/bin', 'LANG': 'C.UTF-8'})
        self.code = None
        self.rusage = None
        self.seconds = None

    def poll(self):
        if self.code is None:
            pid, status, usage = os.wait4(self.popen.pid, os.WNOHANG)
            if pid:
                self.code = os.waitstatus_to_exitcode(status)
                self.rusage = usage
                self.seconds = time.monotonic() - self.started
                self.popen.returncode = self.code
                self.out.close()
        return self.code

    def wait(self, limit=LIMIT):
        deadline = time.monotonic() + limit
        while self.poll() is None:
            if time.monotonic() > deadline:
                raise TimeoutError(self.name)
            time.sleep(0.02)
        return self.code

    def kill(self):
        if self.poll() is None:
            self.popen.send_signal(signal.SIGKILL)
            self.wait(30)

    def output(self):
        return self.log.read_text(errors='replace')

    def report(self):
        return {'name': self.name, 'exit': self.code, 'seconds': round(self.seconds or 0, 3),
                'maxRssKiB': self.rusage.ru_maxrss if self.rusage else None,
                'userSeconds': round(self.rusage.ru_utime, 3) if self.rusage else None,
                'systemSeconds': round(self.rusage.ru_stime, 3) if self.rusage else None}


class Pilot:
    def __init__(self, bins, root, case):
        self.case = case
        self.root = root
        root.mkdir(mode=0o755)
        self.bin = root / 'bin'
        self.bin.mkdir(mode=0o755)
        for name in ('fzkml-run', 'fzkml-verify'):
            shutil.copy2(bins / name, self.bin / name)
            os.chmod(self.bin / name, 0o755)
        shutil.copy2(HERE / 'bridge.py', self.bin / 'bridge.py')
        os.chmod(self.bin / 'bridge.py', 0o644)
        self.logs = root / 'logs'
        self.logs.mkdir(mode=0o700)
        self.procs = {}
        self.timings = {}
        self.observation_files = {}
        self.begin = time.monotonic()
        self.steps = []
        self.revoked = set()  # roles whose TLS enrollment the operator has withdrawn before the bridges start
        self.operator = root / 'operator'
        self.operator.mkdir(mode=0o700)
        self.master = self.operator / 'setup'
        begin = time.monotonic()
        self.run_root(str(self.bin / 'fzkml-run'), 'setup', '--setup', str(self.master))
        self.manifest = json.loads((self.master / 'manifest.json').read_text())
        self.hello_keys = self.trusted_hello_keys()
        self.timings['setupSeconds'] = round(time.monotonic() - begin, 3)
        self.fingerprints = certificates(self.operator / 'tls')
        self.uids = {role: user(role) for role in (*ROLE_HOSTS, 'operator')}
        self.dirs = {role: self.role_dir(role) for role in ROLE_HOSTS}
        self.ledger = self.dirs['authority'] / 'ledger.sqlite'
        self.publish = self.dirs['authority'] / 'published'
        # Trusted operator bootstrap, as upstream's Cluster::start: open the ledger and record `start`, then hand the
        # ledger to the authority user before any role process exists.
        bootstrap = self.operator / 'bootstrap-setup'
        self.copy_setup(bootstrap, ('authority', 'operator'), owner=(0, 0))
        self.run_root(str(self.bin / 'fzkml-run'), 'start', '--setup', str(bootstrap), '--ledger', str(self.ledger))
        shutil.rmtree(bootstrap)
        self.publish.mkdir(mode=0o700, exist_ok=True)
        for path in self.dirs['authority'].rglob('*'):
            os.chown(path, *self.uids['authority'])
        self.operator_sockets = self.operator / 'sockets'
        self.operator_sockets.mkdir(mode=0o700)
        self.operator_setup = self.operator / 'operator-setup'
        self.copy_setup(self.operator_setup, ('operator',), owner=(0, 0))

    # -------------------------------------------------------------------------------------------- layout

    def run_root(self, *argv):
        result = sh(*argv, timeout=LIMIT)
        return result.stdout

    def copy_setup(self, dest, roles, owner):
        dest.mkdir(mode=0o700)
        for item in ('manifest.json', 'genesis.json', 'anchors.json'):
            shutil.copy2(self.master / item, dest / item)
        for folder in ('credentials', 'enrollments', 'proof-keys'):
            shutil.copytree(self.master / folder, dest / folder)
        (dest / 'keys').mkdir(mode=0o700)
        for role in roles:
            shutil.copy2(self.master / 'keys' / f'{role}.key', dest / 'keys' / f'{role}.key')
        for path in [dest, *dest.rglob('*')]:
            os.chown(path, *owner)

    def role_dir(self, role):
        home = self.root / role
        home.mkdir(mode=0o700)
        self.copy_setup(home / 'setup', (role,), owner=user(role))
        (home / 'sockets').mkdir(mode=0o700)
        tls = home / 'tls'
        tls.mkdir(mode=0o700)
        for name in ('ca.pem', f'{role}.pem', f'{role}.key'):
            shutil.copy2(self.operator / 'tls' / name, tls / name)
        for path in [home, *home.rglob('*')]:
            os.chown(path, *user(role))
        return home

    def bridge_config(self, role, sockets, tls, observations):
        from bridge import ACCEPTS, DIALS  # the bridge's own allow-list is the single source
        config = {'role': role, 'ca': str(tls / 'ca.pem'), 'cert': str(tls / f'{role}.pem'),
                  'key': str(tls / f'{role}.key'), 'sockets': str(sockets), 'observations': str(observations),
                  'peers': {peer: {'address': address(peer), 'port': PORT, 'serverName': hostname(peer),
                                   'fingerprint': self.fingerprints[peer]} for peer in DIALS.get(role, ())},
                  'listen': None}
        if role in ACCEPTS:
            config['listen'] = {'address': address(role), 'port': PORT,
                                'enrolled': {self.fingerprints[r]: r for r in (*ROLE_HOSTS, 'operator')
                                             if r not in self.revoked},
                                'helloKeys': {r: self.hello_keys[r] for r in ACCEPTS[role]}}
        return config

    def trusted_hello_keys(self):
        """Upstream public keys per role, from the operator's signed manifest and the issued credentials."""
        m = self.manifest
        keys = {'coordinator': m['coordinator'], 'operator': m['operators'][0], 'authority': m['context']['authority'],
                **{f'recipient-{i + 1}': k for i, k in enumerate(m['context']['recipients'])}}
        for i in (1, 2, 3):
            keys[f'client-{i}'] = json.loads((self.master / 'credentials' / f'client-{i}.json').read_text())['public_key']
        return {role: bytes(key).hex() for role, key in keys.items()}

    def as_role(self, role, *argv):
        uid, gid = self.uids[role]
        drop = ['setpriv', f'--reuid={uid}', f'--regid={gid}', '--clear-groups', '--inh-caps=-all', '--bounding-set=-all']
        if role == 'operator':
            return [*drop, *argv]
        return ['ip', 'netns', 'exec', namespace(role), *drop, *argv]

    def start(self, name, role, argv):
        proc = Proc(name, self.as_role(role, *argv), self.logs / f'{name}.log')
        self.procs[name] = proc
        self.mark(f'start {name}')
        return proc

    def start_bridge(self, role):
        if role == 'operator':
            home, sockets, tls = self.operator, self.operator_sockets, self.operator / 'tls'
        else:
            home, sockets, tls = self.dirs[role], self.dirs[role] / 'sockets', self.dirs[role] / 'tls'
        observations = home / 'bridge-observations.jsonl'
        config = home / 'bridge.json'
        config.write_text(json.dumps(self.bridge_config(role, sockets, tls, observations), indent=1))
        observations.touch()
        for path in (config, observations):
            os.chown(path, *self.uids[role] if role != 'operator' else (0, 0))
        self.observation_files[role] = observations
        argv = [sys.executable, str(self.bin / 'bridge.py'), '--config', str(config)]
        if role == 'operator':  # the operator bridge runs on the trusted host side, outside every role namespace
            proc = Proc('bridge-operator', argv, self.logs / 'bridge-operator.log')
            self.procs['bridge-operator'] = proc
        else:
            proc = self.start(f'bridge-{role}', role, argv)
        peers = json.loads(config.read_text())['peers']
        deadline = time.monotonic() + 20
        while not all((sockets / f'{p}.sock').exists() for p in peers):
            if proc.poll() is not None:
                raise RuntimeError(f'bridge {role} exited: {proc.output()}')
            if time.monotonic() > deadline:
                raise TimeoutError(f'bridge {role}')
            time.sleep(0.02)
        if role in SERVERS:  # wait until the TLS listener is bound, without connecting to it
            while not sh('ip', 'netns', 'exec', namespace(role), 'ss', '-Hltn', f'sport = :{PORT}').stdout.strip():
                if proc.poll() is not None or time.monotonic() > deadline:
                    raise RuntimeError(f'bridge {role} not listening: {proc.output()}')
                time.sleep(0.02)
        return proc

    def kill_role(self, name, role):
        """SIGKILL a role process and remove its stale socket, so readiness is observed only from the restarted process."""
        self.procs[name].kill()
        self.mark(f'killed {name} {self.procs[name].code}')
        (self.dirs[role] / 'sockets' / f'{role}.sock').unlink(missing_ok=True)
        return self.procs[name].code

    def wait_socket(self, role, proc):
        path = self.dirs[role] / 'sockets' / f'{role}.sock'
        deadline = time.monotonic() + LIMIT
        while not path.exists():
            if proc.poll() is not None:
                raise RuntimeError(f'{role} exited {proc.code}: {proc.output()[-2000:]}')
            if time.monotonic() > deadline:
                raise TimeoutError(role)
            time.sleep(0.05)

    def fzkml(self, role, command, *extra):
        home = self.dirs[role]
        return [str(self.bin / 'fzkml-run'), command, '--sockets', str(home / 'sockets'), '--setup', str(home / 'setup'), *extra]

    # -------------------------------------------------------------------------------------------- roles

    def start_bridges(self):
        for role in (*ROLE_HOSTS, 'operator'):
            self.start_bridge(role)

    def start_authority(self, name='authority'):
        proc = self.start(name, 'authority', self.fzkml('authority', 'authority', '--ledger', str(self.ledger),
                                                       '--publish', str(self.publish)))
        self.wait_socket('authority', proc)
        return proc

    def start_recipient(self, index, name=None):
        role = f'recipient-{index}'
        proc = self.start(name or role, role, self.fzkml(role, 'recipient', '--index', str(index), '--durable'))
        self.wait_socket(role, proc)
        return proc

    def start_coordinator(self, name='coordinator'):
        proc = self.start(name, 'coordinator', self.fzkml('coordinator', 'coordinator', '--wait-trigger'))
        self.wait_socket('coordinator', proc)
        return proc

    def run_client(self, index, name=None, setup=None):
        role = f'client-{index}'
        argv = self.fzkml(role, 'client', '--index', str(index))
        if setup is not None:
            argv[argv.index('--setup') + 1] = str(setup)
        proc = self.start(name or role, role, argv)
        proc.wait()
        self.mark(f'exit {name or role} {proc.code}')
        lines = [l for l in proc.output().splitlines() if l.startswith('{')]
        return {'exit': proc.code, 'outcome': json.loads(lines[-1]) if lines else None}

    def trigger(self):
        go = self.dirs['coordinator'] / 'sockets' / 'release.go'
        go.write_bytes(b'go')
        os.chown(go, *self.uids['coordinator'])

    def operator_request(self, command):
        result = sh(str(self.bin / 'fzkml-run'), command, '--setup', str(self.operator_setup),
                    '--sockets', str(self.operator_sockets), check=False, timeout=LIMIT)
        try:
            return json.loads(result.stdout)
        except ValueError:
            return {'exit': result.returncode, 'stdout': result.stdout[-500:], 'stderr': result.stderr[-500:]}

    def mark(self, step):
        self.steps.append({'step': step, 'at': round(time.monotonic() - self.begin, 3)})

    def stop(self):
        for proc in self.procs.values():
            proc.kill()

    # -------------------------------------------------------------------------------------------- evidence

    def observations(self):
        records = []
        for path in self.observation_files.values():
            records += [json.loads(line) for line in path.read_text().splitlines() if line.strip()]
        return records

    def edges(self):
        """Per edge as seen by the dialing side (outbound) or, for refusals, the listening side (inbound)."""
        summary = {}
        for r in self.observations():
            key = (r['edge'], r['direction'], r.get('outcome'))
            s = summary.setdefault(key, {'edge': r['edge'], 'observedBy': r['direction'], 'outcome': r.get('outcome'),
                                         'connections': 0, 'sentBytes': 0, 'receivedBytes': 0, 'tls': set(),
                                         'frameMarkerSent': False, 'frameMarkerReceived': False, 'seconds': 0.0})
            s['connections'] += 1
            s['sentBytes'] += r.get('sentBytes', 0)
            s['receivedBytes'] += r.get('receivedBytes', 0)
            s['seconds'] += r.get('seconds', 0.0)
            if r.get('tls'):
                s['tls'].add(r['tls'])
            s['frameMarkerSent'] |= bool(r.get('sentFrameMarker'))
            s['frameMarkerReceived'] |= bool(r.get('receivedFrameMarker'))
        out = []
        for s in summary.values():
            s['tls'] = sorted(s['tls'])
            s['seconds'] = round(s['seconds'], 4)
            out.append(s)
        return sorted(out, key=lambda s: (s['edge'], s['observedBy'], str(s['outcome'])))

    def packet_confinement(self):
        """Packet frames may cross only participant -> recipient connections, never into coordinator/authority."""
        violations, carried = [], set()
        for r in self.observations():
            if r.get('outcome') != 'spliced':
                continue
            src, dst = r['edge'].split('->')
            marker = r.get('sentFrameMarker') or r.get('receivedFrameMarker')
            if marker:
                if src.startswith('client-') and dst.startswith('recipient-'):
                    carried.add(r['edge'])
                else:
                    violations.append(r['edge'])
        coordinator_files = b''.join(p.read_bytes() for p in (self.dirs['coordinator'] / 'sockets').rglob('*')
                                     if p.is_file())
        authority_text = b''.join(p.read_bytes() for p in self.dirs['authority'].rglob('*')
                                  if p.is_file() and p.suffix in ('.json', '.log', ''))
        files_hold_frames = any(m in blob for blob in (coordinator_files, authority_text)
                                for m in (b'FZKPKT01', b'FZKPKT01'.hex().encode()))
        return {'edgesCarryingFrames': sorted(carried), 'violations': sorted(set(violations)),
                'coordinatorOrAuthorityFilesHoldFrames': files_hold_frames}

    def observer_views(self):
        """What each role actually received, from the listening bridge's records. On an inbound record `sent*` is the
        direction peer -> this role."""
        views = {role: {'acceptedFrom': set(), 'framesFrom': set(), 'bytesFromPeers': 0, 'refused': set()}
                 for role in ROLE_HOSTS}
        for r in self.observations():
            if r['direction'] != 'inbound':
                continue
            src, dst = r['edge'].split('->')
            if dst not in views:
                continue
            if r.get('outcome') == 'spliced':
                views[dst]['acceptedFrom'].add(src)
                views[dst]['bytesFromPeers'] += r.get('sentBytes', 0)
                if r.get('sentFrameMarker'):
                    views[dst]['framesFrom'].add(src)
            else:
                views[dst]['refused'].add(f"{src}:{r.get('outcome')}")
        return {role: {k: sorted(v) if isinstance(v, set) else v for k, v in view.items()} for role, view in views.items()}

    def upstream_events(self, role):
        """Upstream's own event log for a role (event and rejection code only; it never logs packet contents)."""
        path = self.dirs[role] / 'sockets' / 'logs' / f'{role}.log'
        if not path.exists():
            return []
        return [{k: e[k] for k in ('event', 'code', 'pid') if k in e}
                for e in (json.loads(l) for l in path.read_text().splitlines() if l.strip())]

    def submissions(self):
        status = self.operator_request('status')
        return {'phase': status.get('phase'), 'disclosure_class': status.get('disclosure_class'),
                'release': status.get('release'),
                'submissions': {s.get('serial', '')[:2]: s.get('state') for s in status.get('submissions') or []}}

    def key_isolation(self):
        held = {role: sorted(p.name for p in (self.dirs[role] / 'setup' / 'keys').iterdir()) for role in ROLE_HOSTS}
        owners = {role: pwd.getpwuid(self.dirs[role].stat().st_uid).pw_name for role in ROLE_HOSTS}
        modes = {role: oct(self.dirs[role].stat().st_mode & 0o777) for role in ROLE_HOSTS}
        return {'roleKeysHeld': held, 'owners': owners, 'modes': modes,
                'onlyOwnKey': all(held[r] == [f'{r}.key'] for r in ROLE_HOSTS)}

    def cross_role_socket_probe(self):
        """As client-1, try the real recipient-1 and coordinator sockets directly; both must be denied by the OS."""
        code = ('import socket,json,sys\nout={}\n'
                'for name,path in json.loads(sys.argv[1]).items():\n'
                ' s=socket.socket(socket.AF_UNIX)\n'
                ' try:\n  s.connect(path);out[name]="connected"\n'
                ' except OSError as e:out[name]=type(e).__name__\n'
                ' finally:s.close()\n'
                'print(json.dumps(out))')
        targets = {r: str(self.dirs[r] / 'sockets' / f'{r}.sock') for r in ('recipient-1', 'coordinator', 'authority')}
        result = sh(*self.as_role('client-1', sys.executable, '-c', code, json.dumps(targets)), check=False)
        return json.loads(result.stdout) if result.returncode == 0 else {'error': result.stderr[-300:]}

    def tls_probe(self, identity, target):
        """Dial `target`'s bridge from the operator host with `identity`'s certificate. The caller sees only a reset or a
    handshake failure; the target bridge's own observation records why (unenrolled, edge not permitted, TLS)."""
        tls = self.operator / 'tls'
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        context.minimum_version = ssl.TLSVersion.TLSv1_3
        context.load_verify_locations(tls / 'ca.pem')
        if identity:
            context.load_cert_chain(tls / f'{identity}.pem', tls / f'{identity}.key')
        try:
            with socket.create_connection((address(target), PORT), timeout=5) as raw:
                with context.wrap_socket(raw, server_hostname=hostname(target)) as s:
                    s.settimeout(5)
                    s.sendall(b'{}\n')
                    data = s.recv(1)
                    return 'served' if data else 'closed-by-bridge'
        except (ssl.SSLError, OSError) as error:
            return type(error).__name__

    def receipt(self):
        receipt = self.operator / 'receipt.json'
        ops = self.operator / 'receipt-setup'
        self.copy_setup(ops, ('operator',), owner=(0, 0))
        export = sh(str(self.bin / 'fzkml-run'), 'export-receipt', '--setup', str(ops), '--ledger', str(self.ledger),
                    '--out', str(receipt), check=False, timeout=LIMIT)
        verify = subprocess.run([str(self.bin / 'fzkml-verify'), 'receipt', str(receipt), '--trust',
                                 str(self.master / 'anchors.json')], capture_output=True, text=True, env={}, timeout=LIMIT)
        return {'exportExit': export.returncode, 'exportError': export.stderr[-300:] if export.returncode else None,
                'verifierExit': verify.returncode, 'verifier': verify.stdout[-800:],
                'receiptSha256': sha(receipt.read_bytes()) if receipt.exists() else None,
                'receiptBytes': receipt.stat().st_size if receipt.exists() else None}

    def metrics(self):
        out = {}
        for role in ROLE_HOSTS:
            for path in (self.dirs[role] / 'sockets' / 'metrics').glob('*.json'):
                try:
                    out[f'{role}:{path.stem}'] = json.loads(path.read_text())
                except ValueError:
                    pass
        return out


# ------------------------------------------------------------------------------------------------ cases

def released(pilot):
    path = pilot.dirs['coordinator'] / 'sockets' / 'coordinator-result.json'
    return json.loads(path.read_text()) if path.exists() else None


def full_roles(pilot, recipients=(1, 2, 3)):
    pilot.mark('roles-starting')
    pilot.start_bridges()
    pilot.mark('bridges-ready')
    pilot.start_authority()
    for i in recipients:
        pilot.start_recipient(i)
    pilot.start_coordinator()
    pilot.mark('roles-listening')


def finish_release(pilot, record):
    before = pilot.operator_request('status')
    record['statusBeforeTrigger'] = {k: before.get(k) for k in ('phase', 'disclosure_class', 'release')}
    record['aggregateRequestsBeforeTrigger'] = sum(1 for r in pilot.observations() if r['edge'].startswith('coordinator->recipient-'))
    begin = time.monotonic()
    pilot.trigger()
    record['coordinatorExit'] = pilot.procs['coordinator'].wait()
    pilot.timings['triggerToReleaseSeconds'] = round(time.monotonic() - begin, 3)
    result = released(pilot)
    expected = reference_release()
    record['released'] = ({'release_id': bytes(result['release_id']).hex(),
                           **{k: result[k] for k in ('weighted_sum', 'denominator', 'model')}} if result else None)
    record['independentReference'] = expected
    record['matchesReference'] = bool(result) and all(result[k] == expected[k] for k in ('weighted_sum', 'denominator', 'model'))
    after = pilot.operator_request('status')
    record['statusAfter'] = {k: after.get(k) for k in ('phase', 'disclosure_class')}


def case_release(pilot):
    """All roles, all three participants, release; then receipt verification and confinement checks."""
    record = {}
    full_roles(pilot)
    begin = time.monotonic()
    record['clients'] = {f'client-{i}': pilot.run_client(i) for i in (1, 2, 3)}
    pilot.timings['clientsSeconds'] = round(time.monotonic() - begin, 3)
    finish_release(pilot, record)
    record['receipt'] = pilot.receipt()
    record['crossRoleUnixSockets'] = pilot.cross_role_socket_probe()
    record['tlsProbes'] = {'unenrolledToRecipient1': pilot.tls_probe('unenrolled', 'recipient-1'),
                           'noCertificateToRecipient1': pilot.tls_probe(None, 'recipient-1'),
                           'client1ToAuthority': pilot.tls_probe('client-1', 'authority'),
                           'recipient2ToRecipient1': pilot.tls_probe('recipient-2', 'recipient-1')}
    refusals = [r for r in pilot.observations() if r['direction'] == 'inbound' and r.get('outcome') != 'spliced']
    record['bridgeRefusals'] = sorted({(r['edge'], r['outcome']) for r in refusals})
    record['passed'] = (all(c['exit'] == 0 for c in record['clients'].values()) and record['matchesReference']
                        and record['aggregateRequestsBeforeTrigger'] == 0
                        and record['statusBeforeTrigger']['disclosure_class'] == 'none'
                        and record['receipt']['verifierExit'] == 0
                        and all(v == 'PermissionError' for v in record['crossRoleUnixSockets'].values())
                        and all(v != 'served' for v in record['tlsProbes'].values())
                        and {('unenrolled->recipient-1', 'unenrolled-certificate'), ('client-1->authority', 'edge-not-permitted'),
                             ('?->recipient-1', 'tls-refused')} <= set(record['bridgeRefusals']))
    return record


def case_recipient_dropout(pilot):
    """Recipient 3 acknowledges every packet, then is killed before the release trigger: 2-of-3 still releases."""
    record = {}
    full_roles(pilot)
    record['clients'] = {f'client-{i}': pilot.run_client(i) for i in (1, 2, 3)}
    pilot.procs['recipient-3'].kill()
    finish_release(pilot, record)
    record['passed'] = all(c['exit'] == 0 for c in record['clients'].values()) and record['matchesReference']
    return record


def case_insufficient_recipients(pilot):
    """Only recipient 1 is up: participants cannot obtain the required acknowledgements; cancel discloses nothing."""
    record = {}
    full_roles(pilot, recipients=(1,))
    record['clients'] = {f'client-{i}': pilot.run_client(i) for i in (1, 2, 3)}
    cancelled = pilot.operator_request('cancel')
    record['cancel'] = {k: cancelled.get(k) for k in ('phase', 'disclosure_class', 'release')}
    record['released'] = released(pilot)
    record['passed'] = (all(c['exit'] != 0 for c in record['clients'].values()) and record['released'] is None
                        and record['cancel']['phase'] == 'aborted' and record['cancel']['disclosure_class'] == 'none')
    return record


def case_changed_context(pilot):
    """Participant 1 runs with a manifest for a different round; participants 2 and 3 are unchanged."""
    record = {}
    full_roles(pilot)
    home = pilot.dirs['client-1']
    changed = home / 'changed-setup'
    shutil.copytree(home / 'setup', changed)
    manifest = json.loads((changed / 'manifest.json').read_text())
    manifest['context']['round'] = manifest['context']['round'] + 1
    (changed / 'manifest.json').write_text(json.dumps(manifest))
    for path in [changed, *changed.rglob('*')]:
        os.chown(path, *pilot.uids['client-1'])
    record['changedClient'] = pilot.run_client(1, name='client-1#changed', setup=changed)
    record['clients'] = {f'client-{i}': pilot.run_client(i) for i in (2, 3)}
    status = pilot.operator_request('status')
    record['status'] = {k: status.get(k) for k in ('phase', 'disclosure_class', 'release')}
    record['frameDeliveriesFromChangedClient'] = sum(
        1 for r in pilot.observations() if r['edge'].startswith('client-1->recipient-') and r.get('sentFrameMarker'))
    record['passed'] = (record['changedClient']['exit'] != 0 and record['status']['disclosure_class'] == 'none'
                        and record['frameDeliveriesFromChangedClient'] == 0)
    return record


def case_role_impersonation(pilot):
    """Participant 2 runs with participant 1's role key; its upstream credential binds a different key."""
    record = {}
    full_roles(pilot)
    home = pilot.dirs['client-2']
    forged = home / 'forged-setup'
    shutil.copytree(home / 'setup', forged)
    (forged / 'keys' / 'client-2.key').unlink()
    shutil.copy2(pilot.master / 'keys' / 'client-1.key', forged / 'keys' / 'client-2.key')
    for path in [forged, *forged.rglob('*')]:
        os.chown(path, *pilot.uids['client-2'])
    record['forgedClient'] = pilot.run_client(2, name='client-2#forged', setup=forged)
    record['frameDeliveries'] = sum(1 for r in pilot.observations() if r.get('sentFrameMarker'))
    record['passed'] = record['forgedClient']['exit'] != 0 and record['frameDeliveries'] == 0
    return record


def case_transport_identity(pilot):
    """Participant 2's host holds participant 1's complete upstream identity (role key, credential, enrollment) but
    connects with its own TLS certificate. Both layers are individually valid; the bridges must refuse the pairing."""
    record = {}
    full_roles(pilot)
    home = pilot.dirs['client-2']
    borrowed = home / 'borrowed-setup'
    shutil.copytree(home / 'setup', borrowed)
    (borrowed / 'keys' / 'client-2.key').unlink()
    shutil.copy2(pilot.master / 'keys' / 'client-1.key', borrowed / 'keys' / 'client-2.key')
    for folder in ('credentials', 'enrollments'):
        shutil.copy2(pilot.master / folder / 'client-1.json', borrowed / folder / 'client-2.json')
    for path in [borrowed, *borrowed.rglob('*')]:
        os.chown(path, *pilot.uids['client-2'])
    record['borrowedIdentityClient'] = pilot.run_client(2, name='client-2#borrowed-identity', setup=borrowed)
    refusals = [r for r in pilot.observations() if r['direction'] == 'inbound' and r.get('outcome') != 'spliced']
    record['bridgeRefusals'] = sorted({(r['edge'], r['outcome'], r.get('helloRole')) for r in refusals})
    record['frameDeliveries'] = sum(1 for r in pilot.observations() if r.get('sentFrameMarker'))
    status = pilot.operator_request('status')
    record['status'] = {k: status.get(k) for k in ('phase', 'disclosure_class', 'release')}
    record['passed'] = (record['borrowedIdentityClient']['exit'] != 0 and record['frameDeliveries'] == 0
                        and any(o == 'hello-identity-mismatch' for _, o, _ in record['bridgeRefusals'])
                        and record['status']['disclosure_class'] == 'none')
    return record


def case_duplicate_delivery(pilot):
    """Participant 1 contributes, then runs again under the same credential; the round still releases once."""
    record = {}
    full_roles(pilot)
    record['first'] = pilot.run_client(1)
    record['repeat'] = pilot.run_client(1, name='client-1#repeat')
    record['clients'] = {f'client-{i}': pilot.run_client(i) for i in (2, 3)}
    finish_release(pilot, record)
    record['passed'] = (record['first']['exit'] == 0 and record['repeat']['exit'] != 0 and record['matchesReference'])
    return record


def case_authority_restart(pilot):
    """The authority is killed after every acknowledgement and restarted on the same ledger before the trigger."""
    record = {}
    full_roles(pilot)
    record['clients'] = {f'client-{i}': pilot.run_client(i) for i in (1, 2, 3)}
    record['authorityKilledExit'] = pilot.kill_role('authority', 'authority')
    pilot.start_authority(name='authority#restarted')
    finish_release(pilot, record)
    record['passed'] = all(c['exit'] == 0 for c in record['clients'].values()) and record['matchesReference']
    return record


def wait_coordinator(pilot, name, seconds):
    proc = pilot.procs[name]
    deadline = time.monotonic() + seconds
    while proc.poll() is None and time.monotonic() < deadline:
        time.sleep(0.1)
    return proc.poll()


def case_insufficient_participants(pilot):
    """Only participants 1 and 2 contribute. All three are required to freeze (upstream pilot-a1), so the release
    trigger must not release; the operator then cancels and nothing is disclosed."""
    record = {}
    full_roles(pilot)
    record['clients'] = {f'client-{i}': pilot.run_client(i) for i in (1, 2)}
    record['statusBeforeTrigger'] = pilot.submissions()
    pilot.trigger()
    record['coordinatorExitAfterTrigger'] = wait_coordinator(pilot, 'coordinator', 5)
    record['released'] = released(pilot)
    cancelled = pilot.operator_request('cancel')
    record['cancel'] = {k: cancelled.get(k) for k in ('phase', 'disclosure_class', 'release')}
    record['aggregateRequests'] = sum(1 for r in pilot.observations() if r['edge'].startswith('coordinator->recipient-'))
    record['passed'] = (all(c['exit'] == 0 for c in record['clients'].values())
                        and record['statusBeforeTrigger']['submissions'] == {'01': 'accepted', '02': 'accepted', '03': 'pending'}
                        and record['coordinatorExitAfterTrigger'] is None and record['released'] is None
                        and record['aggregateRequests'] == 0
                        and record['cancel']['phase'] == 'aborted' and record['cancel']['disclosure_class'] == 'none')
    return record


def case_recipient_restart(pilot):
    """Recipient 2 is killed after acknowledging every packet and restarted on its durable store before the trigger;
    the release must use its share (no share-unavailable event) and match the reference."""
    record = {}
    full_roles(pilot)
    record['clients'] = {f'client-{i}': pilot.run_client(i) for i in (1, 2, 3)}
    record['recipientKilledExit'] = pilot.kill_role('recipient-2', 'recipient-2')
    pilot.start_recipient(2, name='recipient-2#restarted')
    finish_release(pilot, record)
    record['coordinatorEvents'] = pilot.upstream_events('coordinator')
    unavailable = [e for e in record['coordinatorEvents'] if e['event'].startswith('share-unavailable')]
    record['passed'] = (all(c['exit'] == 0 for c in record['clients'].values()) and record['matchesReference']
                        and not unavailable)
    return record


def case_coordinator_restart(pilot):
    """The coordinator is killed after participants 1 and 2 are admitted and restarted. Upstream keeps admissions in
    the authority's durable ledger but the coordinator's admitted set in memory: the case records whether the round
    still completes and requires that it either releases the reference exactly or aborts with nothing disclosed."""
    record = {}
    full_roles(pilot)
    record['clients'] = {f'client-{i}': pilot.run_client(i) for i in (1, 2)}
    record['coordinatorKilledExit'] = pilot.kill_role('coordinator', 'coordinator')
    pilot.start_coordinator(name='coordinator#restarted')
    record['statusAfterRestart'] = pilot.submissions()
    record['clients']['client-3'] = pilot.run_client(3)
    record['retry'] = {'client-1': pilot.run_client(1, name='client-1#retry')}
    record['statusAfterRetry'] = pilot.submissions()
    pilot.trigger()
    record['coordinatorExitAfterTrigger'] = wait_coordinator(pilot, 'coordinator#restarted', 10)
    result = released(pilot)
    expected = reference_release()
    record['released'] = ({k: result[k] for k in ('weighted_sum', 'denominator', 'model')} if result else None)
    record['matchesReference'] = bool(result) and all(result[k] == expected[k] for k in ('weighted_sum', 'denominator', 'model'))
    if result is None:
        cancelled = pilot.operator_request('cancel')
        record['cancel'] = {k: cancelled.get(k) for k in ('phase', 'disclosure_class', 'release')}
    record['outcome'] = 'released' if result else 'aborted'
    record['coordinatorEvents'] = pilot.upstream_events('coordinator')
    admissions_kept = (record['statusAfterRestart']['submissions'].get('01') == 'accepted'
                       and record['statusAfterRestart']['submissions'].get('02') == 'accepted')
    closed = (record['matchesReference'] if result else
              record['cancel']['phase'] == 'aborted' and record['cancel']['disclosure_class'] == 'none')
    record['passed'] = admissions_kept and closed
    return record


def case_revoked_participant(pilot):
    """The operator withdraws participant 3's TLS enrollment before the round. Its connections must be refused at
    every bridge before any frame, and the round cannot release without it."""
    record = {}
    pilot.revoked = {'client-3'}
    full_roles(pilot)
    record['clients'] = {f'client-{i}': pilot.run_client(i) for i in (1, 2, 3)}
    # The revoked certificate is unknown to every listener, which therefore labels the edge `unenrolled`; identify it by
    # its fingerprint. Its own outbound bridge sees a completed TLS 1.3 handshake before the server's refusal, so only
    # the listeners' (inbound) records decide what reached a role.
    revoked = pilot.fingerprints['client-3']
    inbound = [r for r in pilot.observations() if r['direction'] == 'inbound' and r.get('peerFingerprint') == revoked]
    record['revokedInbound'] = sorted({(r['edge'], r.get('outcome')) for r in inbound})
    record['splicedFromRevoked'] = sum(1 for r in inbound if r.get('outcome') == 'spliced')
    record['framesFromRevoked'] = sum(1 for r in pilot.observations()
                                      if (r.get('peerFingerprint') == revoked or r['edge'].startswith('client-3->'))
                                      and (r.get('sentFrameMarker') or r.get('receivedFrameMarker')))
    record['statusBeforeCancel'] = pilot.submissions()
    cancelled = pilot.operator_request('cancel')
    record['cancel'] = {k: cancelled.get(k) for k in ('phase', 'disclosure_class', 'release')}
    record['passed'] = (record['clients']['client-1']['exit'] == 0 and record['clients']['client-2']['exit'] == 0
                        and record['clients']['client-3']['exit'] != 0
                        and record['framesFromRevoked'] == 0 and record['splicedFromRevoked'] == 0
                        and record['revokedInbound'] and all(o == 'unenrolled-certificate' for _, o in record['revokedInbound'])
                        and record['statusBeforeCancel']['submissions'].get('03') == 'pending'
                        and record['cancel']['phase'] == 'aborted' and record['cancel']['disclosure_class'] == 'none')
    return record


CASES = {'release': case_release, 'recipient-dropout': case_recipient_dropout,
         'insufficient-recipients': case_insufficient_recipients, 'changed-context': case_changed_context,
         'role-impersonation': case_role_impersonation, 'transport-identity': case_transport_identity,
         'duplicate-delivery': case_duplicate_delivery,
         'authority-restart': case_authority_restart,
         'insufficient-participants': case_insufficient_participants,
         'recipient-restart': case_recipient_restart,
         'coordinator-restart': case_coordinator_restart,
         'revoked-participant': case_revoked_participant}


def run_case(bins, out, name):
    root = Path('/srv/gefi-packet-pilot') / name
    if root.exists():
        shutil.rmtree(root)
    root.parent.mkdir(mode=0o755, exist_ok=True)
    begin = time.monotonic()
    pilot = Pilot(bins, root, name)
    try:
        record = CASES[name](pilot)
        error = None
    except Exception as exc:  # retained as a failed case, never as a pass
        record, error = {'passed': False}, f'{type(exc).__name__}: {exc}'
    finally:
        pilot.stop()
    record.update(case=name, error=error, wallSeconds=round(time.monotonic() - begin, 3),
                  timings=pilot.timings, steps=pilot.steps, edges=pilot.edges(), confinement=pilot.packet_confinement(),
                  keyIsolation=pilot.key_isolation(), observerViews=pilot.observer_views(), processes=[p.report() for p in pilot.procs.values()],
                  upstreamMetrics=pilot.metrics())
    conf = record['confinement']
    record['passed'] = bool(record['passed']) and not conf['violations'] and not conf['coordinatorOrAuthorityFilesHoldFrames'] \
        and record['keyIsolation']['onlyOwnKey'] and error is None
    case_dir = out / name
    case_dir.mkdir(parents=True, exist_ok=True)
    (case_dir / 'report.json').write_text(json.dumps(record, indent=1, sort_keys=True, default=str) + '\n')
    for log in pilot.logs.glob('*.log'):
        text = log.read_text(errors='replace')
        (case_dir / log.name).write_text(text[-20000:])
    return record


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--bin', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--case', action='append', choices=sorted(CASES))
    args = parser.parse_args()
    if os.geteuid() != 0:
        print('pilot requires root (network namespaces, role users)', file=sys.stderr)
        return 2
    sys.path.insert(0, str(HERE))
    missing = [n for n in ('fzkml-run', 'fzkml-verify') if not os.access(args.bin / n, os.X_OK)]
    if missing:  # a missing native backend fails the gate; it is never a skip
        print(f'required upstream binaries missing: {missing}; run build.sh first', file=sys.stderr)
        return 2
    args.out.mkdir(parents=True, exist_ok=True)
    topology_up()
    results = []
    try:
        for name in args.case or list(CASES):
            record = run_case(args.bin.resolve(), args.out.resolve(), name)
            results.append({'case': name, 'passed': record['passed'], 'error': record['error'],
                            'wallSeconds': record['wallSeconds']})
            print(json.dumps(results[-1]), flush=True)
    finally:
        topology_down()
    summary = {'upstreamRevision': UPSTREAM_REVISION, 'cases': results,
               'passed': sum(r['passed'] for r in results), 'failed': sum(not r['passed'] for r in results)}
    (args.out / 'summary.json').write_text(json.dumps(summary, indent=1) + '\n')
    return 0 if summary['failed'] == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
