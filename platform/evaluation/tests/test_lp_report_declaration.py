"""GF-M78 declaration: exact figures and scope; no language or access claim."""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError
from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.lp_report_facts import lp_report_facts

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / "services/quant-engine"
DECLARATION = json.loads((ENGINE / "declarations/lp-report-facts-1.0.0.json").read_text())
EXAMPLE = json.loads((PLATFORM / "docs/financial/examples/lp-report-worked-correction.json").read_text())


def facts(output):
    return {f["id"]: f for f in output["groundingPayload"]["facts"]}


class LpReportDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs, cls.outputs = (Draft202012Validator(DECLARATION[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)

    def test_binds_source_closure_protocol_and_all_frozen_outcomes(self):
        producer, registered = DECLARATION["producer"], DECLARATION["evidence"]["registered"]
        self.assertEqual(producer["entry"], f"{lp_report_facts.__module__}.{lp_report_facts.__name__}")
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"], registered["observations"]):
            self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        protocol = json.loads((PLATFORM / registered["protocol"]["path"]).read_text())
        self.assertEqual(DECLARATION["modelDefinitionId"], protocol["modelDefinitionId"])
        rows = replay(registered["profile"])
        self.assertEqual(sorted(row["id"] for row in rows), sorted(protocol["population"]["caseIds"]))
        for row in rows:
            data = deepcopy(row["input"])
            with self.subTest(case=row["id"]):
                if "errorCode" in row["observed"]:
                    with self.assertRaises(NumericalError) as error:
                        lp_report_facts(data)
                    self.assertEqual(error.exception.code, row["observed"]["errorCode"])
                else:
                    self.inputs.validate(data)
                    output = lp_report_facts(data)
                    self.outputs.validate(output)
                    self.assertEqual(output, row["observed"])
                self.assertEqual(data, row["input"])

    def test_full_correction_example_reconciles_independently_in_minor_units(self):
        data = deepcopy(EXAMPLE["input"])
        self.inputs.validate(data)
        output = lp_report_facts(data)
        self.outputs.validate(output)
        self.assertEqual(output, EXAMPLE["expected"])
        selected = facts(output)
        for basis in ("gross", "net"):
            series = data["performance"][basis]
            paid = sum(int(f["contributionMinor"]) for f in series["flows"])
            distributed = sum(int(f["distributionMinor"]) for f in series["flows"])
            residual = int(series["residualValueMinor"])
            for metric, value in [("paid_in", paid), ("distributed", distributed), ("residual_value", residual)]:
                self.assertEqual(Fraction(selected[f"{metric}-fund-{basis}-marks-v2"]["value"]), Fraction(value, 100))
            self.assertAlmostEqual(float(selected[f"tvpi-fund-{basis}-marks-v2"]["value"]), Fraction(distributed+residual, paid), places=6)
        correction = int(data["performance"]["net"]["residualValueMinor"]) - int(data["markSnapshot"]["supersededNetResidualValueMinor"])
        self.assertEqual((correction, selected["mark-correction-marks-v2"]["value"]), (-5, "-0.05"))
        for field in ("paidIn", "distributed", "residualValue"):
            net = int(output["allocationResidualsMinor"][field])
            self.assertEqual(net, 0)
        self.assertIn("unrealised", selected["mark-correction-marks-v2"]["qualifiers"])
        self.assertEqual((output["distribution"], output["standardsCertification"]), ("not_performed", "not_established"))

    def test_cumulative_flow_horizon_is_not_silently_relabelled_period_only(self):
        data = deepcopy(EXAMPLE["input"])
        # Existing fund metrics retain a supplied inception cash flow before the report start.
        for basis in ("gross", "net"):
            data["performance"][basis]["flows"][0]["date"] = "2025-12-31"
        self.inputs.validate(data)
        output = lp_report_facts(data)
        self.outputs.validate(output)
        self.assertEqual(facts(output)["paid_in-fund-net-marks-v2"]["value"], "1.1")
        self.assertEqual(output["groundingPayload"]["period"], data["reportingPeriod"])
        self.assertIn("not filtered", DECLARATION["horizon"])
        data["reportingPeriod"]["end"] = "2026-09-30"
        with self.assertRaises(NumericalError) as error:
            lp_report_facts(data)
        self.assertEqual(error.exception.code, "REPORT_PERIOD_MISMATCH")

    def test_selected_investor_totals_do_not_claim_fund_irr_isolation(self):
        data = deepcopy(EXAMPLE["input"])
        data["investorScope"] = data["investors"][0]["id"]
        output = lp_report_facts(data)
        self.outputs.validate(output)
        selected = facts(output)
        own = f"paid_in-{data['investorScope']}-net-marks-v2"
        self.assertEqual(Fraction(selected[own]["value"]), Fraction(int(data["investors"][0]["paidInMinor"]),100))
        self.assertIn("irr-fund-gross-marks-v2", selected)
        self.assertIn("irr-fund-net-marks-v2", selected)
        other = data["investors"][1]["id"]
        self.assertFalse(any(other in f for f in selected))
        self.assertTrue(any("not an authorization" in s for s in DECLARATION["limitations"]))

    def test_zero_denominators_and_nonconventional_irr_keep_unavailable_states(self):
        data = deepcopy(EXAMPLE["input"])
        for basis in ("gross", "net"):
            for flow in data["performance"][basis]["flows"]:
                flow["contributionMinor"] = "0"
        for investor in data["investors"]:
            investor["paidInMinor"] = "0"
        output = lp_report_facts(data)
        self.outputs.validate(output)
        self.assertEqual(facts(output)["tvpi-fund-net-marks-v2"]["missingReason"], "zero_paid_in")
        self.assertIsNone(facts(output)["irr-fund-net-marks-v2"]["value"])
        data = deepcopy(EXAMPLE["input"])
        for basis in ("gross", "net"):
            data["performance"][basis]["flows"].append({"id":"interim-distribution","date":"2026-06-01","contributionMinor":"0","distributionMinor":"25","currency":"USD"})
            data["performance"][basis]["flows"].append({"id":"later-call","date":"2026-12-30","contributionMinor":"200","distributionMinor":"0","currency":"USD"})
        output = lp_report_facts(data)
        self.outputs.validate(output)
        self.assertEqual(facts(output)["irr-fund-net-marks-v2"]["missingReason"], "irr_unavailable")

    def test_stale_and_inconsistent_records_are_explicit_not_certified(self):
        data = deepcopy(EXAMPLE["input"])
        data["performance"]["net"]["markDate"] = "2025-12-31"
        data["performance"]["maxMarkAgeDays"] = 30
        data["performance"]["stalePolicy"] = "allow_with_warning"
        data["investors"][0]["residualValueMinor"] = "47"
        output = lp_report_facts(data)
        self.outputs.validate(output)
        self.assertEqual(output["reconciliationStatus"], "failed")
        selected = facts(output)
        self.assertEqual(selected["mark-age-net-marks-v2"]["severity"], "critical")
        self.assertEqual(selected["reconciliation-residual-marks-v2"]["severity"], "critical")
        data["performance"]["stalePolicy"] = "block"
        with self.assertRaises(NumericalError) as error:
            lp_report_facts(data)
        self.assertEqual(error.exception.code, "STALE_MARK")

    def test_display_rounding_is_half_even_and_keeps_exact_money(self):
        for distributed, expected in [(25,"0.12"),(27,"0.14")]:
            data = deepcopy(EXAMPLE["input"])
            data["ratioPlaces"] = 2
            data["markSnapshot"] = {"id":"rounding-v1","supersededId":None,"supersededNetResidualValueMinor":None}
            data["investors"] = [{"id":"lp-a","paidInMinor":"200","distributedMinor":str(distributed),"residualValueMinor":"0"}]
            for basis in ("gross","net"):
                series = data["performance"][basis]
                series["residualValueMinor"] = "0"
                series["flows"][0].update(contributionMinor="200",distributionMinor="0")
                series["flows"][1].update(contributionMinor="0",distributionMinor=str(distributed))
            self.inputs.validate(data);output=lp_report_facts(data);self.outputs.validate(output)
            selected=facts(output)
            self.assertEqual(selected["dpi-fund-net-rounding-v1"]["value"],expected)
            self.assertEqual(Fraction(selected["distributed-fund-net-rounding-v1"]["value"]),Fraction(distributed,100))
            self.assertIn("rounded_half_even_2dp",selected["dpi-fund-net-rounding-v1"]["qualifiers"])

    def test_projection_schema_rejects_lost_units_missing_reasons_and_unsupported_assurance(self):
        original = lp_report_facts(EXAMPLE["input"])
        for mutation in (
            lambda out:out["groundingPayload"]["facts"][0].update(unit="days"),
            lambda out:out["groundingPayload"]["facts"][0].update(value=None),
            lambda out:out["groundingPayload"]["facts"][0].update(basis="forecast"),
            lambda out:out.update(assurance="verified_full_workload"),
        ):
            output = deepcopy(original);mutation(output)
            with self.assertRaises(ValidationError):self.outputs.validate(output)

    def test_structural_and_semantic_errors_and_proof_required(self):
        for mutation in (lambda c:c.pop("ratioPlaces"),lambda c:c.update(ratioPlaces=13),
                         lambda c:c["performance"]["net"].update(basis="gross"),
                         lambda c:c["markSnapshot"].update(supersededId=None),
                         lambda c:c["performance"]["net"]["flows"][0].update(contributionMinor="1.5")):
            data = deepcopy(EXAMPLE["input"]);mutation(data)
            with self.assertRaises(ValidationError):self.inputs.validate(data)
            with self.assertRaises(NumericalError):lp_report_facts(data)
        data = deepcopy(EXAMPLE["input"])
        data["performance"]["net"]["flows"][0]["currency"] = "EUR"
        self.inputs.validate(data)  # Cross-field equality is the producer's semantic check.
        with self.assertRaises(NumericalError) as error:lp_report_facts(data)
        self.assertEqual(error.exception.code, "FX_REQUIRED")
        data = deepcopy(EXAMPLE["input"]);data["requestedAssurance"] = "proof_required"
        output = lp_report_facts(data);self.outputs.validate(output)
        self.assertEqual(output["code"], "UNSUPPORTED_CAPABILITY")
        self.assertNotIn("groundingPayload",output)


if __name__ == "__main__":unittest.main()
