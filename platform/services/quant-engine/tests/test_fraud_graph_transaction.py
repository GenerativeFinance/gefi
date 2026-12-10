"""fraud-graph-transaction-1.0.0 (#123): one payment scored point-in-time, and per-transaction decision timing.

Scores are hand-derived on the fraud-graph-1.0.0 declaration example and checked against the unchanged
evaluate_time_split. Timings are environment-dependent: only their structure is asserted, never a value.
Fictional identifiers only.
"""
import copy
import json
from pathlib import Path
import unittest

from gefi_quant import fraud_graph as fg
from gefi_quant import fraud_graph_transaction as ft
from gefi_quant.cash import NumericalError

ENGINE = Path(__file__).resolve().parents[1]
EXAMPLE = json.loads((ENGINE / "declarations/fraud-graph-1.0.0-example.json").read_text())["input"]


def single(tid, **change):
    c = {k: copy.deepcopy(v) for k, v in EXAMPLE.items() if k != "decisionCutoff"}
    c.update(transactionId=tid, **change)
    return c


def latency_config(reps=2, warm=1):
    return {"tenantId": "T1", "currency": "USD", "minorDigits": 2, "ruleBaseline": copy.deepcopy(EXAMPLE["ruleBaseline"]),
            "alertBudget": 2, "repetitions": reps, "warmup": warm, "requestedAssurance": "none",
            "graphSizes": [{"id": "tiny", "accounts": 3, "devices": 2, "merchants": 2, "accountLinks": 1, "payments": 4},
                           {"id": "small", "accounts": 40, "devices": 25, "merchants": 10, "accountLinks": 20,
                            "payments": 120}]}


