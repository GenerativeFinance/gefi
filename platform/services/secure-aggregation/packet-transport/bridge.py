"""Per-role mTLS 1.3 bridge for the upstream FZKML role processes (#79).

The pinned upstream `fzkml-run` roles talk over Unix sockets in one directory. This bridge runs once per role, as
that role's own Unix user inside that role's own network namespace, and is the only path between roles:

* outbound: for each peer the role may dial, it binds `<peer>.sock` in the role's private 0700 socket directory.
  Each accepted connection opens TLS 1.3 to the peer's address, verifies the CA chain and hostname, and pins the
  peer's exact certificate fingerprint;
* inbound (server roles only): it listens on the role's own address, requires a client certificate, maps the
  certificate's exact fingerprint to an enrolled role, refuses any role this server does not accept, and only then
  reads upstream's first frame on the connection, which is always its signed hello, and requires the hello's role
  and public key to be those enrolled for the certificate's role. Only then does it connect to the role's real
  upstream socket and forward that frame unchanged. The hello signature itself is left to upstream.

Bytes are copied unchanged in both directions. Apart from that first hello, upstream frames are not parsed.
For each connection the bridge appends one observation line: edge, TLS version, bytes each way, and whether the
upstream sealed-packet frame marker appeared in either direction. Payload bytes are never written anywhere.

    python3 bridge.py --config bridge.json
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import socket
import ssl
import sys
import threading
import time

# Upstream `SealedPacket` frames begin with the 8-byte magic b"FZKPKT01" and travel hex-encoded inside JSON.
FRAME_MARKERS = (b'FZKPKT01', b'FZKPKT01'.hex().encode())
MARKER_TAIL = max(len(m) for m in FRAME_MARKERS) - 1
PACKET_PROFILES = {'fzkml-standin-v1': FRAME_MARKERS,
                   'fzkml-hpke-v1': (b'"type":"packet"',)}

# Which dialing roles each server role accepts. This is upstream's own call graph (fzkml-run roles.rs):
# client -> coordinator and recipients; coordinator -> authority and recipients; operator -> authority.
CLIENTS = tuple(f'client-{i}' for i in range(1, 4))
RECIPIENTS = tuple(f'recipient-{i}' for i in range(1, 4))
ACCEPTS = {'authority': ('coordinator', 'operator'), 'coordinator': CLIENTS,
           **{r: (*CLIENTS, 'coordinator') for r in RECIPIENTS}}
DIALS = {'operator': ('authority',), 'coordinator': ('authority', *RECIPIENTS),
         **{c: ('coordinator', *RECIPIENTS) for c in CLIENTS}}
ROLES = ('authority', 'operator', 'coordinator', *CLIENTS, *RECIPIENTS)
HEX64 = set('0123456789abcdef')
FIRST_FRAME_LIMIT = 64 * 1024  # a hello with an enrollment and credential is about 2 KiB


def hello_role(role):
    """The role name upstream puts in a hello: clients say 'client', other roles their own name."""
    return 'client' if role in CLIENTS else role


def read_exactly(sock, n):
    data = b''
    while len(data) < n:
        chunk = sock.recv(n - len(data))
        if not chunk:
            raise ConnectionError('closed-before-hello')
        data += chunk
    return data


def first_hello(sock):
    """Read upstream's first frame (4-byte big-endian length, then JSON) and return (raw bytes, hello)."""
    header = read_exactly(sock, 4)
    length = int.from_bytes(header, 'big')
    if length > FIRST_FRAME_LIMIT:
        raise ValueError('first-frame-too-large')
    body = read_exactly(sock, length)
    try:
        message = json.loads(body)
    except (ValueError, RecursionError):
        # A bounded byte frame can still exceed the JSON parser's nesting depth.
        # Return through accept()'s ordinary close/observation path, without a
        # thread exception or an echo of participant-controlled content.
        raise ValueError('invalid-hello-json') from None
    if not isinstance(message, dict) or message.get('type') != 'hello' or not isinstance(message.get('hello'), dict):
        raise ValueError('first-frame-not-hello')
    key = message['hello'].get('key')
    if not isinstance(key, list) or len(key) != 32 or any(type(v) is not int or not 0 <= v <= 255 for v in key):
        # bytes() accepts bools and raises TypeError for nested/non-integer
        # values. Validate the upstream byte-array encoding before conversion.
        raise ValueError('invalid-hello-key')
    return header + body, message['hello']


class ConfigError(ValueError):
    pass


def fingerprint(der):
    return hashlib.sha256(der).hexdigest()


