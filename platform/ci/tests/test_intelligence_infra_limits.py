"""GEFI-INT-01.04 (#1608): cost limits, retention and emergency shutdown for the engineering intelligence system.

- positive: the shipped limits contract is clean against the isolation and identities contracts;
- the shipped budget is unset (`owner_decision_required`), so the gate halts with `budget_unapproved` whatever the
  usage: no ceiling is invented and nothing runs until the owner approves one;
- `shutdown-fixtures.v1.json`: 34 run-or-halt cases with hand-written expected decisions (kill switch, staleness,
  caps at and past their edge, malformed counters, exact minor-unit money, several reasons at once);
- negative: each mutation of the contract names its finding;
- evidence: four subjects at one commit; an invalid dependency or a fixture mismatch fails.
"""
import contextlib
import copy
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[3]
INTEL = ROOT / "infrastructure/cloudflare/intelligence"
sys.path.insert(0, str(INTEL))

import intel_infra as infra  # noqa: E402
import intel_limits as lim  # noqa: E402

ISOLATION = json.loads((INTEL / "isolation.v1.json").read_text())
IDENTITIES = json.loads((INTEL / "identities.v1.json").read_text())
SPEC = json.loads((INTEL / "limits.v1.json").read_text())
FIXTURES = json.loads((INTEL / "shutdown-fixtures.v1.json").read_text())


def codes(findings):
    return sorted({f["code"] for f in findings})


def mutate(fn, spec=SPEC):
    spec = copy.deepcopy(spec)
    fn(spec)
    return spec


def approve(s, ceiling=2500):
    s["budget"].update(monthly_ceiling_minor=ceiling, status="approved",
                       approval={"role": "intelligence-owner", "date": "2026-12-19",
                                 "reference": "https://github.com/GenerativeFinance/gefi/issues/1608"})


def step(s, action):
    return next(x for x in s["shutdown_runbook"] if x["action"] == action)


class ShippedContract(unittest.TestCase):
    def test_shipped_contract_is_clean(self):
        self.assertEqual(lim.validate_limits(SPEC, ISOLATION, IDENTITIES), [])

    def test_no_ceiling_is_invented(self):
        self.assertIsNone(SPEC["budget"]["monthly_ceiling_minor"])
        self.assertEqual(SPEC["budget"]["status"], "owner_decision_required")
        self.assertEqual((SPEC["caps_status"], SPEC["retention_status"]), ("proposed", "proposed"))

    def test_shipped_limits_halt_until_a_budget_is_approved(self):
        state = copy.deepcopy(FIXTURES["cases"][0]["state"])
        state["usage"]["counters"] = {c["metric"]: 0 for c in SPEC["usage_caps"]}
        self.assertEqual(lim.decide(state, SPEC), {"decision": "halt", "reasons": ["budget_unapproved"], "warnings": []})

    def test_approving_a_ceiling_lets_a_clean_state_run(self):
        limits = mutate(approve)
        self.assertEqual(lim.validate_limits(limits, ISOLATION, IDENTITIES), [])
        state = copy.deepcopy(FIXTURES["cases"][0]["state"])
        state["usage"]["counters"] = {c["metric"]: 0 for c in SPEC["usage_caps"]}
        state["usage"]["spend_minor"] = 0
        self.assertEqual(lim.decide(state, limits)["decision"], "run")

    def test_kill_switch_is_not_a_binding_or_secret_and_defaults_engaged(self):
        self.assertEqual(SPEC["kill_switch"]["default"], "engaged")
        self.assertEqual(sorted(SPEC["kill_switch"]["applies_to"]), sorted(w["id"] for w in ISOLATION["workers"]))


