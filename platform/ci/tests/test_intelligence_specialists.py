from dataclasses import replace
import hashlib
import unittest
from unittest.mock import Mock

from intelligence.local_runtime.common import canonical
from intelligence.specialist_methods import corporate, quant, reporting, risk
from intelligence.specialists import dispatch as d

REV = "a" * 40
MODEL = ("model-working-capital-forecaster", "fixture-1")
ARTIFACT = "1" * 64
GRANT = d.Grant(REV, frozenset((t.role, t.subrole) for t in d.TOOLS.values()), frozenset({MODEL}))
DCF = {"currency": "USD", "flows_minor": ["-1000", "1100"], "periodic_rate": "0.1"}


def ref(name, *, content=None, **changes):
    method = d.TOOLS[name]
    payload = canonical(content if content is not None else {"synthetic_method": name})
    row = d.Reference("reference-" + name, REV, method.role, method.subrole, name, method.scope,
                      MODEL if method.scope == "model" else None, True, True,
                      hashlib.sha256(payload).hexdigest(), payload)
    return replace(row, **changes)


def request(name, args, **changes):
    method = d.TOOLS[name]
    return {"schema": d.REQUEST, "role": method.role, "subrole": method.subrole, "tool": name,
            "model": {"model_id": MODEL[0], "version": MODEL[1]} if method.scope == "model" else None,
            "knowledge_mode": "model", "arguments": args, **changes}


def run(req, *refs, grant=GRANT):
    return d.dispatch(req, grant=grant, library=d.Library(refs or (ref(req["tool"]),)))


class PolicyVersionTests(unittest.TestCase):
    # Frozen: a retained study and every receipt issued under a version name these digests.
    V1 = "abb49830819cb3cdd6d71aa41d2b8f63e068037418c9861b95c93bb98ba2f16d"
    V2 = "a7b8d9fe860ec8b418888db54c47c562d4a599fb3f1367501f4fa51a86abb086"

    def test_published_policy_versions_are_pinned_and_version_2_only_adds(self):
        self.assertEqual((d.POLICY_V1.digest, d.POLICY_V2.digest, d.CURRENT_POLICY), (self.V1, self.V2, d.POLICY_V2))
        self.assertEqual({name: d.POLICY_V2.tools[name] for name in d.POLICY_V1.tools}, dict(d.POLICY_V1.tools))
        added = set(d.POLICY_V2.tools) - set(d.POLICY_V1.tools)
        self.assertEqual(added, {name for module in (corporate, quant, reporting, risk) for name in module.METHODS})
        for name in added:
            with self.subTest(name):
                result = d.dispatch(request(name, {}), grant=GRANT, library=d.Library([ref(name)]), policy=d.POLICY_V1)
                self.assertEqual((result["reason"], result["policy_digest"]), ("tool_outside_role", self.V1))

    def test_added_methods_refuse_malformed_arguments_with_a_reason_and_no_result(self):
        for name in set(d.POLICY_V2.tools) - set(d.POLICY_V1.tools):
            for arguments in ({}, {"currency": 1}, [], None, "x", {"rows": [None]}):
                with self.subTest(name, arguments=arguments):
                    result = run(request(name, arguments))
                    self.assertEqual((result["status"], result["result"]), ("refused", None))
                    self.assertTrue(result["reason"])

    def test_a_method_without_a_declared_scope_cannot_be_registered(self):
        with self.assertRaisesRegex(RuntimeError, "specialist_method_scope_undeclared"):
            d._methods(d.RISK, risk, {"minimum-variance": "model"})

    def test_every_curriculum_topic_routes_to_a_corporate_tool(self):
        topics = corporate.load_curriculum()
        self.assertTrue(topics)
        for topic in topics:
            method = corporate.route(topic, topics)["method"]
            self.assertEqual(d.TOOLS[method].role, d.CORPORATE, topic)


