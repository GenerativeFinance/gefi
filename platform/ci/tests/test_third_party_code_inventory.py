"""#92: every third-party or upstream code path keeps its licence notice, and dataset/model permission stays separate.

``platform/compliance/third-party-code.inventory.json`` is an exact inventory of the tracked repository:
- every third-party code path, with its upstream source, its declared licence and its notice texts pinned by digest;
- every licence or notice file, which is either listed for a third-party candidate or as a first-party notice;
- every dataset or model candidate, by file format, with its own permission record.

A new vendored component, notice file or data/model file that is not listed fails, and so does a listed path that is gone.
No code licence or notice can fill a data or model permission record. Nothing here is a legal review or a rights decision.
"""
from __future__ import annotations

import hashlib
import json
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
INVENTORY = "platform/compliance/third-party-code.inventory.json"
VENDOR = "platform/services/zk-verifier/vendor/"
FZKML_FILES = "platform/compliance/upstream/fzkml-1a8192fb/compliance__files.json"
NOTICE_NAME = re.compile(r"^(LICENSE|LICENCE|NOTICE|COPYING|COPYRIGHT|UPSTREAM-LICENSE)([-.][A-Za-z0-9.-]+)?$")
DATA_MODEL_SUFFIXES = (
    ".csv", ".tsv", ".parquet", ".feather", ".arrow", ".npz", ".npy", ".h5", ".hdf5", ".csv.gz", ".json.gz", ".jsonl.gz",
    ".onnx", ".safetensors", ".pt", ".pth", ".ckpt", ".pkl", ".pickle", ".joblib", ".gguf", ".ggml", ".tflite",
    ".mlmodel", ".keras",
)
CODE_KINDS = {"vendored_source", "retained_upstream_text", "recovered_notice", "data_terms_attribution"}
DATA_MODEL_KINDS = {"dataset", "model_weights", "documentation_table"}
PERMISSION_KEYS = {"policyDigest", "source", "uses", "expiresAt"}


def tracked() -> list[str]:
    return subprocess.run(["git", "ls-files"], cwd=ROOT, check=True, capture_output=True, text=True).stdout.splitlines()


def load() -> dict:
    return json.loads((ROOT / INVENTORY).read_text(encoding="utf-8"))


def sha256(path: str) -> str:
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def vendored_components(paths: list[str]) -> set[str]:
    """Each component directory under a vendor/ tree: vendor/<name>, or vendor/crates/<name>."""
    found = set()
    for path in paths:
        if "/vendor/" not in path or "/node_modules/" in path:
            continue
        head, rest = path.split("/vendor/", 1)
        parts = rest.split("/")
        if len(parts) == 1:
            continue  # vendor/README.md and similar
        depth = 2 if parts[0] == "crates" and len(parts) > 2 else 1
        found.add(f"{head}/vendor/{'/'.join(parts[:depth])}")
    return found


def code_problems(entry: dict) -> list[str]:
    """Why a code candidate is not acceptable. A code candidate never carries data or model permission."""
    problems = []
    if entry.get("kind") not in CODE_KINDS:
        problems.append("unknown_code_kind")
    if not entry.get("declaredLicense"):
        problems.append("declared_licence_missing")
    if not entry.get("notices"):
        problems.append("licence_notice_missing")
    for notice in entry.get("notices", []):
        if not (ROOT / notice["path"]).is_file():
            problems.append(f"notice_absent:{notice['path']}")
            continue
        data = (ROOT / notice["path"]).read_bytes()
        if not data.strip():
            problems.append(f"notice_empty:{notice['path']}")
        if hashlib.sha256(data).hexdigest() != notice["sha256"] or len(data) != notice["bytes"]:
            problems.append(f"notice_changed:{notice['path']}")
    if entry.get("rightsDecisionId") is not None:
        problems.append("rights_decision_not_recordable_here")
    for key in ("permissionRecord", "datasetPermission", "modelPermission", "assetPermission"):
        if key in entry:
            problems.append(f"code_entry_carries_{key}")
    return problems


def code_licences() -> set[str]:
    """Every software licence expression known here: the inventory's own and the upstream FZKML licence map's."""
    upstream = json.loads((ROOT / FZKML_FILES).read_text(encoding="utf-8"))["approved_licenses"]
    return {e["declaredLicense"] for e in load()["codeCandidates"]} | set(upstream) | {"LicenseRef-GeFi-Proprietary"}


def data_model_problems(entry: dict, code_notice_paths: set[str]) -> list[str]:
    """Why a data or model candidate is not acceptable. Its permission is never a code licence or code notice."""
    problems = []
    if entry.get("kind") not in DATA_MODEL_KINDS:
        problems.append("unknown_data_model_kind")
    for key in ("declaredLicense", "notices", "licenseEvidence"):
        if key in entry:
            problems.append(f"code_licence_field_on_data_model:{key}")
    if "permissionRecord" not in entry:
        problems.append("permission_record_field_missing")
    record = entry.get("permissionRecord")
    if record is None:
        return problems
    if not isinstance(record, dict):
        problems.append("permission_record_not_separate")  # a bare SPDX string is a code licence, not a permission
        return problems
    if set(record) != PERMISSION_KEYS:
        problems.append("permission_record_shape")
    if not re.fullmatch(r"[0-9a-f]{64}", str(record.get("policyDigest", ""))):
        problems.append("permission_policy_digest_missing")
    if record.get("source") in code_notice_paths or record.get("source") in code_licences():
        problems.append("permission_from_code_licence")
    uses = record.get("uses")
    if not isinstance(uses, list) or not uses or not set(uses) <= {"training", "evaluation", "derived_artifact", "redistribution"}:
        problems.append("permission_uses")
    return problems


