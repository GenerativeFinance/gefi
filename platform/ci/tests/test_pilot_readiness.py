"""Pilot readiness (#2329). Every record here is fictional and written inline: a test double, not a decision."""
import contextlib
import copy
from datetime import date
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import jsonschema

PLATFORM = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PLATFORM / "scripts"))
import pilot_readiness as tool  # noqa: E402

PLAN = json.loads(tool.read_text(tool.PLAN))
SCHEMA = json.loads(tool.read_text(tool.SCHEMA))
NEEDS = {row["id"]: row for row in PLAN["conditions"]}
TODAY = date(2026, 12, 28)
TERMS = {"home_jurisdiction": "ZZ", "entity": "private:E-001", "service_region": "fixture-region-1", "permitted_use": "research_and_technology", "data_class": "fictional", "pilot_template": "1" * 40,
         "privacy_terms": "2" * 40, "fee_basis": "private:F-001", "contact": "private:C-001", "candidate": "3" * 40}
REGISTER = "\n".join(f"| [{key}](https://example.invalid) | fixture | **answered** |" for need in PLAN["conditions"] for key in need["register"])


def decision(number, subject, reviewer, **changes):
    return {"id": f"D-{number:03}", "subject": subject, "reviewer": reviewer, "state": "approved", "revision": 1, "scope": [row["id"] for row in PLAN["actions"]], "terms": dict(TERMS),
            "evidence": "private:R-001", "decided_on": "2026-12-01", "effective_from": "2026-12-01", "expires_on": "2027-12-01", **changes}


def complete(**terms):
    """Every decision there is, all approved for every action."""
    wanted = [(row["id"], who) for row in PLAN["conditions"] for who in row["reviewers"]] + [(row["id"], row["approver"]) for row in PLAN["actions"]]
    record = {"schema": "gefi.pilot-readiness.v1", "revision": 1, "terms": {**TERMS, **terms}, "marketplace_hold_start": None, "decisions": []}
    record["decisions"] = [decision(number, subject, who, terms=dict(record["terms"])) for number, (subject, who) in enumerate(wanted, 1)]
    return record


def evaluate(record, register=REGISTER, gate_go=True, as_of=TODAY):
    return tool.evaluate(record, as_of, register=register, gate_go=gate_go)


def held(result):
    return {row["id"] for row in result["actions"] if row["state"] == "held"}


def reasons(result, action, subject):
    return {reason for row in result["actions"] if row["id"] == action for gap in row["gaps"] if gap["subject"] == subject for reason in gap["reasons"]}


def row_of(record, subject, reviewer="owner"):
    return next(row for row in record["decisions"] if (row["subject"], row["reviewer"]) == (subject, reviewer))


ALL = {row["id"] for row in PLAN["actions"]}
REAL_DATA = {"customer_data", "production"}


class PlanTests(unittest.TestCase):
    def test_the_plan_the_schema_and_the_register_name_the_same_things(self):
        jsonschema.Draft202012Validator.check_schema(SCHEMA)
        self.assertEqual(set(PLAN["terms"]), set(SCHEMA["$defs"]["terms"]["properties"]))
        self.assertEqual(ALL, set(SCHEMA["$defs"]["decision"]["properties"]["scope"]["items"]["enum"]))
        rows = tool.register_rows(tool.read_text(tool.REGISTER))
        for need in PLAN["conditions"]:
            self.assertLessEqual(set(need["terms"]), set(PLAN["terms"]), need["id"])
            self.assertLessEqual(set(need["register"]), set(rows), need["id"])
        for rule in PLAN["claims"]["rules"]:
            self.assertIn(rule["register"], rows, rule["id"])
        for action in PLAN["actions"]:
            self.assertLessEqual(set(action["needs"]), set(NEEDS), action["id"])

    def test_a_record_has_no_place_for_private_content(self):
        for change in ({"price": 1}, {"entity_name": "x"}):
            with self.assertRaises(tool.ReadinessError):
                evaluate({**complete(), **change})
        for field, value in (("fee_basis", "EUR 100"), ("entity", "Fictional Ltd"), ("contact", "a@example.invalid"), ("home_jurisdiction", "somewhere"), ("entity", "private:E-001\n")):
            with self.subTest(field, value=value), self.assertRaises(tool.ReadinessError) as caught:
                evaluate(complete(**{field: value}))
            self.assertNotIn(value.strip(), str(caught.exception))


