"""GF-M15 kyb-graph-1.0.0 declaration held to its measured producer, registered study and hand arithmetic (#128).

Fictional synthetic records only: no real company, person, registry identifier or jurisdiction ruling.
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

import gfm15_kyb_experiment as experiment
import synthetic_kyb_graph_dgp as dgp
from gefi_quant.cash import NumericalError
from gefi_quant.kyb_graph import VERSION, analyse_kyb_graph, evaluate_entity_matching

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "kyb-graph-1.0.0"


def fraction(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


def validator(schema):
    checked = Draft202012Validator(schema, format_checker=FormatChecker())
    checked.check_schema(schema)
    return checked


class KybGraphDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (validator(cls.declaration[k]) for k in ("inputSchema", "outputSchema"))
        (evaluation,) = cls.declaration["additionalEntries"]
        cls.eval_inputs, cls.eval_outputs = (validator(evaluation[k]) for k in ("inputSchema", "outputSchema"))
        errors = cls.declaration["errors"]
        cls.codes = set(errors["modelCodes"]) | set(errors["sharedCodes"])

    def valid(self, checker, value):
        return not list(checker.iter_errors(value))

    def refused(self, value, entry=analyse_kyb_graph):
        with self.assertRaises(NumericalError) as raised:
            entry(deepcopy(value))
        return raised.exception

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual((self.declaration["proof"], self.declaration["capability"], self.declaration["experimentId"],
                          self.declaration["modelDefinitionId"], self.declaration["issue"]),
                         ("unsupported_complete_workload", "deterministic", "GF-M15", "model-kyb-graph", 128))
        self.assertEqual(self.declaration["producer"]["version"], VERSION)
        self.assertEqual(self.declaration["additionalEntries"][0]["entry"],
                         f"{evaluate_entity_matching.__module__}.{evaluate_entity_matching.__name__}")

    def test_producer_and_registered_study_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{analyse_kyb_graph.__module__}.{analyse_kyb_graph.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        registered = self.declaration["evidence"]["registered"]
        pinned = (producer, *producer["dependencies"], registered["protocol"], registered["runner"],
                  registered["generator"], registered["report"], *registered["attempts"])
        for item in pinned:
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        protocol = json.loads((PLATFORM / registered["protocol"]["path"]).read_text())
        self.assertEqual(experiment.sha256(experiment.canonical(protocol)), registered["protocolCanonicalSha256"])
        self.assertEqual((protocol["id"], protocol["version"], protocol["experimentId"], protocol["issue"]),
                         (registered["profile"], registered["version"], "GF-M15", 128))
        self.assertEqual(protocol["engine"]["modules"], {producer["module"]: producer["version"]})

    def test_registered_outcomes_are_preserved_as_measured(self):
        producer = self.declaration["producer"]
        registered = self.declaration["evidence"]["registered"]
        self.assertEqual([a["stage"] for a in registered["attempts"]], ["final", "development"])
        for declared in registered["attempts"]:
            with self.subTest(stage=declared["stage"]):
                retained = json.loads((PLATFORM / declared["path"]).read_text())
                # The study measured exactly these producer bytes and protocol, and its outcome is copied, not restated.
                self.assertEqual(retained["producerSha256"], {producer["module"]: producer["sha256"]})
                self.assertEqual(retained["producerVersions"], {producer["module"]: producer["version"]})
                self.assertEqual(retained["protocolSha256"], registered["protocolCanonicalSha256"])
                self.assertEqual((retained["stage"], retained["seed"], retained["attempt"]),
                                 (declared["stage"], declared["seed"], declared["attempt"]))
                self.assertEqual(retained["contract"]["states"]["computation"], declared["outcome"])
                self.assertEqual(retained["selection"]["chosenMergeThreshold"], declared["chosenMergeThreshold"])
                self.assertEqual(retained["datasetSha256"]["holdout"], declared["holdoutDatasetSha256"])
                self.assertEqual(retained["notComputed"], registered["notComputed"])
                self.assertFalse(retained["treeDirty"])
        self.assertEqual([a["outcome"] for a in registered["attempts"]], ["passed", "passed"])

    def test_dependencies_are_the_producer_import_closure(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"),
                                 str(PLATFORM / "services/quant-engine"), relative],
                                check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        self.assertEqual({d["path"] for d in producer["dependencies"]}, closure)

    def test_registered_holdout_conforms_to_both_entries(self):
        registered = self.declaration["evidence"]["registered"]
        final = registered["attempts"][0]
        protocol = json.loads((PLATFORM / registered["protocol"]["path"]).read_text())
        part = protocol["partitions"]["holdout"]
        population = dgp.population(part["prefix"], final["seed"], part["cases"], part["informationCutoff"])
        # Regenerated from the registered seed, the holdout is byte-identical to the population the study scored.
        self.assertEqual(experiment.sha256(experiment.canonical(population["cases"])), final["holdoutDatasetSha256"])
        self.assertEqual(len(population["cases"]), 160)
        coverage = set()
        cutoff, merge = part["informationCutoff"], final["chosenMergeThreshold"]
        for case in population["cases"]:
            with self.subTest(subject=case["subject"]):
                analyse = experiment.analyse_input(protocol, case, cutoff, merge)
                self.assertTrue(self.valid(self.inputs, analyse))
                result = analyse_kyb_graph(deepcopy(analyse))
                self.assertTrue(self.valid(self.outputs, result))
                coverage.add(result["coverageStatus"])
                matching = experiment.eval_input(protocol, case, cutoff, merge)
                self.assertTrue(self.valid(self.eval_inputs, matching))
                self.assertTrue(self.valid(self.eval_outputs, evaluate_entity_matching(deepcopy(matching))))
        # Every declared coverage state occurs in the registered population.
        self.assertEqual(coverage, set(self.declaration["outputSchema"]["oneOf"][0]["properties"]["coverageStatus"]["enum"]))

    def test_example_reconciles_with_hand_arithmetic(self):
        value, expected = self.example["input"], self.example["output"]
        self.assertTrue(self.valid(self.inputs, value))
        self.assertTrue(self.valid(self.outputs, expected))
        self.assertEqual(analyse_kyb_graph(deepcopy(value)), expected)
        # Review band: {hold, co} against {hold, co, partners} scores 2/3, inside [1/2, 4/5): kept apart.
        review = [c for c in expected["matchCandidates"] if c["decision"] == "review"]
        self.assertEqual([(c["recordA"], c["recordB"], fraction(c["score"]), c["mergeOutcome"]) for c in review],
                         [("r-hold", "r-hold-p", Fraction(2, 3), "not_merged")])
        # "100-1" and "1001" in one registry normalise to the same identifier: one subject entity.
        subject = next(e for e in expected["entities"] if e["entityId"] == expected["subjectEntityId"])
        self.assertEqual((subject["memberRecordIds"], subject["identifiers"]),
                         (["r-sub-a", "r-sub-b"], [{"registry": "reg-xa", "registryId": "1001"}]))
        # Two consistent filings of 0.6 into the merged subject become one edge carrying both evidence ids.
        hold = next(e for e in expected["consolidatedEdges"] if e["owner"] == "r-hold")
        self.assertEqual((hold["evidenceEdgeIds"], fraction(hold["share"])), (["e1", "e6"], Fraction(3, 5)))
        hold_share, ann_hold, bo_direct = Fraction(3, 5), Fraction(1, 2), Fraction(2, 5)
        effective = {"r-hold": hold_share, "r-ann": ann_hold * hold_share, "r-bo": bo_direct}
        self.assertEqual({o["entityId"]: fraction(o["effectiveOwnership"]) for o in expected["owners"]}, effective)
        self.assertEqual(effective["r-ann"], Fraction(3, 10))
        exposure = 1 - effective["r-ann"] - effective["r-bo"]
        self.assertEqual(exposure, (1 - ann_hold) * hold_share)  # conservation: 3/10 both ways
        self.assertEqual(fraction(expected["unresolvedExposureShare"]), Fraction(3, 10))
        self.assertEqual(expected["coverageStatus"], "incomplete_unattributed")
        threshold = Fraction(1, 4)
        self.assertEqual({b["entityId"]: b["flag"] for b in expected["beneficialOwners"]},
                         {p: "meets_threshold" if effective[p] >= threshold else "below_threshold"
                          for p in ("r-ann", "r-bo")})
        self.assertEqual(expected["beneficialOwnerOutcome"], "identified_coverage_incomplete")
        self.assertEqual(expected["withheld"], {"records": ["r-late"], "edges": [
            {"edgeId": "e5", "reason": "observed_after_cutoff"}], "recordCount": 1, "edgeCount": 1})
        self.assertEqual([(c["edgeId"], c["controller"], c["controlled"]) for c in expected["controlIndicators"]],
                         [("e4", "r-ann", "r-sub-a")])
        # 2026-06-30 minus 2026-02-01 = 27 + 31 + 30 + 31 + 30 days; minus 2026-03-01 = 30 + 30 + 31 + 30.
        self.assertEqual({f["sourceId"]: (f["oldestAgeDays"], f["newestAgeDays"]) for f in expected["sourceFreshness"]},
                         {"src-reg": (149, 121), "src-onboard": (90, 90), "src-filing": (46, 46)})

    def test_refusal_example_is_a_declared_producer_refusal(self):
        refusal = self.example["refusal"]
        self.assertTrue(self.valid(self.inputs, refusal["input"]))  # structurally valid: the date order is a model rule
        error = self.refused(refusal["input"])
        self.assertEqual({"errorCode": error.code, "field": error.field}, refusal["error"])
        self.assertEqual(error.code, "POLICY_NOT_EFFECTIVE")
        self.assertIn(error.code, self.declaration["errors"]["modelCodes"])

    def test_proof_required_is_blocked_on_both_entries(self):
        value = deepcopy(self.example["input"]); value["requestedAssurance"] = "proof_required"
        labels = [{"recordId": r["id"], "entityLabel": r["id"], "labelledDate": "2026-06-01"} for r in value["records"]]
        matching = {k: value[k] for k in ("informationCutoff", "matchRules", "records", "requestedAssurance")}
        matching["labels"] = labels
        for entry, inputs, outputs, call in ((analyse_kyb_graph, self.inputs, self.outputs, value),
                                             (evaluate_entity_matching, self.eval_inputs, self.eval_outputs, matching)):
            with self.subTest(entry=entry.__name__):
                self.assertTrue(self.valid(inputs, call))
                result = entry(deepcopy(call))
                self.assertEqual((result["computationStatus"], result["code"], result["experimentStatus"]),
                                 ("blocked", "UNSUPPORTED_CAPABILITY", "not_run"))
                self.assertTrue(self.valid(outputs, result))

    def test_forged_outputs_fail_the_schema(self):
        good = self.example["output"]
        forgeries = []
        f = deepcopy(good); f["coverageStatus"] = "complete"; forgeries.append(f)  # exposure 3/10 is not clean
        f = deepcopy(good); f["unresolvedExposureShare"] = {"numerator": "0", "denominator": "1"}; forgeries.append(f)
        f = deepcopy(good); f["unresolvedExposureShare"] = None; forgeries.append(f)
        f = deepcopy(good); f["beneficialOwnerOutcome"] = "identified"; forgeries.append(f)
        f = deepcopy(good); f["owners"][0]["status"] = "cycle_detected"; forgeries.append(f)  # number kept
        f = deepcopy(good); f["beneficialOwners"][0]["flag"] = "undetermined"; forgeries.append(f)
        f = deepcopy(good); f["consolidatedEdges"][0]["status"] = "conflicting_evidence"; forgeries.append(f)
        f = deepcopy(good); f["experimentStatus"] = "passed"; forgeries.append(f)
        f = deepcopy(good); f["assurance"] = "proved"; forgeries.append(f)
        f = deepcopy(good); f["owners"][0]["effectiveOwnership"] = {"numerator": "0.3", "denominator": "1"}; forgeries.append(f)
        f = deepcopy(good); f["coverageStatus"] = "cycle_detected"; f["unresolvedExposureShare"] = None
        f["beneficialOwnerOutcome"] = "undetermined"; forgeries.append(f)  # no cycle listed
        f = deepcopy(good); f["notClaimed"] = "verified"; forgeries.append(f)
        for i, forged in enumerate(forgeries):
            with self.subTest(forgery=i):
                self.assertFalse(self.valid(self.outputs, forged))

    def test_structural_refusals_agree_between_schema_and_producer(self):
        cases = []
        v = deepcopy(self.example["input"]); v["records"][4]["type"] = "trust"; cases.append(v)
        v = deepcopy(self.example["input"]); v["records"][3]["registry"] = "reg-xa"; cases.append(v)  # id missing
        v = deepcopy(self.example["input"]); v["ownershipEdges"][0]["share"] = "1.5"; cases.append(v)
        v = deepcopy(self.example["input"]); v["ownershipEdges"][0]["share"] = "0"; cases.append(v)
        v = deepcopy(self.example["input"]); v["ownershipEdges"][3]["share"] = "0.1"; cases.append(v)  # control share
        v = deepcopy(self.example["input"]); v["ownershipEdges"][0]["kind"] = "voting"; cases.append(v)
        v = deepcopy(self.example["input"]); v["matchRules"]["legalFormTokens"] = ["ltd", "ltd"]; cases.append(v)
        v = deepcopy(self.example["input"]); v["matchRules"]["legalFormTokens"] = ["Ltd"]; cases.append(v)
        v = deepcopy(self.example["input"]); v["beneficialOwnerPolicy"]["threshold"] = "0"; cases.append(v)
        v = deepcopy(self.example["input"]); v["informationCutoff"] = "2026-02-30"; cases.append(v)
        v = deepcopy(self.example["input"]); v["records"] = []; cases.append(v)
        v = deepcopy(self.example["input"]); v["subject"] = "r sub a"; cases.append(v)
        v = deepcopy(self.example["input"]); v["requestedAssurance"] = "partial"; cases.append(v)
        v = deepcopy(self.example["input"]); del v["ownershipEdges"]; cases.append(v)
        for i, value in enumerate(cases):
            with self.subTest(case=i):
                self.assertFalse(self.valid(self.inputs, value))
                self.assertIn(self.refused(value).code, self.codes)

    def test_producer_only_refusals_map_to_declared_codes(self):
        expected = []
        v = deepcopy(self.example["input"]); v["matchRules"]["reviewThreshold"] = "0.9"
        expected.append((v, "THRESHOLD_ORDER"))
        v = deepcopy(self.example["input"]); v["records"][1]["id"] = "r-sub-a"
        expected.append((v, "DUPLICATE_RECORD_ID"))
        v = deepcopy(self.example["input"]); v["ownershipEdges"][1]["id"] = "e1"
        expected.append((v, "DUPLICATE_EDGE_ID"))
        v = deepcopy(self.example["input"]); v["ownershipEdges"][0]["owner"] = "r-missing"
        expected.append((v, "UNKNOWN_RECORD"))
        v = deepcopy(self.example["input"]); v["ownershipEdges"][0]["owned"] = "r-hold"
        expected.append((v, "SELF_EDGE"))
        v = deepcopy(self.example["input"]); v["ownershipEdges"][1]["owned"] = "r-ann"
        expected.append((v, "PERSON_OWNED"))
        v = deepcopy(self.example["input"]); v["subject"] = "r-late"
        expected.append((v, "SUBJECT_NOT_CURRENT"))
        v = deepcopy(self.example["input"]); v["subject"] = "r-bo"
        expected.append((v, "SUBJECT_TYPE"))
        v = deepcopy(self.example["input"]); v["records"][0]["name"] = "?!"  # no alphanumeric token
        expected.append((v, "INVALID_NAME"))
        v = deepcopy(self.example["input"]); v["records"][0]["registryId"] = "--"
        expected.append((v, "INVALID_IDENTIFIER"))
        v = deepcopy(self.example["input"]); v["informationCutoff"] = "2026-01-15"  # policy effective, no record yet
        expected.append((v, "NO_CURRENT_RECORDS"))
        for value, code in expected:
            with self.subTest(code=code):
                self.assertTrue(self.valid(self.inputs, value))
                self.assertEqual(self.refused(value).code, code)
                self.assertIn(code, self.declaration["errors"]["modelCodes"])


if __name__ == "__main__":
    unittest.main()