class ExactInventory(unittest.TestCase):
    def setUp(self) -> None:
        self.inventory = load()
        self.paths = tracked()
        self.code = self.inventory["codeCandidates"]

    def test_every_vendored_component_is_listed_exactly(self) -> None:
        listed = {e["path"] for e in self.code if e["kind"] == "vendored_source"}
        self.assertEqual(vendored_components(self.paths), listed)

    def test_every_tracked_notice_file_is_accounted_for_exactly(self) -> None:
        registers = ("platform/compliance/crate-attributions/", "platform/compliance/recovered-crate-notices/")
        on_disk = {p for p in self.paths if NOTICE_NAME.match(p.rsplit("/", 1)[-1]) or p.startswith(registers)}
        third_party = {n["path"] for e in self.code for n in e["notices"]}
        first_party = {n["path"] for n in self.inventory["firstPartyNotices"]}
        self.assertEqual(third_party & first_party, set())
        self.assertEqual(on_disk, third_party | first_party)

    def test_every_data_or_model_file_is_listed_exactly(self) -> None:
        on_disk = {p for p in self.paths if p.lower().endswith(DATA_MODEL_SUFFIXES)}
        self.assertEqual(on_disk, {e["path"] for e in self.inventory["dataAndModelCandidates"]})
        self.assertEqual([e for e in self.inventory["dataAndModelCandidates"] if e["kind"] == "model_weights"], [])

    def test_listed_paths_exist_and_ids_are_unique(self) -> None:
        ids = [e["id"] for e in self.code]
        self.assertEqual(len(ids), len(set(ids)))
        for entry in self.code:
            self.assertTrue((ROOT / entry["path"]).exists(), entry["path"])


class NoticesArePreserved(unittest.TestCase):
    def setUp(self) -> None:
        self.code = load()["codeCandidates"]

    def test_each_code_candidate_keeps_its_licence_and_pinned_notices(self) -> None:
        self.assertEqual({e["id"]: code_problems(e) for e in self.code}, {e["id"]: [] for e in self.code})

    def test_vendored_manifests_keep_the_upstream_declared_licence(self) -> None:
        for entry in self.code:
            manifest = ROOT / entry["path"] / "Cargo.toml"
            if entry["kind"] == "vendored_source" and manifest.is_file():
                match = re.search(r'^license\s*=\s*"([^"]*)"', manifest.read_text(encoding="utf-8"), re.M)
                self.assertEqual(match and match.group(1), entry["declaredLicense"], entry["id"])

    def test_every_vendored_fzkml_file_is_in_the_upstream_licence_map_with_its_required_texts(self) -> None:
        files = json.loads((ROOT / FZKML_FILES).read_text(encoding="utf-8"))["files"]
        for entry in (e for e in self.code if e["upstream"].get("repository") == "https://github.com/FZKML/fzkml"
                      and e["kind"] == "vendored_source"):
            shipped = {Path(n["path"]).name for n in entry["notices"]}
            for path in (p for p in tracked() if p.startswith(entry["path"] + "/")):
                relative = path[len(entry["path"]) + 1:]
                if relative in {"LICENSE", "LICENSE-MAP.md"}:
                    continue
                upstream = f"{entry['upstream']['path']}/{relative}"
                self.assertIn(upstream, files, path)
                self.assertEqual(files[upstream]["license"], entry["declaredLicense"], path)
                self.assertLessEqual(set(files[upstream]["license_files"]) | set(files[upstream]["notice_files"]), shipped, path)
                self.assertFalse(upstream.startswith("specs/models/"), "upstream model specifications are not vendored")

    def test_every_copy_of_the_fzkml_licence_matches_the_upstream_pins(self) -> None:
        lock = json.loads((ROOT / "platform/services/zk-prover/fzkml/upstream.lock.json").read_text(encoding="utf-8"))
        files = json.loads((ROOT / FZKML_FILES).read_text(encoding="utf-8"))["files"]
        self.assertEqual(lock["sha256"]["LICENSE"], files["LICENSE"]["sha256"])
        copies = [n for e in self.code for n in e["notices"] if Path(n["path"]).name in {"LICENSE", "UPSTREAM-LICENSE"}
                  and e["upstream"].get("repository") == "https://github.com/FZKML/fzkml"]
        self.assertGreaterEqual(len(copies), 4)
        for notice in copies:
            self.assertEqual(sha256(notice["path"]), lock["sha256"]["LICENSE"], notice["path"])

    def test_recovered_and_attribution_texts_agree_with_their_own_registers(self) -> None:
        by_file = {}
        for register in ("recovered-crate-notices.json", "crate-attributions.json"):
            for item in json.loads((ROOT / "platform/compliance" / register).read_text(encoding="utf-8"))["entries"]:
                by_file[f"platform/compliance/{item['file']}"] = item
        for entry in (e for e in self.code if e["kind"] in {"recovered_notice", "data_terms_attribution"}):
            for notice in entry["notices"]:
                self.assertEqual(by_file[notice["path"]]["sha256"], notice["sha256"], notice["path"])
                self.assertEqual(by_file[notice["path"]]["declaredLicense"], entry["declaredLicense"], notice["path"])