class DecisionTests(unittest.TestCase):
    def test_nothing_is_decided_without_a_record(self):
        result = tool.evaluate(tool.EMPTY, TODAY)
        self.assertEqual(held(result), ALL)
        self.assertIs(result["authorizes"], False)

    def test_a_complete_demo_without_entity_or_gate_leaves_payment_data_and_production_held(self):
        record = complete()
        record["decisions"] = [row for row in record["decisions"] if row["subject"] != "entity"]
        del record["terms"]["entity"]
        result = evaluate(record, gate_go=False)
        self.assertEqual(ALL - held(result), {"internal_rehearsal", "partner_demo", "send_proposal"})
        self.assertIn("no_gate_record_says_go", reasons(result, "production", "security-gate"))

    def test_every_decision_recorded_is_still_not_an_approval(self):
        self.assertEqual(held(evaluate(complete())), REAL_DATA, "fictional data never opens an action for real data")
        real = evaluate(complete(data_class="confidential_financial"))
        self.assertEqual(held(real), ALL - REAL_DATA, "real data holds every action that is for fictional figures")
        for result in (real, evaluate(complete())):
            self.assertIs(result["authorizes"], False)
            self.assertLessEqual({row["state"] for row in result["actions"]}, {"held", "all_decisions_recorded"})

    def test_the_committed_register_and_gate_outrank_a_record(self):
        result = tool.evaluate(complete(data_class="confidential_financial"), TODAY)
        self.assertEqual(held(result), ALL)
        self.assertIn("register_says_review_outstanding:1254-1", reasons(result, "production", "entity"))
        self.assertIn("no_gate_record_says_go", reasons(result, "production", "security-gate"))
        self.assertIn("register_says_review_outstanding:1254-6", reasons(evaluate(complete(), register=""), "sign", "pilot-terms"))

    def test_only_a_gate_record_that_starts_with_go_counts(self):
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "2027-05-01-p0.md"
            for text, expected in (("decision: no-go\n", False), ("# Review\ndecision: go\n", False), ("decision: go\nfixture\n", True)):
                file.write_text(text)
                self.assertIs(tool.gate_says_go(folder), expected)
        self.assertIs(tool.gate_says_go(), False)

    def test_a_signed_pilot_does_not_admit_data(self):
        record = complete(data_class="confidential_financial")
        for row in record["decisions"]:
            row["scope"] = ["sign"]
        self.assertEqual(reasons(evaluate(record), "customer_data", "customer_data"), {"not_for_this_action"})

    def test_a_change_after_the_review_makes_exactly_the_dependent_approvals_stale(self):
        for field, value, subjects in (("pilot_template", "9" * 40, {"pilot-terms"}), ("service_region", "fixture-region-2", {"privacy-terms", "service-region", "security-gate"})):
            record = complete(data_class="confidential_financial")
            record["terms"][field] = value
            result = evaluate(record)
            with self.subTest(field):
                stale = {gap["subject"] for row in result["actions"] for gap in row["gaps"] if f"changed_after_review:{field}" in gap["reasons"]} - ALL
                self.assertEqual(stale, subjects)
                self.assertIn("customer_data", held(result))
        record = complete()
        del row_of(record, "fee")["terms"]["fee_basis"]
        self.assertEqual(reasons(evaluate(record), "sign", "fee"), {"not_reviewed:fee_basis"})

    def test_dates_and_states(self):
        for change, reason in (({"expires_on": "2026-12-28"}, "expired"), ({"effective_from": "2026-12-29"}, "not_yet_effective"), ({"state": "refused"}, "refused"),
                               ({"state": "pending"}, "pending"), ({"state": "expired"}, "expired"), ({"state": "unknown"}, "unknown")):
            record = complete()
            row_of(record, "contact").update(change)
            with self.subTest(change):
                self.assertEqual(reasons(evaluate(record), "sign", "contact"), {reason})

    def test_the_latest_revision_that_covers_the_action_decides(self):
        record = complete()
        record["decisions"].append({"id": "D-900", "subject": "fee", "reviewer": "owner", "state": "refused", "revision": 2, "decided_on": "2026-12-02"})
        self.assertEqual(reasons(evaluate(record), "sign", "fee"), {"refused"})
        record["decisions"][-1] = decision(900, "fee", "owner", revision=2, scope=["accept_payment"])
        self.assertNotIn("sign", held(evaluate(record)))

    def test_a_record_that_contradicts_itself_is_refused(self):
        bad = [lambda r: r["decisions"].append(r["decisions"][0]), lambda r: r["decisions"].append({**r["decisions"][0], "id": "D-900"}), lambda r: r["decisions"][0].update(reviewer="counsel"),
               lambda r: r["decisions"][0].update(subject="unknown-subject"), lambda r: r["decisions"][0].update(decided_on="2026-12-29"), lambda r: r["decisions"][0].update(expires_on="2026-11-01"),
               lambda r: r["decisions"][0].update(expires_on="2027-02-30"), lambda r: r["decisions"][0].pop("evidence"), lambda r: r.update(marketplace_hold_start="2026-02-30")]
        for index, change in enumerate(bad):
            record = complete()
            change(record)
            with self.subTest(index), self.assertRaises(tool.ReadinessError):
                evaluate(record)

    def test_the_marketplace_has_no_end_without_a_date_and_never_opens(self):
        for start, ends in ((None, None), ("2026-12-24", "2027-12-24"), ("2024-02-29", "2025-03-01")):
            market = evaluate({**complete(), "marketplace_hold_start": start}, as_of=date(2026, 12, 28))["marketplace"]
            self.assertEqual((market["open"], market["hold_ends_on"]), (False, ends))


