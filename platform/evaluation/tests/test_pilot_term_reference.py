"""#2330: the pilot term on synthetic records with a fixed clock. No record here is a real agreement, person or payment."""
import ast
import copy
import io
import json
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pilot_term_reference as term  # noqa: E402

ORG, OTHER = "org-fictional-a", "org-fictional-b"
START, END, EXPORT = "2027-01-04T09:00:00Z", "2027-03-01T00:00:00Z", "2027-03-31T00:00:00Z"
MID, BEFORE_END = "2027-02-01T09:00:00Z", "2027-02-28T23:59:59Z"
WORK = ["runs:read", "runs:write", "evidence:read", "results:review"]


def revision(number=1, organization=ORG, **changes):
    return {"agreement": "private:A-001", "revision": number, "organization": organization, "deployment": "fixture-deployment", "workflow": "venture_round_pack", "projects": ["prj_one"],
            "permissions": WORK, "approverRoles": ["owner"], "startsAt": START, "endsAt": END, "exportUntil": EXPORT, "dataClass": "fictional", "fee": "private:F-001", **changes}


def history(*steps):
    return [{"id": f"h-{n}", "sequence": n, "revision": number, "kind": kind, "at": at, "by": "owner"} for n, (number, kind, at) in enumerate(steps, 1)]


SIGNED = ((1, "drafted", "2026-12-20T09:00:00Z"), (1, "approved", "2026-12-21T09:00:00Z"), (1, "activated", "2026-12-22T09:00:00Z"))


def grant(name="g-1", user="u-analyst", **changes):
    return {"id": name, "organizationId": ORG, "projectId": "prj_one", "userId": user, "permissions": ["runs:read", "runs:write"], "revokedAt": None, "expiresAt": END, **changes}


def member(user, role, organization=ORG):
    return {"organizationId": organization, "userId": user, "role": role, "removedAt": None}


def job(name, started, state="completed"):
    return {"id": name, "organizationId": ORG, "projectId": "prj_one", "startedAt": started, "state": state}


def pay(name, kind, at=MID, invoice="private:I-001", reference=None, number=1, by="owner"):
    return {"id": name, "revision": number, "kind": kind, "at": at, "by": by, "invoice": invoice, "reference": reference}


INVOICED, RECEIVED = pay("p-1", "invoiced", "2027-01-05T09:00:00Z", reference="private:F-001"), pay("p-2", "received", reference="private:R-001")


def case(**changes):
    return {"organization": ORG, "revisions": [revision()], "history": history(*SIGNED), "invoices": [], "dataPermissions": [], "withdrawals": [],
            "snapshot": {"takenAt": "2026-12-23T00:00:00Z", "users": [{"id": u, "disabledAt": None} for u in ("u-owner", "u-analyst", "u-reviewer")],
                         "projects": [{"id": p, "organizationId": ORG, "archivedAt": None} for p in ("prj_one", "prj_two")],
                         "memberships": [member("u-owner", "owner"), member("u-analyst", "analyst"), member("u-reviewer", "analyst")], "projectGrants": [grant()], "jobs": []}, **copy.deepcopy(changes)}


def grants(*rows, **changes):
    c = case(**changes)
    c["snapshot"]["projectGrants"] = list(rows)
    return c


def found(c, at):
    return [row["finding"] for row in term.report(c, at)["accessFindings"]]


def at(text):
    return term.instant(text, "test")


