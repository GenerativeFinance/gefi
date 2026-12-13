"""GF-M84 basel-rwa-1.0.0 declaration held to its admitted producer, frozen study and hand arithmetic (#196).

Synthetic books and fictional or illustrative rule packs only: arithmetic conformance, not regulatory acceptance.
"""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
import math
from pathlib import Path
from statistics import NormalDist
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.basel_rwa import VERSION, basel_rwa
from gefi_quant.cash import NumericalError

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "basel-rwa-1.0.0"
TOLERANCE = 1e-12  # the registered GF-M84 float tolerance (irb-risk-weight-deviation-max)


def select(value, path):
    for part in path.split("."):
        value = value[int(part)] if isinstance(value, list) else value[part]
    return value


def fraction(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


def irb_weight(pd, lgd, maturity, scaling):
    """BCBS corporate ASRF risk weight recomputed outside the engine (GF-M84 criterion method)."""
    n = NormalDist()
    w = (1 - math.exp(-50 * pd)) / (1 - math.exp(-50))
    r = 0.12 * w + 0.24 * (1 - w)
    b = (0.11852 - 0.05478 * math.log(pd)) ** 2
    k = lgd * n.cdf((n.inv_cdf(pd) + math.sqrt(r) * n.inv_cdf(0.999)) / math.sqrt(1 - r)) - pd * lgd
    return k * (1 + (maturity - 2.5) * b) / (1 - 1.5 * b) * 12.5 * scaling


def same(observed, expected):
    """Exact equality, except IRB floats within the registered tolerance."""
    if isinstance(expected, float):
        return isinstance(observed, float) and math.isclose(observed, expected, rel_tol=0, abs_tol=TOLERANCE)
    if isinstance(expected, dict):
        return isinstance(observed, dict) and observed.keys() == expected.keys() and all(same(observed[k], expected[k]) for k in expected)
    if isinstance(expected, list):
        return isinstance(observed, list) and len(observed) == len(expected) and all(map(same, observed, expected))
    return observed == expected


class BaselRwaDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[k], format_checker=FormatChecker())
                                   for k in ("inputSchema", "outputSchema"))
        for checker in (cls.inputs, cls.outputs):
            checker.check_schema(checker.schema)
        errors = cls.declaration["errors"]
        cls.codes = set(errors["modelCodes"]) | set(errors["sharedCodes"])
        cls.registered = cls.declaration["evidence"]["registered"]
        cls.study = json.loads((PLATFORM / cls.registered["inputs"]["path"]).read_text())
        cls.observed = json.loads((PLATFORM / cls.registered["observations"]["path"]).read_text())
        cls.protocol = json.loads((PLATFORM / cls.registered["protocol"]["path"]).read_text())

    def valid(self, checker, value):
        return not list(checker.iter_errors(value))

    def refused(self, value):
        with self.assertRaises(NumericalError) as raised:
            basel_rwa(deepcopy(value))
        return raised.exception

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual((self.declaration["proof"], self.declaration["capability"], self.declaration["experimentId"],
                          self.declaration["modelDefinitionId"], self.declaration["issue"]),
                         ("unsupported_complete_workload", "deterministic", "GF-M84", "model-basel-rwa-capital-calculator", 196))
        self.assertEqual(self.declaration["producer"]["version"], VERSION)
        # No regulatory acceptance is implied anywhere in the declaration's own claims.
        text = json.dumps({k: self.declaration[k] for k in ("permittedUse", "limitations", "evidence")}).lower()
        for phrase in ("not regulatory reporting", "no regulatory compliance", "rule_pack_supplied_not_reviewed"):
            self.assertIn(phrase, text)

    def test_producer_protocol_and_frozen_study_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{basel_rwa.__module__}.{basel_rwa.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        registered = self.registered
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"], registered["observations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        # The frozen study measured exactly these producer bytes.
        self.assertEqual(self.observed["moduleSha256"], producer["sha256"])
        protocol = self.protocol
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"], protocol["issue"]),
                         (self.declaration["experimentId"], self.declaration["modelDefinitionId"], producer["module"], 196))
        self.assertEqual((protocol["population"]["study"], protocol["population"]["inputSha256"]),
                         (registered["profile"], registered["inputs"]["sha256"]))
        self.assertEqual(protocol["population"]["caseIds"], [c["id"] for c in self.study["cases"]])
        # Admission binds the version through the reference plan: the declaration must be its admitted_version.
        plan = next(p for p in json.loads((PLATFORM / "ci/financial-owner-reference-plans.json").read_text())
                    if p["id"] == registered["profile"])
        self.assertEqual((plan["unitBinding"]["algorithmVersion"], plan["producer"], plan["modelDefinitionId"],
                          plan["fixtureSha256"], plan["archivedObservationsSha256"]),
                         (producer["version"], producer["entry"], self.declaration["modelDefinitionId"],
                          registered["inputs"]["sha256"], registered["observations"]["sha256"]))

    def test_registered_outcome_is_preserved_as_measured(self):
        self.assertEqual((self.observed["status"], self.registered["experimentStatus"]), ("passed", "passed"))
        self.assertEqual(self.observed["experimentStatus"], "not_run")  # per call, separate from the registered outcome
        checks = sum(len(c["checks"]) for c in self.study["cases"])
        criterion = next(c for c in self.protocol["criteria"] if c["id"] == "reference-check-agreement")
        self.assertEqual((checks, self.registered["referenceChecks"], criterion["threshold"]), (25, 25, 25))
        self.assertEqual((len(self.observed["cases"]), self.registered["cases"]), (8, 8))
        self.assertTrue(all(c["inputUnchanged"] for c in self.observed["cases"]))

    def test_dependencies_are_the_producer_import_closure(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"),
                                 str(PLATFORM / "services/quant-engine"), relative],
                                check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        self.assertEqual({d["path"] for d in producer["dependencies"]}, closure)

    def test_frozen_cases_replay_conform_and_meet_every_hand_check(self):
        observed = {c["id"]: c["observed"] for c in self.observed["cases"]}
        passed_checks = 0
        for case in self.study["cases"]:
            with self.subTest(case=case["id"]):
                self.assertTrue(self.valid(self.inputs, case["input"]))
                before = deepcopy(case["input"])
                expected = observed[case["id"]]
                if "errorCode" in expected:
                    error = self.refused(case["input"])
                    self.assertEqual({"errorCode": error.code, "field": error.field}, expected)
                    self.assertIn(error.code, self.declaration["errors"]["modelCodes"])
                    continue
                result = basel_rwa(case["input"])
                self.assertEqual(case["input"], before)
                self.assertTrue(same(result, expected))
                self.assertTrue(self.valid(self.outputs, result))
                for check in case["checks"]:
                    value = select(result, check["path"])
                    if "absoluteTolerance" in check:
                        self.assertLessEqual(abs(value - check["expected"]), check["absoluteTolerance"])
                    else:
                        self.assertEqual(value, check["expected"])
                    passed_checks += 1
                pack = case["input"]["rulePack"]["irbFoundationCorporate"]
                for row in (r for r in result.get("exposures", []) if r["approach"] == "irb_foundation"):
                    w = irb_weight(float(fraction(row["pdUsed"])), float(pack["lgdSeniorUnsecured"]),
                                   float(pack["maturityYears"]), float(pack["scalingFactor"]))
                    self.assertLessEqual(abs(row["riskWeightFloat"] - w), TOLERANCE)
        # Every hand check of the cases with an output holds (the error case carries no output checks).
        with_output = [c for c in self.study["cases"] if "errorCode" not in observed[c["id"]]]
        self.assertEqual(passed_checks, sum(len(c["checks"]) for c in with_output))

    def test_registered_rejection_controls_return_their_codes(self):
        base = next(c["input"] for c in self.study["cases"] if c["id"] == "reference-sa-crm-firb")
        controls = self.protocol["population"]["perturbationGrid"]["rejectionControls"]
        changed = []
        v = deepcopy(base); v["reportingDate"] = "2025-12-31"; changed.append((v, True))
        v = deepcopy(base); del v["rulePack"]["ccf"]["commitment_other"]; changed.append((v, True))
        v = deepcopy(base); del v["rulePack"]["irbFoundationCorporate"]["pdFloor"]; changed.append((v, False))
        for (value, schema_valid), control in zip(changed, controls):
            with self.subTest(code=control["expectedErrorCode"]):
                self.assertEqual(self.valid(self.inputs, value), schema_valid)
                error = self.refused(value)
                self.assertEqual(error.code, control["expectedErrorCode"])
                self.assertIn(error.code, self.codes)

    def test_example_reconciles_with_hand_arithmetic(self):
        value, expected = self.example["input"], self.example["output"]
        self.assertTrue(self.valid(self.inputs, value))
        self.assertTrue(self.valid(self.outputs, expected))
        self.assertEqual(basel_rwa(deepcopy(value)), expected)
        F = Fraction
        ead_bbb = 1_000_000 + F("0.4") * 250_000
        exposure_bbb = ead_bbb - 200_000 * (1 - F(0) - F("0.08"))
        rwa_exact = {
            "corp-bbb": F("0.75") * exposure_bbb,
            "corp-guaranteed": 250_000 * F("0.3") + (400_000 - 250_000) * 1,
            "mortgage-81": F("0.4") * 300_000,  # 0.81 > 0.8, so the 0.9 band
            "retail-tie": F("0.75") * 334,
        }
        self.assertEqual((ead_bbb, exposure_bbb), (1_100_000, 916_000))
        self.assertEqual(rwa_exact["retail-tie"], F(501, 2))
        posted = {k: round(v) for k, v in rwa_exact.items()}  # Python round is half-even: 250.5 -> 250
        self.assertEqual(posted, {"corp-bbb": 687_000, "corp-guaranteed": 225_000, "mortgage-81": 120_000, "retail-tie": 250})
        rows = {r["id"]: r for r in expected["exposures"]}
        for key, exact in rwa_exact.items():
            self.assertEqual((fraction(rows[key]["rwaExact"]), int(rows[key]["rwaMinor"])), (exact, posted[key]))
        total = sum(posted.values())
        self.assertEqual((total, expected["totalRwaMinor"], expected["allocationResidualMinor"]), (1_032_250, "1032250", "0"))
        self.assertEqual(expected["rwaByClassMinor"], {"corporate": "912000", "residential_mortgage": "120000",
                                                       "retail_regulatory": "250"})
        cet1 = 120_000 - 20_000
        capital = {"cet1": cet1, "tier1": cet1 + 10_000, "total": cet1 + 10_000 + 15_000}
        minimums = {"cet1": F("0.045"), "tier1": F("0.06"), "total": F("0.08")}
        for name, amount in capital.items():
            ratio = expected["capitalRatios"][name]
            self.assertEqual((fraction(ratio["ratio"]), ratio["meetsMinimum"]), (F(amount, total), F(amount, total) >= minimums[name]))
        self.assertEqual(fraction(expected["capitalRatios"]["cet1"]["ratio"]), F(400, 4129))
        refs = expected["sourceReferences"]
        self.assertEqual((refs["missing"], fraction(refs["completeness"]), len(refs["rulesUsed"])), (["fxHaircut"], F(9, 10), 10))
        self.assertNotIn("fxHaircut", refs["citations"])
        self.assertEqual((expected["regulatoryStatus"], expected["approachAuthorisations"]), ("rule_pack_supplied_not_reviewed", []))

    def test_refusal_example_is_a_declared_producer_refusal(self):
        refusal = self.example["refusal"]
        self.assertTrue(self.valid(self.inputs, refusal["input"]))  # structurally valid: effectiveUntil is exclusive
        error = self.refused(refusal["input"])
        self.assertEqual({"errorCode": error.code, "field": error.field}, refusal["error"])
        self.assertEqual(error.code, "RULE_PACK_NOT_EFFECTIVE")
        day_before = deepcopy(refusal["input"]); day_before["reportingDate"] = "2026-12-31"
        self.assertEqual(basel_rwa(day_before)["computationStatus"], "computed")

    def test_proof_required_is_blocked(self):
        value = deepcopy(self.example["input"]); value["requestedAssurance"] = "proof_required"
        self.assertTrue(self.valid(self.inputs, value))
        result = basel_rwa(value)
        self.assertEqual((result["computationStatus"], result["code"], result["experimentStatus"]),
                         ("blocked", "UNSUPPORTED_CAPABILITY", "not_run"))
        self.assertTrue(self.valid(self.outputs, result))

    def test_unresolved_classification_never_becomes_a_ratio(self):
        value = deepcopy(self.example["input"]); value["exposures"][0]["grade"] = "CCC"
        result = basel_rwa(value)
        self.assertTrue(self.valid(self.outputs, result))
        self.assertEqual((result["computationStatus"], result["unresolvedClassifications"][0]["reason"]),
                         ("incomplete_unresolved_classifications", "grade_not_in_rule_pack"))
        forged = deepcopy(result); forged["capitalRatios"] = self.example["output"]["capitalRatios"]
        self.assertFalse(self.valid(self.outputs, forged))
        forged = deepcopy(result); forged["computationStatus"] = "computed"
        self.assertFalse(self.valid(self.outputs, forged))

    def test_forged_outputs_fail_the_schema(self):
        good = self.example["output"]
        forgeries = []
        f = deepcopy(good); f["regulatoryStatus"] = "approved"; forgeries.append(f)
        f = deepcopy(good); f["comparativeScenarios"] = "regulatory_stress"; forgeries.append(f)
        f = deepcopy(good); f["allocationResidualMinor"] = "1"; forgeries.append(f)
        f = deepcopy(good); f["experimentStatus"] = "passed"; forgeries.append(f)
        f = deepcopy(good); f["assurance"] = "proved"; forgeries.append(f)
        f = deepcopy(good); f["exposures"][3]["rwaMinor"] = "250.5"; forgeries.append(f)
        f = deepcopy(good); f["exposures"][0]["approach"] = "irb_advanced"; forgeries.append(f)
        f = deepcopy(good); f["capitalRatios"]["cet1"]["status"] = "unavailable"; forgeries.append(f)
        f = deepcopy(good); f["capitalRatios"]["cet1"] = {"status": "unavailable", "reason": "unresolved_classifications"}; forgeries.append(f)
        f = deepcopy(good); f["approachAuthorisations"] = ["irb_advanced:retail_regulatory"]; forgeries.append(f)
        f = deepcopy(good); f["rulePack"]["sha256"] = "not-a-digest"; forgeries.append(f)
        f = deepcopy(good); f["unresolvedClassifications"] = [{"exposureId": "x", "exposureClass": "corporate",
                                                               "reason": "grade_not_in_rule_pack"}]; forgeries.append(f)
        for i, forged in enumerate(forgeries):
            with self.subTest(forgery=i):
                self.assertFalse(self.valid(self.outputs, forged))

    def test_structural_refusals_agree_between_schema_and_producer(self):
        cases = []
        v = deepcopy(self.example["input"]); v["currency"] = "eur"; cases.append(v)
        v = deepcopy(self.example["input"]); v["minorDigits"] = 7; cases.append(v)
        v = deepcopy(self.example["input"]); v["reportingDate"] = "2026-02-30"; cases.append(v)
        v = deepcopy(self.example["input"]); v["rulePack"]["fxHaircut"] = "1.2"; cases.append(v)
        v = deepcopy(self.example["input"]); v["rulePack"]["saRiskWeights"]["corporate"]["BBB"] = "6"; cases.append(v)
        v = deepcopy(self.example["input"]); v["rulePack"]["saRiskWeights"]["equity"] = {"listed": "2.5"}; cases.append(v)
        v = deepcopy(self.example["input"]); v["rulePack"]["saRiskWeights"]["bank"] = {}; cases.append(v)
        v = deepcopy(self.example["input"]); v["rulePack"]["ltvBands"][-1]["maxLtv"] = "1"; cases.append(v)  # no open band
        v = deepcopy(self.example["input"]); v["approvals"] = [{"approach": "irb_advanced", "exposureClass": "corporate",
                                                                "approvalId": "x"}]; cases.append(v)
        v = deepcopy(self.example["input"]); v["exposures"] = []; cases.append(v)
        v = deepcopy(self.example["input"]); v["exposures"][0]["exposureClass"] = "equity"; cases.append(v)
        v = deepcopy(self.example["input"]); v["exposures"][0]["onBalanceMinor"] = "-1"; cases.append(v)
        v = deepcopy(self.example["input"]); v["exposures"][0]["pd"] = "0.01"; cases.append(v)  # SA with a PD
        v = deepcopy(self.example["input"]); v["exposures"][0]["ltv"] = "0.5"; cases.append(v)  # LTV on a corporate
        v = deepcopy(self.example["input"]); v["exposures"][0]["collateral"][0]["currencyMismatch"] = "yes"; cases.append(v)
        v = deepcopy(self.example["input"]); v["exposures"][1]["guarantee"]["guarantorClass"] = "retail_regulatory"; cases.append(v)
        v = deepcopy(self.example["input"]); v["capital"]["at1Minor"] = 10000; cases.append(v)
        v = deepcopy(self.example["input"]); v["capital"]["leverage"] = "0"; cases.append(v)
        v = deepcopy(self.example["input"]); v["rulePack"]["references"]["ltvBands"] = ""; cases.append(v)
        irb = {"id": "corp-irb", "exposureClass": "corporate", "approach": "irb_foundation", "grade": None, "ltv": None,
               "defaulted": False, "onBalanceMinor": "1000", "offBalance": [], "collateral": [], "guarantee": None, "pd": "0.01"}
        approved = [{"approach": "irb_foundation", "exposureClass": "corporate", "approvalId": "fictional-approval"}]
        v = deepcopy(self.example["input"]); v["approvals"] = approved
        v["exposures"].append({**deepcopy(irb), "collateral": [{"type": "cash", "valueMinor": "1", "currencyMismatch": False}]})
        cases.append(v)
        v = deepcopy(self.example["input"]); v["approvals"] = approved; v["exposures"].append({**deepcopy(irb), "pd": "1"})
        cases.append(v)
        for i, value in enumerate(cases):
            with self.subTest(case=i):
                self.assertFalse(self.valid(self.inputs, value))
                self.assertIn(self.refused(value).code, self.codes)

    def test_producer_only_refusals_map_to_declared_codes(self):
        irb = {"id": "corp-irb", "exposureClass": "corporate", "approach": "irb_foundation", "grade": None, "ltv": None,
               "defaulted": False, "onBalanceMinor": "1000", "offBalance": [], "collateral": [], "guarantee": None, "pd": "0.01"}
        expected = []
        v = deepcopy(self.example["input"]); v["reportingDate"] = "2025-12-31"
        expected.append((v, "RULE_PACK_NOT_EFFECTIVE"))
        v = deepcopy(self.example["input"]); v["exposures"].append(deepcopy(irb))
        expected.append((v, "APPROACH_NOT_AUTHORISED"))
        v = deepcopy(self.example["input"]); v["exposures"][1]["id"] = "corp-bbb"
        expected.append((v, "DUPLICATE_EXPOSURE"))
        v = deepcopy(self.example["input"]); v["exposures"][0]["offBalance"][0]["type"] = "note_issuance_facility"
        expected.append((v, "CCF_MISSING"))
        v = deepcopy(self.example["input"]); v["rulePack"]["ltvBands"] = [{"maxLtv": None, "riskWeight": "0.7"},
                                                                          {"maxLtv": "0.8", "riskWeight": "0.3"}]
        expected.append((v, "LTV_BANDS"))  # the single open band is not last
        v = deepcopy(self.example["input"]); v["rulePack"]["ltvBands"] = [{"maxLtv": "0.9", "riskWeight": "0.4"},
                                                                          {"maxLtv": "0.8", "riskWeight": "0.3"},
                                                                          {"maxLtv": None, "riskWeight": "0.7"}]
        expected.append((v, "LTV_BANDS"))  # not increasing
        v = deepcopy(self.example["input"]); v["exposures"][0]["onBalanceMinor"] = "9223372036854775808"
        expected.append((v, "AMOUNT_RANGE"))
        for value, code in expected:
            with self.subTest(code=code):
                self.assertTrue(self.valid(self.inputs, value))
                self.assertEqual(self.refused(value).code, code)
                self.assertIn(code, self.codes)

    def test_out_of_schema_null_band_gap_is_declared(self):
        # The schema admits exactly one open-ended LTV band. Outside it, the producer raises an unmapped TypeError
        # rather than LTV_BANDS; the declaration says so instead of hiding it.
        value = deepcopy(self.example["input"])
        value["rulePack"]["ltvBands"] = [{"maxLtv": None, "riskWeight": "0.2"}, {"maxLtv": "0.5", "riskWeight": "0.2"},
                                         {"maxLtv": None, "riskWeight": "0.7"}]
        self.assertFalse(self.valid(self.inputs, value))
        with self.assertRaises(TypeError):
            basel_rwa(value)
        self.assertTrue(any("unmapped TypeError" in text for text in self.declaration["limitations"]))


if __name__ == "__main__":
    unittest.main()
