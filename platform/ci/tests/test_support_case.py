"""#2334: support cases on synthetic records. No channel, person or partner here is real."""
import ast
import contextlib
import copy
import hashlib
import io
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

PLATFORM = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PLATFORM / "scripts"))
import support_case as tool  # noqa: E402

BOOK = json.loads((PLATFORM / "docs/operations/exercises/2026-12-28-support-cases.json").read_text())
RESULTS = json.loads((PLATFORM / "docs/design/g11-workbench/data/northwind-vc.json").read_text())["results"]
VALUATION, RUNWAY, UNKNOWN = (f"00000000-0000-4000-8000-{n:012d}" for n in (32, 38, 99))
OUTPUT = {VALUATION: RESULTS["valuation"]["base"]["output"], RUNWAY: RESULTS["runway"]["base"]["output"]}


def sha(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def text(name):
    return tool.digest(tool.CONTRACT["messages"][name])


def report(at="09:00", key="k1", **changes):
    return {"kind": "report", "at": at, "requestKey": key, "organization": "fictional-a", "project": "round-pack", "reporter": "analyst", "topic": "calculation", "reference": VALUATION, "detectedAt": None, **changes}


def step(at, kind, **fields):
    return {"kind": kind, "at": at, "case": "case-1", **({} if kind in ("confirm", "reopen") else {"by": "first"}), **fields}


def run(*events, **changes):
    book = {**copy.deepcopy(BOOK), **changes, "events": [{**e, "id": f"e{n}", "at": f"2026-12-28T{e['at']}:00Z"} for n, e in enumerate(events)]}
    result = tool.rehearse(book)
    return result["cases"], result["answers"]


CLASSIFY = step("09:10", "classify", finding="product_defect", evidenceSha256=BOOK["evidence"][VALUATION])


class DiagnosticTests(unittest.TestCase):
    RUN = {"runId": VALUATION, "commit": "a" * 40, "modelVersionId": "vc-valuation-1_0_0", "stage": "calculation", "reason": "valuation_runtime_unavailable", "createdAt": "2026-12-28T09:00:00Z"}

    def test_only_the_listed_fields_leave_and_each_has_a_fixed_shape(self):
        self.assertEqual(tool.diagnose(self.RUN), {"schema": "gefi.support-diagnostic/v1", "reference": VALUATION, "commit": "a" * 40, "modelVersion": "vc-valuation-1_0_0", "stage": "calculation",
                                                   "code": "valuation_runtime_unavailable", "at": "2026-12-28T09:00:00Z", "fieldsLeftOut": 0})
        self.assertEqual(tuple(tool.diagnose({})), tool.DIAGNOSTIC)

    def test_private_values_never_leave_from_any_field(self):
        for secret in ("CANARY Ltd", "canary@example.test", "Bearer CANARY", "https://example.test/canary?token=1", {"canary": "1009800000"}, ["canary"], 1009800000, "canary_acquisition_failed"):
            extra = {"input": secret, "openingCashMinor": secret, "authorization": secret, "email": secret, "canary_field": secret, "attachments": [secret], "url": secret}
            for field in self.RUN:
                with self.subTest(field, secret=str(secret)[:12]):
                    text = json.dumps(tool.diagnose({**self.RUN, **extra, field: secret}))
                    self.assertNotRegex(text.lower(), r"canary|1009800000|example|bearer")
        self.assertEqual(tool.diagnose({**self.RUN, "input": 1, "email": 2})["fieldsLeftOut"], 2)

    def test_every_listed_code_exists_in_the_api(self):
        source = "".join(path.read_text() for path in (PLATFORM / "apps/api/src").rglob("*.ts") if ".test." not in path.name)
        self.assertEqual([code for code in tool.CONTRACT["codes"] if f'"{code}"' not in source and f"'{code}'" not in source], [])


class RehearsalTests(unittest.TestCase):
    def test_the_recorded_exercise_gives_the_recorded_answers(self):
        result = tool.rehearse(BOOK)
        refused = {row["event"]: row["refused"] for row in result["answers"] if "refused" in row}
        self.assertEqual(refused, {"e04": "not_available", "e05": "not_available", "e07": "not_approved", "e12": "no_finding", "e21": "person_not_available", "e26": "needs_a_second_person",
                                   "e33": "recipient_has_no_access", "e34": "not_available", "e37": "person_not_available"})
        self.assertEqual([(c["topic"], c["state"], c["finding"]) for c in result["cases"]], [("calculation", "confirmed", "usage_clarification"), ("calculation", "resolved", "input_withdrawn"), ("evidence", "open", None),
                                                                                              ("privacy", "open", None), ("security", "open", None), ("incident", "open", None)])
        self.assertEqual(result["cases"][0]["minutes"], {"toReport": 20.0, "toAcknowledge": 30.0, "toRecover": None, "toConfirm": 90.0})
        self.assertEqual((result["accessGranted"], result["sent"]), (False, False))

    def test_the_disputed_results_are_the_committed_ones_and_the_dispute_is_about_dilution(self):
        self.assertEqual(BOOK["evidence"], {name: sha(output) for name, output in OUTPUT.items()})
        out = OUTPUT[VALUATION]
        equity, multiple = int(out["exitEquityValueExactMinor"]["numerator"]), int(out["targetMoic"]["numerator"])
        self.assertEqual(equity // multiple, 1_485_000_000, "the partner's figure, without dilution")
        self.assertEqual(equity // multiple * 80 * 85 // 10_000, int(out["impliedPostMoneyMinor"]), "the recorded figure, after both rounds")

    def test_a_finding_needs_the_unchanged_original(self):
        _, answers = run(report(), {**CLASSIFY, "evidenceSha256": "0" * 64}, report("09:20", "k2", reference=None), step("09:30", "classify", case="case-2", finding="inconclusive", evidenceSha256="0" * 64))
        self.assertEqual([a.get("refused") for a in answers], [None, "evidence_changed_or_missing", None, "evidence_changed_or_missing"])

    def test_a_defect_is_resolved_only_with_a_linked_correction_by_two_people(self):
        fix = step("09:30", "correct", approvedBy="approver", original=VALUATION, corrected=BOOK["organizations"]["fictional-a"]["projects"]["round-pack"][2])
        cases, answers = run(report(), CLASSIFY, step("09:20", "resolve"), {**fix, "original": RUNWAY}, {**fix, "corrected": UNKNOWN}, {**fix, "corrected": VALUATION}, {**fix, "approvedBy": "first"}, {**fix, "approvedBy": "second"}, fix, step("09:40", "resolve"))
        self.assertEqual([a.get("refused") for a in answers], [None, None, "correction_missing", *["not_linked_to_the_original"] * 3, *["needs_a_second_person"] * 2, None, None])
        self.assertEqual((cases[0]["next"], cases[0]["reference"], cases[0]["correction"]["original"]), ("#1556", VALUATION, VALUATION))
        _, answers = run(report(), {**CLASSIFY, "finding": "usage_clarification"}, fix)
        self.assertEqual(answers[-1]["refused"], "nothing_to_correct")
        _, answers = run(report(), {**CLASSIFY, "finding": "inconclusive"}, step("09:20", "resolve"))
        self.assertEqual(answers[-1]["refused"], "no_finding")

    def test_another_organisations_reference_reads_like_one_that_does_not_exist(self):
        def answer(at="09:05", **changes):
            cases, answers = run(report(), report(at, "k2", **changes))
            self.assertEqual(len(cases), 1)
            return answers[1]
        outsider = {"organization": "fictional-b", "project": "other-pack", "reporter": "outsider"}
        same = [answer(**outsider), answer(**outsider, reference=UNKNOWN), answer(reference=UNKNOWN), answer(reporter="outsider"), answer(project="other-pack"), answer(organization="nobody"), answer(reporter="leaver", at="15:00")]
        self.assertEqual({json.dumps(a) for a in same}, {json.dumps({"event": "e1", "refused": "not_available"})})

    def test_a_repeat_makes_one_case_and_a_reused_key_is_refused(self):
        cases, answers = run(report(), report("09:01"), report("09:02", "k2", reporter="reviewer"), report("09:03", topic="evidence"), report("09:04", "k3", topic="evidence"))
        self.assertEqual([a.get("repeat", a.get("refused")) for a in answers], [False, True, True, "request_key_reused", False])
        self.assertEqual(len(cases), 2)

    def test_a_failed_channel_is_never_an_acknowledgement(self):
        ack = step("09:10", "deliver", purpose="acknowledgement", to="analyst", result="failed")
        approve = step("09:05", "approve", by="approver", textSha256=text("received"))
        for result, note in (("failed", "acknowledgement_not_delivered"), ("unknown", "acknowledgement_delivery_unknown")):
            cases, _ = run(report(), approve, {**ack, "result": result})
            self.assertIsNone(cases[0]["acknowledgedAt"])
            self.assertLessEqual({note, "not_acknowledged"}, set(cases[0]["attention"]))
        cases, _ = run(report(), approve, ack, {**ack, "at": "09:30", "result": "confirmed"})
        self.assertEqual((cases[0]["minutes"]["toAcknowledge"], cases[0]["attention"]), (30.0, ["no_severity"]))

    def test_an_outage_during_escalation_stays_visible(self):
        cases, _ = run(report(), step("09:10", "deliver", purpose="escalation", to="approver", result="unknown"))
        self.assertIsNone(cases[0]["escalatedAt"])
        self.assertIn("escalation_delivery_unknown", cases[0]["attention"])

    def test_a_message_needs_a_persons_approval_of_exactly_that_text(self):
        update = step("09:20", "deliver", purpose="update", to="analyst", result="confirmed")
        approve = step("09:05", "approve", by="approver", textSha256=text("received"))
        cases, answers = run(report(), {**approve, "by": "first"}, {**approve, "textSha256": "0" * 64}, approve, CLASSIFY, update)
        self.assertEqual([a.get("refused") for a in answers], [None, "not_an_approver", "other_text", None, None, "not_approved"])
        self.assertEqual(cases[0]["draft"]["status"], "needs_a_persons_approval")
        for message in tool.CONTRACT["messages"].values():
            self.assertNotRegex(message, r"\d|@|http|hour|minute|within|guarantee", "a message gives no figure, address or promise")

    def test_only_a_reporter_with_access_confirms_or_reopens(self):
        done = (report(), {**CLASSIFY, "finding": "usage_clarification"}, step("09:20", "resolve"))
        cases, answers = run(report(), step("09:01", "confirm", reporter="analyst"), *done[1:], step("09:30", "confirm", reporter="reviewer"), step("09:31", "reopen", reporter="outsider"), step("09:40", "confirm", reporter="analyst"), step("09:41", "confirm", reporter="analyst"), step("09:50", "reopen", reporter="analyst"))
        self.assertEqual([a.get("refused") for a in answers], [None, "not_resolved", None, None, "not_available", "not_available", None, "already_confirmed", None])
        self.assertEqual((cases[0]["state"], cases[0]["reopened"], cases[0]["finding"], cases[0]["confirmedAt"]), ("open", 1, None, None))
        cases, _ = run(*done)
        self.assertIn("resolved_but_not_confirmed", cases[0]["attention"])

    def test_the_backup_takes_over_and_nobody_is_named_when_nobody_is_there(self):
        self.assertEqual([run(report(at))[0][0]["owner"] for at in ("09:00", "12:30", "23:00")], ["first", "second", None])

    def test_a_referral_holds_only_listed_fields(self):
        cases, _ = run(report(topic="security"), report("09:05", "k2", topic="privacy", reference=None))
        for case in cases:
            found = tool.referral(case, {**DiagnosticTests.RUN, "message": "CANARY free text", "email": "canary@example.test"})
            self.assertEqual(set(found), {"case", "route", "reference", "commit", "modelVersion", "stage", "code", "at"})
            self.assertNotRegex(json.dumps([found, case["referral"]]).lower(), "canary|analyst|fictional-a|round-pack")

    def test_a_book_that_could_hold_private_text_or_mix_the_routes_is_refused(self):
        def changed(change):
            book = copy.deepcopy(BOOK)
            change(book)
            return book
        bad = [lambda b: b.update(synthetic=False), lambda b: b["events"][0].update(message="text"), lambda b: b["events"][0].update(grant="runs:read"), lambda b: b["events"][0].update(reference="Northwind"),
               lambda b: b["people"]["first"].update(topics=["access", "security"]), lambda b: b["events"][1].update(id="e01"), lambda b: b["events"][3].update(at="2026-12-28T08:00:00Z"),
               lambda b: b["events"][0].update(detectedAt="2026-12-28T10:00:00Z"), lambda b: b["events"][5].update(severity="a customer said")]
        for index, change in enumerate(bad):
            with self.subTest(index), self.assertRaises(tool.CaseError):
                tool.rehearse(changed(change))

    def test_the_tool_reads_only(self):
        book = copy.deepcopy(BOOK)
        self.assertEqual(tool.rehearse(book), tool.rehearse(BOOK))
        self.assertEqual(book, BOOK)
        tree = ast.parse(Path(tool.__file__).read_text())
        modules = {n.name for node in ast.walk(tree) if isinstance(node, ast.Import) for n in node.names} | {node.module for node in ast.walk(tree) if isinstance(node, ast.ImportFrom)}
        self.assertEqual(modules, {"__future__", "hashlib", "json", "re", "sys", "datetime", "pathlib"})
        with tempfile.TemporaryDirectory() as folder, contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()):
            path = Path(folder) / "run.json"
            path.write_text(json.dumps(DiagnosticTests.RUN))
            self.assertEqual([tool.main(["diagnose", str(path)]), tool.main(["rehearse", str(path)]), tool.main([])], [0, 2, 2])
            self.assertEqual(json.loads(out.getvalue())["reference"], VALUATION)

    def test_the_documents_make_no_promise(self):
        for name in ("docs/operations/support-cases.md", "docs/operations/support-case.json"):
            self.assertIsNone(re.search(r"24/7|\bwithin \d+|\d+ (hours|minutes|days)|[\w.]+@[\w.]+\.\w+", (PLATFORM / name).read_text()), name)


if __name__ == "__main__":
    unittest.main()