class TermTests(unittest.TestCase):
    def test_the_clock_opens_and_closes_access_at_the_exact_boundaries(self):
        for moment, expected in (("2026-12-20T08:59:59Z", "none"), ("2026-12-21T10:00:00Z", "none"), ("2027-01-04T08:59:59Z", "not_started"), (START, "open"), (BEFORE_END, "open"),
                                 (END, "export_only"), ("2027-03-30T23:59:59Z", "export_only"), (EXPORT, "closed"), ("2029-01-01T00:00:00Z", "closed")):
            with self.subTest(moment):
                self.assertEqual(term.access(term.validate(case()), at(moment)), expected)
        after = term.report({**case(), "snapshot": {**case()["snapshot"], "projectGrants": []}}, END)
        self.assertEqual((after["commercial"], after["atTheEnd"]["deletes"]), ([{"revision": 1, "state": "ended"}], False))

    def test_a_term_needs_every_step_and_the_owner(self):
        for steps in (SIGNED[1:], (SIGNED[0], SIGNED[2]), (*SIGNED, (1, "resumed", MID)), (*SIGNED, (1, "ended", MID), (1, "resumed", MID)), (*SIGNED, (1, "paused", MID), (1, "resumed", END))):
            with self.subTest(steps=[s[1] for s in steps]), self.assertRaises(term.TermError):
                term.report(case(history=history(*steps)), MID)
        by_admin = history(*SIGNED)
        by_admin[1]["by"] = "admin"
        with self.assertRaisesRegex(term.TermError, "only the owner"):
            term.report(case(history=by_admin), MID)

    def test_a_pause_during_a_run_stops_new_runs_and_lets_that_one_finish(self):
        c = term.validate(case(history=history(*SIGNED, (1, "paused", MID), (1, "resumed", "2027-02-10T09:00:00Z"))))
        paused = at("2027-02-02T09:00:00Z")
        self.assertEqual(term.access(c, paused), "paused")
        self.assertFalse(term.allowed(c, "start_run", paused))
        self.assertTrue(term.allowed(c, "finish_run", paused, at("2027-02-01T08:59:59Z")))
        self.assertFalse(term.allowed(c, "finish_run", paused, at(MID)))
        self.assertTrue(term.allowed(c, "read_history", paused))
        self.assertTrue(term.allowed(c, "start_run", at("2027-02-10T09:00:00Z")))
        self.assertTrue(term.allowed(c, "finish_run", at("2027-03-02T00:00:00Z"), at(BEFORE_END)))
        self.assertEqual([term.allowed(c, step, at(END)) for step in ("start_run", "export")], [False, True])
        self.assertFalse(term.allowed(c, "export", at(EXPORT)))

    def test_an_extension_needs_its_own_approval_and_replaces_the_old_term(self):
        longer = revision(2, startsAt="2027-02-20T00:00:00Z", endsAt="2027-05-01T00:00:00Z", exportUntil="2027-05-31T00:00:00Z", fee="private:F-002")
        steps = (*SIGNED, (2, "drafted", MID), (2, "approved", "2027-02-02T09:00:00Z"), (2, "activated", "2027-02-20T00:00:00Z"))
        extended, waiting = case(revisions=[revision(), longer], history=history(*steps)), case(revisions=[revision(), longer], history=history(*steps[:5]))
        self.assertEqual(term.access(term.validate(extended), at("2027-04-01T00:00:00Z")), "open")
        self.assertEqual(term.access(term.validate(waiting), at("2027-04-01T00:00:00Z")), "closed", "an approved revision that nobody activated extends nothing")
        self.assertEqual([row["state"] for row in term.report(extended, "2027-03-01T00:00:00Z")["commercial"]], ["superseded", "active"])
        with self.assertRaises(term.TermError):
            term.report(case(revisions=[revision(), longer], history=history(*steps, (1, "resumed", "2027-02-21T00:00:00Z"))), MID)

    def test_history_only_grows(self):
        full = history(*SIGNED, (1, "ended", MID))
        self.assertTrue(term.is_extension(full[:3], full))
        self.assertFalse(term.is_extension(full, full[:3]))
        self.assertFalse(term.is_extension([{**full[0], "by": "other"}], full))
        self.assertEqual(term.report(case(history=full + [full[1]]), MID), term.report(case(history=full), MID))
        for bad in (full + [{**full[1], "at": MID}], [full[0], *full[2:]], [*full[:3], {**full[3], "at": "2026-01-01T00:00:00Z"}]):
            with self.assertRaises(term.TermError):
                term.report(case(history=bad), MID)


