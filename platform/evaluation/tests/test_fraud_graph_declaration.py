"""GF-M10 fraud-graph-1.0.0 declaration held to its producer, the retained failed attempt and hand arithmetic (#123).

Synthetic and fictional graphs only: no customer, merchant, device or payment data.
"""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from cashflow_generator_experiment import canonical, contract_status, sha256 as text_sha256
import gfm10_fraud_graph_experiment as study
from gefi_quant import fraud_graph as fg
from gefi_quant.cash import NumericalError

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "fraud-graph-1.0.0"


def validator(schema):
    checker = Draft202012Validator(schema, format_checker=FormatChecker())
    checker.check_schema(schema)
    return checker


class FraudGraphDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.features_in, cls.features_out = (validator(cls.declaration[k]) for k in ("inputSchema", "outputSchema"))
        split = cls.declaration["additionalEntries"][0]
        cls.split_in, cls.split_out = (validator(split[k]) for k in ("inputSchema", "outputSchema"))
        errors = cls.declaration["errors"]
        cls.codes = set(errors["modelCodes"]) | set(errors["sharedCodes"])
        cls.registered = cls.declaration["evidence"]["registered"]
        cls.protocol = json.loads((PLATFORM / cls.registered["protocol"]["path"]).read_text())
        cls.attempts = {a["stage"]: (a, json.loads((PLATFORM / a["path"]).read_text())) for a in cls.registered["attempts"]}

    def valid(self, checker, value):
        return not list(checker.iter_errors(value))

    def refused(self, fn, value):
        with self.assertRaises(NumericalError) as raised:
            fn(deepcopy(value))
        return raised.exception

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual((self.declaration["proof"], self.declaration["capability"], self.declaration["experimentId"],
                          self.declaration["modelDefinitionId"], self.declaration["issue"]),
                         ("unsupported_complete_workload", "deterministic", "GF-M10", "model-fraud-graph", 123))
        self.assertEqual(self.declaration["producer"]["version"], fg.VERSION)
        self.assertEqual([e["entry"] for e in self.declaration["additionalEntries"]], ["gefi_quant.fraud_graph.evaluate_time_split"])
        self.assertFalse(set(self.declaration["errors"]["modelCodes"]) & set(self.declaration["errors"]["sharedCodes"]))
        self.assertNotIn("declaration", self.example)
        # The failed result is stated, not softened.
        self.assertIn("FAILED", self.registered["outcomeMeaning"])
        self.assertTrue(self.declaration["limitations"][0].startswith("The registered GF-M10 final attempt FAILED"))

    def test_producer_study_and_attempt_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{fg.build_graph_features.__module__}.{fg.build_graph_features.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        registered = self.registered
        pins = (producer, *producer["dependencies"], registered["protocol"], registered["runner"], registered["generator"],
                registered["report"], *registered["attempts"])
        for item in pins:
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        self.assertEqual(text_sha256(canonical(self.protocol)), registered["protocolCanonicalSha256"])
        for stage, (pinned, result) in self.attempts.items():
            with self.subTest(stage=stage):
                # Each retained attempt measured exactly these producer bytes, this version and this protocol.
                self.assertEqual(result["producerSha256"]["gefi_quant.fraud_graph"], producer["sha256"])
                self.assertEqual(result["producerVersions"]["gefi_quant.fraud_graph"], producer["version"])
                self.assertEqual((result["protocolSha256"], result["protocolId"], result["experimentId"]),
                                 (registered["protocolCanonicalSha256"], registered["profile"], self.declaration["experimentId"]))
                self.assertFalse(result["treeDirty"])
        self.assertEqual(self.protocol["engine"]["modules"]["gefi_quant.fraud_graph"], producer["version"])

    def test_failed_outcome_is_preserved_as_measured(self):
        for stage, seed in (("final", 123), ("development", 12301)):
            pinned, result = self.attempts[stage]
            with self.subTest(stage=stage):
                outcome = contract_status(result["contract"]["criteria"], result["contract"]["metrics"])
                self.assertEqual((outcome, pinned["outcome"]), ("failed", "failed"))
                self.assertEqual((result["seed"], pinned["seed"], result["attempt"], pinned["attempt"]), (seed, seed, 1, 1))
                interval = result["metrics"]["ap-difference"]["interval"]
                self.assertLess(interval["upper"], 0)  # the primary criterion fails, not merely inconclusive
                self.assertEqual(pinned["apDifference"], {"value": result["metrics"]["ap-difference"]["value"], "interval": interval})
                for name in ("future-edge-leakage-mismatch-count", "holdout-connection-count",
                             "ranking-reproduction-mismatch-count", "isolation-failure-count"):
                    self.assertEqual(result["metrics"][name]["value"], 0, name)  # invariants held
        final = self.attempts["final"][1]
        self.assertAlmostEqual(final["averagePrecision"]["graph"]["value"], 0.0791604287, places=9)
        self.assertAlmostEqual(final["averagePrecision"]["amount"]["value"], 0.4218270194, places=9)
        # Only one attempt per stage is retained; nothing replaces the failure.
        results = sorted(p.name for p in (PLATFORM / "evaluation/results/gfm10-fraud-graph").glob("*.json"))
        self.assertEqual(results, ["development-attempt-1.json", "final-attempt-1.json"])

    def test_dependencies_are_the_producer_import_closure(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"),
                                 str(PLATFORM / "services/quant-engine"), relative],
                                check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        self.assertEqual({d["path"] for d in producer["dependencies"]}, closure)

    def test_final_holdout_replays_to_the_retained_failed_ranking(self):
        pinned, result = self.attempts["final"]
        protocol = self.protocol
        seed, pops = study.populations(protocol, "final")
        self.assertEqual(seed, 123)
        self.assertEqual(text_sha256(canonical({"edges": pops["holdout"]["edges"], "labels": pops["holdout"]["labels"]})),
                         pinned["holdoutDatasetSha256"])
        rule = next(r for r in protocol["ruleGrid"] if r["id"] == pinned["chosenRule"])
        timeline = protocol["timeline"]
        config = {"tenantId": protocol["dgp"]["tenantId"], "splitAt": timeline["splitAt"],
                  "evaluationEnd": timeline["holdout"]["evaluationEnd"], "currency": protocol["dgp"]["currency"],
                  "minorDigits": protocol["dgp"]["minorDigits"],
                  "edges": [{k: v for k, v in e.items() if k != "confidence"}
                            for e in pops["training"]["edges"] + pops["holdout"]["edges"]],
                  "labels": pops["training"]["labels"] + pops["holdout"]["labels"],
                  "ruleBaseline": {"weights": dict(rule["weights"]), "thresholds": dict(rule["thresholds"])},
                  "alertBudget": protocol["metrics"]["alertBudgets"][0], "requestedAssurance": "none"}
        self.assertTrue(self.valid(self.split_in, config))
        out = fg.evaluate_time_split(config)
        self.assertTrue(self.valid(self.split_out, out), next(iter(self.split_out.iter_errors(out)), None))
        ranking = out["testTransactions"]
        self.assertEqual(text_sha256(canonical([s["transactionId"] for s in ranking])), pinned["graphRankingSha256"])
        holdout = result["holdout"]
        metrics = out["metrics"]
        self.assertEqual((metrics["testTransactions"], metrics["labelledFraud"], metrics["labelledLegit"], metrics["unlabelled"]),
                         (holdout["testTransactions"], holdout["labelledFraud"], holdout["labelledLegit"], holdout["unlabelled"]))
        self.assertEqual(out["withheld"], holdout["withheld"])
        self.assertEqual(out["componentLeakage"]["status"], holdout["componentLeakage"])
        # The retained graph average precision and the budget-25 curve point, recomputed from this ranking.
        labelled = [(s["ruleScore"], s["label"] == "fraud") for s in ranking if s["label"] is not None]
        value, lower, upper = study.ap_bounds(labelled)
        self.assertEqual((float(value), float(lower), float(upper)),
                         tuple(result["averagePrecision"]["graph"][k] for k in ("value", "tieLowerBound", "tieUpperBound")))
        first = result["curves"]["graph"][0]
        self.assertEqual((first["budget"], metrics["truePositives"], metrics["falsePositiveReviewVolume"]),
                         (config["alertBudget"], first["truePositives"], first["falsePositiveReviewVolume"]))

    def test_features_example_reconciles_with_hand_arithmetic(self):
        example = self.example
        self.assertTrue(self.valid(self.features_in, example["input"]))
        before = deepcopy(example["input"])
        out = fg.build_graph_features(example["input"])
        self.assertEqual(example["input"], before)
        self.assertTrue(self.valid(self.features_out, out), next(iter(self.features_out.iter_errors(out)), None))
        weights, thresholds = (example["input"]["ruleBaseline"][k] for k in ("weights", "thresholds"))
        hand = {  # feature values counted from the drawing in handDerivation
            "account:a1": {"sharedDevice": 1, "sharedAccount": 1, "fanOut": 2, "fanIn": 0, "componentSize": 5},
            "account:a2": {"sharedDevice": 1, "sharedAccount": 0, "fanOut": 0, "fanIn": 1, "componentSize": 5},
            "account:a3": {"sharedDevice": 0, "sharedAccount": 1, "fanOut": 0, "fanIn": 0, "componentSize": 5},
        }
        rows = {r["entity"]: r for r in out["entities"]}
        for entity, features in hand.items():
            score = sum(weights[k] for k, v in features.items() if v >= thresholds[k])
            row = rows[entity]
            self.assertEqual({k: row[fg.FEATURE_FIELDS[k]] for k in features}, features)
            self.assertEqual(row["ruleScore"], score)
        self.assertEqual([rows[a]["ruleScore"] for a in hand], [7, 6, 3])
        self.assertEqual((rows["account:a1"]["degree"], rows["account:a1"]["outflowMinor"]), (4, str(1500 + 700)))
        self.assertNotIn("account:a9", rows)  # unknown at the cutoff: absent, not zero-filled
        self.assertEqual(out["withheld"], {"edgesAtOrAfterCutoff": 2, "labelsAtOrAfterCutoff": 2})  # e6 sits exactly at the cutoff
        expected = example["expected"]
        self.assertEqual({k: out[k] for k in ("withheld", "admittedEdgeIds", "components", "admittedLabels")},
                         {k: expected[k] for k in ("withheld", "admittedEdgeIds", "components", "admittedLabels")})
        self.assertEqual([{k: rows[a["entity"]][k] for k in a} for a in expected["accounts"]], expected["accounts"])

    def test_split_example_reconciles_with_hand_arithmetic(self):
        example = self.example["additionalExamples"][0]
        self.assertEqual(example["entry"], self.declaration["additionalEntries"][0]["entry"])
        self.assertTrue(self.valid(self.split_in, example["input"]))
        out = fg.evaluate_time_split(deepcopy(example["input"]))
        self.assertTrue(self.valid(self.split_out, out), next(iter(self.split_out.iter_errors(out)), None))
        ranking = out["testTransactions"]
        self.assertEqual([(s["transactionId"], s["ruleScore"], s["alerted"]) for s in ranking],
                         [("e5", 6, True), ("e6", 6, False), ("e4", 5, False), ("e7", 0, False)])
        self.assertEqual({s["transactionId"]: s["payerHistory"] for s in ranking}["e7"], "new")
        self.assertEqual({s["transactionId"]: s["label"] for s in ranking}, {"e5": None, "e6": "fraud", "e4": "legit", "e7": None})
        metrics = out["metrics"]
        self.assertIsNone(metrics["precisionAtBudget"])  # the only alert is unlabelled
        self.assertEqual(Fraction(int(metrics["recallAtBudget"]["numerator"]), int(metrics["recallAtBudget"]["denominator"])), 0)
        self.assertEqual(metrics["alertedUnlabelled"], 1)
        self.assertEqual(out["componentLeakage"]["status"], "component_leakage_detected")
        expected = example["expected"]
        self.assertEqual([{k: s[k] for k in expected["ranking"][0]} for s in ranking], expected["ranking"])
        self.assertEqual({k: v for k, v in metrics.items() if k != "byPayerHistory"}, expected["metrics"])
        self.assertEqual((out["withheld"], out["componentLeakage"]), (expected["withheld"], expected["componentLeakage"]))

    def test_unseen_payer_fires_only_a_componentsize_threshold_of_one(self):
        config = deepcopy(self.example["additionalExamples"][0]["input"])
        config["ruleBaseline"]["thresholds"]["componentSize"] = 1
        row = next(s for s in fg.evaluate_time_split(config)["testTransactions"] if s["transactionId"] == "e7")
        self.assertEqual((row["payerHistory"], row["ruleScore"], row["reasonCodes"]), ("new", 1, ["rule:componentSize"]))

    def test_refusal_example_is_a_declared_producer_refusal(self):
        refusal = self.example["refusal"]
        self.assertTrue(self.valid(self.features_in, refusal["input"]))  # structurally valid; time order is refused
        error = self.refused(fg.build_graph_features, refusal["input"])
        self.assertEqual({"errorCode": error.code, "field": error.field}, refusal["error"])
        self.assertIn(error.code, self.declaration["errors"]["modelCodes"])

    def test_proof_required_is_blocked_by_both_entries(self):
        for fn, checker, value in ((fg.build_graph_features, self.features_out, self.example["input"]),
                                   (fg.evaluate_time_split, self.split_out, self.example["additionalExamples"][0]["input"])):
            out = fn({**deepcopy(value), "requestedAssurance": "proof_required"})
            self.assertEqual((out["computationStatus"], out["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
            self.assertTrue(self.valid(checker, out))

    def test_forged_outputs_fail_the_schema(self):
        features = fg.build_graph_features(deepcopy(self.example["input"]))
        split = fg.evaluate_time_split(deepcopy(self.example["additionalExamples"][0]["input"]))
        forgeries = []

        def forge(base, checker, change):
            value = deepcopy(base)
            change(value)
            forgeries.append((checker, value))

        f, s = (features, self.features_out), (split, self.split_out)
        forge(*f, lambda v: v.update(riskEstimate="0.93"))
        forge(*f, lambda v: v.update(escalation="block"))
        forge(*f, lambda v: v.update(experimentStatus="passed"))
        forge(*f, lambda v: v.update(modelVersion="fraud-graph-1.0.1"))
        forge(*f, lambda v: v["entities"][0].update(seen=False))
        forge(*f, lambda v: next(r for r in v["entities"] if r["entityType"] == "device").update(ruleScore=3))
        forge(*f, lambda v: next(r for r in v["entities"] if r["entityType"] == "account").pop("reasonCodes"))
        forge(*f, lambda v: v["entities"][0].update(reasonCodes=["rule:velocity"]))
        forge(*f, lambda v: v["admittedLabels"].update(e5="suspicious"))
        forge(*f, lambda v: v["rules"].update(admission="an edge is admitted iff at <= decisionCutoff"))
        forge(*s, lambda v: v["testTransactions"][0].update(label="unknown"))
        forge(*s, lambda v: v["metrics"].update(precisionAtBudget={"numerator": "1", "denominator": "0"}))
        forge(*s, lambda v: v["componentLeakage"].update(status="components_disjoint"))
        forge(*s, lambda v: v.update(utilityClaim="graph rule outperforms amount"))
        forge(*s, lambda v: v["evaluationRules"].update(labels="all labels count"))
        for checker, value in forgeries:
            self.assertFalse(self.valid(checker, value))
        self.assertEqual(len(forgeries), 15)

    def test_structural_refusals_agree_between_schema_and_producer(self):
        base = self.example["input"]
        cases = []

        def case(change, code):
            value = deepcopy(base)
            change(value)
            cases.append((value, code))

        edge = lambda v, i=0: v["edges"][i]  # noqa: E731
        case(lambda v: v.update(requestedAssurance="best_effort"), "ASSURANCE_POLICY")
        case(lambda v: v.pop("labels"), "INPUT_FIELDS")
        case(lambda v: v.update(extra=True), "INPUT_FIELDS")
        case(lambda v: v.update(currency="eur"), "INVALID_CURRENCY")
        case(lambda v: v.update(minorDigits=7), "INVALID_INTEGER")
        case(lambda v: v.update(tenantId="tenant with space"), "INVALID_ID")
        case(lambda v: v.update(decisionCutoff="2027-01-05 00:00:00"), "INVALID_TIMESTAMP")
        case(lambda v: edge(v).update(kind="refund"), "INVALID_EDGE_KIND")
        case(lambda v: edge(v).update(to="ip:10.0.0.1"), "INVALID_ENTITY")
        case(lambda v: edge(v).update(**{"from": "device:d1", "to": "account:a1"}), "EDGE_ENDPOINT_TYPE")
        case(lambda v: edge(v, 3).update(to="device:d1"), "EDGE_ENDPOINT_TYPE")
        case(lambda v: edge(v, 3).update(amountMinor="0"), "NONPOSITIVE_AMOUNT")
        case(lambda v: edge(v, 3).update(amountMinor="-5"), "NONPOSITIVE_AMOUNT")
        case(lambda v: edge(v, 3).update(amountMinor="15.00"), "INVALID_AMOUNT")
        case(lambda v: edge(v).update(amountMinor="1"), "AMOUNT_NOT_ALLOWED")
        case(lambda v: edge(v).update(confidence="0.9"), "INPUT_FIELDS")
        case(lambda v: v["labels"][0].update(label="suspicious"), "INVALID_LABEL")
        case(lambda v: v["ruleBaseline"]["weights"].update(velocity=1), "INPUT_FIELDS")
        case(lambda v: v["ruleBaseline"]["thresholds"].update(fanOut=0), "INVALID_INTEGER")
        case(lambda v: v["ruleBaseline"]["weights"].update(fanIn=1001), "INVALID_INTEGER")
        for value, code in cases:
            with self.subTest(code=code):
                self.assertFalse(self.valid(self.features_in, value))
                error = self.refused(fg.build_graph_features, value)
                self.assertEqual(error.code, code)
                self.assertIn(error.code, self.codes)
        split = deepcopy(self.example["additionalExamples"][0]["input"])
        split["alertBudget"] = 0
        self.assertFalse(self.valid(self.split_in, split))
        self.assertEqual(self.refused(fg.evaluate_time_split, split).code, "INVALID_INTEGER")
        self.assertEqual(len(cases) + 1, 21)

    def test_producer_only_refusals_map_to_declared_codes(self):
        base = self.example["input"]
        cases = []

        def case(change, code, fn=fg.build_graph_features, start=base, checker=None):
            value = deepcopy(start)
            change(value)
            cases.append((fn, checker or self.features_in, value, code))

        case(lambda v: v["edges"][1].update(id="e1"), "DUPLICATE_EDGE_ID")
        case(lambda v: v["edges"][0].update(tenantId="other-tenant"), "CROSS_TENANT_ACCESS")
        case(lambda v: v["labels"][0].update(tenantId="other-tenant"), "CROSS_TENANT_ACCESS")
        case(lambda v: v["edges"][2].update(to="account:a1"), "SELF_LOOP")
        case(lambda v: v["edges"][0].update(at="2027-02-30T09:00:00Z"), "INVALID_TIMESTAMP")
        case(lambda v: v["labels"][0].update(transactionId="e1"), "UNKNOWN_TRANSACTION")  # e1 is not a payment
        case(lambda v: v["labels"][0].update(transactionId="e99"), "UNKNOWN_TRANSACTION")
        case(lambda v: v["labels"].append(deepcopy(v["labels"][0])), "DUPLICATE_LABEL")
        case(lambda v: v["labels"][0].update(labelledAt="2027-01-02T23:59:59Z"), "LABEL_BEFORE_EVENT")
        case(lambda v: v["edges"][3].update(amountMinor="9223372036854775808"), "AMOUNT_RANGE")
        split = self.example["additionalExamples"][0]["input"]
        case(lambda v: v.update(splitAt="2027-01-06T00:00:00Z"), "SPLIT_ORDER", fg.evaluate_time_split, split, self.split_in)
        for fn, checker, value, code in cases:
            with self.subTest(code=code):
                self.assertTrue(self.valid(checker, value))
                error = self.refused(fn, value)
                self.assertEqual(error.code, code)
                self.assertIn(error.code, self.codes)
        self.assertEqual(len(cases), 11)

    def test_cutoff_is_strict_for_edges_and_labels(self):
        config = deepcopy(self.example["input"])
        at_e6 = config["edges"][5]["at"]
        self.assertEqual(at_e6, config["decisionCutoff"])
        self.assertNotIn("e6", fg.build_graph_features(deepcopy(config))["admittedEdgeIds"])
        config["decisionCutoff"] = "2027-01-05T00:00:01Z"
        out = fg.build_graph_features(config)
        self.assertIn("e6", out["admittedEdgeIds"])
        self.assertNotIn("e6", out["admittedLabels"])  # its label (01-05T12) is still in the future


if __name__ == "__main__":
    unittest.main()
