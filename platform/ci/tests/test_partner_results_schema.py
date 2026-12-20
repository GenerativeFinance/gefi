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


# Each forbidden field, one at a time. Values are fictional and shaped like the real thing.
FORBIDDEN_FIELDS = (
    ("name", "Example Capital"), ("partner_name", "Example Capital"), ("company_name", "Example Labs"),
    ("legal_name", "Example Capital LLC"), ("person", "Jane Doe"), ("contact", "Jane Doe"),
    ("email", "analyst@example.com"), ("domain", "example.com"), ("website", "https://example.com"),
    ("url", "https://example.com/deck"), ("linkedin", "https://www.linkedin.com/company/example"),
    ("phone", "+1 555 0100"), ("address", "1 Example Street"), ("city", "Exampleton"), ("country", "XX"),
    ("revenue", "2400000.00"), ("arr", "1200000.00"), ("mrr", "100000.00"), ("ebitda", "-300000.00"),
    ("cash", "5400000.00"), ("burn", "220000.00"), ("runway_months", 18), ("valuation", "20000000.00"),
    ("pre_money", "16000000.00"), ("post_money", "20000000.00"), ("round_size", "4000000.00"),
    ("cost", 4200), ("cost_amount", "4200.00"), ("partner_cost", 4200), ("partner_cost_amount", "4200.00"),
    ("price", "5000.00"), ("fee", "5000.00"),
    ("notes", "Spoke with Jane at Example Capital"), ("comments", "Jane prefers email"),
    ("free_text", "Example Capital, Series A"), ("description", "Example Capital pilot"),
    ("transcript", "..."), ("attachment", "deck.pdf"),
)


def objects_in(record):
    """Every JSON object in a record, as (path, the dict inside a deep copy of record) pairs."""
    root = copy.deepcopy(record)
    out = []

    def walk(node, path):
        if isinstance(node, dict):
            out.append((path or "<record>", node))
            for key, value in node.items():
                walk(value, f"{path}/{key}")
    walk(root, "")
    return root, [p for p, _ in out]


def with_field(record, path, field, value):
    root = copy.deepcopy(record)
    node = root
    for key in [k for k in path.split("/") if k and k != "<record>"]:
        node = node[key]
    if field in node:  # an allowed field of the same name (measures/cost); this test only adds fields
        return None
    node[field] = value
    return root


class ForbiddenFieldTests(unittest.TestCase):
    """Refs #1251: each forbidden field is rejected on its own, at every object of every kind."""

    @classmethod
    def setUpClass(cls):
        cls.schema = json.loads(SCHEMA_PATH.read_text())
        cls.validator = jsonschema.Draft202012Validator(cls.schema, format_checker=jsonschema.FormatChecker())

    def assertRejected(self, record):
        self.assertFalse(self.validator.is_valid(record))

    def test_each_forbidden_field_is_rejected_at_every_object(self):
        for base in (PARTNER, TEST, PROPOSAL):
            self.assertTrue(self.validator.is_valid(base))
            _, paths = objects_in(base)
            for path in paths:
                for field, value in FORBIDDEN_FIELDS:
                    record = with_field(base, path, field, value)
                    if record is None:
                        continue
                    with self.subTest(kind=base["kind"], at=path, field=field):
                        self.assertRejected(record)

    def test_every_object_in_the_schema_is_closed(self):
        # if/then/else/not subschemas only constrain an object already declared (and closed) above them.
        open_objects = []

        def walk(node, path):
            if path.rsplit("/", 1)[-1] in ("if", "then", "else", "not"):
                return
            if isinstance(node, dict):
                if node.get("type") == "object" or "properties" in node:
                    if node.get("additionalProperties") is not False:
                        open_objects.append(path)
                for key, value in node.items():
                    walk(value, f"{path}/{key}")
            elif isinstance(node, list):
                for i, value in enumerate(node):
                    walk(value, f"{path}/{i}")
        walk(self.schema["$defs"], "#/$defs")
        self.assertEqual(open_objects, [])

    def test_cost_is_only_a_band_or_not_disclosed(self):
        for band in (0, 4200, 4200.5, "4200", "4200.00", "USD 4200", "band_5", "under_1k", None):
            with self.subTest(band=band):
                measures = copy.deepcopy(TEST["measures"])
                measures["cost"]["partner_cost_band"] = band
                self.assertRejected(dict(TEST, measures=measures))
        measures = copy.deepcopy(TEST["measures"])
        del measures["cost"]["partner_cost_band"]
        self.assertRejected(dict(TEST, measures=measures))
        for status in ("not_run", "blocked"):
            with self.subTest(session_tool_cost=status):
                measures = copy.deepcopy(TEST["measures"])
                measures["cost"]["session_tool_cost"] = {"status": status, "reason": "Not recorded."}
                self.assertTrue(self.validator.is_valid(dict(TEST, measures=measures)))
                measures["cost"]["session_tool_cost"]["amount"] = "0.00"
                self.assertRejected(dict(TEST, measures=measures))

    def test_identity_shaped_pseudonymous_ids_are_rejected(self):
        shapes = ("analyst@example.com", "P-001@example.com", "example.com", "P-001.example.com",
                  "https://example.com", "Example Capital", "P-0001", "P-01", "p-001", "P-001 ", "P-ABC", "")
        for field, base, good in (("partner_id", PARTNER, "P-"), ("partner_id", TEST, "P-"),
                                  ("partner_id", PROPOSAL, "P-"), ("test_id", TEST, "T-"),
                                  ("proposal_id", PROPOSAL, "PP-")):
            for shape in shapes + (good + "001.example.com", good + "001@example.com"):
                with self.subTest(kind=base["kind"], field=field, value=shape):
                    self.assertRejected(dict(base, **{field: shape}))

    def test_free_text_cannot_carry_contact_details_or_amounts(self):
        texts = ("Ask analyst@example.com for the deck.", "See https://example.com/deck.",
                 "Details at www.example.org.", "Their site example.com has it.", "Call +1 555 0100.",
                 "They spend $4,200 a month today.", "Budget is USD 5000.", "Costs \u20ac3000 now.")
        for text in texts:
            with self.subTest(field="reason", text=text):
                self.assertRejected(dict(PROPOSAL, reason=text))
                self.assertRejected(dict(PARTNER, status="inconclusive", reason=text))
            with self.subTest(field="stated_reason", text=text):
                measures = copy.deepcopy(TEST["measures"])
                measures["renewal_intent"]["stated_reason"] = text
                self.assertRejected(dict(TEST, measures=measures))
        for text in ("Session not held by 29 December 2026.", "Blocked on #1287 recording go.",
                     "Commit 0000000 cannot run GF-M38; see platform/docs/commercial/workflow-test-protocol.md.",
                     "Partner reviewed on 2027-03-02 in 15 minutes."):
            with self.subTest(allowed=text):
                self.assertTrue(self.validator.is_valid(dict(PROPOSAL, reason=text)))


