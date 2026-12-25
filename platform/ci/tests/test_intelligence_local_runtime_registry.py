"""GEFI-INT-09.02 (#1648): rights-aware model registry. Synthetic entries only; no weights exist or are fetched."""
import copy
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "intelligence"))
from local_runtime import registry  # noqa: E402
from local_runtime.common import Refusal  # noqa: E402

MODELS = Path(__file__).resolve().parents[1] / "intelligence" / "local_runtime" / "fixtures" / "models"


def model(name):
    return json.loads((MODELS / f"{name}.json").read_text())


DENSE, MOE, UNRESOLVED = model("synthetic-dense-8b-q4"), model("synthetic-moe-47b-a13b"), model("synthetic-unresolved")


def revocations(*revoked, epoch=3):
    return {"schema": registry.REVOCATIONS_SCHEMA, "epoch": epoch, "revoked": list(revoked)}


def routed(raw, **overrides):
    """Register `raw` and ask for a route with every input present and valid unless overridden."""
    reg = registry.Registry()
    reg.register(raw)
    entry = registry.validate_entry(raw)
    arguments = {"revocations": revocations(), "observed_weights": copy.deepcopy(entry["weights"]),
                 "qualification": {"status": "passed", "entry_digest": registry.entry_digest(raw), "measurement": "measured"}}
    arguments.update(overrides)
    return reg.route_decision(entry["model_id"], entry["revision"], **arguments)


class EntryTests(unittest.TestCase):
    def test_fixtures_validate_and_distinguish_dense_from_moe(self):
        dense, moe = registry.validate_entry(DENSE), registry.validate_entry(MOE)
        self.assertEqual(dense["architecture"]["active_params"], dense["architecture"]["total_params"])
        self.assertLess(moe["architecture"]["active_params"], moe["architecture"]["total_params"])
        self.assertEqual(moe["architecture"]["experts"], {"total": 8, "active_per_token": 2})
        self.assertNotEqual(registry.weight_digest(DENSE), registry.weight_digest(MOE))
        reordered = copy.deepcopy(MOE)
        reordered["weights"].reverse()
        self.assertEqual(registry.entry_digest(reordered), registry.entry_digest(MOE))

    def test_inexact_or_inconsistent_entries_are_refused(self):
        cases = {
            "model_revision_not_exact": lambda e: e.update(revision="main"),
            "model_entry_malformed:active_params_exceed_total": lambda e: e["architecture"].update(active_params=9_000_000_000),
            "model_entry_malformed:active_below_total_without_experts": lambda e: e["architecture"].update(active_params=1),
            "model_entry_malformed:weights[0].sha256_invalid": lambda e: e["weights"][0].update(sha256="latest"),
            "model_entry_malformed:weights[0].path_invalid": lambda e: e["weights"][0].update(path="../escape.gguf"),
            "model_entry_malformed:grants_without_approval": lambda e: e["rights"].update(decision="denied"),
            "model_entry_malformed:license.spdx_invalid": lambda e: e["license"].update(spdx=None),
            "model_entry_malformed:unknown_field:download_url": lambda e: e.update(download_url="https://example.invalid/x"),
            "model_entry_malformed:format": lambda e: e.update(format="onnx"),
        }
        for reason, mutate in cases.items():
            raw = copy.deepcopy(DENSE)
            mutate(raw)
            with self.subTest(reason=reason), self.assertRaises(Refusal) as caught:
                registry.validate_entry(raw)
            self.assertEqual(caught.exception.reason, reason)
        moe_equal = copy.deepcopy(MOE)
        moe_equal["architecture"]["active_params"] = moe_equal["architecture"]["total_params"]
        with self.assertRaisesRegex(Refusal, "moe_active_params_equal_total"):
            registry.validate_entry(moe_equal)

    def test_a_revision_cannot_be_registered_twice_with_different_content(self):
        reg = registry.Registry()
        reg.register(DENSE)
        self.assertEqual(reg.register(copy.deepcopy(DENSE)), registry.entry_digest(DENSE))
        changed = copy.deepcopy(DENSE)
        changed["weights"][0]["sha256"] = "c" * 64
        with self.assertRaisesRegex(Refusal, "revision_content_conflict"):
            reg.register(changed)
        with self.assertRaisesRegex(Refusal, "model_not_registered"):
            reg.get("synthetic-dense-8b", "f" * 40)

    def test_reading_an_entry_does_not_expose_stored_rights_or_weight_state(self):
        reg = registry.Registry()
        original = reg.register(DENSE)
        received = reg.get(DENSE["model_id"], DENSE["revision"])
        received["rights"]["grants"]["local_inference"] = False
        received["weights"].clear()
        self.assertEqual(registry.entry_digest(reg.get(DENSE["model_id"], DENSE["revision"])), original)


