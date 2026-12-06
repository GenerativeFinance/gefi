"""Bridge allow-list, configuration and first-frame checks that need no root, namespaces or upstream binaries."""
import json
from pathlib import Path
import socket
import sys
import threading
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bridge  # noqa: E402
import pilot  # noqa: E402

FP = {role: f'{i:064x}' for i, role in enumerate(bridge.ROLES, start=1)}


def config(role, **changes):
    value = {'role': role, 'ca': 'ca.pem', 'cert': 'c.pem', 'key': 'c.key', 'sockets': 's', 'observations': 'o',
             'peers': {p: {'address': '10.0.0.1', 'port': 7443, 'serverName': f'{p}.test', 'fingerprint': FP[p]}
                       for p in bridge.DIALS.get(role, ())},
             'listen': None}
    if role in bridge.ACCEPTS:
        value['listen'] = {'address': '10.0.0.2', 'port': 7443, 'enrolled': {FP[r]: r for r in bridge.ROLES},
                           'helloKeys': {r: FP[r] for r in bridge.ACCEPTS[role]}}
    value.update(changes)
    return value


class CallGraph(unittest.TestCase):
    def test_packet_observation_profile_is_explicit_and_bounded(self):
        self.assertEqual(bridge.validate(config('client-1'))['role'], 'client-1')
        self.assertEqual(bridge.validate(config('client-1', packetProfile='fzkml-hpke-v1'))['packetProfile'], 'fzkml-hpke-v1')
        for value in ('unapproved', None, {}, True):
            with self.subTest(value=value):
                with self.assertRaises(bridge.ConfigError):
                    bridge.validate(config('client-1', packetProfile=value))

    def test_hpke_packet_marker_is_observed_across_real_stream_fragments(self):
        incoming, sender = socket.socketpair()
        receiver, outgoing = socket.socketpair()
        counts = {'sentBytes': 0, 'sentFrameMarker': False}
        thread = threading.Thread(target=bridge.pump, args=(incoming, outgoing, counts, 'sent', bridge.PACKET_PROFILES['fzkml-hpke-v1']))
        thread.start()
        chunks = (b'{"ty', b'pe":"pack', b'et","frame":"public-synthetic"}')
        for chunk in chunks: sender.sendall(chunk)
        sender.shutdown(socket.SHUT_WR)
        data = bytearray()
        while chunk := receiver.recv(4096): data.extend(chunk)
        thread.join(2)
        self.assertFalse(thread.is_alive())
        self.assertEqual(bytes(data), b''.join(chunks))
        self.assertEqual(counts['sentBytes'], len(data))
        self.assertTrue(counts['sentFrameMarker'])
        for sock in (incoming, sender, receiver, outgoing): sock.close()

    def test_allow_list_is_upstream_call_graph(self):
        self.assertEqual(bridge.ACCEPTS['authority'], ('coordinator', 'operator'))
        self.assertEqual(bridge.ACCEPTS['coordinator'], bridge.CLIENTS)
        for r in bridge.RECIPIENTS:
            self.assertEqual(set(bridge.ACCEPTS[r]), {*bridge.CLIENTS, 'coordinator'})
        # Every dial edge is accepted by its server and vice versa.
        dial_edges = {(src, dst) for src, dsts in bridge.DIALS.items() for dst in dsts}
        accept_edges = {(src, dst) for dst, srcs in bridge.ACCEPTS.items() for src in srcs}
        self.assertEqual(dial_edges, accept_edges)

    def test_no_edge_carries_client_traffic_into_the_authority(self):
        self.assertFalse(set(bridge.CLIENTS) & set(bridge.ACCEPTS['authority']))
        for r in bridge.RECIPIENTS:
            self.assertNotIn(r, bridge.DIALS)  # recipients never dial anyone

    def test_hello_role_names(self):
        self.assertEqual(bridge.hello_role('client-2'), 'client')
        self.assertEqual(bridge.hello_role('coordinator'), 'coordinator')
        self.assertEqual(bridge.hello_role('operator'), 'operator')


class Validation(unittest.TestCase):
    def test_every_role_accepts_its_exact_configuration(self):
        for role in bridge.ROLES:
            with self.subTest(role=role):
                bridge.validate(config(role))

    def rejects(self, value, fragment):
        with self.assertRaises(bridge.ConfigError) as caught:
            bridge.validate(value)
        self.assertIn(fragment, str(caught.exception))

    def test_extra_or_missing_peer_rejected(self):
        widened = config('client-1')
        widened['peers']['authority'] = dict(widened['peers']['coordinator'])
        self.rejects(widened, 'must dial exactly')
        narrowed = config('client-1')
        del narrowed['peers']['recipient-3']
        self.rejects(narrowed, 'must dial exactly')

    def test_peer_pin_required_and_well_formed(self):
        for bad in ('', 'A' * 64, '0' * 63, None):
            value = config('coordinator')
            value['peers']['authority']['fingerprint'] = bad
            self.rejects(value, 'fingerprint')
        value = config('coordinator')
        del value['peers']['authority']['serverName']
        self.rejects(value, 'needs exactly')

    def test_server_must_listen_and_client_must_not(self):
        self.rejects(config('recipient-1', listen=None), 'must listen')
        self.rejects(config('client-1', listen=config('recipient-1')['listen']), 'must not listen')

    def test_hello_keys_cover_exactly_the_accepted_roles(self):
        value = config('authority')
        value['listen']['helloKeys']['client-1'] = FP['client-1']
        self.rejects(value, 'helloKeys')
        value = config('recipient-2')
        del value['listen']['helloKeys']['coordinator']
        self.rejects(value, 'helloKeys')

    def test_one_fingerprint_per_enrolled_role(self):
        value = config('coordinator')
        value['listen']['enrolled']['f' * 64] = 'client-1'
        self.rejects(value, 'exactly one fingerprint')

    def test_unknown_role_rejected(self):
        value = config('client-1')
        value['role'] = 'client-4'
        self.rejects(value, 'unknown role')


