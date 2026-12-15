"""Design-partner results schema (Refs #1251).

Every example below is fictional and written inline. The records only exercise
the schema; they are not partner results, which never enter this repository.
"""
import copy
import json
from pathlib import Path
import re
import unittest

import jsonschema

ROOT = Path(__file__).resolve().parents[2]
SCHEMA_PATH = ROOT / "docs/commercial/partner-results.schema.json"
COMMON_TS = ROOT / "packages/schemas/src/domain/common.ts"
COMMIT = "0" * 40

PARTNER = {
    "record_version": "gefi.partner-results.v1", "kind": "partner", "partner_id": "P-001",
    "segment": "venture_capital", "selected_workflow": "venture_round_pack",
    "date_recruited": "2026-12-20", "status": "passed",
}
TEST = {
    "record_version": "gefi.partner-results.v1", "kind": "test", "test_id": "T-001", "partner_id": "P-001",
    "date": "2027-03-02", "workflow": "venture_round_pack", "build": "local_named_commit", "commit": COMMIT,
    "input_origin": "fictional_fixture", "fixture": "vc_reference_two_round_dilution", "protocol_revision": COMMIT,
    "measures": {
        "task_time": {"status": "passed", "value": 42, "unit": "minutes"},
        "result_quality": {"status": "passed", "value": 8, "unit": "rubric_points_0_10", "rubric_revision": COMMIT,
                           "reference_check": "matched"},
        "review_time": {"status": "passed", "value": 15, "unit": "minutes"},
        "cost": {"status": "passed", "partner_cost_band": "not_disclosed", "partner_cost_basis": "not_disclosed",
                 "session_tool_cost": {"status": "passed", "amount": "0.00", "currency": "USD", "basis": "none_local_build"}},
        "renewal_intent": {"status": "passed", "value": 4, "unit": "intent_scale_1_5",
                           "stated_reason": "Would reuse for the next priced round if the pack exports."},
    },
    "status": "passed",
}
PROPOSAL = {
    "record_version": "gefi.partner-results.v1", "kind": "proposal", "proposal_id": "PP-001", "partner_id": "P-001",
    "template_revision": COMMIT, "counsel_review_date": None, "stage": "drafted",
    "status": "not_run", "reason": "Counsel review of the template (#1254 question 6) has not happened.",
}


class PartnerResultsSchemaTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.schema = json.loads(SCHEMA_PATH.read_text())
        jsonschema.Draft202012Validator.check_schema(cls.schema)
        cls.validator = jsonschema.Draft202012Validator(cls.schema, format_checker=jsonschema.FormatChecker())

    def valid(self, record):
        return self.validator.is_valid(record)

    def test_fictional_examples_validate(self):
        partner_invented = copy.deepcopy(TEST)
        partner_invented.update(test_id="T-002", input_origin="partner_invented")
        del partner_invented["fixture"]
        partner_invented["measures"]["result_quality"]["reference_check"] = "not_applicable"
        not_run = copy.deepcopy(TEST)
        not_run.update(test_id="T-003", status="not_run", reason="No partner session was held by day 15.")
        not_run["measures"] = {
            "task_time": {"status": "not_run", "unit": "minutes", "reason": "Session not held."},
            "result_quality": {"status": "not_run", "unit": "rubric_points_0_10", "reference_check": "not_run", "reason": "Session not held."},
            "review_time": {"status": "not_run", "unit": "minutes", "reason": "Session not held."},
            "cost": {"status": "not_run", "partner_cost_band": "not_asked",
                     "session_tool_cost": {"status": "not_run", "reason": "Session not held."}, "reason": "Session not held."},
            "renewal_intent": {"status": "not_run", "unit": "intent_scale_1_5", "reason": "Session not held."},
        }
        sent = dict(PROPOSAL, proposal_id="PP-002", counsel_review_date="2027-02-01", stage="sent",
                    status="inconclusive", reason="Awaiting the partner's reply.")
        for record in (PARTNER, TEST, PROPOSAL, partner_invented, not_run, sent):
            with self.subTest(record=record.get("test_id") or record.get("proposal_id") or record["partner_id"]):
                errors = [e.message for e in self.validator.iter_errors(record)]
                self.assertEqual(errors, [])

    def test_rejects_identifying_contact_fields_on_every_kind(self):
        for base in (PARTNER, TEST, PROPOSAL):
            for field, value in (("partner_name", "Example Capital"), ("email", "analyst@example.com"),
                                 ("domain", "example.com"), ("contact", "Jane Doe"), ("phone", "+10000000000")):
                with self.subTest(kind=base["kind"], field=field):
                    self.assertFalse(self.valid(dict(base, **{field: value})))

    def test_rejects_company_financial_figures(self):
        for field in ("revenue", "cash", "valuation", "pre_money", "round_size", "arr", "burn"):
            with self.subTest(field=field):
                self.assertFalse(self.valid(dict(TEST, **{field: "1000000.00"})))
                measures = copy.deepcopy(TEST["measures"])
                measures["cost"][field] = "1000000.00"
                self.assertFalse(self.valid(dict(TEST, measures=measures)))

    def test_schema_declares_no_identifying_or_financial_property(self):
        forbidden = re.compile(r"name|email|e_mail|domain|contact|phone|address|revenue|^cash|valuation|money|round_|arr$|burn|ebitda", re.I)
        names = []

        def walk(node):
            if isinstance(node, dict):
                names.extend(node.get("properties", {}).keys())
                for value in node.values():
                    walk(value)
            elif isinstance(node, list):
                for value in node:
                    walk(value)
        walk(self.schema)
        self.assertTrue(names)
        self.assertEqual([n for n in names if forbidden.search(n)], [])

    def test_rejects_unknown_input_origin(self):
        for origin in ("real_company", "customer_file", "partner_supplied", ""):
            with self.subTest(origin=origin):
                self.assertFalse(self.valid(dict(TEST, input_origin=origin)))

    def test_fixture_is_required_exactly_for_fictional_inputs(self):
        missing = dict(TEST)
        del missing["fixture"]
        self.assertFalse(self.valid(missing))
        self.assertFalse(self.valid(dict(TEST, input_origin="partner_invented")))

    def test_rejects_missing_non_pass_reasons(self):
        for status in ("not_run", "blocked", "failed", "inconclusive"):
            with self.subTest(level="record", status=status):
                self.assertFalse(self.valid(dict(PARTNER, status=status)))
                self.assertFalse(self.valid(dict(TEST, status=status)))
                proposal = dict(PROPOSAL, status=status)
                del proposal["reason"]
                self.assertFalse(self.valid(proposal))
            for measure in ("task_time", "result_quality", "review_time", "renewal_intent", "cost"):
                with self.subTest(level=measure, status=status):
                    measures = copy.deepcopy(TEST["measures"])
                    measures[measure]["status"] = status
                    if status in ("not_run", "blocked"):
                        measures[measure].pop("value", None)
                    self.assertFalse(self.valid(dict(TEST, measures=measures)))
                    measures[measure]["reason"] = "Fictional reason."
                    self.assertTrue(self.valid(dict(TEST, measures=measures)), measure)

    def test_not_run_measure_carries_no_value_and_passed_needs_one(self):
        measures = copy.deepcopy(TEST["measures"])
        measures["task_time"] = {"status": "not_run", "value": 10, "unit": "minutes", "reason": "Not timed."}
        self.assertFalse(self.valid(dict(TEST, measures=measures)))
        measures["task_time"] = {"status": "passed", "unit": "minutes"}
        self.assertFalse(self.valid(dict(TEST, measures=measures)))

    def test_every_measure_is_required(self):
        for measure in TEST["measures"]:
            with self.subTest(measure=measure):
                measures = copy.deepcopy(TEST["measures"])
                del measures[measure]
                self.assertFalse(self.valid(dict(TEST, measures=measures)))

    def test_cost_is_a_band_and_session_cost_an_exact_decimal(self):
        for band in (1500, "1500", "under_1k"):
            measures = copy.deepcopy(TEST["measures"])
            measures["cost"]["partner_cost_band"] = band
            self.assertFalse(self.valid(dict(TEST, measures=measures)))
        for amount in (0.0, "0", "1e3", "12.5"):
            measures = copy.deepcopy(TEST["measures"])
            measures["cost"]["session_tool_cost"]["amount"] = amount
            self.assertFalse(self.valid(dict(TEST, measures=measures)))

    def test_ids_are_pseudonymous_and_commits_are_full(self):
        self.assertFalse(self.valid(dict(PARTNER, partner_id="Example Capital")))
        self.assertFalse(self.valid(dict(TEST, commit="7ea8ec55")))
        self.assertFalse(self.valid(dict(TEST, date="2 March 2027")))

    def test_proposal_cannot_leave_draft_without_counsel_review(self):
        for stage in ("sent", "accepted", "declined"):
            with self.subTest(stage=stage):
                self.assertFalse(self.valid(dict(PROPOSAL, stage=stage)))
                self.assertTrue(self.valid(dict(PROPOSAL, stage=stage, counsel_review_date="2027-02-01")))
        self.assertFalse(self.valid(dict(PROPOSAL, stage="signed", counsel_review_date="2027-02-01")))

    def test_outcomes_match_the_shared_status_enum(self):
        match = re.search(r'export const Status = z\.enum\(\[([^\]]+)\]\)', COMMON_TS.read_text())
        self.assertIsNotNone(match)
        shared = re.findall(r'"([a-z_]+)"', match.group(1))
        self.assertEqual(self.schema["$defs"]["outcome"]["enum"], shared)


if __name__ == "__main__":
    unittest.main()
