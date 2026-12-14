"""GF-M16 tax-residency-1.0.0 declaration held to its measured producer, registered matrix and hand arithmetic (#129).

Fictional jurisdictions AA/BB under hypothetical rule sets only: no real law, treaty, ruling or identity data. Not tax advice.
"""
from copy import deepcopy
import calendar
from datetime import date
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

import tax_residency_boundary_matrix as matrix
from gefi_quant.cash import NumericalError
from gefi_quant.tax_residency import VERSION, classify_tax_residency, evaluate_residency_cases

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "tax-residency-1.0.0"


def validator(schema):
    checked = Draft202012Validator(schema, format_checker=FormatChecker())
    checked.check_schema(schema)
    return checked


def canonical_sha(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


class TaxResidencyDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (validator(cls.declaration[k]) for k in ("inputSchema", "outputSchema"))
        (evaluation,) = cls.declaration["additionalEntries"]
        cls.eval_inputs, cls.eval_outputs = (validator(evaluation[k]) for k in ("inputSchema", "outputSchema"))
        errors = cls.declaration["errors"]
        cls.codes = set(errors["modelCodes"]) | set(errors["sharedCodes"])
        cls.registered = cls.declaration["evidence"]["registered"]
        cls.fixture = json.loads((PLATFORM / cls.registered["fixture"]["path"]).read_text())

    def valid(self, checker, value):
        return not list(checker.iter_errors(value))

    def refused(self, value, entry=classify_tax_residency):
        with self.assertRaises(NumericalError) as raised:
            entry(deepcopy(value))
        return raised.exception

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual((self.declaration["proof"], self.declaration["capability"], self.declaration["experimentId"],
                          self.declaration["modelDefinitionId"], self.declaration["issue"]),
                         ("unsupported_complete_workload", "deterministic", "GF-M16", "model-tax-residency-classifier", 129))
        self.assertEqual(self.declaration["producer"]["version"], VERSION)
        self.assertEqual(self.declaration["additionalEntries"][0]["entry"],
                         f"{evaluate_residency_cases.__module__}.{evaluate_residency_cases.__name__}")
        self.assertTrue(any("Not tax advice" in text for text in self.declaration["limitations"]))

    def test_producer_and_registered_matrix_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{classify_tax_residency.__module__}.{classify_tax_residency.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        registered = self.registered
        attempts = [item for a in registered["attempts"] for k, item in a.items() if isinstance(item, dict)]
        pinned = (producer, *producer["dependencies"], registered["protocol"], registered["fixture"], registered["runner"],
                  registered["recorder"], registered["report"], *attempts)
        for item in pinned:
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        # The qualifying receipt measured exactly the producer, closure, protocol, fixture and runner pinned here.
        receipt = json.loads((PLATFORM / registered["attempts"][0]["receipt"]["path"]).read_text())
        measured = receipt["sourceFilesSha256"]
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["fixture"],
                     registered["runner"], registered["recorder"]):
            if item["path"].endswith("__init__.py"):
                continue  # the package marker carries no code and was not listed by the receipt
            with self.subTest(measured=item["path"]):
                self.assertEqual(measured[f"platform/{item['path']}"], item["sha256"])
        protocol = json.loads((PLATFORM / registered["protocol"]["path"]).read_text())
        self.assertEqual((protocol["id"], protocol["issue"]), (registered["profile"], 129))
        self.assertIn(VERSION, protocol["producers"])
        self.assertEqual(matrix.VERSIONS["v1"], VERSION)

    def test_registered_outcomes_are_preserved_as_measured(self):
        qualifying, development = self.registered["attempts"]
        receipt = json.loads((PLATFORM / qualifying["receipt"]["path"]).read_text())
        result = json.loads((PLATFORM / qualifying["result"]["path"]).read_text())
        self.assertEqual((qualifying["stage"], qualifying["outcome"], qualifying["qualifyingEvidence"]),
                         ("qualifying", "passed", True))
        self.assertEqual((receipt["status"], result["status"]), (qualifying["outcome"], qualifying["outcome"]))
        self.assertEqual((receipt["sourceCommit"], receipt["protocolCommit"]),
                         (qualifying["sourceCommit"], qualifying["protocolCommit"]))
        self.assertEqual(receipt["reportCanonicalSha256"], canonical_sha(result))
        self.assertEqual((result["protocolSha256"], result["fixtureSha256"]),
                         (self.registered["protocol"]["sha256"], self.registered["fixture"]["sha256"]))
        self.assertEqual(result["counts"], self.registered["counts"])
        self.assertEqual((result["modelExperimentStatus"], result["reportability"]), ("not_run", "not_assessed"))
        provenance = json.loads((PLATFORM / development["provenance"]["path"]).read_text())
        self.assertEqual((development["stage"], development["outcome"], development["qualifyingEvidence"]),
                         ("development", provenance["status"], provenance["qualifyingEvidence"]))
        self.assertEqual(provenance["resultSha256"], development["result"]["sha256"])
        self.assertEqual((development["outcome"], development["qualifyingEvidence"]), ("passed", False))

    def test_dependencies_are_the_producer_import_closure(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"),
                                 str(PLATFORM / "services/quant-engine"), relative],
                                check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        self.assertEqual({d["path"] for d in producer["dependencies"]}, closure)

    def test_registered_matrix_conforms_or_is_a_declared_refusal(self):
        cases = self.fixture["cases"]
        self.assertEqual(len(cases), self.registered["counts"]["cases"])
        computed = refused = 0
        for case in cases:
            value = matrix.producer_input(case, "v1")
            with self.subTest(case=case["id"]):
                if "expectedError" in case:
                    refused += 1
                    error = self.refused(value)
                    self.assertEqual({"code": error.code, "field": error.field}, case["expectedError"])
                    self.assertIn(error.code, self.codes)
                    continue
                computed += 1
                self.assertTrue(self.valid(self.inputs, value))
                observed = classify_tax_residency(deepcopy(value))
                self.assertTrue(self.valid(self.outputs, observed))
                self.assertEqual(matrix.audit(case, "v1", observed), [])
        self.assertEqual((computed, refused), (self.registered["counts"]["computedCases"],
                                               self.registered["counts"]["expectedRejectedCases"]))

    def test_evaluation_entry_conforms_on_the_matrix_labels(self):
        groups = {}
        for case in self.fixture["cases"]:
            if "expected" in case:
                groups.setdefault(json.dumps(case["input"]["ruleSets"], sort_keys=True), []).append(case)
        agreed = total = 0
        for i, members in enumerate(groups.values()):
            call = {"ruleSets": members[0]["input"]["ruleSets"], "requestedAssurance": "none", "cases": [
                {"id": c["id"], "asOfDate": c["input"]["asOfDate"], "period": c["input"]["period"],
                 "ruleSetRef": c["input"]["ruleSetRef"], "facts": c["input"]["facts"],
                 "expected": {"outcome": c["expected"]["outcome"],
                              "residentJurisdiction": c["expected"]["residentJurisdiction"]}} for c in members]}
            with self.subTest(group=i):
                self.assertTrue(self.valid(self.eval_inputs, call))
                result = evaluate_residency_cases(deepcopy(call))
                self.assertTrue(self.valid(self.eval_outputs, result))
                agreed += sum(row["agrees"] for row in result["cases"])
                total += result["caseCount"]
        self.assertEqual((agreed, total), (27, 27))

    def test_example_reconciles_with_hand_arithmetic(self):
        value, expected = self.example["input"], self.example["output"]
        self.assertTrue(self.valid(self.inputs, value))
        self.assertTrue(self.valid(self.outputs, expected))
        self.assertEqual(classify_tax_residency(deepcopy(value)), expected)
        self.assertTrue(calendar.isleap(2028))
        months = [calendar.monthrange(2028, m)[1] for m in range(1, 13)]
        self.assertEqual(months[:6], [31, 29, 31, 30, 31, 30])
        aa = sum(months[:6]) + 1  # 1 January..30 June, plus the 1 July travel day
        bb = sum(months[6:])  # 1 July..31 December
        self.assertEqual((aa, bb, sum(months)), (183, 184, 366))
        span = lambda a, b: (date.fromisoformat(b) - date.fromisoformat(a)).days + 1
        self.assertEqual((span("2028-01-01", "2028-07-01"), span("2028-07-01", "2028-12-31")), (aa, bb))
        self.assertEqual(span("2028-01-01", "2028-12-31") - (aa + bb - 1), 0)  # one shared day, nothing unaccounted
        self.assertEqual([(t["step"], t.get("countedDays"), t["result"]) for t in expected["trace"]], [
            ("day_count:AA", 183, "met"), ("day_count:BB", 184, "met"),
            ("tie_breaker:permanent_home", None, "not_decisive"), ("tie_breaker:centre_of_vital_interests", None, "decided")])
        self.assertEqual((expected["outcome"], expected["residentJurisdiction"], expected["decisiveRule"],
                          expected["domesticResidence"], expected["periodDays"], expected["unaccountedDays"]),
                         ("resident", "BB", "tie_breaker:centre_of_vital_interests", ["AA", "BB"], 366, 0))
        self.assertEqual((expected["withheldFactIds"], expected["missingFacts"], expected["reportability"],
                          expected["notTaxAdvice"]), (["nationality"], [], "not_assessed", True))
        # One day fewer in AA misses its 183-day test, so AA is no longer a domestic residence.
        short = deepcopy(value); short["facts"]["presence"][0]["departure"] = "2028-06-30"
        short["facts"]["presence"][1]["arrival"] = "2028-07-01"
        self.assertEqual(classify_tax_residency(short)["decisiveRule"], "day_count:BB")

    def test_refusal_example_is_a_declared_producer_refusal(self):
        refusal = self.example["refusal"]
        self.assertTrue(self.valid(self.inputs, refusal["input"]))  # structurally valid: the version is unknown
        error = self.refused(refusal["input"])
        self.assertEqual({"errorCode": error.code, "field": error.field}, refusal["error"])
        self.assertEqual(error.code, "UNKNOWN_RULE_SET")
        self.assertIn(error.code, self.declaration["errors"]["modelCodes"])

    def test_proof_required_is_blocked_on_both_entries(self):
        value = deepcopy(self.example["input"]); value["requestedAssurance"] = "proof_required"
        evaluation = {"ruleSets": value["ruleSets"], "requestedAssurance": "proof_required", "cases": [
            {"id": "case-1", "asOfDate": value["asOfDate"], "period": value["period"], "ruleSetRef": value["ruleSetRef"],
             "facts": value["facts"], "expected": {"outcome": "resident", "residentJurisdiction": "BB"}}]}
        for entry, inputs, outputs, call in ((classify_tax_residency, self.inputs, self.outputs, value),
                                             (evaluate_residency_cases, self.eval_inputs, self.eval_outputs, evaluation)):
            with self.subTest(entry=entry.__name__):
                self.assertTrue(self.valid(inputs, call))
                result = entry(deepcopy(call))
                self.assertEqual((result["computationStatus"], result["code"], result["experimentStatus"]),
                                 ("blocked", "UNSUPPORTED_CAPABILITY", "not_run"))
                self.assertTrue(self.valid(outputs, result))

    def test_forged_outputs_fail_the_schema(self):
        good = self.example["output"]
        forgeries = []
        f = deepcopy(good); f["residentJurisdiction"] = None; forgeries.append(f)
        f = deepcopy(good); f["outcome"] = "insufficient_information"; forgeries.append(f)  # conclusion kept
        f = deepcopy(good); f["outcome"] = "dual_resident"; forgeries.append(f)
        f = deepcopy(good); f["decisiveRule"] = None; forgeries.append(f)
        f = deepcopy(good); f["reportability"] = "reportable"; forgeries.append(f)
        f = deepcopy(good); f["notTaxAdvice"] = False; forgeries.append(f)
        f = deepcopy(good); f["experimentStatus"] = "passed"; forgeries.append(f)
        f = deepcopy(good); f["missingFacts"] = [{"fact": "habitualAbode", "reason": "not_supplied"}]; forgeries.append(f)
        f = deepcopy(good); f["trace"][3]["result"] = "missing_fact"; forgeries.append(f)  # value and fact kept
        f = deepcopy(good); f["trace"][0]["countedDays"] = 182.5; forgeries.append(f)
        f = deepcopy(good); f["periodDays"] = 367; forgeries.append(f)
        f = deepcopy(good); f["ruleSet"]["declaration"] = "statutory text"; forgeries.append(f)
        for i, forged in enumerate(forgeries):
            with self.subTest(forgery=i):
                self.assertFalse(self.valid(self.outputs, forged))

    def test_structural_refusals_agree_between_schema_and_producer(self):
        cases = []
        v = deepcopy(self.example["input"]); v["ruleSets"][0]["jurisdictions"] = ["AA", "BB", "CC"]; cases.append(v)
        v = deepcopy(self.example["input"]); v["ruleSets"][0]["jurisdictions"] = ["AA", "AA"]; cases.append(v)
        v = deepcopy(self.example["input"]); v["ruleSets"][0]["dayCountTests"][0]["thresholdDays"] = 367; cases.append(v)
        v = deepcopy(self.example["input"]); v["ruleSets"][0]["partialDaysCount"] = "yes"; cases.append(v)
        v = deepcopy(self.example["input"]); v["ruleSets"][0]["tieBreakerOrder"] = ["nationality", "permanent_home",
            "centre_of_vital_interests", "habitual_abode", "mutual_agreement"]; cases.append(v)
        v = deepcopy(self.example["input"]); v["ruleSets"] = []; cases.append(v)
        v = deepcopy(self.example["input"]); v["facts"]["presence"][0]["arrival"] = "2028-02-30"; cases.append(v)
        v = deepcopy(self.example["input"]); del v["facts"]["presence"][0]["departure"]; cases.append(v)
        v = deepcopy(self.example["input"]); v["facts"]["permanentHome"]["value"] = ["AA", "AA"]; cases.append(v)
        v = deepcopy(self.example["input"]); v["facts"]["centreOfVitalInterests"]["value"] = ["BB"]; cases.append(v)
        v = deepcopy(self.example["input"]); v["asOfDate"] = None; cases.append(v)
        v = deepcopy(self.example["input"]); v["requestedAssurance"] = "partial"; cases.append(v)
        v = deepcopy(self.example["input"]); v["facts"]["residence"] = None; cases.append(v)
        for i, value in enumerate(cases):
            with self.subTest(case=i):
                self.assertFalse(self.valid(self.inputs, value))
                self.assertIn(self.refused(value).code, self.codes)

    def test_producer_only_refusals_map_to_declared_codes(self):
        expected = []
        v = deepcopy(self.example["input"]); v["asOfDate"] = "2019-12-31"
        expected.append((v, "RULE_SET_NOT_EFFECTIVE"))
        v = deepcopy(self.example["input"]); v["ruleSets"].append(deepcopy(v["ruleSets"][0]))
        expected.append((v, "DUPLICATE_RULE_SET"))
        v = deepcopy(self.example["input"]); v["ruleSets"][0]["effectiveTo"] = "2019-01-01"
        expected.append((v, "RULE_SET_DATES"))
        v = deepcopy(self.example["input"]); v["ruleSets"][0]["dayCountTests"][1]["jurisdiction"] = "AA"
        expected.append((v, "DAY_COUNT_TESTS"))
        v = deepcopy(self.example["input"]); v["period"]["end"] = "2029-01-01"  # 367 days
        expected.append((v, "PERIOD_RANGE"))
        v = deepcopy(self.example["input"]); v["facts"]["centreOfVitalInterests"]["value"] = "CC"
        expected.append((v, "INVALID_FACT_VALUE"))
        v = deepcopy(self.example["input"]); v["facts"]["permanentHome"]["id"] = "stay-aa"
        expected.append((v, "DUPLICATE_FACT_ID"))
        v = deepcopy(self.example["input"]); v["facts"]["presence"][0]["departure"] = "2027-12-31"
        expected.append((v, "STAY_DATES"))
        v = deepcopy(self.example["input"]); v["facts"]["presence"][1]["arrival"] = "2028-06-30"
        expected.append((v, "OVERLAPPING_STAYS"))
        v = deepcopy(self.example["input"]); v["ruleSets"][0]["dayCountTests"][0]["thresholdDays"] = 183.0
        expected.append((v, "INVALID_INTEGER"))
        for value, code in expected:
            with self.subTest(code=code):
                self.assertTrue(self.valid(self.inputs, value))
                self.assertEqual(self.refused(value).code, code)
                self.assertIn(code, self.codes)


if __name__ == "__main__":
    unittest.main()