def validate(config):
    """Reject any configuration that would widen upstream's call graph or weaken peer pinning."""
    def need(condition, message):
        if not condition:
            raise ConfigError(message)
    need(isinstance(config, dict), 'configuration must be an object')
    role = config.get('role')
    need(role in ROLES, f'unknown role {role!r}')
    need(type(config.get('packetProfile', 'fzkml-standin-v1')) is str
         and config.get('packetProfile', 'fzkml-standin-v1') in PACKET_PROFILES,
         'unsupported packet observation profile')
    for key in ('ca', 'cert', 'key', 'sockets', 'observations'):
        need(isinstance(config.get(key), str) and config[key], f'{key} must be a path')
    peers = config.get('peers', {})
    need(isinstance(peers, dict), 'peers must be an object')
    need(set(peers) == set(DIALS.get(role, ())), f'{role} must dial exactly {sorted(DIALS.get(role, ()))}')
    for name, peer in peers.items():
        need(isinstance(peer, dict) and set(peer) == {'address', 'port', 'serverName', 'fingerprint'},
             f'peer {name} needs exactly address, port, serverName and fingerprint')
        need(isinstance(peer['port'], int) and 1 <= peer['port'] <= 65535, f'peer {name} port')
        need(isinstance(peer['fingerprint'], str) and len(peer['fingerprint']) == 64 and set(peer['fingerprint']) <= HEX64,
             f'peer {name} fingerprint must be 64 lowercase hex')
    listen = config.get('listen')
    if role in ACCEPTS:
        need(isinstance(listen, dict) and set(listen) == {'address', 'port', 'enrolled', 'helloKeys'}, f'{role} must listen')
        need(isinstance(listen['port'], int) and 1 <= listen['port'] <= 65535, 'listen port')
        enrolled = listen['enrolled']
        need(isinstance(enrolled, dict) and enrolled, 'enrolled must map fingerprints to roles')
        need(len(set(enrolled.values())) == len(enrolled), 'each enrolled role needs exactly one fingerprint')
        for fp, name in enrolled.items():
            need(len(fp) == 64 and set(fp) <= HEX64, 'enrolled fingerprint must be 64 lowercase hex')
            need(name in ROLES, f'enrolled role {name!r} unknown')
        keys = listen['helloKeys']
        need(isinstance(keys, dict) and set(keys) == set(ACCEPTS[role]),
             f'helloKeys must give the upstream public key of exactly {sorted(ACCEPTS[role])}')
        for name, key in keys.items():
            need(isinstance(key, str) and len(key) == 64 and set(key) <= HEX64, f'helloKeys[{name}] must be 64 lowercase hex')
    else:
        need(listen is None, f'{role} has no inbound edge and must not listen')
    return config


class Observations:
    def __init__(self, path):
        self.path = Path(path)
        self.lock = threading.Lock()

    def write(self, record):
        with self.lock, self.path.open('a') as out:
            out.write(json.dumps(record, sort_keys=True) + '\n')


class Guarded:
    """An SSL socket shared by the two copy directions. OpenSSL forbids concurrent read and write on one connection,
    so every operation holds a lock; reads use a short timeout so a waiting reader never starves the writer."""
    POLL = 0.02

    def __init__(self, sock):
        self.sock, self.lock = sock, threading.Lock()
        sock.settimeout(self.POLL)

    def recv(self, n):
        while True:
            with self.lock:
                try:
                    return self.sock.recv(n)
                except (socket.timeout, ssl.SSLWantReadError):
                    pass
            time.sleep(0)  # let the writer take the lock

    def sendall(self, data):
        with self.lock:
            self.sock.settimeout(None)
            try:
                self.sock.sendall(data)
            finally:
                self.sock.settimeout(self.POLL)

    def shutdown(self, how):
        with self.lock:
            try:
                self.sock.shutdown(how)
            except (OSError, ValueError):
                pass

    def close(self):
        with self.lock:
            self.sock.close()


def pump(source, sink, counter, key, markers=FRAME_MARKERS):
    """Copy until EOF; count bytes and look for the frame marker across chunk boundaries."""
    tail = b''
    try:
        while True:
            chunk = source.recv(65536)
            if not chunk:
                break
            counter[key + 'Bytes'] += len(chunk)
            window = tail + chunk
            if any(m in window for m in markers):
                counter[key + 'FrameMarker'] = True
            tail = window[-(max(len(m) for m in markers) - 1):]
            sink.sendall(chunk)
    except OSError:
        pass
    finally:
        try:
            sink.shutdown(socket.SHUT_WR)
        except OSError:
            pass


def splice(local, remote, record, observations, forwarded=b'', markers=FRAME_MARKERS):
    counter = {'sentBytes': len(forwarded), 'receivedBytes': 0, 'sentFrameMarker': False, 'receivedFrameMarker': False}
    started = time.monotonic()
    local, remote = (Guarded(s) if isinstance(s, ssl.SSLSocket) else s for s in (local, remote))
    back = threading.Thread(target=pump, args=(remote, local, counter, 'received', markers), daemon=True)
    back.start()
    pump(local, remote, counter, 'sent', markers)
    back.join()
    for s in (local, remote):
        try:
            s.close()
        except OSError:
            pass
    record.update(counter, seconds=round(time.monotonic() - started, 6))
    observations.write(record)


def client_context(config):
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    context.minimum_version = ssl.TLSVersion.TLSv1_3
    context.verify_flags |= ssl.VERIFY_X509_STRICT
    context.load_verify_locations(config['ca'])
    context.load_cert_chain(config['cert'], config['key'])
    return context


