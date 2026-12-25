"""The application's specialist request (#1602, #1651 to #1655). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_specialists_application

Projects, datasets, reviews and digests are synthetic. The one numerical result is worked out by hand.
"""
import copy
import hashlib
import json
import unittest
from dataclasses import replace
from pathlib import Path

from intelligence.local_runtime.common import Refusal, canonical, digest
from intelligence.specialists import application as app
from intelligence.specialists import dispatch as d

FILE = json.loads((Path(app.__file__).parent / "fixtures" / "application-v1.json").read_text())
REQUEST = FILE["request"]
MODEL = ("model-working-capital-forecaster", "fixture-1")
REV, TOOL, TODAY = "a" * 40, "discount-cash-flows", 20_000
REVIEW, REFERENCE = "3" * 64, "4" * 64
HELD = {"independent_review": REVIEW, "independent_reference": REFERENCE}


def reference(tool=TOOL, model=None):
    method, payload = d.TOOLS[tool], canonical({"synthetic_method": tool})
    return d.Reference("reference-1", REV, method.role, method.subrole, tool, method.scope, model, True, True,
                       hashlib.sha256(payload).hexdigest(), payload)


ENTITLED = app.Entitlement(
    "fixture-project", d.Grant(REV, frozenset({("corporate-finance", None)}), frozenset({MODEL})),
    {"synthetic-cash-flows": app.Dataset("2026-12-01", "1" * 64, frozenset({"analysis"}))})


def record(**change):
    return app.qualification(**{"model": MODEL, "tool": TOOL, "source_revision": REV, "evidence": HELD,
                                "observed_day": TODAY - 5, **change})


def sealed(fields):
    """A record with fields missing or added, and a digest that matches."""
    body = {key: value for key, value in fields.items() if key != "qualification_digest"}
    return {**body, "qualification_digest": digest(app.QUALIFICATION, body)}


def ask(request=REQUEST, *, records=None, revoked=frozenset(), entitlement=ENTITLED, library=None, today=TODAY):
    return app.answer(request, entitlement=entitlement, qualifications=[record()] if records is None else records,
                      revoked=revoked, library=library or d.Library([reference()]), today=today)


def changed(**fields):
    return {**copy.deepcopy(REQUEST), **fields}