class AcquisitionTests(unittest.TestCase):
    def test_unknown_rights_or_licence_block_acquisition_and_nothing_is_authorized(self):
        self.assertEqual(registry.acquisition_decision(UNRESOLVED)["reasons"], ["license_unresolved", "rights_unresolved:#1623"])
        denied = copy.deepcopy(DENSE)
        denied["rights"] = {"decision": "denied", "decision_ref": "synthetic-denial", "grants": {u: False for u in registry.USES}}
        self.assertEqual(registry.acquisition_decision(denied)["reasons"], ["rights_denied"])
        no_local = copy.deepcopy(DENSE)
        no_local["rights"]["grants"]["local_inference"] = False
        self.assertEqual(registry.acquisition_decision(no_local)["reasons"], ["use_not_granted:local_inference"])
        eligible = registry.acquisition_decision(DENSE)
        self.assertEqual((eligible["status"], eligible["authorization"]), ("eligible", "not_granted"))
        for blocked in (UNRESOLVED, denied, no_local):
            self.assertEqual(registry.acquisition_decision(blocked)["authorization"], "not_granted")


class RoutingTests(unittest.TestCase):
    def test_a_fully_evidenced_entry_routes(self):
        for raw in (DENSE, MOE):
            with self.subTest(model=raw["model_id"]):
                decision = routed(raw)
                self.assertEqual((decision["status"], decision["reasons"], decision["revocation_epoch"]), ("route", [], 3))

    def test_a_revoked_model_cannot_route_by_digest_revision_or_model(self):
        entry = registry.validate_entry(DENSE)
        for item in ({"weight_digest": registry.weight_digest(DENSE), "reason": "weights_withdrawn"},
                     {"model_id": entry["model_id"], "revision": entry["revision"], "reason": "revision_withdrawn"},
                     {"model_id": entry["model_id"], "reason": "model_withdrawn"}):
            with self.subTest(item=item):
                decision = routed(DENSE, revocations=revocations(item))
                self.assertEqual((decision["status"], decision["reasons"]), ("refused", [f"model_revoked:{item['reason']}"]))
        other = routed(DENSE, revocations=revocations({"model_id": entry["model_id"], "revision": "e" * 40, "reason": "other"}))
        self.assertEqual(other["status"], "route")

    def test_missing_revocation_state_is_not_success(self):
        self.assertEqual(routed(DENSE, revocations=None)["reasons"], ["revocation_state_unavailable:#1628"])
        with self.assertRaisesRegex(Refusal, "revocations_malformed"):
            routed(DENSE, revocations={"schema": registry.REVOCATIONS_SCHEMA, "epoch": -1, "revoked": []})

    def test_unresolved_rights_unverified_weights_and_missing_qualification_refuse(self):
        self.assertEqual(routed(UNRESOLVED)["reasons"], ["license_unresolved", "rights_unresolved:#1623"])
        self.assertEqual(routed(DENSE, observed_weights=None)["reasons"], ["weights_unverified"])
        tampered = copy.deepcopy(registry.validate_entry(DENSE)["weights"])
        tampered[0]["sha256"] = "d" * 64
        self.assertEqual(routed(DENSE, observed_weights=tampered)["reasons"], ["weight_digest_mismatch"])
        self.assertEqual(routed(MOE, observed_weights=registry.validate_entry(MOE)["weights"][:1])["reasons"], ["weight_digest_mismatch"])
        self.assertEqual(routed(DENSE, qualification=None)["reasons"], ["qualification_missing"])
        for label in ("simulated", None):
            passed = {"status": "passed", "entry_digest": registry.entry_digest(DENSE), "measurement": label}
            self.assertEqual(routed(DENSE, qualification=passed)["reasons"], [f"qualification_not_measured:{label}"])
        self.assertEqual(routed(DENSE, qualification={"status": "passed", "entry_digest": registry.entry_digest(MOE)})["reasons"],
                         ["qualification_not_for_this_entry"])
        for status in ("failed", "inconclusive", "not_run"):
            with self.subTest(status=status):
                self.assertEqual(routed(DENSE, qualification={"status": status, "entry_digest": registry.entry_digest(DENSE)})["reasons"],
                                 [f"qualification_not_passed:{status}"])

    def test_a_use_beyond_the_grant_is_refused(self):
        self.assertEqual(routed(DENSE, use="commercial_use")["reasons"], ["use_not_granted:commercial_use"])
        with self.assertRaisesRegex(Refusal, "use_unknown"):
            routed(DENSE, use="anything")

    def test_every_missing_input_is_reported_together(self):
        decision = routed(UNRESOLVED, revocations=None, observed_weights=None, qualification=None)
        self.assertEqual(decision["reasons"], ["revocation_state_unavailable:#1628", "license_unresolved", "rights_unresolved:#1623",
                                               "weights_unverified", "qualification_missing"])


if __name__ == "__main__":
    unittest.main()
