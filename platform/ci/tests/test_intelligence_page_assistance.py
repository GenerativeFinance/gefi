"""INT-10 (#1602): what a financial model page may show from the general financial AI or a specialist.

Everything is synthetic. The knowledge generation is signed with ephemeral Ed25519 keys, the specialist receipt comes from
the real dispatcher, and the route comes from the real registry. No model runs.
"""

import copy
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from intelligence import canonical as signed_json
from intelligence.knowledge.admission import Ledger
from intelligence.knowledge.release import REVOCATIONS, Signed, Trust, create_generation
from intelligence.local_runtime import registry
from intelligence.local_runtime.budget import InferenceBudget
from intelligence.page_assistance import contract as c
from intelligence.specialists import dispatch as d
from tests.test_intelligence_knowledge_admission import PAYLOAD, POLICY, PRODUCER, REVIEWER, SIGNER, fixture
from tests.test_intelligence_knowledge_release import NOW, REVOKER, FixtureKey
from tests.test_intelligence_specialists import GRANT, REV, ref, request as specialist_request

MODELS = Path(__file__).resolve().parents[1] / "intelligence" / "local_runtime" / "fixtures" / "models"
DENSE = json.loads((MODELS / "synthetic-dense-8b-q4.json").read_text())
DECLARATION = "d" * 64
LIMITS = {"calls": 4, "tokens": 2000, "simulated_us": 50_000}
# -1000 now and +1210 after one period at 10%: 1210 / 1.1 = 1100, so the present value is exactly 100 minor units.
DCF = {"currency": "USD", "flows_minor": ["-1000", "1210"], "periodic_rate": "0.1"}
PV = {"currency": "USD", "unit": "minor", "numerator": "100", "denominator": "1"}


def route(measurement="measured"):
    reg = registry.Registry()
    reg.register(DENSE)
    entry = registry.validate_entry(DENSE)
    return reg.route_decision(entry["model_id"], entry["revision"],
                              revocations={"schema": registry.REVOCATIONS_SCHEMA, "epoch": 1, "revoked": []},
                              observed_weights=copy.deepcopy(entry["weights"]),
                              qualification={"status": "passed", "entry_digest": registry.entry_digest(DENSE),
                                             "measurement": measurement})


class PageAssistanceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        directory = tempfile.TemporaryDirectory()
        cls.addClassCleanup(directory.cleanup)
        cls.signer = FixtureKey(Path(directory.name), SIGNER)
        cls.revoker = FixtureKey(Path(directory.name), REVOKER)
        cls.trust = Trust(POLICY, {"fixture-sign": cls.signer.public}, {"fixture-revoke": cls.revoker.public})
        cls.model = (DENSE["model_id"], DENSE["revision"])

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.candidate, evidence = fixture()
        ledger = Ledger(str(Path(directory.name) / "admission.sqlite"), lambda project, id: evidence)
        self.addCleanup(ledger.close)
        ledger.submit(self.candidate, POLICY, PRODUCER)
        ledger.review(self.candidate, POLICY, REVIEWER)
        ledger.admit(self.candidate, POLICY, REVIEWER)
        self.members = {self.candidate.id: PAYLOAD}
        self.generation = create_generation(ledger, POLICY, SIGNER, "fixture-sign", 1, 1, "1" * 64, (self.candidate,),
                                            self.members, self.signer.sign)
        self.grant = c.PageGrant(REV, {"GF-M49": c.Page("working-capital-forecaster-1.0.0", DECLARATION,
                                                          frozenset({c.GENERAL, d.CORPORATE}))},
                                 frozenset({self.model}), d.CURRENT_POLICY.digest, LIMITS, self.trust)
        self.receipt = d.dispatch(specialist_request("discount-cash-flows", DCF, knowledge_mode="domain", model=None),
                                  grant=GRANT, library=d.Library([ref("discount-cash-flows")]))
        self.assertEqual((self.receipt["status"], self.receipt["result"]["present_value"]), ("completed", PV))

    def revocations(self, *, generations=(), candidates=()):
        raw = signed_json.dumps({"contract": REVOCATIONS, "project": POLICY.project, "policy_sha256": POLICY.sha256,
                                 "issuer": REVOKER, "key_id": "fixture-revoke", "epoch": 1, "issued_at": NOW,
                                 "expires_at": NOW + 300, "generations": list(generations),
                                 "candidate_digests": list(candidates)})
        return Signed(raw, self.revoker.sign(raw))

    def page(self, **changes):
        return {"schema": c.REQUEST, "experiment_id": "GF-M49", "version_id": "working-capital-forecaster-1.0.0",
                "declaration_sha256": DECLARATION, "answerer": d.CORPORATE,
                "question_sha256": hashlib.sha256(b"What is the present value?").hexdigest(), **changes}

    def usage(self, tokens=900):
        budget = InferenceBudget(LIMITS)
        budget.charge(tokens=tokens, simulated_us=10_000)
        return budget.record()

    def answer(self, *, text="The present value is {pv}.", value=None, citations=None, receipts=None, usage=None):
        cite = [{"candidate_id": self.candidate.id, "candidate_sha256": self.candidate.sha256}] if citations is None else citations
        figure = {"name": "pv", "receipt_digest": self.receipt["receipt_digest"], "path": ["present_value"],
                  "value": PV if value is None else value}
        return {"claims": [{"text": text, "citations": cite, "figures": [figure] if "{pv}" in text else []}],
                "receipts": [self.receipt] if receipts is None else receipts,
                "usage": self.usage() if usage is None else usage}

    def respond(self, request=None, *, answer=None, revocations=None, model=None, decision=None, grant=None):
        knowledge = c.Knowledge(self.generation, self.members, revocations or self.revocations())
        return c.respond(request or self.page(), grant=grant or self.grant, model=model or self.model,
                         route=route() if decision is None else decision, answer=answer or self.answer(),
                         knowledge=knowledge, now=NOW)

    def test_answers_only_with_route_knowledge_citation_validated_figure_and_budget(self):
        result = self.respond()
        self.assertEqual((result["status"], result["reasons"], result["authority"]), ("answered", [], "advisory_synthetic"))
        self.assertEqual(result["knowledge_generation"]["generation"], 1)
        self.assertEqual(result["receipts"], [self.receipt["receipt_digest"]])
        self.assertEqual(result["claims"][0]["figures"][0]["value"], PV)
        self.assertEqual(result, self.respond(), "the response is reproducible")
        body = {key: value for key, value in result.items() if key != "response_digest"}
        self.assertEqual(result["response_digest"], c.digest(c.RESPONSE, body))

    def test_today_every_answer_abstains_because_no_model_has_a_measured_qualification(self):
        result = self.respond(decision=route("simulated"))
        self.assertEqual((result["status"], result["reasons"], result["claims"]),
                         ("abstained", ["route_refused:qualification_not_measured:simulated"], []))
        self.assertEqual(self.respond(decision={"status": "route"}, model=("other-model", "r1"))["reasons"], ["model_not_granted"])

    def test_abstains_on_a_page_that_is_not_qualified_or_an_answerer_it_does_not_allow(self):
        cases = {"page_not_qualified": self.page(experiment_id="GF-M01"),
                 "page_version_differs": self.page(version_id="working-capital-forecaster-1.1.0"),
                 "answerer_not_permitted": self.page(answerer=d.RISK)}
        for reason, request in cases.items():
            with self.subTest(reason):
                result = self.respond(request)
                self.assertEqual((result["status"], reason in result["reasons"], result["claims"]), ("abstained", True, []))

    def test_abstains_on_missing_unknown_or_revoked_citations_and_revoked_or_forged_knowledge(self):
        other = {"candidate_id": self.candidate.id, "candidate_sha256": "0" * 64}
        self.assertEqual(self.respond(answer=self.answer(citations=[]))["reasons"], ["citation_missing:0"])
        self.assertEqual(self.respond(answer=self.answer(citations=[other]))["reasons"], ["citation_unknown:0"])
        revoked = self.revocations(candidates=(self.candidate.sha256,))
        self.assertEqual(self.respond(revocations=revoked)["reasons"], ["citation_revoked:0"])
        self.assertEqual(self.respond(revocations=self.revocations(generations=(1,)))["reasons"], ["knowledge_generation_revoked"])
        forged = Signed(self.generation.body, bytes(64))
        result = c.respond(self.page(), grant=self.grant, model=self.model, route=route(), answer=self.answer(),
                           knowledge=c.Knowledge(forged, self.members, self.revocations()), now=NOW)
        self.assertEqual((result["status"], len(result["reasons"]), result["reasons"][0].startswith("knowledge_unverified:")),
                         ("abstained", 1, True))

    def test_every_number_comes_from_an_unaltered_receipt_for_this_answerer(self):
        wrong = {**PV, "numerator": "101"}
        self.assertEqual(self.respond(answer=self.answer(value=wrong))["reasons"], ["figure_unvalidated:0:0"])
        self.assertEqual(self.respond(answer=self.answer(text="The present value is 100 minor units."))["reasons"],
                         ["number_without_figure:0"])
        altered = copy.deepcopy(self.receipt)
        altered["result"]["present_value"]["numerator"] = "101"
        self.assertEqual(self.respond(answer=self.answer(receipts=[altered], value=altered["result"]["present_value"]))["reasons"],
                         ["figure_unvalidated:0:0", "receipt_altered:0"])
        # A completed receipt from a tool outside the answering role cannot supply a figure on this page.
        tail = {"currency": "USD", "confidence": "0.625", "losses_minor": ["0", "10", "10", "40"]}
        risk = d.dispatch(specialist_request("loss-tail", tail, knowledge_mode="domain", model=None),
                          grant=GRANT, library=d.Library([ref("loss-tail")]))
        self.assertEqual(risk["status"], "completed")
        self.assertEqual(self.respond(answer=self.answer(receipts=[self.receipt, risk]))["reasons"],
                         ["receipt_tool_outside_answerer:1"])
        refused = d.dispatch(specialist_request("discount-cash-flows", {}, knowledge_mode="domain", model=None),
                             grant=GRANT, library=d.Library([ref("discount-cash-flows")]))
        self.assertEqual(self.respond(answer=self.answer(receipts=[self.receipt, refused]))["reasons"],
                         [f"receipt_not_completed:1:{refused['reason']}"])
        # The general financial AI may draw on any granted specialist tool.
        self.assertEqual(self.respond(self.page(answerer=c.GENERAL))["status"], "answered")

    def test_receipts_under_another_policy_or_revision_are_not_evidence(self):
        v1 = c.PageGrant(REV, self.grant.pages, self.grant.models, d.POLICY_V1.digest, LIMITS, self.trust)
        self.assertIn("receipt_policy_differs:0", self.respond(grant=v1)["reasons"])
        moved = c.PageGrant("b" * 40, self.grant.pages, self.grant.models, d.CURRENT_POLICY.digest, LIMITS, self.trust)
        self.assertIn("receipt_revision_differs:0", self.respond(grant=moved)["reasons"])

    def test_usage_must_keep_to_the_granted_budget(self):
        exhausted = InferenceBudget(LIMITS)
        with self.assertRaises(Exception):
            exhausted.charge(tokens=5000, simulated_us=1)
        self.assertEqual(self.respond(answer=self.answer(usage=exhausted.record()))["reasons"], ["budget_exhausted:tokens"])
        larger = InferenceBudget({**LIMITS, "tokens": 10_000})
        larger.charge(tokens=1, simulated_us=1)
        self.assertEqual(self.respond(answer=self.answer(usage=larger.record()))["reasons"], ["usage_not_under_granted_budget"])
        forged = {**self.usage(), "spent": {"calls": 1, "tokens": 9_999, "simulated_us": 1}}
        self.assertEqual(self.respond(answer=self.answer(usage=forged))["reasons"], ["usage_record_invalid"])

    def test_malformed_content_abstains_and_never_shows_claims(self):
        for answer in ({"claims": "x", "receipts": [], "usage": {}}, {"claims": []}, {**self.answer(), "extra": 1}):
            with self.subTest(answer=str(answer)[:40]):
                result = self.respond(answer=answer)
                self.assertEqual((result["status"], result["reasons"], result["claims"]), ("abstained", ["answer_malformed"], []))
        self.assertEqual(self.respond(answer={**self.answer(), "claims": []})["reasons"], ["no_claims"])


if __name__ == "__main__":
    unittest.main()
