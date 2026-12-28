"""The declarations of basel-rwa-1.0.1, kyb-graph-1.1.0 and fraud-graph-transaction-1.0.0 describe what
their producers return.

Each declaration is checked against live producer output, not only its stored example: the example, a
refusal or blocked case, and for kyb-graph-1.1.0 the tie it was built for. The declarations are
regenerated in memory and compared with the stored files, so a producer change that is not rebuilt fails
here before the pin check does.
"""
import copy
from hashlib import sha256
import importlib
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

ENGINE = Path(__file__).resolve().parents[1]
PLATFORM = ENGINE.parents[1]
sys.path.insert(0, str(ENGINE))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_s11_version_declarations as build  # noqa: E402
from gefi_quant import basel_rwa_101, fraud_graph_transaction as fgt, kyb_graph_110  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
from test_fraud_graph_transaction import latency_config  # noqa: E402
from test_kyb_graph_110 import TIE_RULE, graph, org  # noqa: E402

VERSIONS = ("basel-rwa-1.0.1", "kyb-graph-1.1.0", "fraud-graph-transaction-1.0.0")


def load(name):
    return json.loads((ENGINE / "declarations" / name).read_text())


def errors(schema, value):
    return [f"{list(e.absolute_path)}: {e.message[:200]}"
            for e in Draft202012Validator(schema, format_checker=FormatChecker()).iter_errors(value)]


