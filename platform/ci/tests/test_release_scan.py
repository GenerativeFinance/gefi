import io
import tarfile
import unittest
from scan_release import scan_bytes


def bundle(entries):
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode="w") as archive:
        for path, content, kind in entries:
            item = tarfile.TarInfo(path); item.size = len(content); item.type = kind
            if kind == tarfile.SYMTYPE: item.linkname = "/private/witness"
            archive.addfile(item, io.BytesIO(content))
    return stream.getvalue()


class ExactReleaseScanTests(unittest.TestCase):
    def test_actual_regular_file_bytes_and_notices_are_hashed(self):
        data = bundle([("app.bin", b"synthetic-app", tarfile.REGTYPE), ("LICENSE", b"synthetic-license", tarfile.REGTYPE)])
        scan = scan_bytes(data)
        self.assertEqual(len(scan["files"]), 2); self.assertEqual(scan["artifactBytes"], len(data))

    def test_traversal_duplicate_link_and_hidden_trailing_bytes_rejected(self):
        for entries in [[("../witness", b"x", tarfile.REGTYPE)], [("a", b"x", tarfile.REGTYPE), ("a", b"y", tarfile.REGTYPE)], [("link", b"", tarfile.SYMTYPE)]]:
            with self.subTest(entries=entries), self.assertRaises(ValueError): scan_bytes(bundle(entries))
        with self.assertRaises(ValueError): scan_bytes(bundle([("a", b"x", tarfile.REGTYPE)]) + b"hidden")

    def test_empty_or_oversized_packages_do_not_pass(self):
        with self.assertRaises(ValueError): scan_bytes(bundle([]))
        with self.assertRaises(ValueError): scan_bytes(bundle([("a", b"1234", tarfile.REGTYPE)]), max_file_bytes=3)