class Application(unittest.TestCase):
    def refused(self, reasons, *args, **options):
        result = ask(*args, **options)
        self.assertEqual((result["status"], result["reasons"], result["receipt"]), ("refused", reasons, None))
        return result

    def test_the_shared_cases(self):
        for case in FILE["cases"]:
            request = {key: value for key, value in {**REQUEST, **case.get("set", {})}.items() if key not in case.get("remove", [])}
            with self.subTest(case["name"]):
                try:
                    app.parse(request)
                    accepted = True
                except Refusal:
                    accepted = False
                self.assertEqual(accepted, case["accepted"])

    def test_an_answer_carries_the_version_the_datasets_and_the_evidence(self):
        result = ask()
        self.assertEqual((result["status"], result["reasons"]), ("answered", []))
        # -1000 now and 1100 after one period at 10%: 1100 / 1.1 = 1000, so the value is 0.
        self.assertEqual(result["receipt"]["result"]["present_value"],
                         {"currency": "USD", "unit": "minor", "numerator": "0", "denominator": "1"})
        self.assertEqual({name: result[name] for name in ("project", "model", "specialist", "datasets")},
                         {name: REQUEST[name] for name in ("project", "model", "specialist", "datasets")})
        self.assertEqual(result["evidence"], {"qualification_digest": record()["qualification_digest"], "held": HELD,
                                              "observed_day": TODAY - 5})
        self.assertEqual((result["source_revision"], result["arguments_origin"], result["authority"]),
                         (REV, "not_verified", "synthetic_read_only"))
        body = {key: value for key, value in result.items() if key != "answer_digest"}
        self.assertEqual(result["answer_digest"], digest(app.ANSWER, body))
        self.assertEqual(result, ask())

    def test_the_request_cannot_widen_what_the_session_allows(self):
        dataset = REQUEST["datasets"][0]
        other = {**dataset, "dataset_id": "other"}
        self.refused(["project_not_entitled"], changed(project="another-project"))
        self.refused(["dataset_not_entitled:other"], changed(datasets=[dataset, other]))
        self.refused(["dataset_changed:synthetic-cash-flows"], changed(datasets=[{**dataset, "revision": "2026-12-02"}]))
        self.refused(["dataset_changed:synthetic-cash-flows"], changed(datasets=[{**dataset, "sha256": "2" * 64}]))
        self.refused(["dataset_use_not_entitled:synthetic-cash-flows"], changed(datasets=[{**dataset, "use": "reporting"}]))

    def test_every_failed_check_is_listed(self):
        self.refused(["project_not_entitled", "model_version_not_entitled", "dataset_not_entitled:other", "qualification_missing"],
                     changed(project="another-project", model={"model_id": MODEL[0], "version": "fixture-2"},
                             datasets=[{**REQUEST["datasets"][0], "dataset_id": "other"}]))

    def test_a_qualification_is_for_one_version_tool_table_and_commit(self):
        for name, change in {"version": {"model": (MODEL[0], "fixture-0")}, "tool": {"tool": "capital-cost"},
                             "tool table": {"policy": d.POLICY_V1}, "commit": {"source_revision": "b" * 40}}.items():
            with self.subTest(name):
                self.refused(["qualification_missing"], records=[record(**change)])
                self.assertEqual(ask(records=[record(**change), record()])["status"], "answered")
        self.refused(["qualification_missing"], records=[])
        self.refused(["qualification_ambiguous"], records=[record(), record(observed_day=TODAY)])

    def test_an_independent_review_is_always_needed(self):
        unreviewed = [record(evidence={"independent_reference": REFERENCE})]
        self.refused(["evidence_missing:independent_review"], records=unreviewed)
        relaxed = replace(ENTITLED, required_evidence=frozenset())
        self.refused(["evidence_missing:independent_review"], changed(evidence={"requires": [], "max_age_days": 30}),
                     records=unreviewed, entitlement=relaxed)

    def test_both_the_caller_and_the_operator_can_ask_for_more(self):
        asked = changed(evidence={"requires": ["fault_tests"], "max_age_days": 30})
        self.refused(["evidence_missing:fault_tests"], asked)
        self.refused(["evidence_missing:registered_study"],
                     entitlement=replace(ENTITLED, required_evidence=frozenset({"registered_study"})))
        self.assertEqual(ask(asked, records=[record(evidence={**HELD, "fault_tests": "5" * 64})])["status"], "answered")

    def test_the_stricter_age_applies_and_a_future_date_is_refused(self):
        late = ["qualification_out_of_date"]
        self.assertEqual(ask(records=[record(observed_day=TODAY - 30)])["status"], "answered")
        self.refused(late, records=[record(observed_day=TODAY - 31)])
        self.refused(late, entitlement=replace(ENTITLED, max_age_days=4))
        self.refused(late, records=[record(observed_day=TODAY + 1)])

    def test_a_withdrawn_record_or_receipt_and_an_unknown_state_refuse(self):
        for withdrawn in (record()["qualification_digest"], REVIEW, REFERENCE):
            self.refused(["qualification_revoked"], revoked=frozenset({withdrawn}))
            self.refused(["qualification_revoked"], revoked=[withdrawn])
        self.assertIsNone(self.refused(["revocation_state_unavailable"], revoked=None)["evidence"])

    def test_an_edited_record_refuses_even_beside_a_good_one(self):
        edited = {**record(evidence={"independent_reference": REFERENCE}), "evidence": HELD}
        damaged = [edited, {**record(), "observed_day": TODAY}, {}, record(evidence={"self_review": REVIEW}),
                   record(evidence={"independent_review": "yes"}), record(observed_day="today"), None,
                   sealed({key: value for key, value in record().items() if key != "model"}), sealed({**record(), "approved": True})]
        for item in damaged:
            self.refused(["qualification_damaged"], records=[record(), item])

    def test_a_specialist_refusal_is_not_an_answer(self):
        cases = {"specialist_refused:periodic_rate_outside_profile":
                     ask(changed(arguments={**REQUEST["arguments"], "periodic_rate": "11"})),
                 "specialist_abstained:admitted_reference_missing": ask(library=d.Library([])),
                 "specialist_refused:role_or_subrole_not_granted":
                     ask(entitlement=replace(ENTITLED, grant=replace(ENTITLED.grant, roles=frozenset())))}
        for reason, result in cases.items():
            self.assertEqual((result["status"], result["reasons"], result["receipt"]["result"]), ("refused", [reason], None))

    def test_a_malformed_request_is_refused_without_repeating_it(self):
        deep = value = {}
        for _ in range(5000):
            value["x"] = value = {}
        secret = "synthetic-private-value"
        cases = [(None, "request_fields_invalid"), (changed(arguments={secret: 0.5}), "arguments_invalid"),
                 (changed(arguments={"text": "\ud800"}), "arguments_invalid"), (changed(arguments=deep), "arguments_invalid"),
                 (changed(arguments={"text": "é" * 15_000}), "request_too_large"),
                 (changed(datasets=[{**REQUEST["datasets"][0], "use": ["analysis"]}]), "dataset_use_invalid"),
                 (changed(evidence={"requires": [["fault_tests"]], "max_age_days": 30}), "evidence_requires_invalid")]
        for request, reason in cases:
            with self.subTest(reason):
                result = self.refused([reason], request)
                self.assertIsNone(result["request_digest"])
                self.assertNotIn(secret, json.dumps(result))


if __name__ == "__main__":
    unittest.main()
