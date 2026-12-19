"""Institutional report reproducibility and attribution fixtures (#1646, GEFI-INT-08.08).

A synthetic quarterly liquidity report binds model revision, input digests, data
vintage, assumptions, evidence and review. The checks below recompute it from
frozen inputs and refuse every broken binding. Synthetic data only.
"""
import copy
import importlib.util
import json
import re
import sys
import unittest
from decimal import ROUND_HALF_EVEN, Decimal, getcontext
from fractions import Fraction
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = ROOT / "ci" / "financial-oracle" / "reports"
sys.path.insert(0, str(HERE))


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


# Load by path: federation/ also ships a module named build_fixtures.
build_fixtures = _load("report_build_fixtures", HERE / "build_fixtures.py")
import report_oracle as o  # noqa: E402

CASES = {c["fixture_id"]: c["bundle"] for c in json.loads((HERE / "fixtures" / "reports.json").read_text())["cases"]}
EXPECTED = json.loads((HERE / "fixtures" / "expected.json").read_text())["cases"]
COMMON_TS = ROOT / "packages" / "schemas" / "src" / "domain" / "common.ts"
MANIFESTS_TS = ROOT / "packages" / "schemas" / "src" / "domain" / "manifests.ts"


def ts_enum(source: str, name: str) -> tuple:
    match = re.search(rf"export const {name} = z\.enum\(\[([^\]]*)\]\)", source)
    assert match, name
    return tuple(re.findall(r'"([^"]+)"', match.group(1)))


def fresh(fixture_id="positive-reference"):
    return copy.deepcopy(CASES[fixture_id])


class FixtureSet(unittest.TestCase):
    def test_committed_fixtures_are_reproduced_byte_for_byte(self):
        self.assertEqual((HERE / "fixtures" / "reports.json").read_text(), build_fixtures.render())

    def test_every_fixture_has_a_hand_written_expectation_and_vice_versa(self):
        self.assertEqual(set(CASES), set(EXPECTED))

    def test_all_data_is_synthetic(self):
        for fixture_id, bundle in CASES.items():
            report = bundle["report"]
            self.assertEqual(report.get("data_scope"), "public_synthetic", fixture_id)
            self.assertTrue(report["entity"].startswith("synthetic-"), fixture_id)
            self.assertTrue(all(i.get("origin") == "synthetic" for i in report["inputs"]), fixture_id)
            for payload in bundle["frozen_inputs"].values():
                self.assertTrue(payload["entity"].startswith("synthetic-"), fixture_id)
            for record in bundle["evidence_store"].values():
                self.assertEqual(record["record"]["data_scope"], "public_synthetic", fixture_id)

    def test_issue_required_failure_classes_are_all_covered(self):
        reasons = {e.get("reason") for e in EXPECTED.values()}
        required = {
            # model revision, input digest, data vintage, assumption attribution
            "model_version_unknown", "model_declaration_mismatch", "input_digest_mismatch", "input_set_digest_mismatch",
            "stale_input_vintage", "superseded_input_vintage", "input_after_cutoff", "assumption_version_unknown",
            "assumption_digest_mismatch", "assumption_unattributed", "attribution_mismatch",
            # frozen inputs must reproduce values
            "value_not_reproduced",
            # missing or non-passed evidence is not success
            "evidence_missing", "evidence_unresolved", "evidence_not_passed", "evidence_status_mismatch",
            "evidence_not_bound_to_inputs",
            # governance
            "reviewer_missing", "self_review", "review_not_bound_to_report", "review_not_approved",
        }
        self.assertFalse(required - reasons, required - reasons)