class InvoiceTests(unittest.TestCase):
    def line(self, *rows, moment=BEFORE_END, **changes):
        line, = term.report(case(invoices=list(rows), **changes), moment)["invoices"]
        return line["status"], line["issues"]

    def test_the_fee_is_one_for_no_run_and_for_many(self):
        busy = case()
        busy["snapshot"]["jobs"] = [job(f"j-{n}", START) for n in range(500)]
        for c, runs in ((case(), 0), (busy, 500)):
            r = term.report(c, MID)
            self.assertEqual((r["invoices"][0]["fixedFees"], r["usage"]), (1, {"runs": runs, "changesTheFee": False}))

    def test_status_follows_the_private_references(self):
        confirmed = pay("p-3", "confirmed", "2027-02-03T09:00:00Z")
        self.assertEqual(self.line(), ("not_invoiced", []))
        self.assertEqual(self.line(INVOICED), ("invoiced", []))
        self.assertEqual(self.line(INVOICED, RECEIVED), ("receipt_to_confirm", []))
        self.assertEqual(self.line(confirmed, RECEIVED, INVOICED, RECEIVED), ("confirmed", []))
        dispute = pay("p-4", "disputed", "2027-02-04T09:00:00Z")
        self.assertEqual(self.line(INVOICED, RECEIVED, confirmed, dispute)[0], "disputed")
        self.assertEqual(self.line(INVOICED, RECEIVED, confirmed, dispute, pay("p-5", "settled", "2027-02-05T09:00:00Z"))[0], "receipt_to_confirm")
        self.assertEqual(self.line(INVOICED, pay("p-6", "corrected", "2027-01-06T09:00:00Z", reference="private:I-002"), pay("p-7", "received", invoice="private:I-002", reference="private:R-001")), ("receipt_to_confirm", []))

    def test_anything_unusual_asks_a_person(self):
        for rows, issue in (([INVOICED, RECEIVED, {**RECEIVED, "id": "p-9"}], "same_receipt_reported_twice"), ([INVOICED, RECEIVED, pay("p-9", "received", reference="private:R-002")], "more_than_one_receipt"),
                            ([INVOICED, pay("p-9", "invoiced", invoice="private:I-009", reference="private:F-001")], "more_than_one_invoice"), ([{**INVOICED, "reference": "private:F-009"}], "other_fee_than_the_term"),
                            ([INVOICED, pay("p-9", "received", invoice="private:I-009", reference="private:R-001")], "receipt_for_another_invoice"), ([INVOICED, pay("p-9", "confirmed")], "confirmation_without_support"),
                            ([pay("p-9", "corrected", reference="private:I-002")], "correction_of_unknown_invoice")):
            with self.subTest(issue):
                self.assertIn(issue, self.line(*rows)[1])
        self.assertIn("receipt_after_the_term", self.line(INVOICED, {**RECEIVED, "at": END}, moment=END)[1])
        self.assertIn("invoice_without_an_approved_term", self.line(INVOICED, history=history(SIGNED[0]))[1])

    def test_no_payment_changes_the_term_the_access_the_data_or_the_people(self):
        ended = history(*SIGNED, (1, "ended", MID))
        for steps, moment in ((history(*SIGNED), MID), (ended, BEFORE_END), (history(*SIGNED), "2027-06-01T00:00:00Z"), (history(SIGNED[0]), MID)):
            plain = term.report(case(history=steps), moment)
            for rows in ([INVOICED], [INVOICED, RECEIVED], [INVOICED, RECEIVED, {**RECEIVED, "id": "p-9"}, pay("p-3", "confirmed", "2027-02-02T09:00:00Z")], [INVOICED, pay("p-4", "disputed")]):
                paid = term.report(case(history=steps, invoices=rows), moment)
                changed = {key for key in plain if plain[key] != paid[key]}
                self.assertLessEqual(changed, {"invoices", "paymentQuestions"})

    def test_a_payment_question_and_a_service_failure_are_kept_apart(self):
        c = case(invoices=[INVOICED, RECEIVED])
        c["snapshot"]["jobs"] = [job("j-failed", START, "failed")]
        r = term.report(c, MID)
        self.assertEqual((r["paymentQuestions"], r["serviceFailures"]), ([{"revision": 1, "status": "receipt_to_confirm", "issues": []}], ["j-failed"]))
        c["invoices"] = []
        self.assertEqual((term.report(c, MID)["paymentQuestions"], term.report(c, MID)["serviceFailures"]), ([], ["j-failed"]))

    def test_a_new_price_needs_a_new_revision(self):
        steps = (*SIGNED, (2, "drafted", MID), (2, "approved", MID), (2, "activated", MID))
        c = case(revisions=[revision(), revision(2, fee="private:F-002")], history=history(*steps), invoices=[INVOICED, pay("p-2", "invoiced", invoice="private:I-002", reference="private:F-002", number=2)])
        self.assertEqual([(line["fixedFees"], line["issues"]) for line in term.report(c, BEFORE_END)["invoices"]], [(1, []), (1, [])])
        c["invoices"][0]["reference"] = "private:F-002"
        self.assertEqual(term.report(c, BEFORE_END)["invoices"][0]["issues"], ["other_fee_than_the_term"])


