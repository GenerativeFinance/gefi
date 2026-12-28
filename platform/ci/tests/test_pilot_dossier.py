"""The pilot dossier (#2335): synthetic evidence only. Every record here is a test double, not a result."""
import contextlib
import copy
import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

PLATFORM = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PLATFORM / "scripts"))
import pilot_dossier as tool  # noqa: E402

COMMIT, OTHER, AS_OF = "a" * 40, "b" * 40, "2026-12-28T12:00:00Z"
CANDIDATE = {"commit": COMMIT, "artifacts": {"api": "sha256:" + "1" * 64}, "environment": "fixture-staging", "region": "fixture-region-1", "organization_fixture": "fixture-org", "policy_revision": "policy-1"}
PLAN = json.loads((PLATFORM / tool.PLAN).read_text())
REGISTER = json.loads((PLATFORM / PLAN["register"]).read_text())
P0 = [row["id"] for row in REGISTER["rows"] if row["priority"] == "P0"]
ROLE = {"independent_human": "independent reviewer", "owner": "owner", "counsel": "counsel"}


def reader(changes=None):
    def read(path):
        if path in (changes or {}):
            return changes[path]
        file = PLATFORM / path
        return file.read_text() if file.is_file() else None
    return read


def record(requirement, kind, **changes):
    row = {"id": f"r-{requirement}", "requirement": requirement, "kind": kind, "commit": COMMIT, "result": "passed", "recorded_at": "2026-12-27T00:00:00Z", "restricted": True,
           "bindings": {key: CANDIDATE[key] for key in tool.BINDINGS.get(kind, ())}}
    if kind in ROLE:
        row["reviewer"] = {"role": ROLE[kind], "human": True, "independent": True}
    if kind == "code_scan":
        row["scan"] = dict.fromkeys(PLAN["code_scan_languages"], "success")
    return {**row, **changes}


def complete():
    return {"schema": tool.SNAPSHOT, "candidate": copy.deepcopy(CANDIDATE), "records": [record(row["id"], row["kind"]) for row in PLAN["requirements"]] + [record(name, "independent_human") for name in P0]}


def passed_register():
    register = copy.deepcopy(REGISTER)
    for row in register["rows"]:
        row["result"] = "passed"
    return {PLAN["register"]: json.dumps(register)}


def build(snapshot, changes=None, as_of=AS_OF, stack=None):
    return tool.build(reader(changes), snapshot, as_of, stack)


def by_id(rows):
    return {row["id"]: row for row in rows}


def with_record(name, **changes):
    snapshot = complete()
    next(row for row in snapshot["records"] if row["requirement"] == name).update(changes)
    return snapshot


