"""#1576: the pilot invoice, on invented events, prices and people. No real charge, customer or package is used."""
import copy
import itertools
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import pilot_invoice_reference as p  # noqa: E402

PACKAGE = {"packageId": "synthetic-pilot", "revision": 2, "approvedBy": "Synthetic approver", "approvedOn": "2026-12-01", "currency": "USD", "from": "2026-12-01", "to": "2026-12-31",
           "allowanceJobs": 1, "seats": 3, "apiCallsPerDay": 100, "tenantCapMinor": 100_000, "projectCapsMinor": {"alpha": 50_000, "beta": 50_000},
           "addOns": [{"id": "sample-data", "licence": "synthetic", "minimumMinor": 1_000}], "unitPriceMinor": 2_500,
           "chargingRule": {"succeeded": "charge", "failed": "no_charge", "cancelled": "no_charge"}, "recordsAfterDowngrade": "keep"}


def job(name, *kinds, project="alpha", day=2, approver="Synthetic approver"):
    return [{"id": f"{name}-{n}", "job": name, "project": project, "sequence": n, "kind": kind, "on": f"2026-12-{day:02d}", "approvedBy": approver if kind == "retry" else None} for n, kind in enumerate(kinds, 1)]


# The issue's own case: one failed job, one approved retry, one cancelled request, and two that succeed.
CASE = [*job("a", "reserved", "started", "succeeded"), *job("b", "reserved", "started", "failed", day=3), *job("c", "reserved", "started", "failed", "retry", "started", "succeeded", day=4),
        *job("d", "reserved", "cancelled", day=5), *job("e", "reserved", "started", "succeeded", project="beta", day=6)]


def dispute(**changes):
    return {"id": "D-1", "job": "e", "raisedOn": "2026-12-08", "reason": "Wrong project", "status": "upheld", "creditMinor": 2_500, "decidedBy": "Synthetic approver", "decidedOn": "2026-12-09"} | changes