class ShutdownFixtures(unittest.TestCase):
    def test_every_fixture_matches_the_gate(self):
        self.assertEqual(len(FIXTURES["cases"]), 34)
        for case in FIXTURES["cases"]:
            with self.subTest(case["name"]):
                self.assertEqual(lim.decide(case["state"], FIXTURES["limits"]), case["expect"])
        self.assertEqual(lim.check_fixtures(FIXTURES), [])

    def test_fixture_limits_are_a_valid_budget(self):
        # The fixture budget is test-only, but it obeys the same money rules as the shipped contract.
        spec = mutate(lambda s: s.update(budget=copy.deepcopy(FIXTURES["limits"]["budget"])))
        self.assertEqual(lim.validate_limits(spec, ISOLATION, IDENTITIES), [])

    def test_exactly_six_fixtures_run(self):
        runs = [c["name"] for c in FIXTURES["cases"] if c["expect"]["decision"] == "run"]
        self.assertEqual(len(runs), 6)

    def test_a_changed_expectation_is_caught(self):
        bad = copy.deepcopy(FIXTURES)
        bad["cases"][0]["expect"] = {"decision": "halt", "reasons": ["kill_switch_engaged"], "warnings": []}
        self.assertEqual(codes(lim.check_fixtures(bad)), ["fixture_mismatch"])

    def test_malformed_limits_halt(self):
        state = FIXTURES["cases"][0]["state"]
        for limits in (None, [], {"schema": "other"}):
            with self.subTest(limits=limits):
                self.assertEqual(lim.decide(state, limits)["reasons"], ["limits_malformed"])

    def test_a_policy_that_could_not_stop_a_worker_halts(self):
        # Every state here would otherwise run: the counters, spend and switch agree with the broken policy.
        def state(**usage):
            state = copy.deepcopy(FIXTURES["cases"][0]["state"])
            state["usage"].update(usage)
            return state
        clean, no_counters, overspent = state(), state(counters={}), state(spend_minor=10 ** 9)
        engaged, silent = dict(clean, kill_switch="engaged"), {k: v for k, v in clean.items() if k != "kill_switch"}
        first = FIXTURES["limits"]["usage_caps"][0]
        cases = [
            ("no caps", lambda p: p.update(usage_caps=[]), no_counters),
            ("caps absent", lambda p: p.pop("usage_caps"), no_counters),
            ("caps null", lambda p: p.update(usage_caps=None), no_counters),
            ("caps not a list", lambda p: p.update(usage_caps={"reader.requests": 1}), no_counters),
            ("caps a number", lambda p: p.update(usage_caps=3), no_counters),
            ("caps not objects", lambda p: p.update(usage_caps=["reader.requests"]), no_counters),
            ("cap metric a list", lambda p: p["usage_caps"][0].update(metric=["reader.requests"]), clean),
            ("cap repeated with a higher limit", lambda p: p["usage_caps"].append(dict(first, limit=10 ** 15)), clean),
            ("cap above the largest limit", lambda p: p["usage_caps"][0].update(limit=10 ** 16), clean),
            ("cap counted over the wrong period", lambda p: p["usage_caps"][0].update(period="calendar_month"), clean),
            ("release value is engaged", lambda p: p["kill_switch"].update(release_value="engaged"), engaged),
            ("release value is null", lambda p: p["kill_switch"].update(release_value=None), dict(clean, kill_switch=None)),
            ("switch defaults to released", lambda p: p["kill_switch"].update(default="released"), silent),
            ("switch absent", lambda p: p.pop("kill_switch"), clean),
            ("staleness past a day", lambda p: p["kill_switch"].update(max_usage_staleness_minutes=1441), clean),
            ("staleness past the clock", lambda p: p["kill_switch"].update(max_usage_staleness_minutes=10 ** 30), clean),
            ("halt threshold never reached", lambda p: p["budget"].update(halt_at_percent=10 ** 9), overspent),
            ("ceiling without its approval", lambda p: p["budget"].update(approval=None), clean),
            ("approval on an impossible date", lambda p: p["budget"]["approval"].update(date="2026-02-30"), clean),
            ("approval date with a newline", lambda p: p["budget"]["approval"].update(date="2026-12-19\n"), clean),
            ("approval link with a suffix", lambda p: p["budget"]["approval"].update(
                reference="https://github.com/GenerativeFinance/gefi/issues/1608.example.invalid"), clean),
            ("budget absent", lambda p: p.pop("budget"), clean),
            ("unknown key", lambda p: p.update(override=True), clean),
        ]
        for name, change, usable in cases:
            with self.subTest(name):
                self.assertEqual(lim.decide(usable, mutate(change, FIXTURES["limits"])),
                                 {"decision": "halt", "reasons": ["limits_malformed"], "warnings": []})
        self.assertEqual(lim.decide(clean, FIXTURES["limits"])["decision"], "run")

    def test_a_cap_dropped_from_the_policy_still_halts_on_its_counter(self):
        limits = mutate(lambda p: p["usage_caps"].pop(0), FIXTURES["limits"])
        dropped = FIXTURES["limits"]["usage_caps"][0]["metric"]
        self.assertEqual(lim.decide(FIXTURES["cases"][0]["state"], limits)["reasons"], [f"usage_unknown_metric:{dropped}"])

    def test_an_approval_may_link_the_exact_comment(self):
        limits = mutate(lambda p: p["budget"]["approval"].update(
            reference="https://github.com/GenerativeFinance/gefi/issues/1608#issuecomment-1"), FIXTURES["limits"])
        self.assertEqual(lim.decide(FIXTURES["cases"][0]["state"], limits)["decision"], "run")

    def test_wrong_json_types_are_findings_or_halts_never_a_crash(self):
        def places(value, path=()):
            yield path
            for key in value if isinstance(value, dict) else range(len(value)) if isinstance(value, list) else ():
                yield from places(value[key], path + (key,))

        def put(document, path, value):
            if not path:
                return value
            document = copy.deepcopy(document)
            target = document
            for key in path[:-1]:
                target = target[key]
            target[path[-1]] = value
            return document

        state, policy = FIXTURES["cases"][0]["state"], FIXTURES["limits"]
        for value in ([["a"]], {"a": [1]}, 10 ** 30, True, None):
            for path in places(SPEC):
                with self.subTest("limits", path=path, value=value):
                    self.assertIsInstance(lim.validate_limits(put(SPEC, path, value), ISOLATION, IDENTITIES), list)
            for path in places(IDENTITIES):
                with self.subTest("identities", path=path, value=value):
                    self.assertIsInstance(lim.identities.validate_identities(put(IDENTITIES, path, value), ISOLATION), list)
            for path in places(state):
                with self.subTest("state", path=path, value=value):
                    self.assertEqual(lim.decide(put(state, path, value), policy)["decision"], "halt")
            for path in places(policy):
                if path[:2] == ("kill_switch", "applies_to") or path == ("kill_switch", "variable"):
                    continue  # the gate does not read these; `validate_limits` checks them
                with self.subTest("policy", path=path, value=value):
                    self.assertEqual(lim.decide(state, put(policy, path, value))["decision"], "halt")

    def test_non_object_state_halts(self):
        for state in (None, [], "run"):
            with self.subTest(state=state):
                self.assertEqual(lim.decide(state, FIXTURES["limits"])["reasons"], ["state_malformed"])


