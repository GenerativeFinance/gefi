"""Fixtures for bounded archive extraction and the strict JSONL reader (#1616). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_bounded_archive

Hosted `python-ci-tests` discovers this file with the rest of `ci/tests`.

Every archive is built here from synthetic bytes, so each case states its input and its expected `reason` next to each
other. After every refusal the test also checks that nothing was left in, or written outside, the quarantine root.
"""
import hashlib
import io
import json
import os
import stat
import struct
import sys
import tempfile
import unittest
import warnings
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from intelligence import bounded_archive as ba  # noqa: E402
from intelligence import strict_jsonl as sj  # noqa: E402

FIXED = (2026, 12, 19, 0, 0, 0)
F = sj.Field
REGISTRY = {
    "gefi.ci-intel.synthetic-result.v1": {
        "schema": F("string"),
        "test": F("string"),
        "passed": F("boolean"),
        "duration_ms": F("integer"),
        "score": F("number", required=False),
        "revision": F("sha"),
        "artifact": F("digest"),
        "tags": F(("array", "string"), required=False),
        "runner": F(("object", {"os": F("string"), "cores": F("integer")}), required=False),
    },
}
SHA = "6958fd36cf509f1c4be50891d5cc5eedddbe4ccf"
DIGEST = "sha256:" + "ab" * 32


def record(**override):
    base = {"schema": "gefi.ci-intel.synthetic-result.v1", "test": "t1", "passed": True, "duration_ms": 12,
            "revision": SHA, "artifact": DIGEST}
    base.update(override)
    return base


def jsonl(*records):
    return "".join(json.dumps(r, separators=(",", ":")) + "\n" for r in records).encode()


def member(name, data=b"", *, mode=None, method=zipfile.ZIP_DEFLATED):
    info = zipfile.ZipInfo(name, date_time=FIXED)
    info.compress_type = method
    if mode is not None:
        info.external_attr = mode << 16
        info.create_system = 3
    return info, data


def build(*members):
    buffer = io.BytesIO()
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")  # zipfile warns on duplicate names, which some fixtures need
        with zipfile.ZipFile(buffer, "w") as archive:
            for info, data in members:
                archive.writestr(info, data)
    return buffer.getvalue()


def patch_headers(data, *, name_byte=None, flags=None):
    """Patch the first member's raw headers: one byte of its name (local and central) or its general-purpose flags.

    zipfile's writer cuts names at NUL and resets the flags, so these cases have to be written as raw bytes.
    """
    data = bytearray(data)
    local, central = data.index(b"PK\x03\x04"), data.index(b"PK\x01\x02")
    if name_byte is not None:
        offset, value = name_byte
        data[local + 30 + offset] = value
        data[central + 46 + offset] = value
    if flags is not None:
        struct.pack_into("<H", data, local + 6, flags)
        struct.pack_into("<H", data, central + 8, flags)
    return bytes(data)


def patch_declared_size(data, new_size):
    """Rewrite the uncompressed size in the local and central headers of the first member."""
    data = bytearray(data)
    local = data.index(b"PK\x03\x04")
    struct.pack_into("<I", data, local + 22, new_size)
    central = data.index(b"PK\x01\x02")
    struct.pack_into("<I", data, central + 24, new_size)
    return bytes(data)


VALID = jsonl(record(), record(test="t2", passed=False, tags=["a"], runner={"os": "linux", "cores": 4}))


class Quarantine(unittest.TestCase):
    def setUp(self):
        self.outer = Path(tempfile.mkdtemp(prefix="gefi-1616-"))
        self.root = self.outer / "quarantine"
        self.root.mkdir()
        self.addCleanup(lambda: __import__("shutil").rmtree(self.outer, ignore_errors=True))

    def outside(self):
        return sorted(p.relative_to(self.outer).as_posix() for p in self.outer.rglob("*"))

    def refused(self, data, reason, limits=None):
        before = self.outside()
        with self.assertRaises(ba.ArchiveRefused) as caught:
            ba.extract_to_quarantine(data, self.root, limits)
        self.assertEqual(caught.exception.reason, reason)
        self.assertEqual(list(self.root.iterdir()), [], "a refused archive must leave nothing in quarantine")
        self.assertEqual(self.outside(), before, "nothing may be written outside quarantine")
        return caught.exception