def server_context(config):
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_3
    context.verify_mode = ssl.CERT_REQUIRED
    context.verify_flags |= ssl.VERIFY_X509_STRICT
    context.load_verify_locations(config['ca'])
    context.load_cert_chain(config['cert'], config['key'])
    return context


def dial(config, name, peer, local, observations):
    record = {'role': config['role'], 'edge': f"{config['role']}->{name}", 'direction': 'outbound', 'at': time.time()}
    try:
        raw = socket.create_connection((peer['address'], peer['port']), timeout=10)
        remote = client_context(config).wrap_socket(raw, server_hostname=peer['serverName'])
        remote.settimeout(None)
        presented = fingerprint(remote.getpeercert(binary_form=True))
        if presented != peer['fingerprint']:
            remote.close()
            raise ConnectionRefusedError('peer-fingerprint-mismatch')
        record['tls'] = remote.version()
    except (OSError, ssl.SSLError) as error:
        record.update(outcome='dial-failed', error=type(error).__name__, detail=str(error)[:200])
        observations.write(record)
        local.close()
        return
    record['outcome'] = 'spliced'
    splice(local, remote, record, observations,
           markers=PACKET_PROFILES[config.get('packetProfile', 'fzkml-standin-v1')])


def serve_outbound(config, name, peer, observations):
    path = Path(config['sockets']) / f'{name}.sock'
    if path.exists():
        path.unlink()
    listener = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    listener.bind(str(path))
    os.chmod(path, 0o600)
    listener.listen(64)
    while True:
        local, _ = listener.accept()
        threading.Thread(target=dial, args=(config, name, peer, local, observations), daemon=True).start()


def accept(config, context, raw, address, observations):
    role = config['role']
    record = {'role': role, 'direction': 'inbound', 'from': address[0], 'at': time.time()}
    try:
        tls = context.wrap_socket(raw, server_side=True)
    except (OSError, ssl.SSLError) as error:
        record.update(edge=f'?->{role}', outcome='tls-refused', error=type(error).__name__, detail=str(error)[:200])
        observations.write(record)
        raw.close()
        return
    presented = fingerprint(tls.getpeercert(binary_form=True))
    peer = config['listen']['enrolled'].get(presented)
    record.update(edge=f'{peer or "unenrolled"}->{role}', tls=tls.version(), peerFingerprint=presented)
    if peer is None or peer not in ACCEPTS[role]:
        record['outcome'] = 'unenrolled-certificate' if peer is None else 'edge-not-permitted'
        observations.write(record)
        tls.close()
        return
    try:
        tls.settimeout(10)
        frame, hello = first_hello(tls)
        tls.settimeout(None)
        key = hello.get('key')
        presented_key = bytes(key).hex() if isinstance(key, list) and len(key) == 32 else None
        record['helloRole'] = hello.get('role')
        if hello.get('role') != hello_role(peer) or presented_key != config['listen']['helloKeys'][peer]:
            raise PermissionError('hello-identity-mismatch')
    except (OSError, ValueError, ssl.SSLError) as error:
        record.update(outcome=str(error) if isinstance(error, PermissionError) else 'hello-unreadable',
                      error=type(error).__name__, detail=str(error)[:200])
        observations.write(record)
        tls.close()
        return
    local = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        local.connect(str(Path(config['sockets']) / f'{role}.sock'))
        local.sendall(frame)
    except OSError as error:
        record.update(outcome='role-unavailable', error=type(error).__name__)
        observations.write(record)
        tls.close()
        local.close()
        return
    record['outcome'] = 'spliced'
    splice(tls, local, record, observations, forwarded=frame,
           markers=PACKET_PROFILES[config.get('packetProfile', 'fzkml-standin-v1')])


def serve_inbound(config, observations):
    listen = config['listen']
    context = server_context(config)
    listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    listener.bind((listen['address'], listen['port']))
    listener.listen(64)
    while True:
        raw, address = listener.accept()
        threading.Thread(target=accept, args=(config, context, raw, address, observations), daemon=True).start()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--config', required=True)
    parser.add_argument('--ready', help='file written once every listener is bound')
    args = parser.parse_args()
    try:
        config = validate(json.loads(Path(args.config).read_text()))
    except (ConfigError, ValueError) as error:
        print(f'bridge configuration rejected: {error}', file=sys.stderr)
        return 2
    observations = Observations(config['observations'])
    threads = [threading.Thread(target=serve_outbound, args=(config, n, p, observations), daemon=True)
               for n, p in config['peers'].items()]
    if config.get('listen'):
        threads.append(threading.Thread(target=serve_inbound, args=(config, observations), daemon=True))
    for t in threads:
        t.start()
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline and not all((Path(config['sockets']) / f'{n}.sock').exists() for n in config['peers']):
        time.sleep(0.01)
    if args.ready:
        Path(args.ready).write_text(json.dumps({'role': config['role'], 'pid': os.getpid()}))
    for t in threads:
        t.join()
    return 0


if __name__ == '__main__':
    sys.exit(main())