class AccessTests(unittest.TestCase):
    def test_access_that_matches_the_term_gives_no_finding(self):
        self.assertEqual(found(case(), MID), [])

    def test_each_difference_is_named(self):
        for change, finding in (({"projectId": "prj_two"}, "project_not_in_the_term"), ({"permissions": ["models:activate"]}, "permission_not_in_the_term"), ({"expiresAt": None}, "grant_outlives_the_term"),
                                ({"expiresAt": "2027-03-01T00:00:01Z"}, "grant_outlives_the_term")):
            with self.subTest(change):
                self.assertEqual(found(grants(grant(**change)), MID), [finding])
        long = {"expiresAt": "2027-12-01T00:00:00Z"}
        self.assertEqual(found(grants(grant(**long)), END), ["work_access_after_the_end"])
        self.assertEqual(found(grants(grant(**long)), EXPORT), ["access_after_the_export_window"])
        self.assertEqual(found(grants(grant(), history=history(*SIGNED, (1, "paused", MID))), MID), ["work_access_while_paused"])
        self.assertEqual(found(grants(grant()), "2027-01-01T00:00:00Z"), ["work_access_before_the_start"])
        self.assertEqual(found(grants(grant(), history=history(*SIGNED[:2])), MID), ["no_active_term"])
        nobody = case()
        nobody["snapshot"]["memberships"][0]["role"] = "analyst"
        self.assertEqual(found(nobody, MID), ["nobody_can_approve"])

    def test_a_grant_that_gives_no_access_gives_no_finding(self):
        for change in ({"revokedAt": MID}, {"expiresAt": MID}, {"permissions": []}, {"userId": "u-stranger"}):
            self.assertEqual(found(grants(grant(projectId="prj_two") | change), MID), [])
        c = grants(grant(projectId="prj_two"))
        c["snapshot"]["users"][1]["disabledAt"] = START
        self.assertEqual(found(c, MID), [])
        c = grants(grant(projectId="prj_two"))
        c["snapshot"]["projects"][1]["archivedAt"] = START
        self.assertEqual(found(c, MID), [])

    def test_a_reviewer_may_keep_the_history_until_the_export_window_closes(self):
        c = grants(grant(user="u-reviewer", permissions=["runs:read", "evidence:read"], expiresAt=None))
        self.assertEqual([found(c, moment) for moment in (MID, END, EXPORT)], [[], [], ["access_after_the_export_window"]])

    def test_a_restored_copy_does_not_bring_withdrawn_access_back(self):
        old = grants(grant(), withdrawals=[{"grant": "g-1", "at": MID}])
        self.assertEqual(found(old, MID), ["withdrawn_grant_is_active_again"])
        self.assertEqual(found(old, "2027-01-31T00:00:00Z"), [])
        old["snapshot"]["projectGrants"][0]["revokedAt"] = MID
        self.assertEqual(found(old, MID), [])

    def test_one_agreement_covers_exactly_one_organization(self):
        with self.assertRaisesRegex(term.TermError, "another organization"):
            term.report(case(revisions=[revision(organization=OTHER)]), MID)
        c = case()
        c["snapshot"]["memberships"].append(member("u-other", "owner", OTHER))
        c["snapshot"]["projectGrants"].append(grant("g-other", "u-other", organizationId=OTHER, projectId="prj_other", expiresAt=None))
        c["snapshot"]["jobs"].append({**job("j-other", START, "failed"), "organizationId": OTHER})
        self.assertEqual(term.report(c, MID), term.report(case(), MID))
        self.assertNotIn("other", json.dumps(term.report(c, MID)).replace("other_", ""))

    def test_a_run_outside_the_term_is_listed(self):
        c = case(history=history(*SIGNED, (1, "paused", MID)))
        c["snapshot"]["jobs"] = [job("j-early", "2027-01-04T08:59:59Z"), job("j-in", START), job("j-paused", MID), job("j-waiting", None, "queued")]
        self.assertEqual(term.report(c, BEFORE_END)["runsOutsideTheTerm"], ["j-early", "j-paused"])

    def test_customer_data_needs_a_permission_of_its_own(self):
        real, permission = revision(dataClass="confidential_financial"), {"id": "d-1", "revision": 1, "from": START, "to": MID, "gateReview": "fixture-review", "by": "owner"}
        def data(moment, **changes):
            return term.report(case(**changes), moment)["customerData"]
        paid = [INVOICED, RECEIVED, pay("p-3", "confirmed", "2027-01-20T09:00:00Z")]
        self.assertEqual(data(START, revisions=[real], invoices=paid), "not_permitted")
        self.assertEqual(data(START, dataPermissions=[permission]), "not_permitted", "a term for fictional figures stays one")
        self.assertEqual(data(START, revisions=[real], dataPermissions=[permission]), "permitted")
        self.assertEqual(data(MID, revisions=[real], dataPermissions=[permission]), "not_permitted")
        renewed = history(*SIGNED, (2, "drafted", START), (2, "approved", START), (2, "activated", START))
        self.assertEqual(data(START, revisions=[real, {**real, "revision": 2}], dataPermissions=[permission], history=renewed), "not_permitted", "a permission does not move to a new revision")


