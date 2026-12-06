"""Count consumed HTTP message bytes, never payload values or TCP/TLS overhead."""
from http.client import HTTPConnection, HTTPResponse
from threading import Lock
from urllib.request import HTTPHandler, build_opener


class Meter:
    def __init__(self):
        self._lock = Lock()
        self._counts = {name: 0 for name in ('clientRequestBytes', 'clientResponseBytes',
                                            'brokerRequestBytes', 'brokerResponseBytes')}

    def add(self, name, count):
        if type(count) is not int or count < 0:
            raise ValueError('invalid byte observation')
        with self._lock:
            self._counts[name] += count

    def snapshot(self):
        with self._lock:
            return dict(self._counts)


class CountedIO:
    """Counts bytes returned by the parser's stream, including status/headers.

    Buffer prefetch and kernel retransmission are deliberately not counted.
    No byte contents, credentials, private inputs or URLs are retained.
    """
    def __init__(self, stream, meter, name):
        self.stream, self.meter, self.name = stream, meter, name

    def __getattr__(self, name):
        return getattr(self.stream, name)

    def read(self, *args):
        data = self.stream.read(*args)
        self.meter.add(self.name, len(data))
        return data

    def readline(self, *args):
        data = self.stream.readline(*args)
        self.meter.add(self.name, len(data))
        return data

    def read1(self, *args):
        data = self.stream.read1(*args)
        self.meter.add(self.name, len(data))
        return data

    def write(self, data):
        count = self.stream.write(data)
        if type(count) is not int:
            raise ValueError('stream did not report bytes written')
        self.meter.add(self.name, count)
        return count


def measured_opener(meter):
    class Response(HTTPResponse):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, **kwargs)
            self.fp = CountedIO(self.fp, meter, 'clientResponseBytes')

    class Connection(HTTPConnection):
        response_class = Response

        def send(self, data):
            # This conformance client sends only the generated headers/byte body.
            # File/iterator uploads need a separately measured implementation.
            if not isinstance(data, (bytes, bytearray, memoryview)):
                raise ValueError('unsupported measured upload')
            super().send(data)
            meter.add('clientRequestBytes', len(data))

    class Handler(HTTPHandler):
        def http_open(self, request):
            return self.do_open(Connection, request)

    return build_opener(Handler())