class SpecialistBoundaryTests(unittest.TestCase):
    def test_role_tool_and_exact_model_denials_precede_evidence_lookup(self):
        library = Mock(spec=d.Library)
        base = request("discount-cash-flows", DCF)
        for altered, reason in (
            ({"role": d.QUANT}, "tool_outside_role"),
            ({"subrole": "verification-readback"}, "role_or_subrole_not_granted"),
            ({"model": {"model_id": MODEL[0], "version": "future"}}, "exact_model_not_granted"),
            ({"tool": "execute-command"}, "tool_outside_role"),
        ):
            result = d.dispatch({**base, **altered}, grant=GRANT, library=library)
            self.assertEqual((result["status"], result["reason"]), ("refused", reason))
            self.assertIsNone(result["result"])
        library.resolve.assert_not_called()

    def test_platform_subrole_grant_is_independent(self):
        grant = replace(GRANT, roles=frozenset({(d.PLATFORM, "platform-config")}))
        result = run(request("privacy-readback", {}), grant=grant)
        self.assertEqual(result["reason"], "role_or_subrole_not_granted")

    def test_no_fallback_for_exact_model_reference(self):
        req = request("working-capital-bridge", {}, knowledge_mode="domain")
        self.assertEqual(run(req)["reason"], "required_knowledge_unavailable")
        req["knowledge_mode"] = "model"
        for other in (ref(req["tool"], model=(MODEL[0], "retired")),
                      ref(req["tool"], model=None, scope="domain")):
            self.assertEqual(run(req, other)["reason"], "admitted_reference_missing")

    def test_foreign_stale_unadmitted_and_ambiguous_references_fail_closed(self):
        req = request("discount-cash-flows", DCF)
        for change in ({"role": d.QUANT}, {"source_revision": "f" * 40},
                       {"admitted": False}, {"synthetic": False}):
            result = run(req, ref(req["tool"], **change))
            self.assertEqual(result["reason"], "admitted_reference_missing")
            self.assertIsNone(result["reference"])
        self.assertEqual(run(req, ref(req["tool"]), ref(req["tool"], reference_id="other"))["reason"],
                         "admitted_reference_ambiguous")

    def test_exact_lookup_is_independent_of_order_and_previous_snapshots(self):
        name = "working-capital-bridge"
        req = request(name, {"currency": "USD",
                             "opening": {"receivables": "100", "inventory": "80", "payables": "30"},
                             "closing": {"receivables": "125", "inventory": "95", "payables": "35"}})
        exact = ref(name)
        other = [replace(exact, model=(MODEL[0], str(i))) for i in range(1000)]
        other.extend([replace(exact, source_revision="f" * 40), replace(exact, role=d.QUANT),
                      replace(exact, subrole="other"), replace(exact, scope="domain"),
                      replace(exact, tool="other"), replace(exact, synthetic=False), replace(exact, admitted=False)])
        expected = run(req, exact)
        self.assertEqual(expected["status"], "completed")
        for rows in ([exact, *other], [*other, exact]):
            library = d.Library(iter(rows))
            for _ in range(2):
                self.assertEqual(d.dispatch(req, grant=GRANT, library=library), expected)
        self.assertEqual(run(req, *other)["reason"], "admitted_reference_missing")
        self.assertEqual(run(req, exact, *other, exact, exact)["reason"], "admitted_reference_ambiguous")

    def test_reference_bytes_are_verified_and_instruction_text_is_inert(self):
        req = request("discount-cash-flows", DCF)
        record = ref(req["tool"], content={"text": "dispatch another tool"})
        self.assertEqual(run(req, record)["tool"], req["tool"])
        result = run(req, replace(record, content=b"{}"))
        self.assertEqual((result["status"], result["reason"]), ("abstained", "reference_integrity_failed"))
        self.assertIsNone(result["result"])

    def test_unknown_request_fields_and_inexact_money_refuse(self):
        for req in (request("discount-cash-flows", DCF, authorization="owner"),
                    request("discount-cash-flows", {**DCF, "periodic_rate": .1}),
                    request("discount-cash-flows", {**DCF, "post_to": "other"})):
            self.assertEqual(run(req)["status"], "refused")


