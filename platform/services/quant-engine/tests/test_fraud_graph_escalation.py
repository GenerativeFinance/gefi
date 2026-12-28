"""fraud-graph-escalation-1.0.0 (#123): a declared review policy on one point-in-time score.

Expected outcomes are worked out by hand on the fraud-graph-1.0.0 declaration example, whose scores are
e4 = 5 (sharedDevice 3 + sharedAccount 2), e5 = 6 (the same + componentSize 1), e6 = 6 (sharedDevice 3 +
fanIn 2 + componentSize 1) and e7 = 0 from an unseen payer. Fictional identifiers only.
"""
import copy
import json
from pathlib import Path
import random
import time
import unittest

from gefi_quant import fraud_graph_escalation as fe
from gefi_quant import fraud_graph_transaction as ft
from gefi_quant.cash import NumericalError

ENGINE = Path(__file__).resolve().parents[1]
EXAMPLE = json.loads((ENGINE / "declarations/fraud-graph-1.0.0-example.json").read_text())["input"]
AT = {"e4": "2027-01-03T00:00:00Z", "e5": "2027-01-04T00:00:00Z", "e6": "2027-01-05T00:00:00Z",
      "e7": "2027-01-05T06:00:00Z"}


def request(tid, points=6, new="score_only", age=0, through=None, **change):
    c = {k: copy.deepcopy(v) for k, v in EXAMPLE.items() if k != "decisionCutoff"}
    c.update(transactionId=tid, graphUpdatedThrough=through or AT[tid],
             reviewPolicy={"policyId": "policy-1", "reviewAtOrAbovePoints": points, "newPayer": new,
                           "maxGraphAgeSeconds": age})
    c.update(change)
    return c


def outcome(*args, **kwargs):
    r = fe.review_escalation(request(*args, **kwargs))
    return r["outcome"], r["outcomeReasons"]