class DataAndModelRightsStaySeparate(unittest.TestCase):
    def setUp(self) -> None:
        inventory = load()
        self.code_notices = {n["path"] for e in inventory["codeCandidates"] for n in e["notices"]}
        self.data = inventory["dataAndModelCandidates"]

    def test_no_data_or_model_candidate_takes_its_permission_from_a_code_licence(self) -> None:
        self.assertEqual({e["path"]: data_model_problems(e, self.code_notices) for e in self.data},
                         {e["path"]: [] for e in self.data})

    def test_no_data_or_model_permission_is_recorded_so_none_is_claimed(self) -> None:
        self.assertEqual([e["path"] for e in self.data if e["permissionRecord"] is not None], [])

    def test_data_terms_are_not_a_software_licence(self) -> None:
        ccadb = next(e for e in load()["codeCandidates"] if e["id"] == "webpki-roots-ccadb-attribution")
        self.assertEqual((ccadb["kind"], ccadb["declaredLicense"]), ("data_terms_attribution", "CDLA-Permissive-2.0"))
        self.assertIsNone(ccadb["rightsDecisionId"])

    def test_refusals_for_code_licence_used_as_data_or_model_permission(self) -> None:
        apache = "platform/services/zk-verifier/vendor/crates/fzkml-core/LICENSE"
        good = {"path": "x.safetensors", "kind": "model_weights", "origin": "provider",
                "permissionRecord": {"policyDigest": "a" * 64, "source": "provider-terms-2026-12", "uses": ["evaluation"],
                                     "expiresAt": "2027-12-01T00:00:00Z"}}
        self.assertEqual(data_model_problems(good, self.code_notices), [])
        cases = {
            "bare SPDX string": ({**good, "permissionRecord": "Apache-2.0"}, "permission_record_not_separate"),
            "code licence field": ({**good, "declaredLicense": "Apache-2.0"}, "code_licence_field_on_data_model:declaredLicense"),
            "code notice reused": ({**good, "notices": [{"path": apache}]}, "code_licence_field_on_data_model:notices"),
            "permission sourced from code notice": ({**good, "permissionRecord": {**good["permissionRecord"], "source": apache}},
                                                    "permission_from_code_licence"),
            "permission sourced from SPDX id": ({**good, "permissionRecord": {**good["permissionRecord"], "source": "MIT"}},
                                                "permission_from_code_licence"),
            "no policy digest": ({**good, "permissionRecord": {**good["permissionRecord"], "policyDigest": ""}},
                                 "permission_policy_digest_missing"),
            "unknown use": ({**good, "permissionRecord": {**good["permissionRecord"], "uses": ["anything"]}}, "permission_uses"),
            "field absent": ({k: v for k, v in good.items() if k != "permissionRecord"}, "permission_record_field_missing"),
        }
        for name, (entry, expected) in cases.items():
            self.assertIn(expected, data_model_problems(entry, self.code_notices), name)

    def test_refusals_for_code_candidates(self) -> None:
        entry = next(e for e in load()["codeCandidates"] if e["id"] == "ark-relations-0.5.1")
        notice = entry["notices"][0]
        cases = {
            "notice dropped": ({**entry, "notices": []}, "licence_notice_missing"),
            "notice digest changed": ({**entry, "notices": [{**notice, "sha256": "0" * 64}]}, f"notice_changed:{notice['path']}"),
            "notice moved": ({**entry, "notices": [{**notice, "path": notice["path"] + ".gone"}]}, f"notice_absent:{notice['path']}.gone"),
            "licence dropped": ({**entry, "declaredLicense": ""}, "declared_licence_missing"),
            "code grants model rights": ({**entry, "modelPermission": {"uses": ["redistribution"]}}, "code_entry_carries_modelPermission"),
            "rights decision claimed": ({**entry, "rightsDecisionId": "approved-1"}, "rights_decision_not_recordable_here"),
        }
        for name, (candidate, expected) in cases.items():
            self.assertIn(expected, code_problems(candidate), name)

    def test_discovery_finds_new_vendored_components(self) -> None:
        paths = [f"{VENDOR}README.md", f"{VENDOR}crates/new-crate/src/lib.rs", f"{VENDOR}other-1.0/lib.rs", "a/vendor/b/c.rs"]
        self.assertEqual(vendored_components(paths), {f"{VENDOR}crates/new-crate", f"{VENDOR}other-1.0", "a/vendor/b"})


if __name__ == "__main__":
    unittest.main()