class S11VersionDeclarationTests(unittest.TestCase):
    def assertValid(self, schema, value):
        self.assertEqual(errors(schema, value), [])

    def test_stored_files_are_what_the_builder_produces(self):
        for (declaration, example), version in zip((build.basel(), build.kyb(), build.fraud()), VERSIONS):
            with self.subTest(version=version):
                self.assertEqual(load(f"{version}.json"), json.loads(json.dumps(declaration)))
                self.assertEqual(load(f"{version}-example.json"), json.loads(json.dumps(example)))

    def test_each_example_names_the_entry_that_produced_it(self):
        entries = {"basel-rwa-1.0.1": "gefi_quant.basel_rwa_101.basel_rwa",
                   "kyb-graph-1.1.0": "gefi_quant.kyb_graph_110.analyse_kyb_graph",
                   "fraud-graph-transaction-1.0.0": "gefi_quant.fraud_graph_transaction.score_transaction"}
        for version, entry in entries.items():
            with self.subTest(version=version):
                example = load(f"{version}-example.json")
                self.assertEqual((example["entry"], load(f"{version}.json")["producer"]["entry"]), (entry, entry))
                module, function = entry.rsplit(".", 1)
                live = getattr(importlib.import_module(module), function)(copy.deepcopy(example["input"]))
                self.assertEqual(example["output"], json.loads(json.dumps(live)))

    def test_pins_identity_and_separate_module(self):
        parents = {"basel-rwa-1.0.1": "gefi_quant.basel_rwa", "kyb-graph-1.1.0": "gefi_quant.kyb_graph",
                   "fraud-graph-transaction-1.0.0": "gefi_quant.fraud_graph"}
        for version in VERSIONS:
            with self.subTest(version=version):
                d = load(f"{version}.json")
                p = d["producer"]
                self.assertEqual((p["version"], p["modelVersionId"]), (version, version.replace(".", "_")))
                self.assertNotEqual(p["module"], parents[version])  # a separate producer, not a revision in place
                for pinned in [p, *p["dependencies"]]:
                    self.assertEqual(sha256((PLATFORM / pinned["path"]).read_bytes()).hexdigest(), pinned["sha256"])
                self.assertEqual(d["evidence"]["revised"]["experimentStatus"], "not_run")
                self.assertTrue(d["limitations"][-1].startswith("No authorised project execution"))
                self.assertEqual(d["proof"], "unsupported_complete_workload")

    def test_basel_example_refusal_and_blocked_match_the_contract(self):
        d, ex = load("basel-rwa-1.0.1.json"), load("basel-rwa-1.0.1-example.json")
        self.assertValid(d["inputSchema"], ex["input"])
        self.assertValid(d["outputSchema"], basel_rwa_101.basel_rwa(copy.deepcopy(ex["input"])))
        self.assertEqual(ex["output"]["modelVersion"], "basel-rwa-1.0.1")
        blocked = basel_rwa_101.basel_rwa(dict(copy.deepcopy(ex["input"]), requestedAssurance="proof_required"))
        self.assertValid(d["outputSchema"], blocked)
        self.assertEqual(blocked["computationStatus"], "blocked")
        # The change this version makes: two null edges are refused as LTV_BANDS, and the text says so.
        bad = copy.deepcopy(ex["input"])
        bad["rulePack"]["ltvBands"] = [{"maxLtv": None, "riskWeight": "0.3"}, {"maxLtv": None, "riskWeight": "0.5"}]
        with self.assertRaises(NumericalError) as raised:
            basel_rwa_101.basel_rwa(bad)
        self.assertEqual(raised.exception.args[0], "LTV_BANDS: ltvBands")
        self.assertIn("LTV_BANDS", d["errors"]["modelCodes"])
        text = json.dumps(d["limitations"])
        self.assertNotIn("unmapped TypeError instead of LTV_BANDS", text)
        self.assertIn("including more than one null, is refused as LTV_BANDS", text)

    def test_kyb_example_and_the_tie_match_the_contract(self):
        d, ex = load("kyb-graph-1.1.0.json"), load("kyb-graph-1.1.0-example.json")
        self.assertValid(d["inputSchema"], ex["input"])
        self.assertValid(d["outputSchema"], kyb_graph_110.analyse_kyb_graph(copy.deepcopy(ex["input"])))
        tie = graph([org("d-a", "Delta Trading Ltd", "reg-xa", "500"), org("d-b", "Delta Trading Ltd"),
                     org("d-c", "Delta Trading Ltd", "reg-xa", "501")], "d-a")
        self.assertValid(d["inputSchema"], tie)
        out = kyb_graph_110.analyse_kyb_graph(copy.deepcopy(tie))
        self.assertValid(d["outputSchema"], out)
        self.assertEqual(sum(c["rule"] == TIE_RULE for c in out["matchCandidates"]), 2)
        self.assertIn(TIE_RULE, json.dumps(d["outputSchema"]))  # declared in the rules const, not left as 1.0.0's
        entry, = d["additionalEntries"]
        self.assertEqual(entry["entry"], "gefi_quant.kyb_graph_110.evaluate_entity_matching")
        matching = {"informationCutoff": ex["input"]["informationCutoff"], "matchRules": ex["input"]["matchRules"],
                    "records": tie["records"], "requestedAssurance": "none",
                    "labels": [{"recordId": r, "entityLabel": lab, "labelledDate": "2026-01-10"}
                               for r, lab in (("d-a", "E1"), ("d-b", "E1"), ("d-c", "E2"))]}
        self.assertValid(entry["inputSchema"], matching)
        self.assertValid(entry["outputSchema"], kyb_graph_110.evaluate_entity_matching(copy.deepcopy(matching)))
        blocked = kyb_graph_110.analyse_kyb_graph(dict(copy.deepcopy(ex["input"]), requestedAssurance="proof_required"))
        self.assertValid(d["outputSchema"], blocked)

    def test_fraud_transaction_score_latency_and_blocked_match_the_contract(self):
        d, ex = load("fraud-graph-transaction-1.0.0.json"), load("fraud-graph-transaction-1.0.0-example.json")
        self.assertValid(d["inputSchema"], ex["input"])
        self.assertValid(d["outputSchema"], fgt.score_transaction(copy.deepcopy(ex["input"])))
        for edge in ex["input"]["edges"]:  # every payment, including an unseen payer
            if edge["kind"] == "payment":
                with self.subTest(payment=edge["id"]):
                    single = dict(copy.deepcopy(ex["input"]), transactionId=edge["id"])
                    self.assertValid(d["outputSchema"], fgt.score_transaction(single))
        blocked = fgt.score_transaction(dict(copy.deepcopy(ex["input"]), requestedAssurance="proof_required"))
        self.assertValid(d["outputSchema"], blocked)
        # As merged, the blocked score carries the kernel's version; the declaration says so rather than hide it.
        self.assertEqual((blocked["computationStatus"], blocked["modelVersion"]), ("blocked", "fraud-graph-1.0.0"))
        self.assertIn("reports modelVersion fraud-graph-1.0.0", json.dumps(d["limitations"]))
        entry, = d["additionalEntries"]
        self.assertEqual(entry["entry"], "gefi_quant.fraud_graph_transaction.measure_transaction_latency")
        config = latency_config(reps=1, warm=0)
        self.assertValid(entry["inputSchema"], config)
        self.assertValid(entry["outputSchema"], fgt.measure_transaction_latency(config))  # values never asserted
        self.assertValid(entry["outputSchema"],
                         fgt.measure_transaction_latency(dict(config, requestedAssurance="proof_required")))
        for code in ("NOT_A_PAYMENT", "UNKNOWN_TRANSACTION", "SCORE_MISMATCH", "COMPUTE_BOUND"):
            self.assertIn(code, d["errors"]["modelCodes"])
        self.assertNotIn("decisionCutoff", d["inputSchema"]["properties"])


if __name__ == "__main__":
    unittest.main()
