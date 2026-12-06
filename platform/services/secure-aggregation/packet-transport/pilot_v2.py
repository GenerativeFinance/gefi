"""Opt-in upstream HPKE candidate over existing mTLS bridges on a trusted host.

Processes and role key directories are separate; UID, kernel and filesystem are
shared. This is synthetic integration, not hostile-code isolation or production
privacy. Only public receipts, frame digests and byte/resource observations leave
the private temporary runtime. The accepted numeric verifier pin is unchanged.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import socket
import subprocess
import sys
import tempfile
import time

import bridge
import pilot as legacy
from build_v2 import PROFILE, REVISION, sha


def available_port():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


class Pilot(legacy.Pilot):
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


def exercise(pilot, name):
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
        record['passed'] = record['cancel'].get('phase') == 'aborted' and legacy.released(pilot) is None
        return record
    if name == 'coordinator-restart':
        pilot.kill_role('coordinator', 'coordinator'); pilot.start_coordinator(name='coordinator-restarted')
        record['retry'] = {str(i): pilot.run_client(i, name=f'client-{i}-retry') for i in (1, 2)}
        record['cacheUnchanged'] = all(pilot.cache(i) == caches[str(i)] for i in (1, 2))
        record['clients']['3'] = pilot.run_client(3)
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
    legacy.finish_release(pilot, record)
    if name == 'threshold-failure':
        record['cancel'] = pilot.operator_request('cancel')
        record['passed'] = not record['matchesReference'] and record['coordinatorExit'] != 0
    else:
        record['receipt'] = pilot.receipt()
        record['passed'] = (record['matchesReference'] and record['receipt']['verifierExit'] == 0
                            and record.get('cacheUnchanged', True)
                            and all(x['exit'] == 0 for x in record.get('retry', {}).values()))
    return record


CASES = ('release', 'recipient-dropout', 'insufficient-recipients', 'participant-dropout',
         'threshold-failure', 'duplicate-delivery', 'recipient-restart', 'authority-restart', 'coordinator-restart')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bin', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--allow-unreviewed-upstream', action='store_true')
    parser.add_argument('--case', choices=CASES, action='append')
    args = parser.parse_args()
    if not args.allow_unreviewed_upstream: parser.error('explicit candidate opt-in required')
    try:
        bins = args.bin.resolve(strict=True)
        provenance = json.loads((bins/'provenance.json').read_text())
        if provenance['revision'] != REVISION or provenance['profile'] != PROFILE:
            raise ValueError('candidate identity mismatch')
        for name in ('fzkml-run', 'fzkml-verify'):
            if sha(bins/name) != provenance['binarySha256'][name]: raise ValueError('binary substitution')
    except (OSError, ValueError, KeyError):
        parser.error('required exact native candidate unavailable; no skips or fallback')
    args.out.mkdir(parents=True, exist_ok=False)
    results = []
    for name in args.case or CASES:
        with tempfile.TemporaryDirectory(prefix='gv2-') as temp:
            pilot = None
            try:
                pilot = Pilot(bins, Path(temp), name)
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
            result['case'] = name; results.append(result)
            (args.out/'progress.json').write_text(json.dumps(results, indent=2)+'\n')
    passed = all(r['passed'] for r in results)
    report = {'profile': PROFILE, 'upstreamRevision': REVISION,
              'sourceRevision': subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip(),
              'status': 'passed' if passed else 'failed', 'cases': results, 'skipped': 0,
              'runtime': {'python': platform.python_version(), 'platform': platform.platform()},
              'topology': {'separateRoleProcesses': True, 'oneTrustedHost': True, 'sameUid': True,
                           'unixUserOrNetworkNamespaceIsolation': False, 'operatorHoldsBootstrapKeys': True},
              'cryptographicReview': 'not_established', 'productionRelease': 'unavailable',
              'applicationAcceptance': 'not_integrated', 'differentialPrivacy': 'not_run',
              'provenance': provenance}
    (args.out/'report.json').write_text(json.dumps(report, indent=2)+'\n')
    print(json.dumps({'status': report['status'], 'cases': len(results), 'skipped': 0}))
    return 0 if passed else 1


if __name__ == '__main__':
    raise SystemExit(main())