class PilotInvoiceTest(unittest.TestCase):
    def refuses(self, text, call, *args, **kwargs):
        with self.assertRaisesRegex(p.InvoiceError, text):
            call(*args, **kwargs)

    def test_the_issue_case_is_charged_once_per_accepted_job(self):
        result = p.reconcile(PACKAGE, CASE)
        self.assertEqual({line["job"]: (line["state"], line["attempts"], line["amountMinor"]) for line in result["lines"]},
                         {"a": ("succeeded", 1, 0), "b": ("failed", 1, 0), "c": ("succeeded", 2, 2_500), "d": ("cancelled", 0, 0), "e": ("succeeded", 1, 2_500)})
        # By hand: three accepted jobs, one from the allowance, two at 2,500, and the 1,000 data minimum.
        self.assertEqual((result["usageMinor"], result["totalMinor"], result["allowance"], result["status"]), (5_000, 6_000, {"granted": 1, "used": 1, "left": 0}, "ready_for_review"))

    def test_repeats_and_any_delivery_order_change_nothing(self):
        expected = p.reconcile(PACKAGE, CASE)
        for order in (CASE[::-1], CASE[1::2] + CASE[::2]):
            self.assertEqual(p.reconcile(PACKAGE, order), expected)
        twice = p.reconcile(PACKAGE, CASE[::-1] + CASE)
        self.assertEqual(twice["repeatedDeliveries"], len(CASE))
        self.assertEqual(twice | {"repeatedDeliveries": 0}, expected)
        rows = job("c", "reserved", "started", "failed", "retry", "started", "succeeded")
        self.assertEqual(len({json.dumps(p.reconcile(PACKAGE, list(order))) for order in itertools.permutations(rows)}), 1)

    def test_a_repeat_with_other_content_is_refused(self):
        self.refuses("different content", p.reconcile, PACKAGE, [*CASE, CASE[2] | {"kind": "failed"}])

    def test_an_unproven_effect_is_never_charged(self):
        cases = {"not confirmed": job("x", "reserved", "started"), "is not confirmed": job("x", "reserved", "started", "unconfirmed"), "missing": [job("x", "reserved", "started", "succeeded")[i] for i in (0, 2)],
                 "not approved": job("x", "reserved", "started", "failed", "retry", "started", "succeeded", approver=None), "cannot follow": job("x", "reserved", "started", "succeeded", "started", "succeeded"),
                 "two projects": [*job("x", "reserved"), *(row | {"project": "beta"} for row in job("x", "reserved", "started", "succeeded")[1:])]}
        for text, rows in cases.items():
            result = p.reconcile(PACKAGE | {"allowanceJobs": 0}, rows)
            self.assertIn(text, result["lines"][0]["exception"])
            self.assertEqual((result["usageMinor"], result["jobs"]["exception"], result["status"]), (0, 1, "held"), text)

    def test_a_late_confirmation_settles_the_job(self):
        result = p.reconcile(PACKAGE | {"allowanceJobs": 0}, job("x", "reserved", "started", "unconfirmed", "succeeded"))
        self.assertEqual((result["usageMinor"], result["status"]), (2_500, "ready_for_review"))

    def test_work_outside_the_period_waits_for_a_person(self):
        rows = [row | {"on": "2027-01-02"} for row in job("x", "reserved", "started", "succeeded")]
        self.assertIn("outside the period", p.reconcile(PACKAGE, rows)["lines"][0]["exception"])

    def test_dates_that_run_backwards_wait_for_a_person(self):
        rows = job("x", "reserved", "started", "succeeded", day=9)
        rows[2]["on"] = "2026-12-08"
        self.assertIn("run backwards", p.reconcile(PACKAGE, rows)["lines"][0]["exception"])

    def test_an_unused_reservation_is_listed_and_free(self):
        result = p.reconcile(PACKAGE | {"allowanceJobs": 0}, job("x", "reserved"))
        self.assertEqual((result["unusedReservations"], result["usageMinor"]), (["x"], 0))

    def test_the_charging_rule_is_the_package_s(self):
        rule = {"succeeded": "charge", "failed": "charge", "cancelled": "no_charge"}
        self.assertEqual(p.reconcile(PACKAGE | {"chargingRule": rule}, CASE)["usageMinor"], 7_500)

    def test_nothing_is_priced_without_an_approved_offer(self):
        for changes in ({"approvedBy": None}, {"approvedBy": " "}, {"approvedOn": None}):
            self.refuses("no approved offer", p.reconcile, PACKAGE | changes, CASE)
        for field in p.PACKAGE:
            self.refuses("needs exactly", p.reconcile, {k: v for k, v in PACKAGE.items() if k != field}, CASE)

    def test_a_cap_breach_holds_the_invoice(self):
        self.assertEqual(p.reconcile(PACKAGE | {"projectCapsMinor": {"alpha": 2_499, "beta": 2_500}}, CASE)["capBreaches"], ["project alpha"])
        self.assertEqual(p.reconcile(PACKAGE | {"projectCapsMinor": {"alpha": 2_500}}, CASE)["status"], "held")
        self.assertEqual(p.reconcile(PACKAGE | {"projectCapsMinor": {"alpha": 2_500}}, CASE)["capBreaches"], ["project beta"])
        self.assertEqual(p.reconcile(PACKAGE | {"tenantCapMinor": 5_999}, CASE)["capBreaches"], ["tenant"])
        self.assertEqual(p.reconcile(PACKAGE | {"tenantCapMinor": 6_000}, CASE)["status"], "ready_for_review")

    def test_a_dispute_gives_credit_only_when_upheld_and_never_twice(self):
        self.assertEqual(p.reconcile(PACKAGE, CASE, [dispute()])["totalMinor"], 3_500)
        self.assertEqual(p.reconcile(PACKAGE, CASE, [dispute(status="open", creditMinor=0, decidedBy=None, decidedOn=None)])["creditsMinor"], 0)
        self.refuses("more than the job was charged", p.reconcile, PACKAGE, CASE, [dispute(), dispute(id="D-2", creditMinor=1)])
        self.refuses("only an upheld", p.reconcile, PACKAGE, CASE, [dispute(status="rejected")])
        self.refuses("names who made it", p.reconcile, PACKAGE, CASE, [dispute(decidedBy=None)])
        self.refuses("job on this invoice", p.reconcile, PACKAGE, CASE, [dispute(job="z")])

    def test_the_export_is_worked_out_again_from_its_events(self):
        value = p.export(PACKAGE, CASE, [dispute()])
        self.assertEqual(p.verify(json.loads(json.dumps(value)))["totalMinor"], 3_500)
        changed = copy.deepcopy(value)
        changed["reconciliation"]["totalMinor"] = 1
        self.refuses("digest", p.verify, changed)
        body = {k: v for k, v in changed.items() if k != "sha256"}
        self.refuses("do not follow", p.verify, body | {"sha256": p.digest(body)})

    def test_what_each_stage_must_answer(self):
        day = {"on": "2026-12-05"}
        reserve = {**day, "project": "alpha", "callsToday": 0, "allowanceLeft": 0, "projectCommittedMinor": 47_500, "tenantCommittedMinor": 97_500}
        cases = [("enrollment", {**day, "seatsUsed": 2}, "ok"), ("enrollment", {**day, "seatsUsed": 3}, "seat_limit"), ("enrollment", {"on": "2027-01-01", "seatsUsed": 0}, "outside_package_period"),
                 ("reservation", reserve, "ok"), ("reservation", reserve | {"projectCommittedMinor": 47_501}, "project_cap"), ("reservation", reserve | {"tenantCommittedMinor": 97_501}, "tenant_cap"),
                 ("reservation", reserve | {"projectCommittedMinor": 50_000, "allowanceLeft": 1}, "ok"), ("reservation", reserve | {"callsToday": 100}, "api_limit"), ("reservation", reserve | {"project": "gamma"}, "project_not_in_package"),
                 ("execution", {**day, "reserved": True}, "ok"), ("execution", {**day, "reserved": False}, "not_reserved"), ("download", {"recordPackageRevision": 1}, "ok")]
        for stage, facts, reason in cases:
            self.assertEqual(p.allowed(PACKAGE, stage, **facts), (reason == "ok", reason), (stage, facts))
        self.assertEqual(p.allowed(PACKAGE | {"recordsAfterDowngrade": "refuse"}, "download", recordPackageRevision=1), (False, "record_not_kept_after_downgrade"))

    def test_cost_per_reviewed_workflow_keeps_estimates_visible(self):
        observed = [{"kind": kind, "amountMinor": 1_000, "basis": "observed"} for kind in p.COST_KINDS]
        self.assertEqual((p.workflow_cost(observed, 3)["status"], p.workflow_cost(observed, 3)["perWorkflowMinor"]), ("observed", "5000/3"))
        support = [*observed, {"kind": "support", "amountMinor": 4_000, "basis": "estimate"}]
        high = p.workflow_cost(support, 3)
        self.assertEqual((high["status"], high["estimatedMinor"], high["perWorkflowMinor"]), ("estimate", 4_000, "3000"))
        self.assertEqual(p.workflow_cost(observed, 1)["perWorkflowMinor"], "5000")
        self.assertEqual(p.workflow_cost(observed, 0)["status"], "unavailable")
        self.assertEqual(p.workflow_cost(observed[1:], 3) | {"totalMinor": 0}, {"status": "unavailable", "missing": ["attempts"], "totalMinor": 0, "estimatedMinor": 0, "reviewedWorkflows": 3, "perWorkflowMinor": None})

    def test_command_line_refuses_without_output(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "case.json"
            for package, code in ((PACKAGE, 0), (PACKAGE | {"approvedBy": None}, 2)):
                path.write_text(json.dumps({"package": package, "events": CASE, "disputes": []}))
                run = subprocess.run([sys.executable, str(ROOT / "pilot_invoice_reference.py"), str(path)], capture_output=True, text=True)
                self.assertEqual((run.returncode, bool(run.stdout)), (code, code == 0))


if __name__ == "__main__":
    unittest.main()