class Extraction(Quarantine):
    def test_valid_archive_extracts_inside_a_fresh_private_directory(self):
        data = build(member("reports/"), member("reports/python.jsonl", VALID),
                     member("summary.json", json.dumps(record()).encode()))
        report = ba.extract_to_quarantine(data, self.root)
        target = Path(report["quarantine"])
        self.assertEqual(target.parent, self.root)
        self.assertEqual(stat.S_IMODE(os.stat(target).st_mode), 0o700)
        self.assertEqual([f["name"] for f in report["files"]], ["reports/python.jsonl", "summary.json"])
        python = target / "reports" / "python.jsonl"
        self.assertEqual(stat.S_IMODE(os.stat(python).st_mode), 0o600)
        self.assertEqual(report["files"][0]["sha256"], hashlib.sha256(VALID).hexdigest())
        self.assertEqual(report["archive_sha256"], hashlib.sha256(data).hexdigest())
        self.assertEqual(report["contract"], "gefi.ci-intel.quarantine-extraction.v1")
        parsed = sj.read_extraction(report, REGISTRY)
        self.assertEqual(len(parsed["reports/python.jsonl"]["records"]), 2)
        ba.remove_quarantine(report, self.root)
        self.assertEqual(list(self.root.iterdir()), [])

    def test_traversal_and_unsafe_names_are_refused(self):
        for name in ["../evil.json", "/abs.json", "a/../../evil.json", "C:/evil.json", "a\\b.json", "a/./b.json",
                     "a//b.json", "caf\u00e9.json", "tab\t.json", "dir\n/x.json", "x" * 201 + ".json"]:
            with self.subTest(name=name):
                self.refused(build(member(name, VALID)), "member_name_refused")

    def test_nul_in_a_stored_name_is_refused(self):
        # "evil.json?.txt" with the "?" patched to NUL: zipfile would read it back as "evil.json".
        data = patch_headers(build(member("evil.json_.txt", VALID)), name_byte=(9, 0))
        self.refused(data, "member_name_refused")

    def test_path_depth_is_bounded(self):
        self.refused(build(member("a/b/c/d/e/f/g.json", VALID)), "member_path_too_deep")
        ba.extract_to_quarantine(build(member("a/b/c/d/e/g.json", VALID)), self.root)

    def test_symlink_special_and_encrypted_members_are_refused(self):
        self.refused(build(member("link.json", b"/etc/passwd", mode=stat.S_IFLNK | 0o777)), "member_symlink_refused")
        self.refused(build(member("fifo.json", b"", mode=stat.S_IFIFO | 0o644)), "member_type_refused")
        self.refused(build(member("dev.json", b"", mode=stat.S_IFCHR | 0o644)), "member_type_refused")
        self.refused(build(member("dir.json", b"", mode=stat.S_IFDIR | 0o755)), "member_type_refused")
        self.refused(patch_headers(build(member("secret.json", VALID)), flags=0x1), "member_encrypted_refused")
        self.refused(build(member("b.json", VALID, method=zipfile.ZIP_BZIP2)), "member_method_refused")

    def test_duplicates_including_case_and_file_as_directory(self):
        self.refused(build(member("a.json", VALID), member("a.json", VALID)), "member_duplicate")
        self.refused(build(member("A.json", VALID), member("a.json", VALID)), "member_duplicate")
        self.refused(build(member("x.json", VALID), member("x.json/y.json", VALID)), "member_duplicate")

    def test_suffix_member_count_and_empty_archive(self):
        self.refused(build(member("run.sh", b"echo hi\n")), "member_suffix_refused")
        self.refused(build(member("a.json.exe", VALID)), "member_suffix_refused")
        many = build(*[member(f"m{i}.json", VALID) for i in range(5)])
        self.refused(many, "archive_too_many_members", ba.Limits(max_members=4))
        self.refused(build(member("empty/")), "archive_empty")

    def test_not_a_zip_and_truncated_zip(self):
        self.refused(b"this is not a zip archive", "archive_invalid")
        good = build(member("a.json", VALID))
        self.refused(good[: len(good) // 2], "archive_invalid")

    def test_zip_bomb_surrogate_is_stopped_by_ratio_while_decompressing(self):
        bomb = build(member("bomb.jsonl", b"\0" * (8 * 1024 * 1024)))
        self.assertLess(len(bomb), 64 * 1024)
        error = self.refused(bomb, "member_ratio_refused")
        self.assertEqual(error.member, 0)

    def test_member_and_total_uncompressed_limits_count_real_bytes(self):
        stored = build(member("big.jsonl", VALID * 100, method=zipfile.ZIP_STORED))
        self.refused(stored, "member_too_large", ba.Limits(max_member_bytes=len(VALID) * 10))
        two = build(member("a.jsonl", VALID * 50, method=zipfile.ZIP_STORED),
                    member("b.jsonl", VALID * 50, method=zipfile.ZIP_STORED))
        self.refused(two, "archive_too_large_uncompressed", ba.Limits(max_uncompressed_bytes=len(VALID) * 70))

    def test_declared_size_that_lies_is_refused(self):
        honest = build(member("a.jsonl", VALID * 20))
        with self.subTest("declared smaller than real"):
            error = self.refused(patch_declared_size(honest, 10), "archive_invalid")
            self.assertEqual(error.member, 0)
        with self.subTest("declared larger than real"):
            self.refused(patch_declared_size(honest, len(VALID) * 20 + 500), "member_size_mismatch")

    def test_compressed_size_limit_is_checked_before_opening(self):
        data = build(member("a.jsonl", VALID))
        self.refused(data, "archive_too_large", ba.Limits(max_compressed_bytes=len(data) - 1))

    def test_quarantine_root_must_be_a_real_directory(self):
        data = build(member("a.jsonl", VALID))
        for root in [self.outer / "missing", self.outer / "file"]:
            if root.name == "file":
                root.write_text("x")
            with self.subTest(root=root.name), self.assertRaises(ba.ArchiveRefused) as caught:
                ba.extract_to_quarantine(data, root)
            self.assertEqual(caught.exception.reason, "quarantine_root_invalid")
        link = self.outer / "link"
        link.symlink_to(self.root, target_is_directory=True)
        with self.assertRaises(ba.ArchiveRefused) as caught:
            ba.extract_to_quarantine(data, link)
        self.assertEqual(caught.exception.reason, "quarantine_root_invalid")

    def test_limits_are_validated(self):
        for bad in [dict(max_members=0), dict(max_ratio=-1), dict(max_member_bytes=True),
                    dict(allowed_suffixes=".json"), dict(allowed_suffixes=("json",)), dict(allowed_suffixes=())]:
            with self.subTest(bad=bad), self.assertRaises(ba.ArchiveRefused) as caught:
                ba.Limits(**bad)
            self.assertEqual(caught.exception.reason, "limits_invalid")

    def test_remove_quarantine_refuses_paths_outside_the_root(self):
        with self.assertRaises(ba.ArchiveRefused):
            ba.remove_quarantine({"quarantine": str(self.outer)}, self.root)

    def test_extracted_file_changed_or_replaced_is_refused_on_read(self):
        report = ba.extract_to_quarantine(build(member("a.jsonl", VALID), member("b.jsonl", VALID)), self.root)
        target = Path(report["quarantine"])
        (target / "a.jsonl").write_bytes(VALID.replace(b"t1", b"t9"))
        with self.assertRaises(sj.ExtractionChanged):
            sj.read_extraction(report, REGISTRY)
        (target / "a.jsonl").write_bytes(VALID)
        (target / "b.jsonl").unlink()
        (target / "b.jsonl").symlink_to(target / "a.jsonl")
        with self.assertRaises(sj.ExtractionChanged):
            sj.read_extraction(report, REGISTRY)

    def test_replaced_directory_is_refused_even_when_member_bytes_match(self):
        report = ba.extract_to_quarantine(build(member("nested/file.jsonl", VALID)), self.root)
        target = Path(report["quarantine"])
        (target / "nested").rename(target / "retained")
        (target / "nested").symlink_to(target / "retained", target_is_directory=True)
        with self.assertRaises(sj.ExtractionChanged) as caught:
            sj.read_extraction(report, REGISTRY)
        self.assertEqual(str(caught.exception), "extraction_changed")

    def test_extraction_size_is_checked_before_reading_member(self):
        report = ba.extract_to_quarantine(build(member("a.jsonl", VALID)), self.root)
        target = Path(report["quarantine"]) / "a.jsonl"
        target.unlink()
        with self.assertRaises(sj.JsonlRefused) as caught:
            sj.read_extraction(report, REGISTRY, sj.Limits(max_total_bytes=len(VALID) - 1))
        self.assertEqual(caught.exception.reason, "input_too_large")

    def test_parse_refusal_inside_an_extraction_names_the_member(self):
        bad = VALID + b'{"schema":"gefi.ci-intel.synthetic-result.v1","schema":"x"}\n'
        report = ba.extract_to_quarantine(build(member("bad.jsonl", bad)), self.root)
        with self.assertRaises(sj.JsonlRefused) as caught:
            sj.read_extraction(report, REGISTRY)
        self.assertEqual((caught.exception.reason, caught.exception.line, caught.exception.member),
                         ("duplicate_key", 3, "bad.jsonl"))


class StrictJsonl(unittest.TestCase):
    def refused(self, data, reason, line=None, field=None, limits=None, parse=sj.parse_jsonl):
        with self.assertRaises(sj.JsonlRefused) as caught:
            parse(data, REGISTRY, limits)
        self.assertEqual(caught.exception.reason, reason)
        if line is not None:
            self.assertEqual(caught.exception.line, line)
        if field is not None:
            self.assertEqual(caught.exception.field, field)
        return caught.exception

    def test_valid_document(self):
        result = sj.parse_jsonl(VALID, REGISTRY)
        self.assertEqual(len(result["records"]), 2)
        self.assertEqual(result["schemas"], {"gefi.ci-intel.synthetic-result.v1": 2})
        self.assertEqual(result["sha256"], hashlib.sha256(VALID).hexdigest())
        self.assertEqual(sj.parse_jsonl(VALID.rstrip(b"\n"), REGISTRY)["records"], result["records"])

    def test_invalid_utf8_bom_and_control_characters(self):
        good = jsonl(record())
        self.refused(b"\xff" + good, "utf8_invalid", 1)
        self.refused(good + good.replace(b"t1", b"t\xc0\xaf"), "utf8_invalid", 2)       # overlong encoding
        self.refused(good.replace(b"t1", b"t\xed\xa0\x80"), "utf8_invalid", 1)         # encoded surrogate
        self.refused(b"\xef\xbb\xbf" + good, "bom_refused", 1)
        self.refused(good.replace(b"\n", b"\r\n"), "control_character", 1)
        self.refused(good.replace(b"t1", b"t\x01"), "control_character", 1)
        self.refused(good.replace(b"t1", b"t\t1"), "control_character", 1)               # raw tab inside a string
        self.refused(good + b"\n" + good, "blank_line", 2)
        self.refused(b"", "blank_line", 1)

    def test_duplicate_keys_top_level_and_nested(self):
        top = b'{"schema":"gefi.ci-intel.synthetic-result.v1","test":"a","test":"b"}\n'
        self.refused(jsonl(record()) + top, "duplicate_key", 2)
        nested = (b'{"schema":"gefi.ci-intel.synthetic-result.v1","runner":{"os":"a","os":"b","cores":1}}\n')
        self.refused(nested, "duplicate_key", 1)

    def test_non_finite_numbers(self):
        for token in [b"NaN", b"Infinity", b"-Infinity", b"1e999"]:
            with self.subTest(token=token):
                line = jsonl(record()).replace(b'"duration_ms":12', b'"score":' + token + b',"duration_ms":12')
                self.refused(line, "non_finite_number", 1)

    def test_depth_is_measured_before_decoding(self):
        self.refused(b"[" * 100_000 + b"]" * 100_000 + b"\n", "too_deep", 1)
        brackets_in_string = record(test="[[[[[[[[[[[[[[[[[[[[[[[[{{{{{{{{{{{{{{{{{{{{")
        self.assertEqual(len(sj.parse_jsonl(jsonl(brackets_in_string), REGISTRY)["records"]), 1)
        # An escaped quote must not end the string: 40 brackets after it are still string content.
        escaped_quote = record(test='a\\"' + "[" * 40)
        self.assertEqual(sj.parse_jsonl(jsonl(escaped_quote), REGISTRY)["records"][0]["test"], 'a\\"' + "[" * 40)
        backslash_then_quote = record(test="a\\", runner={"os": "x", "cores": 1})
        self.assertEqual(len(sj.parse_jsonl(jsonl(backslash_then_quote), REGISTRY)["records"]), 1)
        self.refused(jsonl(record(runner={"os": "x", "cores": 1})), "too_deep", 1, limits=sj.Limits(max_depth=1))

    def test_size_limits(self):
        good = jsonl(record())
        self.refused(good + jsonl(record(test="x" * 300)), "line_too_long", 2, limits=sj.Limits(max_line_bytes=300))
        self.refused(good * 4, "too_many_lines", 4, limits=sj.Limits(max_lines=3))
        self.refused(good * 4, "input_too_large", limits=sj.Limits(max_total_bytes=len(good) * 4 - 1))

    def test_closed_schema(self):
        self.refused(jsonl(record(extra=1)), "field_unknown", 1, "<unknown-field>")
        self.refused(jsonl(record(**{"sk-live key": 1})), "field_unknown", 1, "<unknown-field>")
        missing = record()
        del missing["passed"]
        self.refused(jsonl(missing), "field_missing", 1, "passed")
        self.refused(jsonl(record(duration_ms=True)), "field_type", 1, "duration_ms")
        self.refused(jsonl(record(duration_ms=1.5)), "field_type", 1, "duration_ms")
        self.refused(jsonl(record(revision=SHA.upper())), "field_type", 1, "revision")
        self.refused(jsonl(record(revision=SHA + "\n")), "field_type", 1, "revision")  # `$` would accept this
        self.refused(jsonl(record(artifact=DIGEST + "\n")), "field_type", 1, "artifact")
        self.refused(jsonl(record(artifact="sha256:" + "a" * 63)), "field_type", 1, "artifact")
        self.refused(jsonl(record(tags=["a", 1])), "field_type", 1, "tags[1]")
        self.refused(jsonl(record(runner={"os": "x", "cores": 1, "gpu": True})), "field_unknown", 1,
                     "runner.<unknown-field>")
        self.refused(jsonl(record(runner={"os": "x"})), "field_missing", 1, "runner.cores")
        self.refused(jsonl(record(schema="gefi.ci-intel.synthetic-result.v2")), "schema_unknown", 1)
        self.refused(b'{"test":"t1"}\n', "schema_missing", 1)
        self.refused(b'["not", "an", "object"]\n', "record_not_object", 1)
        self.refused(b'{"schema": 1}\n', "schema_unknown", 1)
        self.refused(b'{"schema":"gefi.ci-intel.synthetic-result.v1",}\n', "json_invalid", 1)

    def test_refusals_never_echo_record_content(self):
        canary = "SYNTHETIC-CANARY-" + "q" * 24
        cases = [jsonl(record(extra=canary)), jsonl(record(passed=canary)),
                 ('{"schema":"gefi.ci-intel.synthetic-result.v1","test":"%s","test":"x"}\n' % canary).encode(),
                 jsonl(record(**{canary: 1})), jsonl(record(**{canary.replace("-", "_"): 1}))]
        for data in cases:
            with self.subTest(data=data[:40]):
                with self.assertRaises(sj.JsonlRefused) as caught:
                    sj.parse_jsonl(data, REGISTRY)
                self.assertNotIn(canary, str(caught.exception))
                self.assertNotIn(canary, repr(caught.exception.__dict__))

    def test_json_document(self):
        pretty = json.dumps(record(), indent=2).encode() + b"\n"
        self.assertEqual(sj.parse_json(pretty, REGISTRY)["records"][0]["test"], "t1")
        self.refused(pretty.replace(b'"test"', b'"passed": false, "test"'), "duplicate_key", parse=sj.parse_json)
        self.refused(b"\xef\xbb\xbf" + pretty, "bom_refused", parse=sj.parse_json)
        self.refused(pretty.replace(b"\n", b"\r\n"), "control_character", parse=sj.parse_json)

    def test_registry_is_validated(self):
        bad = [{}, {"x": {}}, {"x": {"test": F("string")}}, {"x": {"schema": F("string", required=False)}},
               {"x": {"schema": F("string"), "y": F("float")}}, {"x": {"schema": F("string"), "y": "string"}},
               {"x": {"schema": F("string"), "y": F(("object", {}))}}]
        for registry in bad:
            with self.subTest(registry=registry), self.assertRaises(sj.JsonlRefused) as caught:
                sj.parse_jsonl(jsonl(record()), registry)
            self.assertEqual(caught.exception.reason, "registry_invalid")


if __name__ == "__main__":
    unittest.main()