class Outcomes(unittest.TestCase):
    def test_each_report_matches_its_independent_expectation(self):
        for fixture_id, bundle in CASES.items():
            with self.subTest(fixture_id):
                result, expected = o.verify_report(bundle), EXPECTED[fixture_id]
                self.assertEqual(result["outcome"], expected["outcome"])
                if expected["outcome"] == "refused":
                    self.assertEqual((result["reason"], result["detail"]), (expected["reason"], expected["detail"]))
                else:
                    self.assertEqual(result["reproduced_lines"], expected["lines"])
                    self.assertEqual(result["attribution"]["static_runway_months"]["inputs"][0],
                                     f"cash_ledger@{expected['cash_vintage']}")

    def test_refusals_reproduce_nothing_and_nothing_is_authorized_for_publication(self):
        for fixture_id, bundle in CASES.items():
            result = o.verify_report(bundle)
            self.assertEqual(result["publication"], "not_authorized_by_this_oracle", fixture_id)
            if result["outcome"] == "refused":
                self.assertEqual(result["reproduced_lines"], {}, fixture_id)
                self.assertNotIn("attribution", result, fixture_id)
            self.assertEqual(result["limitations"], list(o.LIMITATIONS))

    def test_every_status_other_than_passed_is_refused_for_every_evidence_item(self):
        for status in o.STATUSES:
            for evidence_id in build_fixtures.EVIDENCE:
                bundle = fresh()
                build_fixtures.set_evidence_status(bundle, evidence_id, status)
                build_fixtures.seal(bundle)
                result = o.verify_report(bundle)
                if status == "passed":
                    self.assertEqual(result["outcome"], "reproduced")
                else:
                    self.assertEqual((result["reason"], result["detail"]), ("evidence_not_passed", f"{evidence_id}:{status}"))

    def test_evidence_that_covers_no_line_does_not_count(self):
        bundle = fresh()
        for item in bundle["report"]["evidence"]:
            item["covers"] = []
        build_fixtures.seal(bundle)
        self.assertEqual(o.verify_report(bundle)["reason"], "evidence_missing")

    def test_garbage_is_refused_not_raised(self):
        for garbage in ({}, {"contract": o.CONTRACT}, {"contract": o.CONTRACT, "report": []},
                        {"contract": o.CONTRACT, "report": {"contract": o.CONTRACT}}):
            self.assertEqual(o.verify_report(garbage)["outcome"], "refused")
        bundle = fresh()
        bundle["frozen_inputs"]["flow_forecast@fcst-2026-10-01"]["payments_minor"] = "9500000"
        line = bundle["report"]["inputs"][1]
        line["sha256"] = o.digest(bundle["frozen_inputs"]["flow_forecast@fcst-2026-10-01"])
        bundle["report"]["input_digest"] = o.input_set_digest(bundle["report"]["inputs"])
        build_fixtures.seal(bundle)
        self.assertEqual(o.verify_report(bundle)["reason"], "malformed_input_payload")