class FirstHello(unittest.TestCase):
    def frame(self, message):
        body = json.dumps(message).encode()
        return len(body).to_bytes(4, 'big') + body

    def read(self, data):
        a, b = socket.socketpair()
        with a, b:
            threading.Thread(target=a.sendall, args=(data,)).start()
            return bridge.first_hello(b)

    def test_reads_exactly_one_hello_frame(self):
        hello = {'role': 'client', 'key': list(range(32))}
        frame = self.frame({'type': 'hello', 'hello': hello, 'enrollment': None, 'credential': None})
        raw, parsed = self.read(frame + b'trailing')
        self.assertEqual(raw, frame)
        self.assertEqual(parsed, hello)

    def test_non_hello_first_frame_rejected(self):
        with self.assertRaisesRegex(ValueError, 'not-hello'):
            self.read(self.frame({'type': 'packet', 'contribution': {}, 'frame': ''}))

    def test_oversized_first_frame_rejected_before_reading_it(self):
        with self.assertRaisesRegex(ValueError, 'too-large'):
            self.read((bridge.FIRST_FRAME_LIMIT + 1).to_bytes(4, 'big'))

    def test_truncated_hello_rejected(self):
        a, b = socket.socketpair()
        with a, b:
            a.sendall((100).to_bytes(4, 'big') + b'{')
            a.shutdown(socket.SHUT_WR)
            with self.assertRaises(ConnectionError):
                bridge.first_hello(b)

    def test_malformed_key_rejects_before_identity_conversion(self):
        for bad in [None, '00' * 32, [0] * 31, [0] * 33,
                    *[[value] + [0] * 31 for value in (True, False, -1, 256, 1.0, None, [], {}, '1')]]:
            with self.subTest(key=bad), self.assertRaisesRegex(ValueError, 'invalid-hello-key'):
                self.read(self.frame({'type': 'hello', 'hello': {'role': 'client', 'key': bad}}))

    def test_deeply_nested_json_rejects_without_recursion_escape(self):
        # 30000 levels exceed the JSON decoder's nesting limit on Python 3.11-3.13 (2000 does not on 3.12+)
        # while the frame stays under FIRST_FRAME_LIMIT, so the parser path, not the size check, is exercised.
        depth = 30000
        body = b'{"type":"hello","hello":' + b'[' * depth + b'0' + b']' * depth + b'}'
        self.assertLess(len(body), bridge.FIRST_FRAME_LIMIT)
        with self.assertRaisesRegex(ValueError, 'invalid-hello-json'):
            self.read(len(body).to_bytes(4, 'big') + body)


class FrameMarker(unittest.TestCase):
    def pumped(self, chunks):
        a, b = socket.socketpair()
        c, d = socket.socketpair()
        counter = {'sentBytes': 0, 'sentFrameMarker': False}
        with a, b, c, d:
            def feed():
                for chunk in chunks:
                    a.sendall(chunk)
                a.shutdown(socket.SHUT_WR)
            threading.Thread(target=feed).start()
            bridge.pump(b, c, counter, 'sent')
            received = b''
            while True:
                data = d.recv(65536)
                if not data:
                    break
                received += data
        return counter, received

    def test_marker_split_across_chunks_is_seen_and_bytes_unchanged(self):
        marker = b'FZKPKT01'.hex().encode()
        chunks = [b'{"frame":"' + marker[:7], marker[7:] + b'00"}']
        counter, received = self.pumped(chunks)
        self.assertTrue(counter['sentFrameMarker'])
        self.assertEqual(received, b''.join(chunks))
        self.assertEqual(counter['sentBytes'], len(received))

    def test_no_marker(self):
        counter, _ = self.pumped([b'{"type":"submit"}'])
        self.assertFalse(counter['sentFrameMarker'])


class Reference(unittest.TestCase):
    def test_round_even(self):
        self.assertEqual(pilot.round_even(6, 4), 2)    # 1.5 -> 2
        self.assertEqual(pilot.round_even(10, 4), 2)   # 2.5 -> 2
        self.assertEqual(pilot.round_even(-6, 4), -2)  # -1.5 -> -2
        self.assertEqual(pilot.round_even(-10, 4), -2)
        self.assertEqual(pilot.round_even(7, 4), 2)

    def test_independent_reference_round(self):
        self.assertEqual(pilot.reference_release(),
                         {'updates': [10, 10, 6], 'weighted_sum': 36, 'denominator': 4, 'model': 9})


if __name__ == '__main__':
    unittest.main()
