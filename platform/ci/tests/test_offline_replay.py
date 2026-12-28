"""The checks before an offline replay (#1528), on a tiny made-up archive. The sealed run itself needs user namespaces and a real
image; research/offline-replay/rehearse.py covers it."""
import copy
import datetime
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest

PLATFORM = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PLATFORM / "scripts"))
import offline_replay as tool  # noqa: E402

TODAY = datetime.date(2026, 12, 23)
RIGHTS = {"retain": True, "replay": True, "basis": "synthetic", "decidedBy": "test"}


def layer(*members):
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w:gz") as tar:
        for name, data in members:
            info = tarfile.TarInfo(name)
            if data is None:
                info.type = tarfile.DIRTYPE
                info.mode = 0o755
            elif isinstance(data, str):
                info.type, info.linkname = tarfile.SYMTYPE, data
            else:
                info.size = len(data)
            tar.addfile(info, io.BytesIO(data) if isinstance(data, bytes) else None)
    return out.getvalue()


class OfflineReplayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.keys = Path(tempfile.mkdtemp())
        for name in ("right", "wrong"):
            subprocess.run(["openssl", "genpkey", "-algorithm", "ed25519", "-out", cls.keys / f"{name}.pem"], check=True, capture_output=True)
            subprocess.run(["openssl", "pkey", "-in", cls.keys / f"{name}.pem", "-pubout", "-out", cls.keys / f"{name}.pub"], check=True, capture_output=True)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.keys)

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.base = Path(self.temporary.name)
        self.archive = self.base / "archive"
        (self.archive / "objects").mkdir(parents=True)
        self.objects = {}
        layers = [self.add(layer(("a", b"1"))), self.add(layer(("b", b"2")))]
        config = self.add(tool.canonical({"architecture": "amd64"}))
        manifest = self.add(tool.canonical({"config": {"digest": config}, "layers": [{"digest": d} for d in layers]}))
        index = self.add(tool.canonical({"manifests": [{"digest": manifest}]}))
        self.inventory = {
            "schema": tool.SCHEMA, "sourceRevision": "a" * 40, "architecture": "amd64", "objects": self.objects,
            "baseImage": {"index": index, "manifest": manifest, "config": config, "layers": layers}, "source": self.add(b"source"), "sbom": self.add(b"{}"),
            "wheels": [{"name": "x", "version": "1", "file": "x-1-py3-none-any.whl", "digest": self.add(b"wheel")}],
            "fixtures": [{"id": "exact", "entry": "m:f", "class": "exact", "input": self.add(b"[1]"), "expected": self.add(b"[2]")},
                         {"id": "near", "entry": "m:g", "class": "tolerance", "input": None, "expected": self.add(b"[3.0]"), "protocol": self.add(b"protocol"),
                          "checks": [{"path": [0], "reference": 3.0, "limit": 0.5}]}],
            "retention": {"expiresOn": "2026-12-23", "legalHold": False}, "rehearsal": {}}
        self.sign()
        self.runs = 0

    def add(self, data):
        digest = tool.sha(data)
        tool.blob(self.archive, digest).write_bytes(data)
        self.objects[digest] = {"size": len(data), "role": "test", "rights": dict(RIGHTS)}
        return digest

    def sign(self, key="right"):
        tool.sign(self.archive, self.inventory, self.keys / f"{key}.pem")

    def replay(self, work="work", **result):
        def run(*_):
            self.runs += 1
            return {"outputs": {"exact": "[2]", "near": "[3.0]"}, "interfaces": {"lo": [0, 0]}, "outside": "unreachable", "python": "3", "libc": "", "compiler": "", "machine": "", **result}
        return tool.replay(self.archive, self.keys / "right.pub", self.base / work, TODAY, run)

    def refused(self, reason, **result):
        with self.assertRaisesRegex(tool.ReplayRefused, reason):
            self.replay(work=f"work-{reason}-{len(list(self.base.iterdir()))}", **result)

    def test_a_complete_archive_replays_and_never_authorises_production(self):
        record = self.replay()
        self.assertEqual([f["label"] for f in record["fixtures"]], ["exact", "within_registered_tolerance"])
        self.assertTrue(record["accepted"])
        self.assertIs(record["authorizesProduction"], False)

    def test_nothing_runs_when_bytes_are_missing_changed_or_unlisted(self):
        wheel = tool.blob(self.archive, self.inventory["wheels"][0]["digest"])
        wheel.unlink()
        self.refused("object_missing")
        wheel.write_bytes(b"whee1")  # The same length.
        self.refused("object_changed")
        elsewhere = self.base / "elsewhere"
        elsewhere.write_bytes(b"wheel")
        wheel.unlink()
        wheel.symlink_to(elsewhere)
        self.refused("object_missing")
        wheel.unlink()
        wheel.write_bytes(b"wheel")
        extra = self.archive / "objects" / ("0" * 64)
        extra.write_bytes(b"x")
        self.refused("object_unlisted")
        extra.unlink()
        self.assertEqual(self.runs, 0)
        self.replay()

    def test_nothing_runs_without_a_valid_signature_rights_and_date(self):
        self.sign("wrong")
        self.refused("signature_invalid")
        good = copy.deepcopy(self.inventory)
        for reason, change in {
            "rights_missing": lambda i: i["objects"][i["source"]]["rights"].update(replay=False),
            "archive_expired": lambda i: i["retention"].update(expiresOn="2026-12-22"),
            "schema_unknown": lambda i: i.update(schema="gefi.replay-archive.v2"),
            "object_not_listed": lambda i: i["objects"].pop(i["sbom"]),
            "digest_invalid": lambda i: i["objects"].update({"sha256:../../inventory.json": {"size": 1, "rights": RIGHTS}}),
            "image_mismatch": lambda i: i["baseImage"]["layers"].reverse(),
            "tolerance_not_registered": lambda i: i["fixtures"][1].update(checks=[]),
            "fixture_class_unknown": lambda i: i["fixtures"][0].update({"class": "close"}),
        }.items():
            with self.subTest(reason):
                self.inventory = copy.deepcopy(good)
                change(self.inventory)
                self.sign()
                self.refused(reason)
        for field in ("retain", "basis", "decidedBy"):
            self.inventory = copy.deepcopy(good)
            self.inventory["objects"][self.inventory["source"]]["rights"].pop(field)
            self.sign()
            self.refused("rights_missing")
        self.inventory = copy.deepcopy(good)
        self.inventory["baseImage"]["index"] = self.add(tool.canonical({"manifests": [{"digest": "sha256:" + "0" * 64}]}))
        self.inventory["objects"] = dict(self.objects)
        self.sign()
        self.refused("image_mismatch")
        tool.blob(self.archive, self.inventory["baseImage"]["index"]).unlink()
        self.inventory = {**good, "architecture": "arm64"}
        self.sign()
        self.refused("image_mismatch")
        self.assertEqual(self.runs, 0)

    def test_the_work_directory_must_be_empty(self):
        (self.base / "used").mkdir()
        (self.base / "used" / "cache").write_text("x")
        with self.assertRaisesRegex(tool.ReplayRefused, "work_directory_not_empty"):
            self.replay(work="used")
        self.assertEqual(self.runs, 0)

    def test_a_result_is_refused_if_any_network_was_there(self):
        for change in ({"interfaces": {"lo": [0, 0], "eth0": [0, 0]}}, {"interfaces": {"lo": [60, 0]}}, {"outside": "reached"}):
            self.refused("network_was_available", **change)
        self.refused("output_missing", outputs={"exact": "[2]"})

    def test_a_close_result_is_never_called_exact(self):
        record = self.replay(outputs={"exact": "[2.0]", "near": "[3.5]"})
        self.assertEqual([f["label"] for f in record["fixtures"]], ["different", "within_registered_tolerance"])
        self.assertEqual((record["accepted"], record["fixtures"][1]["bytesEqual"], record["fixtures"][1]["checks"][0]["difference"]), (False, False, 0.5))
        for value in ("[3.6]", "[true]", '["3"]', "[NaN]"):
            self.assertEqual(self.replay(work="near" + value, outputs={"exact": "[2]", "near": value})["fixtures"][1]["label"], "different", value)

    def test_layers_apply_deletions_and_cannot_write_outside(self):
        root = self.base / "root"
        root.mkdir()
        first = self.add(layer(("d", None), ("d/old", b"1"), ("d/kept", b"1"), ("e", None), ("e/x", b"1")))
        tool.unpack(self.archive, [first, self.add(layer(("d/.wh.old", b""), ("e/.wh..wh..opq", b""), ("e/new", b"2")))], root)
        self.assertEqual(sorted(str(p.relative_to(root)) for p in root.rglob("*")), ["d", "d/kept", "e", "e/new"])
        outside = self.base / "outside"
        outside.mkdir()
        (outside / "victim").write_text("x")
        with self.assertRaises(tarfile.FilterError):
            tool.unpack(self.archive, [self.add(layer(("../outside/new", b"1")))], root)
        with self.assertRaisesRegex(tool.ReplayRefused, "layer_unsafe"):
            tool.unpack(self.archive, [self.add(layer(("link", str(outside)), ("link/.wh.victim", b"")))], root)
        self.assertEqual([p.name for p in outside.iterdir()], ["victim"])


if __name__ == "__main__":
    unittest.main()