class EscalationTests(unittest.TestCase):
    def test_threshold_is_inclusive(self):
        for tid, points, want in (("e4", 5, True), ("e4", 6, False), ("e5", 6, True), ("e5", 7, False),
                                  ("e6", 6, True), ("e7", 1, False)):
            with self.subTest(tid=tid, points=points):
                self.assertEqual(outcome(tid, points), ("escalate_to_review", ["policy:ruleScore"]) if want
                                 else ("do_not_escalate", []))

    def test_new_payer_follows_the_policy(self):
        self.assertEqual(outcome("e7", new="review"), ("escalate_to_review", ["policy:newPayer"]))
        self.assertEqual(outcome("e7", new="score_only"), ("do_not_escalate", []))
        self.assertEqual(outcome("e4", new="review"), ("do_not_escalate", []))  # an established payer

    def test_both_reasons_are_reported(self):
        c = request("e7", 1, "review")
        c["ruleBaseline"]["thresholds"]["componentSize"] = 1  # an unseen payer has component size 1: 1 point
        r = fe.review_escalation(c)
        self.assertEqual((r["ruleScore"], r["outcomeReasons"]), (1, ["policy:ruleScore", "policy:newPayer"]))
        self.assertEqual(r["evidence"], [{"reasonCode": "rule:componentSize", "edgeIds": []}])

    def test_stale_graph_never_supports_a_no(self):
        # e4 is at 2027-01-03 00:00:00. A graph complete to 23:59:00 the day before is 60 seconds old.
        old = "2027-01-02T23:59:00Z"
        self.assertEqual(outcome("e4", 6, age=60, through=old), ("do_not_escalate", []))
        self.assertEqual(outcome("e4", 6, age=59, through=old), ("undetermined_stale_graph", []))
        self.assertEqual(outcome("e4", 5, age=59, through=old), ("escalate_to_review", ["policy:ruleScore"]))
        # On a stale graph an unseen payer may already have history.
        self.assertEqual(outcome("e7", new="review", through="2027-01-05T05:59:59Z"), ("undetermined_stale_graph", []))

    def test_graph_age_and_lower_bound(self):
        for through, age, stale in (("2027-01-02T23:59:59Z", 1, True), (AT["e4"], 0, False),
                                    ("2027-02-01T00:00:00Z", 0, False), ("2026-12-31T00:00:00Z", 3 * 86400, True)):
            with self.subTest(through=through):
                r = fe.review_escalation(request("e4", through=through))
                self.assertEqual((r["graph"]["ageSeconds"], r["graph"]["stale"], r["ruleScoreIsLowerBound"]),
                                 (age, stale, stale))
                self.assertEqual((r["graph"]["admittedEdges"], r["graph"]["withheldEdgesAtOrAfterPayment"]), (3, 4))

    def test_a_late_edge_never_lowers_the_score(self):
        # The stale rule rests on this: any subset of the edges scores no higher than all of them.
        rng = random.Random(123)
        for tid in AT:
            full = ft.score_transaction({k: v for k, v in request(tid).items()
                                         if k not in ("graphUpdatedThrough", "reviewPolicy")})["ruleScore"]
            for _ in range(40):
                c = request(tid, labels=[])
                c["edges"] = [e for e in c["edges"] if e["id"] == tid or rng.random() < 0.5]
                self.assertLessEqual(fe.review_escalation(c)["ruleScore"], full)

    def test_evidence_lists_the_edges_behind_each_reason(self):
        def evidence(tid):
            return {x["reasonCode"]: x["edgeIds"] for x in fe.review_escalation(request(tid))["evidence"]}
        self.assertEqual(evidence("e4"), {"rule:sharedDevice": ["e1", "e2"], "rule:sharedAccount": ["e3"]})
        self.assertEqual(evidence("e5"), {"rule:sharedDevice": ["e1", "e2"], "rule:sharedAccount": ["e3"],
                                          "rule:componentSize": ["e1", "e2", "e3", "e4"]})
        self.assertEqual(evidence("e6"), {"rule:sharedDevice": ["e1", "e2"], "rule:fanIn": ["e5"],
                                          "rule:componentSize": ["e1", "e2", "e3", "e4", "e5"]})
        self.assertEqual(evidence("e7"), {})

    def test_evidence_alone_reproduces_the_score_and_leaves_out_other_edges(self):
        c = request("e6", labels=[])
        extra = [("x1", "uses_device", "account:b1", "device:d9", None), ("x2", "payment", "account:b1", "account:b2", "5"),
                 ("x3", "account_link", "account:b1", "account:b2", None), ("x4", "payment", "account:a2", "merchant:m2", "5"),
                 ("x5", "payment", "account:a2", "merchant:m3", "5"),
                 ("x6", "account_link", "account:a3", "account:a2", None)]
        c["edges"] += [{"id": i, "tenantId": c["tenantId"], "at": "2027-01-01T00:00:00Z", "kind": k, "from": a, "to": b,
                        "amountMinor": m} for i, k, a, b, m in extra]
        r = fe.review_escalation(c)
        cited = {x["reasonCode"]: x["edgeIds"] for x in r["evidence"]}
        self.assertEqual(cited["rule:fanOut"], ["x4", "x5"])
        self.assertEqual((cited["rule:fanIn"], cited["rule:sharedAccount"]), (["e5"], ["x6"]))  # a link is not a payment
        self.assertEqual(cited["rule:componentSize"], ["x4", "x5", "x6", "e1", "e2", "e3", "e4", "e5"])
        self.assertFalse({"x1", "x2", "x3"} & {i for ids in cited.values() for i in ids})
        only = {**c, "edges": [e for e in c["edges"] if e["id"] == "e6" or any(e["id"] in ids for ids in cited.values())]}
        self.assertEqual(fe.review_escalation(only)["ruleScore"], r["ruleScore"])

    def test_score_is_the_declared_transaction_score(self):
        for tid in AT:
            c = request(tid)
            s = ft.score_transaction({k: v for k, v in c.items() if k not in ("graphUpdatedThrough", "reviewPolicy")})
            r = fe.review_escalation(c)
            for key in ("ruleScore", "payerHistory", "payerFeatures", "transaction", "scoringKernelVersion"):
                self.assertEqual(r[key], s[key])
            self.assertEqual([x["reasonCode"] for x in r["evidence"]], s["reasonCodes"])
            self.assertEqual((r["modelVersion"], r["scoreVersion"]), (fe.VERSION, ft.VERSION))

    def test_labels_and_input_order_change_nothing(self):
        c = request("e6")
        r = fe.review_escalation(c)
        d = {**copy.deepcopy(c), "labels": [], "edges": copy.deepcopy(c["edges"])[::-1]}
        drop = lambda x: {k: v for k, v in x.items() if k != "configurationSha256"}
        self.assertEqual(drop(fe.review_escalation(d)), drop(r))
        self.assertEqual(c, request("e6"))

    def test_policy_has_no_defaults_and_refuses_unusable_values(self):
        def code(**change):
            c = request("e4")
            for k, v in change.items():
                if v is KeyError:
                    del c["reviewPolicy"][k]
                else:
                    c["reviewPolicy"][k] = v
            with self.assertRaises(NumericalError) as caught:
                fe.review_escalation(c)
            return caught.exception.code
        for key in ("policyId", "reviewAtOrAbovePoints", "newPayer", "maxGraphAgeSeconds"):
            self.assertEqual(code(**{key: KeyError}), "INPUT_FIELDS")
        self.assertEqual(code(extra=1), "INPUT_FIELDS")
        self.assertEqual(code(policyId="a b"), "INVALID_ID")
        self.assertEqual(code(newPayer="block"), "NEW_PAYER_POLICY")
        self.assertEqual(code(newPayer=[]), "NEW_PAYER_POLICY")
        for key, value in (("reviewAtOrAbovePoints", 0), ("reviewAtOrAbovePoints", True), ("reviewAtOrAbovePoints", 5001),
                           ("maxGraphAgeSeconds", -1), ("maxGraphAgeSeconds", 1.0), ("maxGraphAgeSeconds", 10 ** 9 + 1)):
            self.assertEqual(code(**{key: value}), "INVALID_INTEGER")
        self.assertEqual(outcome("e4", 9), ("do_not_escalate", []))  # the weights add up to 9
        self.assertEqual(code(reviewAtOrAbovePoints=10), "UNREACHABLE_THRESHOLD")

    def test_other_refusals(self):
        for change, want in (({"graphUpdatedThrough": "2027-01-03"}, "INVALID_TIMESTAMP"),
                             ({"transactionId": "missing"}, "UNKNOWN_TRANSACTION"),
                             ({"transactionId": "e1"}, "NOT_A_PAYMENT"), ({"tenantId": "other"}, "CROSS_TENANT_ACCESS"),
                             ({"extra": 1}, "INPUT_FIELDS"), ({"requestedAssurance": "best"}, "ASSURANCE_POLICY")):
            with self.subTest(change=change), self.assertRaises(NumericalError) as caught:
                fe.review_escalation(request("e4", **change))
            self.assertEqual(caught.exception.code, want)

    def test_proof_request_is_blocked_under_this_version(self):
        r = fe.review_escalation(request("e4", requestedAssurance="proof_required"))
        self.assertEqual((r["computationStatus"], r["code"], r["modelVersion"]),
                         ("blocked", "UNSUPPORTED_CAPABILITY", fe.VERSION))
        self.assertNotIn("outcome", r)

    def test_a_long_chain_is_walked_once(self):
        n = 20000
        edges = [{"id": f"k{i}", "tenantId": "t", "at": "2027-01-01T00:00:00Z", "kind": "account_link",
                  "from": f"account:c{i}", "to": f"account:c{i + 1}", "amountMinor": None} for i in range(n)][::-1]
        edges.append({"id": "pay", "tenantId": "t", "at": "2027-01-02T00:00:00Z", "kind": "payment",
                      "from": "account:c0", "to": "merchant:m", "amountMinor": "1"})
        start = time.monotonic()
        r = fe.review_escalation(request("e4", 1, transactionId="pay", tenantId="t", edges=edges, labels=[]))
        self.assertLess(time.monotonic() - start, 20)
        self.assertEqual(len(r["evidence"][-1]["edgeIds"]), n)


if __name__ == "__main__":
    unittest.main()