class Reproducibility(unittest.TestCase):
    def test_frozen_inputs_reproduce_identical_results_regardless_of_store_order(self):
        first = o.verify_report(fresh())
        bundle = fresh()
        bundle["frozen_inputs"] = dict(reversed(list(bundle["frozen_inputs"].items())))
        bundle["evidence_store"] = dict(reversed(list(bundle["evidence_store"].items())))
        self.assertEqual(json.dumps(first, sort_keys=True), json.dumps(o.verify_report(bundle), sort_keys=True))

    def test_lines_agree_with_an_independent_recompute(self):
        payloads = {k.split("@")[0]: v for k, v in CASES["positive-reference"]["frozen_inputs"].items()
                    if k in {f"{i['name']}@{i['vintage_id']}" for i in CASES["positive-reference"]["report"]["inputs"]}}
        flows, cash = payloads["flow_forecast"], payloads["cash_ledger"]["opening_cash_minor"]
        nets = [r - p for r, p in zip(flows["receipts_minor"], flows["payments_minor"])]
        getcontext().prec = 60
        # Present value by a different method: Decimal powers rather than the oracle's Fraction sum.
        v = Decimal(1) / (Decimal(1) + Decimal("0.06") / 12)
        pv = sum(Decimal(n) * v ** (t + 1) for t, n in enumerate(nets)).quantize(Decimal(1), rounding=ROUND_HALF_EVEN)
        haircut = {"govt": Fraction(98, 100), "equity": Fraction(75, 100), "credit": Fraction(90, 100)}
        buffer = cash + sum(p["market_value_minor"] * haircut[p["asset_class"]] for p in payloads["securities_holdings"]["positions"])
        result = o.verify_report(CASES["positive-reference"])["reproduced_lines"]
        self.assertEqual(result["pv_net_flows_minor"], str(pv))
        self.assertEqual(result["net_burn_month1_minor"], str(-nets[0]))
        self.assertEqual(result["static_runway_months"], o.render(Fraction(cash * 12, -sum(nets))))
        self.assertEqual(result["stressed_liquidity_coverage"], o.render(buffer / (Fraction(13, 10) * flows["payments_minor"][0])))

    def test_present_value_rounds_ties_to_even(self):
        for value, expected in ((Fraction(5, 2), 2), (Fraction(7, 2), 4), (Fraction(-5, 2), -2), (Fraction(-7, 2), -4)):
            self.assertEqual(o.round_half_even(value), expected)

    def test_restatement_moves_only_the_lines_that_read_the_restated_input(self):
        original = o.verify_report(CASES["positive-reference"])["reproduced_lines"]
        restated = o.verify_report(CASES["positive-restated-vintage-later-cutoff"])["reproduced_lines"]
        changed = {k for k in original if original[k] != restated[k]}
        readers = {k for k, (_m, inputs, _a) in o.LINES.items() if "cash_ledger" in inputs}
        self.assertEqual(changed, readers)

    def test_attribution_names_model_vintages_assumptions_and_evidence(self):
        result = o.verify_report(CASES["positive-reference"])
        pv = result["attribution"]["pv_net_flows_minor"]
        self.assertTrue(pv["model"].startswith("synthetic-liquidity-report@synthetic-liquidity-report-1.0.0#"))
        self.assertEqual(pv["inputs"], ["flow_forecast@fcst-2026-10-01"])
        self.assertEqual(pv["assumptions"], ["discount-rate-annual@1.0.0"])
        self.assertEqual(pv["evidence"], ["synthetic-ev-recompute-0001"])
        self.assertEqual(result["reviewer"], "synthetic-reviewer-b")

    def test_changing_a_declared_method_dependency_is_detected_as_implementation_drift(self):
        saved = o.LINES["pv_net_flows_minor"]
        try:
            o.LINES["pv_net_flows_minor"] = (saved[0], saved[1], ())
            self.assertEqual(o.verify_report(fresh())["detail"], "implementation_drift")
        finally:
            o.LINES["pv_net_flows_minor"] = saved


class SharedContracts(unittest.TestCase):
    """The oracle reuses repository vocabularies; these fail if they drift apart."""

    def test_evidence_statuses_are_the_repository_outcome_set(self):
        self.assertEqual(o.STATUSES, ts_enum(COMMON_TS.read_text(), "Status"))

    def test_input_origins_are_the_manifest_v2_origins(self):
        self.assertEqual(o.ORIGINS, ts_enum(COMMON_TS.read_text(), "InputOrigin"))

    def test_digest_and_revision_formats_match_the_domain_types(self):
        source = COMMON_TS.read_text()
        self.assertIn('Digest = z.string().regex(/^[a-f0-9]{64}$/)', source)
        self.assertIn('Revision = z.string().regex(/^[a-f0-9]{40}$/)', source)
        self.assertEqual(o.DIGEST.pattern, "^[a-f0-9]{64}$")
        self.assertEqual(o.REVISION.pattern, "^[a-f0-9]{40}$")

    def test_manifest_inputs_still_carry_name_origin_digest_and_as_of(self):
        match = re.search(r"export const ManifestInput = z\.object\(\{([^}]*)\}", MANIFESTS_TS.read_text())
        self.assertTrue(match)
        for field in ("name:", "origin:", "sha256:", "asOf:"):
            self.assertIn(field, match.group(1))


if __name__ == "__main__":
    unittest.main()