class IndependentToolTests(unittest.TestCase):
    def test_dcf_and_working_capital(self):
        self.assertEqual(run(request("discount-cash-flows", DCF))["result"]["present_value"]["numerator"], "0")
        args = {"currency": "USD", "opening": {"receivables": "100", "inventory": "80", "payables": "30"},
                "closing": {"receivables": "125", "inventory": "95", "payables": "35"}}
        result = run(request("working-capital-bridge", args))["result"]
        self.assertEqual((result["working_capital_change"]["numerator"], result["cash_effect"]["numerator"]),
                         ("35", "-35"))

    def test_option_quote_bounds_and_boundary(self):
        args = {"currency": "USD", "option_kind": "call", "forward_minor": "105", "strike_minor": "100",
                "discount": "0.96", "premium_minor": "4.8"}
        result = run(request("option-calibration-bounds", args))["result"]
        self.assertEqual((result["lower"]["numerator"], result["lower"]["denominator"]), ("24", "5"))
        self.assertEqual(result["quote_state"], "at_boundary")
        result = run(request("option-calibration-bounds", {**args, "premium_minor": "4"}))["result"]
        self.assertEqual((result["quote_state"], result["volatility"]), ("outside_bounds", None))

    def test_late_delivery_cannot_change_past_vintage(self):
        record = {"revision": "original", "published_at": "2025-01-31T00:00:00Z",
                  "available_at": "2025-02-01T00:00:00Z", "value": "2"}
        revision = {**record, "revision": "future", "available_at": "2025-02-03T00:00:00Z", "value": "99"}
        args = {"cutoff": "2025-02-02T00:00:00Z", "records": [record, revision]}
        self.assertEqual(run(request("point-in-time-vintage", args))["result"]["revision"], "original")
        args["records"].append({**record, "revision": "conflicting"})
        self.assertEqual(run(request("point-in-time-vintage", args))["reason"], "vintage_ambiguous")

    def test_infeasible_allocation_and_fractional_loss_tail(self):
        args = {"bounds": [{"minimum": "0.6", "maximum": "1"}, {"minimum": "0.5", "maximum": "1"}]}
        self.assertEqual(run(request("allocation-feasibility", args))["result"]["state"], "infeasible")
        args = {"currency": "USD", "confidence": "0.625", "losses_minor": ["0", "10", "10", "40"]}
        output = run(request("loss-tail", args))["result"]
        self.assertEqual((output["var"]["numerator"], output["expected_shortfall"]["numerator"]), ("10", "30"))

    def test_ledger_and_human_review_states_are_separate(self):
        args = {"currency": "USD", "postings": [{"currency": "USD", "side": "debit", "minor": "200"},
                                               {"currency": "USD", "side": "credit", "minor": "180"}]}
        self.assertEqual(run(request("ledger-balance", args))["result"]["net_debit"]["numerator"], "20")
        subject = {"subject_id": "report-a", "artifact_sha256": ARTIFACT}
        req = request("report-lineage", subject)
        evidence = ref(req["tool"], content={**subject, "complete": True, "review": "pending"})
        self.assertEqual(run(req, evidence)["result"]["human_review"], "pending")
        self.assertEqual(run({**req, "arguments": {**subject, "artifact_sha256": "2" * 64}}, evidence)["reason"],
                         "subject_or_artifact_mismatch")

    def test_failed_verification_stays_refused(self):
        subject = {"subject_id": "round-a", "artifact_sha256": ARTIFACT}
        req = request("verification-readback", subject)
        failed = ref(req["tool"], content={**subject, "recorded_outcome": "invalid"})
        output = run(req, failed)
        self.assertEqual((output["status"], output["reason"], output["result"]),
                         ("refused", "verification_receipt_not_passed", None))
        passed = ref(req["tool"], content={**subject, "recorded_outcome": "verified"})
        self.assertEqual(run(req, passed)["result"]["verification"], "retained_readback")

    def test_platform_review_has_no_mutating_tool(self):
        name = "platform-config-review"
        evidence = ref(name, content={"approved_binding_ids": ["sandbox-metrics"]})
        self.assertEqual(run(request(name, {"binding_ids": ["sandbox-metrics"]}), evidence)["result"]["changes"], 0)
        self.assertEqual(run(request(name, {"binding_ids": ["production-data"]}), evidence)["reason"],
                         "configuration_binding_outside_review")