class OutputTests(unittest.TestCase):
    def test_the_checklist_names_every_missing_decision_and_no_value(self):
        text = tool.checklist(tool.evaluate(tool.EMPTY, TODAY))
        for need in PLAN["conditions"]:
            self.assertEqual(text.count(f"**{need['title']}.**"), len(need["reviewers"]), need["id"])
        record = complete(data_class="confidential_financial")
        record["terms"].update(service_region="fixture-region-2", fee_basis="private:F-002")
        text = tool.checklist(evaluate(record))
        self.assertIn("changed after the review: the region of the service", text)
        for value in ("private:", "fixture-region", "ZZ", "1" * 40):
            self.assertNotIn(value, text)

    def test_the_command_changes_nothing_and_never_overwrites(self):
        def run(*args):
            with contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()):
                return tool.main([*args]), out.getvalue()
        status = lambda: subprocess.run(["git", "-C", str(PLATFORM), "status", "--porcelain"], capture_output=True, check=True).stdout
        before = status()
        with tempfile.TemporaryDirectory() as folder:
            record, target = Path(folder) / "record.json", Path(folder) / "checklist.md"
            record.write_text(json.dumps(complete()))
            args = ("--as-of", "2026-12-28", "--record", str(record), "--checklist", str(target))
            code, out = run(*args)
            self.assertEqual((code, json.loads(out)["authorizes"], record.read_text()), (0, False, json.dumps(complete())))
            self.assertEqual(run(*args)[0], 2)
        self.assertEqual(status(), before)


class ClaimTests(unittest.TestCase):
    def found(self, text, path="docs/commercial/pilot-template.md"):
        plan = copy.deepcopy(PLAN)
        plan["claims"]["files"] = [path]
        return [(row["rule"], row["level"]) for row in tool.claims(lambda _: text, plan)]

    def test_the_pages_and_partner_documents_agree_with_the_decisions(self):
        self.assertEqual([row for row in tool.claims() if row["level"] == "conflict"], [])

    def test_each_rule_catches_a_conflicting_sentence(self):
        examples = {"trial": "Start your 14-day trial.", "trial-undecided": "Trial terms: not confirmed yet.", "public-price": "The pilot costs € 5,000.", "creator-reward": "Creator rewards are paid monthly.",
                    "marketplace": "Sell your model on our marketplace.", "online-payment": "Pay now.", "advice-or-trading": "You get investment advice.", "certification": "GeFi is SOC 2 certified.",
                    "approved-by-counsel": "These terms were reviewed by counsel."}
        self.assertEqual(set(examples), {rule["id"] for rule in PLAN["claims"]["rules"]})
        for rule, text in examples.items():
            for path in ("docs/commercial/pilot-template.md", "apps/web/src/app/(public)/pricing/page.tsx"):
                with self.subTest(rule, path=path):
                    self.assertIn(rule, [name for name, _ in self.found(f"// a comment\nexport const a = 1;\n<p>First.</p>\n<p>{text}</p>", path)])

    def test_true_sentences_pass(self):
        for text in ("There is no trial.", "The marketplace is closed.", "$0", "No creator reward is part of this pilot.", "GeFi is **not certified** under any standard.", "The pilot gives no investment advice.",
                     "<p>GeFi is <b>not</b> certified.</p>"):
            with self.subTest(text):
                self.assertEqual(self.found(text, "apps/web/src/app/(public)/pricing/page.tsx"), [])

    def test_every_file_is_read_to_its_end(self):
        for path in PLAN["claims"]["files"]:
            with self.subTest(path):
                self.assertIn(("trial", "conflict"), self.found(tool.read_text(path) + "\n\nStart your 14-day trial.\n", path))


if __name__ == "__main__":
    unittest.main()