class DossierTests(unittest.TestCase):
    def status(self, name, **changes):
        row = by_id(build(with_record(name, **changes))["claims"])[name]
        return row["status"], row["records"][0]["reasons"]

    def test_the_committed_register_gives_eleven_unassessed_gates_and_holds_everything(self):
        dossier = build({"schema": tool.SNAPSHOT, "candidate": {"commit": COMMIT}, "records": []})
        self.assertEqual([row["status"] for row in dossier["gates"]], ["not_run"] * 11)
        self.assertEqual({row["status"] for row in dossier["claims"]}, {"not_run"})
        self.assertEqual({row["state"] for row in dossier["actions"]}, {"held"})

    def test_complete_evidence_still_needs_a_decision(self):
        dossier = build(complete(), passed_register())
        self.assertEqual({row["status"] for row in dossier["claims"] + dossier["gates"]}, {"verified"})
        self.assertEqual({row["state"] for row in dossier["actions"]}, {"evidence_complete_needs_a_decision"})
        self.assertNotRegex(json.dumps(dossier["actions"]), r'"(go|approved|allowed)"')

    def test_records_never_raise_a_gate_and_a_passed_gate_needs_one(self):
        self.assertEqual({row["status"] for row in build(complete())["gates"]}, {"not_run"})
        snapshot = complete()
        snapshot["records"] = [row for row in snapshot["records"] if row["requirement"] not in P0]
        self.assertEqual({row["status"] for row in build(snapshot, passed_register())["gates"]}, {"pending"})

    def test_each_kind_of_unusable_evidence_is_refused_with_its_reason(self):
        machine = {"role": "independent reviewer", "human": False, "independent": True}
        insider = {"role": "independent reviewer", "human": True, "independent": False}
        cases = [
            ("candidate-ci", {"commit": OTHER}, "incompatible", "other_commit"),
            ("independent-review", {"reviewer": None}, "incompatible", "reviewer_missing"),
            ("independent-review", {"reviewer": machine}, "incompatible", "reviewer_missing"),
            ("independent-review", {"reviewer": insider}, "incompatible", "reviewer_not_independent"),
            ("hosted-journey", {"bindings": {**CANDIDATE, "region": "fixture-region-2"}}, "incompatible", "other_region"),
            ("hosted-journey", {"bindings": {**CANDIDATE, "artifacts": {"api": "sha256:" + "2" * 64}}}, "incompatible", "other_artifacts"),
            ("pilot-terms", {"bindings": {"policy_revision": "policy-0"}}, "incompatible", "other_policy_revision"),
            ("calculation-rehearsal", {"rights": "withdrawn"}, "incompatible", "rights_withdrawn"),
            ("data-terms", {"expires_at": "2026-12-28T12:00:00Z"}, "expired", "expired"),
            ("data-terms", {"recorded_at": "2026-12-29T00:00:00Z"}, "incompatible", "recorded_after_this_dossier"),
            ("hosted-restore", {"result": "failed"}, "failed", "failed"),
            ("export-rehearsal", {"document": {"sha256": "3" * 64, "verified": False}}, "incompatible", "document_unverified"),
            ("export-rehearsal", {"document": {"verified": True}}, "incompatible", "document_unverified"),
        ]
        for name, change, status, reason in cases:
            with self.subTest(name, reason=reason):
                self.assertEqual(self.status(name, **change), (status, [reason]))

    def test_a_scan_with_a_cancelled_or_absent_language_is_not_a_finished_scan(self):
        done = dict.fromkeys(PLAN["code_scan_languages"], "success")
        self.assertEqual(self.status("code-scan", scan={**done, "swift": "cancelled"}), ("pending", ["scan:swift=cancelled"]))
        self.assertEqual(self.status("code-scan", scan={key: value for key, value in done.items() if key != "swift"}), ("pending", ["scan:swift=absent"]))
        self.assertEqual(self.status("code-scan", scan={**done, "python": "failure"})[0], "failed")

    def test_a_local_run_or_a_green_aggregate_counts_for_its_own_kind_only(self):
        for row in PLAN["requirements"]:
            for kind in ("rehearsal", "candidate_ci"):
                if row["kind"] != kind:
                    with self.subTest(row["id"], kind=kind):
                        self.assertEqual(self.status(row["id"], kind=kind)[0], "incompatible")

    def test_the_newest_record_of_the_candidate_decides_and_a_withdrawal_is_final(self):
        def status(*rows):
            return by_id(build({**complete(), "records": list(rows)})["claims"])["candidate-ci"]["status"]
        old, new = record("candidate-ci", "candidate_ci"), {"id": "r-2", "recorded_at": "2026-12-28T00:00:00Z"}
        self.assertEqual(status(old, record("candidate-ci", "candidate_ci", **new, result="failed")), "failed")
        self.assertEqual(status(old, record("candidate-ci", "candidate_ci", **new, commit=OTHER)), "verified")
        self.assertEqual(status(old, record("candidate-ci", "candidate_ci", **new, rights="withdrawn")), "incompatible")

    def test_one_missing_item_holds_only_the_actions_that_need_it(self):
        states = {row["id"]: row["missing"] for row in build(with_record("fee-basis", result="pending"), passed_register())["actions"]}
        self.assertEqual({name for name, missing in states.items() if missing}, {"external_proposal", "signature", "payment"})

    def test_a_test_that_is_not_in_the_commit_supports_nothing(self):
        path = next(row for row in PLAN["requirements"] if row["id"] == "session-rehearsal")["tests"][0]
        row = by_id(build(complete(), {path: None})["claims"])["session-rehearsal"]
        self.assertEqual((row["status"], row["tests_absent"]), ("incompatible", [path]))

    def test_unusable_input_is_refused(self):
        def changed(change):
            snapshot = complete()
            change(snapshot)
            return snapshot
        bad = [lambda s: s.update(schema="x"), lambda s: s.update(decision="go"), lambda s: s["candidate"].update(commit="abc"), lambda s: s["candidate"].update(artifacts={"api": "latest"}),
               lambda s: s["records"].append(s["records"][0]), lambda s: s["records"][0].update(requirement="unknown"), lambda s: s["records"][0].update(result="success"),
               lambda s: s["records"][0].update(approved=True), lambda s: s["records"][0].update(recorded_at="2026-12-27T00:00:00"), lambda s: s["records"][0].pop("restricted")]
        for index, change in enumerate(bad):
            with self.subTest(index), self.assertRaises(tool.DossierError):
                build(changed(change))
        with self.assertRaises(tool.DossierError):
            build(complete(), {PLAN["register"]: json.dumps({"rows": REGISTER["rows"][1:]})})

    def test_the_same_input_gives_the_same_bytes_and_a_change_names_what_it_invalidates(self):
        first, second = build(complete()), build({**complete(), "records": complete()["records"][::-1]})
        for write in (tool.gaps_markdown, tool.buyer_markdown, json.dumps):
            self.assertEqual(write(first), write(second))
        self.assertEqual(tool.invalidated(first, second), [])
        moved = complete()
        moved["candidate"]["region"] = "fixture-region-2"
        changed = build(moved)
        self.assertEqual({row["id"] for row in tool.invalidated(first, changed)}, {"hosted-journey", "hosted-restore"})
        self.assertEqual({by_id(changed["claims"])[name]["status"] for name in ("hosted-journey", "hosted-restore")}, {"incompatible"})
        edited = build(complete(), {"docs/commercial/pilot-template.md": "New terms."})
        self.assertEqual({row["kind"] for row in tool.invalidated(first, edited)}, {"fact"})
        self.assertNotIn("not certified under", tool.buyer_markdown(edited))

    def test_every_fact_for_the_buyer_is_in_its_source(self):
        self.assertEqual([row["text"] for row in build(complete())["facts"] if not row["confirmed"]], [])

    def test_the_buyer_summary_holds_no_evidence(self):
        secret = "CANARY"
        snapshot = complete()
        snapshot["candidate"].update(environment=secret, region=secret, organization_fixture=secret, policy_revision=secret)
        for row in snapshot["records"]:
            row["bindings"] = {key: snapshot["candidate"][key] for key in row["bindings"]}
            row.update(id=f"{secret}-{row['id']}", source=f"https://example.invalid/{secret}")
        text = tool.buyer_markdown(build(snapshot, passed_register()))
        for word in (secret, COMMIT, "http", "#", "sha256"):
            self.assertNotIn(word, text.replace("## ", "").replace("# Venture", ""))
        self.assertIn("evidence complete, not decided", text)

    def test_a_pull_request_counts_as_included_only_for_the_reported_head_and_commit(self):
        snapshot = {**complete(), "pull_requests": [{"number": 1, "head": OTHER, "base": COMMIT}, {"number": 2, "head": COMMIT, "base": COMMIT}]}
        stack = {"main": {"start": COMMIT, "end": COMMIT}, "prs": [{"pr": n, "head": {"sha": OTHER}, "on_main": "yes"} for n in (1, 2)]}
        self.assertEqual([row["in_candidate"] for row in build(snapshot, stack=stack)["pull_requests"]], ["yes", "unknown"])
        stack["main"]["end"] = OTHER
        self.assertEqual([row["in_candidate"] for row in build(snapshot, stack=stack)["pull_requests"]], ["unknown", "unknown"])

    def test_the_command_changes_nothing_in_the_repository(self):
        def git(*args):
            return subprocess.run(["git", "-C", str(PLATFORM), *args], capture_output=True, text=True, check=True).stdout
        def run(*args):
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                return tool.main([*args])
        before = git("status", "--porcelain"), git("rev-parse", "HEAD")
        with tempfile.TemporaryDirectory() as folder:
            self.assertEqual(run("--as-of", AS_OF, "--out", folder), 0)
            self.assertEqual(sorted(path.name for path in Path(folder).iterdir()), ["buyer-summary.md", "dossier.json", "gaps.md"])
            evidence = Path(folder) / "evidence.json"
            evidence.write_text(json.dumps(complete()))
            self.assertEqual(run("--as-of", AS_OF, "--evidence", str(evidence), "--out", folder), 2)
        self.assertEqual(run("--as-of", AS_OF, "--out", str(PLATFORM / "docs" / "security" / "gate-reviews")), 2)
        self.assertEqual((git("status", "--porcelain"), git("rev-parse", "HEAD")), before)


if __name__ == "__main__":
    unittest.main()
