"""Retained evidence mutation checks; no new final study execution."""
import copy
import json
import unittest
from contextlib import ExitStack
from unittest.mock import patch

import credit_mortgage_retained_acceptance as audit


class RetainedAcceptance(unittest.TestCase):
    def records(self):
        for module, version, outcome in audit.STUDIES:
            protocol = json.loads(module.PROTOCOL.read_bytes())
            report = json.loads((module.RESULTS / "final-attempt-1.json").read_bytes())
            contract = json.loads((module.RESULTS / "final-attempt-1.contract.json").read_bytes())
            yield module, protocol, report, contract

    def test_original_contracts_rederive_from_registered_metrics_without_mutation(self):
        for module, protocol, report, contract in self.records():
            before = copy.deepcopy((protocol, report, contract))
            audit.validate_projection(module, protocol, report, contract)
            self.assertEqual((protocol, report, contract), before)

    def test_threshold_substitution_is_refused(self):
        for module, protocol, report, contract in self.records():
            contract["criteria"][0]["threshold"] = 100
            with self.assertRaisesRegex(ValueError, "registered criterion projection"):
                audit.validate_projection(module, protocol, report, contract)

    def test_missing_or_duplicate_observations_are_refused(self):
        for module, protocol, report, contract in self.records():
            missing = copy.deepcopy(contract)
            missing["metrics"].pop()
            with self.assertRaisesRegex(ValueError, "complete projected metrics"):
                audit.validate_projection(module, protocol, report, missing)
            contract["metrics"].append(copy.deepcopy(contract["metrics"][0]))
            with self.assertRaisesRegex(ValueError, "unique projected metric IDs"):
                audit.validate_projection(module, protocol, report, contract)

    def test_amount_unit_interval_and_status_substitutions_are_refused(self):
        for module, protocol, report, contract in self.records():
            for key, value in (("value", 100), ("unit", "USD"), ("interval", [-1, 1])):
                changed = copy.deepcopy(contract)
                changed["metrics"][0][key] = value
                with self.subTest(experiment=report["experimentId"], key=key):
                    with self.assertRaisesRegex(ValueError, "projected observation"):
                        audit.validate_projection(module, protocol, report, changed)
            contract["registeredStatus"] = "passed"
            with self.assertRaisesRegex(ValueError, "projected status"):
                audit.validate_projection(module, protocol, report, contract)

    def test_registered_decision_cannot_be_relabelled_even_with_matching_contract(self):
        for module, protocol, report, contract in self.records():
            report["decision"]["status"] = contract["registeredStatus"] = "passed"
            with self.assertRaisesRegex(ValueError, "recorded decision"):
                audit.validate_projection(module, protocol, report, contract)

    def test_strict_zero_boundary_is_not_silently_promoted_by_shared_lte(self):
        protocol = {"criteria": [{"id": "better", "metricId": "difference", "operator": "interval_below_zero", "threshold": 0}]}
        metrics = {"difference": {"value": -0.1, "unit": "squared probability", "interval": {"lower": -0.2, "upper": 0}}}
        report = {"metrics": metrics, "stage": "final", "decision": audit.credit.decide(protocol, metrics, "final")}
        contract = {"registeredStatus": "inconclusive", "criteria": audit.project_criteria(protocol, metrics),
                    "metrics": [{"id": "difference", "value": -0.1, "unit": "squared probability", "interval": [-0.2, 0]}]}
        self.assertEqual(report["decision"]["status"], "inconclusive")
        self.assertEqual(audit.projected_status(contract["criteria"], metrics), "passed")
        with self.assertRaisesRegex(ValueError, "shared comparator boundary requires owner decision"):
            audit.validate_projection(audit.credit, protocol, report, contract)

    def test_population_dataset_and_contract_substitutions_are_refused(self):
        populations = json.loads((audit.HERE / "results/credit-mortgage-population-readback-1.json").read_bytes())["studies"]
        for spec, population in zip(audit.STUDIES, populations):
            module, version, outcome = spec
            for field in ("dataset", "evidenceContractSha256"):
                substituted = copy.deepcopy(population)
                if field == "dataset":
                    substituted[field]["sha256"] = "0" * 64
                else:
                    substituted[field] = "0" * 64
                with self.subTest(experiment=population["experimentId"], field=field):
                    with self.assertRaisesRegex(ValueError, "population " + field):
                        audit.audit_study(module, version, outcome, substituted)

    def test_complete_audit_performs_no_fit_prediction_or_final_execution(self):
        with ExitStack() as stack:
            for module, entry in ((audit.credit, "run"), (audit.mortgage, "run"),
                                  (audit.credit.credit_oracle, "fit_scorecard"), (audit.credit.credit_oracle, "score_borrower"),
                                  (audit.mortgage.mortgage_hazard, "fit_hazards"), (audit.mortgage.mortgage_hazard, "project_mortgage")):
                stack.enter_context(patch.object(module, entry, side_effect=AssertionError("no model execution permitted")))
            result = audit.build_assessment()
        self.assertEqual(result["newModelExecution"], "not_run")
        self.assertEqual(result["durableAdmission"], "not_executed")
        self.assertEqual([s["attempts"][-1]["status"] for s in result["studies"]], ["inconclusive", "failed"])
        for study in result["studies"]:
            self.assertEqual(len(study["attempts"]), 2)
            self.assertEqual(study["productAvailability"], "planned")
            self.assertEqual(study["sharedAdmission"], "pending")
            self.assertTrue(all(a["recordedExecutionStartedAt"] is None for a in study["attempts"]))
            development, final = study["attempts"]
            self.assertEqual(development["sharedProjection"]["status"], "inconclusive")
            self.assertTrue(development["sharedProjection"]["unmeasuredMetricIds"])
            self.assertEqual(final["sharedProjection"]["status"], final["status"])
            self.assertEqual(final["sharedProjection"]["unmeasuredMetricIds"], [])


if __name__ == "__main__":
    unittest.main()