class InputTests(unittest.TestCase):
    def test_what_the_pilot_does_not_have_cannot_be_written(self):
        for extra in ("trialDays", "autoRenew", "card", "amountMinor", "usagePrice", "payout"):
            with self.subTest(extra), self.assertRaises(term.TermError):
                term.report(case(revisions=[{**revision(), extra: 1}]), MID)
        for change in ({"fee": "EUR 100"}, {"agreement": "Fictional Ltd"}, {"projects": []}, {"endsAt": START}, {"exportUntil": MID}, {"startsAt": "2027-01-04"}, {"workflow": "other"}, {"dataClass": "any"}):
            with self.subTest(change), self.assertRaises(term.TermError):
                term.report(case(revisions=[revision(**change)]), MID)
        for row in ({**RECEIVED, "reference": "100.00"}, {**RECEIVED, "reference": None}, {**RECEIVED, "kind": "refunded"}, {**RECEIVED, "revision": 2}):
            with self.assertRaises(term.TermError):
                term.report(case(invoices=[row]), MID)

    def test_the_reference_reads_only(self):
        c = case(invoices=[INVOICED, RECEIVED])
        before = copy.deepcopy(c)
        term.report(c, MID)
        self.assertEqual(c, before)
        tree = ast.parse(Path(term.__file__).read_text(encoding="utf-8"))
        imported = {name.name for node in ast.walk(tree) if isinstance(node, ast.Import) for name in node.names} | {node.module for node in ast.walk(tree) if isinstance(node, ast.ImportFrom)}
        self.assertEqual(imported, {"__future__", "hashlib", "json", "re", "sys", "datetime", "pathlib"})

    def test_the_command_prints_the_report_or_refuses(self):
        with tempfile.TemporaryDirectory() as folder, redirect_stdout(io.StringIO()) as out, redirect_stderr(io.StringIO()) as err:
            path = Path(folder) / "case.json"
            path.write_text(json.dumps(case()))
            self.assertEqual(term.main([str(path), MID]), 0)
            self.assertEqual(json.loads(out.getvalue()), term.report(case(), MID))
            self.assertEqual([term.main([str(path), "yesterday"]), term.main([str(path), "2026-12-01T00:00:00Z"]), term.main([])], [2, 2, 2])
            self.assertIn("taken after", err.getvalue())


if __name__ == "__main__":
    unittest.main()