NEGATIVE = [
    ("wrong schema", lambda s: s.update(schema="gefi.intel-infra.limits.v0"), "schema_mismatch"),
    ("unknown key", lambda s: s.update(alerts=[]), "unknown_key"),
    ("ceiling as float", lambda s: (approve(s), s["budget"].update(monthly_ceiling_minor=25.0)), "money"),
    ("ceiling as decimal string", lambda s: (approve(s), s["budget"].update(monthly_ceiling_minor="25.00")), "money"),
    ("ceiling zero", lambda s: (approve(s), s["budget"].update(monthly_ceiling_minor=0)), "money"),
    ("ceiling negative", lambda s: (approve(s), s["budget"].update(monthly_ceiling_minor=-1)), "money"),
    ("ceiling as boolean", lambda s: (approve(s), s["budget"].update(monthly_ceiling_minor=True)), "money"),
    ("wrong minor units", lambda s: s["budget"].update(minor_unit_exponent=3), "money"),
    ("unknown currency", lambda s: s["budget"].update(currency="BTC"), "money"),
    ("ceiling set but not approved", lambda s: s["budget"].update(monthly_ceiling_minor=2500), "budget_status"),
    ("approved without a ceiling", lambda s: s["budget"].update(status="approved"), "budget_status"),
    ("approval record while unset", lambda s: s["budget"].update(approval={"role": "intelligence-owner"}), "budget_status"),
    ("approval without reference", lambda s: (approve(s), s["budget"]["approval"].update(reference="verbal")), "budget_approval"),
    ("approval by a person", lambda s: (approve(s), s["budget"]["approval"].update(role="alice")), "budget_approval"),
    ("approval date malformed", lambda s: (approve(s), s["budget"]["approval"].update(date="19/12/2026")), "budget_approval"),
    ("approval missing", lambda s: (approve(s), s["budget"].update(approval=None)), "malformed"),
    ("warn above halt", lambda s: s["budget"].update(warn_at_percent=100, halt_at_percent=90), "budget_thresholds"),
    ("halt above 100", lambda s: s["budget"].update(halt_at_percent=120), "budget_thresholds"),
    ("cap for a production worker", lambda s: s["usage_caps"].append(
        {"metric": "gefi-api.requests", "period": "utc_day", "limit": 1}), "cap_subject"),
    ("cap metric for wrong store type", lambda s: s["usage_caps"].append(
        {"metric": "ingest.rows_read", "period": "utc_day", "limit": 1}), "cap_metric"),
    ("storage measured per day", lambda s: s["usage_caps"][8].update(period="utc_day"), "cap_period"),
    ("cap as float", lambda s: s["usage_caps"][0].update(limit=2000.0), "cap_limit"),
    ("cap zero", lambda s: s["usage_caps"][0].update(limit=0), "cap_limit"),
    ("cap repeats", lambda s: s["usage_caps"].append(copy.deepcopy(s["usage_caps"][0])), "duplicate"),
    ("worker cap missing", lambda s: s.update(usage_caps=[c for c in s["usage_caps"] if c["metric"] != "reader.requests"]),
     "cap_missing"),
    ("store cap missing", lambda s: s.update(usage_caps=[c for c in s["usage_caps"] if c["metric"] != "ingest.messages"]),
     "cap_missing"),
    ("caps status unknown", lambda s: s.update(caps_status="final"), "malformed"),
    ("retention for unknown store", lambda s: s["retention"].append(
        {"store": "gefi-artifacts-prod", "max_age_days": 1, "mechanism": "r2_lifecycle_rule", "data_classes": ["ci_metadata"]}),
     "retention_store"),
    ("retention row missing", lambda s: s.update(retention=[r for r in s["retention"] if r["store"] != "artifacts"]),
     "retention_missing"),
    ("logs retention missing", lambda s: s.update(retention=[r for r in s["retention"] if r["store"] != "logs"]),
     "retention_missing"),
    ("retention repeats", lambda s: s["retention"].append(copy.deepcopy(s["retention"][0])), "duplicate"),
    ("wrong mechanism", lambda s: s["retention"][1].update(mechanism="scheduled_purge"), "retention_mechanism"),
    ("keep forever", lambda s: s["retention"][0].update(max_age_days=None), "retention_age"),
    ("queue kept past 14 days", lambda s: s["retention"][2].update(max_age_days=15), "retention_age"),
    ("customer data", lambda s: s["retention"][0]["data_classes"].append("customer_data"), "data_class_forbidden"),
    ("personal data", lambda s: s["retention"][1]["data_classes"].append("personal_data"), "data_class_forbidden"),
    ("secrets stored", lambda s: s["retention"][1]["data_classes"].append("secrets"), "data_class_forbidden"),
    ("undeclared data class", lambda s: s["retention"][1]["data_classes"].append("model_weights"), "data_class"),
    ("kill switch defaults released", lambda s: s["kill_switch"].update(default="released"), "kill_switch_default"),
    ("kill switch misses a worker", lambda s: s["kill_switch"].update(applies_to=["collector", "indexer"]),
     "kill_switch_coverage"),
    ("kill switch names a production worker", lambda s: s["kill_switch"]["applies_to"].append("gefi-api"),
     "kill_switch_coverage"),
    ("kill switch reuses a binding name", lambda s: s["kill_switch"].update(variable="INTEL_DB"), "kill_switch"),
    ("kill switch staleness unbounded", lambda s: s["kill_switch"].update(max_usage_staleness_minutes=0), "kill_switch"),
    ("runbook step missing", lambda s: s.update(shutdown_runbook=[x for x in s["shutdown_runbook"]
                                                                   if x["action"] != "pause_queue_delivery"]),
     "runbook_missing"),
    ("runbook numbering broken", lambda s: s["shutdown_runbook"][1].update(step=7), "runbook_order"),
    ("runbook starts with the kill switch", lambda s: s["shutdown_runbook"].reverse(), "runbook_order"),
    ("runbook identity lacks the permission", lambda s: step(s, "pause_queue_delivery").update(identity="auditor"),
     "runbook_permission"),
    ("runbook identity unknown", lambda s: step(s, "detach_route").update(identity="root"), "runbook_identity"),
    ("GitHub step given a Cloudflare token", lambda s: step(s, "revoke_runtime_credential").update(identity="emergency"),
     "runbook_identity"),
    ("runbook action unknown", lambda s: s["shutdown_runbook"].append(
        {"step": 6, "action": "delete_account", "identity": "emergency", "verify": "x" * 10, "reverse": "x" * 10}),
     "runbook_action"),
    ("runbook step without reversal", lambda s: s["shutdown_runbook"][0].update(reverse=""), "runbook_text"),
]


