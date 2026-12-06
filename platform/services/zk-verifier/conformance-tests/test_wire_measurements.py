"""Actual loopback HTTP calibration, independent of the native proof relation."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
import sys
from threading import Thread
import unittest
from urllib.request import Request

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from wire_measurements import CountedIO, Meter, measured_opener


class WireMeasurements(unittest.TestCase):
    def test_real_http_request_response_counts_agree_at_both_ends(self):
        meter = Meter()
        payload = b'public-fixture-body'
        response = b'{"ok":true}'

        class Server(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def setup(self):
                super().setup()
                self.rfile = CountedIO(self.rfile, meter, 'brokerRequestBytes')
                self.wfile = CountedIO(self.wfile, meter, 'brokerResponseBytes')

            def do_POST(self):
                self.received = self.rfile.read(int(self.headers['content-length']))
                self.server.received = self.received
                self.send_response(200)
                self.send_header('content-length', str(len(response)))
                self.end_headers()
                self.wfile.write(response)

        server = ThreadingHTTPServer(('127.0.0.1', 0), Server)
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with measured_opener(meter).open(Request(f'http://127.0.0.1:{server.server_port}/public', data=payload), timeout=2) as r:
                self.assertEqual(r.read(), response)
            self.assertEqual(server.received, payload)
        finally:
            server.shutdown()
            server.server_close()
            thread.join()
        observed = meter.snapshot()
        self.assertEqual(observed['clientRequestBytes'], observed['brokerRequestBytes'])
        self.assertEqual(observed['clientResponseBytes'], observed['brokerResponseBytes'])
        self.assertGreater(observed['clientRequestBytes'], len(payload))
        self.assertGreater(observed['clientResponseBytes'], len(response))

    def test_partial_reads_and_writes_count_once_without_payload_metadata(self):
        meter = Meter()
        stream = CountedIO(BytesIO(b'header\nbody'), meter, 'clientResponseBytes')
        self.assertEqual(stream.readline(), b'header\n')
        self.assertEqual(stream.read(2), b'bo')
        self.assertEqual(stream.read(), b'dy')
        self.assertEqual(stream.read(), b'')
        output = CountedIO(BytesIO(), meter, 'clientRequestBytes')
        self.assertEqual(output.write(b'abcd'), 4)
        self.assertEqual(meter.snapshot(), {'clientRequestBytes': 4, 'clientResponseBytes': 11,
                                          'brokerRequestBytes': 0, 'brokerResponseBytes': 0})
        self.assertNotIn('body', str(meter.snapshot()))

    def test_unavailable_or_invalid_measurements_are_not_coerced(self):
        meter = Meter()
        for count in (None, -1, True, 1.2):
            with self.assertRaises(ValueError):
                meter.add('clientRequestBytes', count)
        class UnmeasuredWriter:
            def write(self, _data):
                return None
        with self.assertRaises(ValueError):
            CountedIO(UnmeasuredWriter(), meter, 'clientRequestBytes').write(b'ignored')
        self.assertEqual(sum(meter.snapshot().values()), 0)


if __name__ == '__main__':
    unittest.main()