class PilotDocumentTests(unittest.TestCase):
    """Refs #1251: the protocol's fixtures exist, and the template keeps placeholders and grants no authority."""

    PROTOCOL = ROOT / "docs/commercial/workflow-test-protocol.md"
    TEMPLATE = ROOT / "docs/commercial/pilot-template.md"

    @classmethod
    def setUpClass(cls):
        cls.validator = jsonschema.Draft202012Validator(json.loads(SCHEMA_PATH.read_text()))

    def test_protocol_fixtures_exist_on_this_commit(self):
        protocol = self.PROTOCOL.read_text()
        fixtures = ROOT / "apps/web/src/lib/m8/fixtures.ts"
        evidence = ROOT / "apps/web/src/lib/m8/vc-valuation-evidence.json"
        series_a = ROOT / "docs/design/g11-workbench/data/northwind-vc.inputs.json"
        for path in (fixtures, evidence, series_a):
            self.assertIn(str(path.relative_to(ROOT.parent)), protocol)
        source = fixtures.read_text()
        for needle in ('name: "Northwind Analytics (demo)"', 'name: "Atlas Runway Plan"', 'id: "A-01"', 'id: "A-06"'):
            self.assertIn(needle, source)
        cases = json.loads(evidence.read_text())
        self.assertIn("synthetic", cases["dataRights"])
        self.assertEqual(cases["cases"]["reference-two-round-dilution"]["status"], "computed")
        inputs = json.loads(series_a.read_text())
        self.assertEqual((inputs["company"], inputs["case"], inputs["label"]),
                         ("Northwind Analytics", "Northwind Series A", "Fictional fixture"))
        self.assertTrue((series_a.parent / "northwind-vc.json").is_file())
        self.assertTrue(self.validator.is_valid(dict(TEST, fixture="northwind_vc_series_a")))
        self.assertIn('No real company figures, files or documents are used before #1287 records "go"', protocol)
        for measure in ("Task time", "Result quality", "Review time", "Cost", "Renewal intent"):
            row = next((line for line in protocol.splitlines() if line.startswith(f"| {measure}")), "")
            self.assertEqual(row.count("|"), 5, measure)  # how it is taken, unit, and its not_run rule

    def test_template_keeps_pricing_and_legal_placeholders_and_counsel_block(self):
        template = self.TEMPLATE.read_text()
        for placeholder in ("CONTRACTING_ENTITY", "PARTNER_LEGAL_NAME", "GOVERNING_LAW_AND_JURISDICTION", "LEGAL_TERMS",
                            "FIXED_FEE", "CURRENCY", "TEMPLATE_REVISION", "REVIEW_DATE", "COUNSEL_ROLE"):
            self.assertIn("{{" + placeholder + "}}", template)
        self.assertRegex(template, r"\| Template revision \(commit of this file\) \|[^\n]*\| Review date \|")
        self.assertIsNone(re.search(r"[$\u20ac\u00a3]\s?[0-9]|\b(USD|EUR|GBP)\s?[0-9]", template), "a price is written")

    def test_template_has_no_signature_acceptance_or_authority_language(self):
        template = self.TEMPLATE.read_text().lower()
        for phrase in ("signature:", "signed:", "signed by", "sign here", "hereby", "accepted by", "by signing",
                       "we agree", "agrees to", "is authorised to send", "is authorized to send", "on behalf of gefi:"):
            self.assertNotIn(phrase, template)
        self.assertIn("nothing in this file is an offer", template)
        self.assertIn("authorises anyone (including an automated session) to send", template)


if __name__ == "__main__":
    unittest.main()