class NegativeCases(unittest.TestCase):
    def test_each_mutation_fails_closed_with_its_finding(self):
        self.assertGreaterEqual(len(NEGATIVE), 50)
        for name, fn, code in NEGATIVE:
            with self.subTest(name):
                self.assertIn(code, codes(lim.validate_limits(mutate(fn), ISOLATION, IDENTITIES)))

    def test_runbook_permission_is_read_from_the_identities_contract(self):
        idents = copy.deepcopy(IDENTITIES)
        emergency = next(t for t in idents["cloudflare_tokens"] if t["id"] == "emergency")
        emergency["permissions"] = [p for p in emergency["permissions"] if p["group"] != "Queues Write"]
        self.assertIn("runbook_permission", codes(lim.validate_limits(SPEC, ISOLATION, idents)))

    def test_a_new_store_without_caps_or_retention_is_refused(self):
        iso = copy.deepcopy(ISOLATION)
        iso["resources"].append({"id": "extra", "type": "r2", "name": "gefi-intel-extra", "allowed_workers": ["reader"]})
        found = codes(lim.validate_limits(SPEC, iso, IDENTITIES))
        self.assertIn("cap_missing", found)
        self.assertIn("retention_missing", found)


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


class Evidence(unittest.TestCase):
    def repo(self, tmp, **override):
        root = Path(tmp)
        env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@example.invalid",
                   GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@example.invalid", GIT_CONFIG_GLOBAL=os.devnull)
        run = lambda *a: subprocess.run(["git", "-C", tmp, *a], check=True, capture_output=True, env=env)
        run("init", "-q")
        write(root / "infrastructure/cloudflare/workers/api/wrangler.jsonc", '{"name": "gefi-api"}')
        docs = {"isolation.v1.json": ISOLATION, "identities.v1.json": IDENTITIES, "limits.v1.json": SPEC,
                "shutdown-fixtures.v1.json": FIXTURES}
        docs.update(override)
        for name, doc in docs.items():
            write(root / infra.INTEL_DIR / name, json.dumps(doc))
        for tool in sorted(INTEL.glob("intel_*.py")):  # evidence is verified only if the tools match the revision
            write(root / infra.INTEL_DIR / tool.name, tool.read_text(encoding="utf-8"))
        run("add", "-A")
        run("commit", "-q", "-m", "fixture")
        return root, run("rev-parse", "HEAD").stdout.decode().strip()

    def run_evidence(self, root, sha):
        d = root / infra.INTEL_DIR
        return lim.evidence(d / "limits.v1.json", root, sha, d / "isolation.v1.json", d / "identities.v1.json",
                            d / "shutdown-fixtures.v1.json")

    def test_four_subjects_at_one_commit_pass(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, sha = self.repo(tmp)
            report = self.run_evidence(root, sha)
        self.assertEqual(report["result"], "passed", report["findings"])
        self.assertEqual([s["path"].rsplit("/", 1)[1] for s in report["subjects"]],
                         ["isolation.v1.json", "identities.v1.json", "limits.v1.json", "shutdown-fixtures.v1.json"])

    def test_invalid_identities_fail_limits(self):
        bad = copy.deepcopy(IDENTITIES)
        bad["access"]["default_decision"] = "allow"
        with tempfile.TemporaryDirectory() as tmp:
            root, sha = self.repo(tmp, **{"identities.v1.json": bad})
            report = self.run_evidence(root, sha)
        self.assertEqual(report["result"], "failed")
        self.assertIn("identities_invalid", codes(report["findings"]))

    def test_fixture_mismatch_fails(self):
        bad = copy.deepcopy(FIXTURES)
        bad["cases"][1]["expect"] = {"decision": "run", "reasons": [], "warnings": []}
        with tempfile.TemporaryDirectory() as tmp:
            root, sha = self.repo(tmp, **{"shutdown-fixtures.v1.json": bad})
            report = self.run_evidence(root, sha)
        self.assertEqual(report["result"], "failed")
        self.assertIn("fixture_mismatch", codes(report["findings"]))

    def test_uncommitted_fixture_change_is_inconclusive(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, sha = self.repo(tmp)
            path = root / infra.INTEL_DIR / "shutdown-fixtures.v1.json"
            path.write_text(path.read_text() + "\n")
            self.assertEqual(self.run_evidence(root, sha)["result"], "inconclusive")

    def test_decide_cli(self):
        with tempfile.TemporaryDirectory() as tmp:
            state, limits = Path(tmp) / "state.json", Path(tmp) / "limits.json"
            limits.write_text(json.dumps(FIXTURES["limits"]))
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                state.write_text(json.dumps(FIXTURES["cases"][0]["state"]))
                self.assertEqual(lim.main(["decide", "--state", str(state), "--spec", str(limits)]), 0)
                state.write_text(json.dumps(FIXTURES["cases"][1]["state"]))
                self.assertEqual(lim.main(["decide", "--state", str(state), "--spec", str(limits)]), 4)
                state.write_text("{not json")
                self.assertEqual(lim.main(["decide", "--state", str(state), "--spec", str(limits)]), 4)
                self.assertEqual(lim.main(["decide", "--state", str(Path(tmp) / "missing.json"), "--spec", str(limits)]), 4)
            self.assertIn("state_unreadable", out.getvalue())


if __name__ == "__main__":
    unittest.main()
