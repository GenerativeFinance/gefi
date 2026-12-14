"""Collected contract readback of existing core and stress studies."""

from copy import deepcopy
from hashlib import sha256
import json
import os
from pathlib import Path
import sys
import unittest

EVALUATION = Path(__file__).resolve().parents[1]
QUANT = EVALUATION.parent / "services/quant-engine"
sys.path.insert(0, str(QUANT))

from gefi_quant.cash import NumericalError
from gefi_quant.re_development import re_development
from gefi_quant.re_development_phase_stress import re_development_phase_stress
from gfm45_result_readback import ResultMismatch, audit_core, audit_deferred_events

STUDIES = QUANT / "tests/reference_studies"
PROTOCOL = EVALUATION / "protocols/gfm45-result-readback-v1.json"


class DevelopmentResultReadbackTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol_bytes = PROTOCOL.read_bytes()
        cls.protocol = json.loads(cls.protocol_bytes)
        cls.refs = cls.protocol["references"]
        cls.expected = cls.protocol["expected"]
        cls.inputs = (STUDIES / "re-development-2026-12-04-inputs.json").read_bytes()
        cls.core_bytes = (STUDIES / "re-development-2026-12-04-observed.json").read_bytes()
        cls.stress_bytes = (STUDIES / "re-development-phase-stress-2026-12-07-observed.json").read_bytes()
        cls.cases = {case["id"]: case for case in json.loads(cls.core_bytes)["cases"]}
        cls.stress_record = json.loads(cls.stress_bytes)
        cls.stress_input = cls.stress_record["input"]
        name = cls.expected["stressScenarioId"]
        cls.scenario, = [row for row in cls.stress_input["scenarios"] if row["id"] == name]
        cls.stress_result, = [row for row in cls.stress_record["observed"]["scenarios"] if row["id"] == name]

    def test_registered_source_identity_and_all_seven_core_paths_reopen(self):
        pins = ((self.inputs, "coreInputsSha256"), (self.core_bytes, "coreObservedSha256"),
                (self.stress_bytes, "stressObservedSha256"))
        for raw, field in pins:
            self.assertEqual(sha256(raw).hexdigest(), self.refs[field])
        registered = json.loads((EVALUATION / "gfm_protocols/GF-M45.json").read_bytes())
        self.assertEqual(registered["version"], "v1")
        self.assertEqual(registered["population"]["inputSha256"], self.refs["coreInputsSha256"])
        self.assertEqual(registered["population"]["caseIds"], self.protocol["coreCaseIds"])
        self.assertEqual(list(self.cases), self.protocol["coreCaseIds"])
        for row in json.loads(self.inputs)["cases"]:
            with self.subTest(case=row["id"]):
                case = self.cases[row["id"]]
                original = deepcopy(case["input"])
                self.assertEqual(case["input"], row["input"])
                observed = case["observed"]
                if "errorCode" in observed:
                    with self.assertRaises(NumericalError) as error:
                        re_development(case["input"])
                    self.assertEqual((error.exception.code, error.exception.field), (observed["errorCode"], observed["field"]))
                else:
                    self.assertEqual(re_development(case["input"]), observed)
                    audit_core(case["input"], observed)
                self.assertEqual(case["input"], original)

    def test_completion_cost_inventory_and_receivables_remain_separate(self):
        reference = self.cases["reference-three-home-scheme"]["observed"]
        by_phase = {row["phaseId"]: row for row in reference["months"][0]["units"]}
        self.assertEqual({key: row["completedUnits"] for key, row in by_phase.items()},
                         self.expected["referenceCompletedUnitsByFirstClose"])
        self.assertEqual({key: row["contractedUnits"] for key, row in by_phase.items()}, {"a": "0", "b": "0"})

        overrun = self.cases["phase-b-cost-overrun"]["observed"]
        phase_b, = [row for row in overrun["phaseBudgets"] if row["phaseId"] == "b"]
        self.assertEqual(phase_b, {"phaseId": "b", **self.expected["overrunPhaseB"]})

        unsold = self.cases["slow-absorption-unsold-home"]["observed"]
        self.assertEqual(unsold["unsoldUnits"], self.expected["slowAbsorptionUnsoldUnits"])
        self.assertEqual(unsold["uncollectedContractMinor"], "0")
        self.assertIsNone(unsold["developerProfitMinor"])
        self.assertIsNone(unsold["finalDistributionMinor"])

        receivable = self.cases["partial-collection"]["observed"]
        self.assertEqual(receivable["uncollectedContractMinor"], self.expected["partialCollectionReceivableMinor"])
        self.assertEqual(receivable["unsoldUnits"], "0")
        self.assertIsNone(receivable["developerIrr"])

    def test_dated_peak_debt_and_equity_trace_to_separate_closes(self):
        case = self.cases["reference-three-home-scheme"]
        trace = audit_core(case["input"], case["observed"])
        self.assertEqual(trace["coverage"], "complete_path")
        self.assertEqual(trace["peakEquity"], self.expected["referencePeakEquity"])
        self.assertEqual(trace["peakDebtExposure"], self.expected["referencePeakDebtExposure"])
        self.assertEqual(trace["debtTail"], {"minor": "0", "periodEndExclusive": "2026-04-01"})
        self.assertEqual([row["debtExposureMinor"] for row in trace["observedPeriods"]], ["600000", "600000", "0"])
        self.assertEqual(trace["observedPeriods"][0]["closingCashMinor"], "76280")

    def test_retained_stress_separates_deferrals_and_the_truncated_financing_path(self):
        self.assertEqual(re_development_phase_stress(self.stress_input), self.stress_record["observed"])
        timeline = audit_deferred_events(self.stress_input["development"], self.scenario, self.stress_result)
        self.assertEqual(timeline["coverage"], "partial_path_before_default")
        self.assertEqual(timeline["plannedEndExclusive"], self.expected["stressPlannedEndExclusive"])
        self.assertEqual(timeline["peakEquity"], self.expected["stressPeakEquity"])
        self.assertEqual(timeline["debtTail"], self.expected["stressDebtTail"])
        self.assertEqual([row["fundingShortfallMinor"] for row in timeline["observedPeriods"]], ["73720"])
        self.assertEqual({row["id"]: row["scheduledMonth"] for row in timeline["outsideHorizonContracts"]},
                         self.expected["stressDeferredContracts"])
        self.assertEqual({row["id"]: row["scheduledMonth"] for row in timeline["outsideHorizonReceipts"]},
                         self.expected["stressDeferredReceipts"])
        self.assertEqual([row["amountMinor"] for row in timeline["outsideHorizonReceipts"]], ["900000", "900000"])
        self.assertEqual(timeline["inHorizonCollectedMinor"], "1000000")
        self.assertEqual([row["collectedCashMinor"] for row in self.stress_result["outcome"]["months"]],
                         ["0", "0", "1000000"])

    def test_rejects_early_sale_capped_cost_and_dated_exposure_substitution(self):
        case = deepcopy(self.cases["reference-three-home-scheme"])
        months = case["input"]["months"]
        months[0]["contracts"].append(months[1]["contracts"].pop(0))
        with self.assertRaisesRegex(ResultMismatch, "sale before availability"):
            audit_core(case["input"], case["observed"])

        case = deepcopy(self.cases["phase-b-cost-overrun"])
        budget, = [row for row in case["observed"]["phaseBudgets"] if row["phaseId"] == "b"]
        budget.update(spentMinor="400000", varianceMinor="0")
        with self.assertRaisesRegex(ResultMismatch, "budget.b.spentMinor"):
            audit_core(case["input"], case["observed"])

        case = deepcopy(self.cases["reference-three-home-scheme"])
        case["observed"]["debtSchedule"]["periods"][0]["facilities"][0]["closingPrincipalMinor"] = "0"
        with self.assertRaisesRegex(ResultMismatch, "closingPrincipalMinor"):
            audit_core(case["input"], case["observed"])

        case = deepcopy(self.cases["reference-three-home-scheme"])
        case["observed"]["debtSchedule"]["currency"] = "EUR"
        with self.assertRaisesRegex(ResultMismatch, "debt.currency"):
            audit_core(case["input"], case["observed"])

    def test_rejects_zeroed_deferrals_and_zero_profit_on_incomplete_path(self):
        development = self.stress_input["development"]
        for patch, reason in (
            ({"amountMinor": "0"}, "deferred source identity or amount"),
            ({"scheduledMonth": "2026-03-01"}, "deferred date inside horizon"),
        ):
            with self.subTest(patch=patch):
                stress = deepcopy(self.stress_result)
                stress["outsideHorizonReceipts"][0].update(patch)
                with self.assertRaisesRegex(ResultMismatch, reason):
                    audit_deferred_events(development, self.scenario, stress)

        stress = deepcopy(self.stress_result)
        stress["outcome"]["equityNeedCoverage"] = "complete_path"
        with self.assertRaisesRegex(ResultMismatch, "funding.equityNeedCoverage"):
            audit_deferred_events(development, self.scenario, stress)

        case = deepcopy(self.cases["slow-absorption-unsold-home"])
        case["observed"]["developerProfitMinor"] = "0"
        with self.assertRaisesRegex(ResultMismatch, "explicitly unavailable"):
            audit_core(case["input"], case["observed"])

    def test_write_readback_evidence(self):
        traces = {}
        for name, case in self.cases.items():
            observed = case["observed"]
            if "errorCode" in observed:
                traces[name] = {"rejection": observed}
                continue
            traces[name] = {
                "funding": audit_core(case["input"], observed),
                "phaseBudgets": observed["phaseBudgets"],
                "unsoldUnits": observed["unsoldUnits"],
                "uncollectedContractMinor": observed["uncollectedContractMinor"],
                "developerProfitMinor": observed["developerProfitMinor"],
            }
        stress = audit_deferred_events(self.stress_input["development"], self.scenario, self.stress_result)
        self.assertEqual(set(traces), set(self.protocol["coreCaseIds"]))
        if output := os.environ.get("GEFI_GFM45_READBACK"):
            evidence = {
                "id": self.protocol["id"], "scope": self.protocol["scope"],
                "testedRevision": os.environ["GEFI_GFM45_REVISION"],
                "protocolSha256": sha256(self.protocol_bytes).hexdigest(),
                "references": self.refs, "currency": "USD", "minorDigits": 2, "core": traces,
                "stress": {self.scenario["id"]: stress},
            }
            with Path(output).open("x", encoding="utf-8") as target:
                target.write(json.dumps(evidence, indent=2, sort_keys=True) + "\n")