class ScoreTransactionTests(unittest.TestCase):
    def test_hand_derived_scores_strictly_before_each_payment(self):
        # Weights device 3, account link 2, fan-out 1 (>= 2 payees), fan-in 2 (>= 1 payer), component 1 (>= 5).
        # e4 (a1 -> m1, 01-03): before it e1, e2, e3. a1 shares d1 with a2 (+3), links a3 (+2), pays no one yet,
        #   component {a1, a2, a3, d1} = 4 -> 5.
        # e5 (a1 -> a2, 01-04): e4 is now admitted, so m1 joins: fan-out 1 (< 2), component 5 (+1) -> 6.
        # e6 (a2 -> m1, 01-05): a2 shares d1 (+3), is paid by a1 (+2), component 5 (+1) -> 6.
        # e7 (a9 -> m1): a9 is unseen: zero links, component 1 -> 0, history new.
        expected = {"e4": (5, ["rule:sharedDevice", "rule:sharedAccount"], "established", 3),
                    "e5": (6, ["rule:sharedDevice", "rule:sharedAccount", "rule:componentSize"], "established", 4),
                    "e6": (6, ["rule:sharedDevice", "rule:fanIn", "rule:componentSize"], "established", 5),
                    "e7": (0, [], "new", 6)}
        for tid, (points, reasons, history, admitted) in expected.items():
            with self.subTest(tid):
                r = ft.score_transaction(single(tid))
                self.assertEqual((r["ruleScore"], r["reasonCodes"], r["payerHistory"], r["admittedEdges"]),
                                 (points, reasons, history, admitted))
                self.assertEqual(r["withheldEdgesAtOrAfterPayment"], 7 - admitted)
                self.assertEqual((r["modelVersion"], r["scoringKernelVersion"], r["experimentStatus"]),
                                 ("fraud-graph-transaction-1.0.0", "fraud-graph-1.0.0", "not_run"))
        unseen = ft.score_transaction(single("e7"))["payerFeatures"]
        self.assertEqual((unseen["seen"], unseen["degree"], unseen["componentSize"]), (False, 0, 1))

    def test_equals_the_time_split_score_for_every_test_payment(self):
        split = {k: copy.deepcopy(v) for k, v in EXAMPLE.items() if k != "decisionCutoff"}
        split.update(splitAt="2027-01-02T12:00:00Z", evaluationEnd="2027-01-06T00:00:00Z", alertBudget=1)
        rows = fg.evaluate_time_split(split)["testTransactions"]
        self.assertEqual(sorted(t["transactionId"] for t in rows), ["e4", "e5", "e6", "e7"])
        for t in rows:
            r = ft.score_transaction(single(t["transactionId"]))
            self.assertEqual((r["ruleScore"], r["reasonCodes"], r["payerHistory"]),
                             (t["ruleScore"], t["reasonCodes"], t["payerHistory"]))

    def test_an_edge_at_the_payment_instant_is_not_admitted(self):
        c = single("e5")
        c["edges"].append({"id": "e8", "tenantId": "example-tenant", "at": "2027-01-04T00:00:00Z", "kind": "account_link",
                           "from": "account:a1", "to": "account:a2", "amountMinor": None})
        r = ft.score_transaction(c)
        self.assertEqual((r["ruleScore"], r["payerFeatures"]["sharedAccountLinks"], r["admittedEdges"]), (6, 1, 4))

    def test_refusals_blocked_and_no_mutation(self):
        for tid, code in (("e1", "NOT_A_PAYMENT"), ("nope", "UNKNOWN_TRANSACTION")):
            with self.subTest(tid):
                with self.assertRaises(NumericalError) as raised:
                    ft.score_transaction(single(tid))
                self.assertEqual(raised.exception.code, code)
        with self.assertRaises(NumericalError) as raised:
            ft.score_transaction(single("e5", tenantId="other"))
        self.assertEqual(raised.exception.code, "CROSS_TENANT_ACCESS")
        blocked = ft.score_transaction(single("e5", requestedAssurance="proof_required"))
        self.assertEqual((blocked["computationStatus"], blocked["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
        c = single("e6")
        before = copy.deepcopy(c)
        ft.score_transaction(c)
        self.assertEqual(c, before)


class TransactionLatencyTests(unittest.TestCase):
    def test_structure_and_agreement_without_asserting_timings(self):
        r = ft.measure_transaction_latency(latency_config())
        self.assertEqual((r["computationStatus"], r["serviceLevelObjective"], r["experimentStatus"]),
                         ("measured_environment_dependent", "none_claimed", "not_run"))
        self.assertIn("one test payment decision", r["measurementUnit"])
        # declared work: (8 + 180) edges * (2 + 1) passes = 564
        self.assertEqual(r["computeBound"]["declaredEdgeEvaluations"], 564)
        for s in r["sizes"]:
            with self.subTest(s["sizeId"]):
                self.assertEqual((s["completedRepetitions"], s["truncatedAtComputeBound"]), (2, False))
                d, u = s["decisionPerTransaction"], s["graphUpdatePerEdge"]
                self.assertEqual(s["scoresCheckedAgainstTimeSplit"], 2 * s["testTransactions"])
                self.assertEqual(d["samples"], 2 * s["testTransactions"])
                self.assertEqual(u["samples"], 2 * s["edges"])
                for p in (d, u):
                    self.assertTrue(p["minNs"] <= p["p50Ns"] <= p["p95Ns"] <= p["p99Ns"] <= p["maxNs"])
        tiny = r["sizes"][0]
        # 3 device edges (s0-s2), 1 link (s3), 4 payments (s4-s7); splitAt = s4, so all 4 payments are test payments.
        self.assertEqual((tiny["edges"], tiny["testTransactions"]), (8, 4))

    def test_a_score_disagreeing_with_the_time_split_is_refused(self):
        c = latency_config()
        from gefi_quant import fraud_graph_latency as fgl
        cfg = fgl.synthetic_config(c, fgl._sizes(c["graphSizes"])[0])
        ref = fg.evaluate_time_split(cfg)
        wrong = {t["transactionId"]: (t["ruleScore"] + 1, t["reasonCodes"], t["payerHistory"]) for t in ref["testTransactions"]}
        with self.assertRaises(NumericalError) as raised:
            ft._replay(cfg, ref["ruleBaseline"], fg._ts(cfg["splitAt"], "splitAt"), wrong, 10 ** 12)
        self.assertEqual(raised.exception.code, "SCORE_MISMATCH")

    def test_compute_bound_and_blocked(self):
        c = latency_config(reps=1000, warm=0)
        c["graphSizes"] = [{"id": "big", "accounts": 1000, "devices": 10, "merchants": 10, "accountLinks": 500,
                            "payments": 1000}]
        with self.assertRaises(NumericalError) as raised:
            ft.measure_transaction_latency(c)
        self.assertEqual(raised.exception.code, "COMPUTE_BOUND")
        blocked = ft.measure_transaction_latency({**latency_config(), "requestedAssurance": "proof_required"})
        self.assertEqual((blocked["computationStatus"], blocked["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))

    def test_compute_bound_is_inclusive_and_checked_before_any_graph_is_built(self):
        # One size of 2,000 edges x (1000 repetitions + 0 warmup) = 2,000,000 = the declared bound: admitted.
        # 2,001 edges is one evaluation set over: refused before a synthetic graph is built or anything is timed.
        from gefi_quant import fraud_graph_latency as fgl
        self.assertEqual(fgl.MAX_EDGE_EVALUATIONS, 2_000_000)

        class Reached(Exception):
            pass

        def stop(*_):
            raise Reached

        original = fgl.synthetic_config
        fgl.synthetic_config = stop
        try:
            for payments, admitted in ((1000, True), (1001, False)):
                c = latency_config(reps=1000, warm=0)
                c["graphSizes"] = [{"id": "edge", "accounts": 500, "devices": 10, "merchants": 10,
                                    "accountLinks": 500, "payments": payments}]
                with self.subTest(edges=1000 + payments):
                    if admitted:
                        with self.assertRaises(Reached):
                            ft.measure_transaction_latency(c)
                    else:
                        with self.assertRaises(NumericalError) as raised:
                            ft.measure_transaction_latency(c)
                        self.assertEqual((raised.exception.code, raised.exception.field), ("COMPUTE_BOUND", "graphSizes"))
        finally:
            fgl.synthetic_config = original

    def test_units_are_integer_nanoseconds_and_older_evidence_stays_unmeasured(self):
        out = ft.measure_transaction_latency(latency_config(reps=2, warm=0))
        self.assertEqual(out["units"]["latency"], "integer nanoseconds of wall-clock time (time.perf_counter_ns)")
        self.assertEqual((out["computationStatus"], out["serviceLevelObjective"], out["experimentStatus"]),
                         ("measured_environment_dependent", "none_claimed", "not_run"))
        for row in out["sizes"]:
            for summary in (row["decisionPerTransaction"], row["graphUpdatePerEdge"]):
                self.assertEqual(sorted(summary), ["maxNs", "minNs", "p50Ns", "p95Ns", "p99Ns", "samples"])
                self.assertTrue(all(type(summary[k]) is int for k in summary))
        # The retained slice-3 producer still measures one whole evaluate_time_split call and says it is not
        # per-decision latency, and the slice-2 evaluation still reports latency as not measured: this entry
        # adds a separate measurement and relabels neither.
        source = (ENGINE / "gefi_quant/fraud_graph_latency.py").read_text()
        self.assertIn("not per-transaction decision latency", source)
        self.assertIn("'latency': 'not_measured'", (ENGINE / "gefi_quant/fraud_graph_eval.py").read_text())


if __name__ == "__main__":
    unittest.main()
