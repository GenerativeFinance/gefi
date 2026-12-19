"""GEFI-INT-01.02 (#1606): least-privilege identities and Access contract for the engineering intelligence system.

`intel_identities.py` checks `identities.v1.json` against the isolation spec of #1605. Expected outcomes below are
fixed by the issue's rules (least privilege, fail closed, no bypass), not read back from the implementation:

- positive: the shipped contract is clean, and every Worker route and Worker secret is covered;
- negative: each mutation names the finding it must raise;
- boundary: TTL and session limits at and past their edges;
- evidence: two subjects (isolation and identities) both attributed to one commit, or the result is not passed;
  an invalid isolation spec fails the identities check too.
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

import intel_identities as ids  # noqa: E402
import intel_infra as infra  # noqa: E402

ISOLATION = json.loads((INTEL / "isolation.v1.json").read_text())
SPEC = json.loads((INTEL / "identities.v1.json").read_text())


def codes(findings):
    return sorted({f["code"] for f in findings})


def mutate(fn, spec=SPEC):
    spec = copy.deepcopy(spec)
    fn(spec)
    return spec


def token(spec, tid):
    return next(t for t in spec["cloudflare_tokens"] if t["id"] == tid)


def app(spec):
    return spec["access"]["applications"][0]


def policy(spec):
    return app(spec)["policies"][0]


class ShippedContract(unittest.TestCase):
    def test_shipped_contract_is_clean(self):
        self.assertEqual(ids.validate_identities(SPEC, ISOLATION), [])

    def test_roles_and_lifetimes(self):
        roles = {t["id"]: (t["role"], t["standing"], t["max_ttl_hours"]) for t in SPEC["cloudflare_tokens"]}
        self.assertEqual(roles, {"provisioner": ("provision", False, 4), "deployer": ("deploy", False, 2),
                                 "emergency": ("emergency", True, 2160), "auditor": ("audit", True, 2160)})

    def test_no_token_holds_a_forbidden_or_account_wide_worker_permission(self):
        for tok in SPEC["cloudflare_tokens"]:
            for perm in tok["permissions"]:
                self.assertNotIn(perm["group"], ids.FORBIDDEN)
                self.assertIn(perm["group"], ids.CATALOGUE)

    def test_every_route_and_secret_of_the_isolation_spec_is_covered(self):
        routes = {(w["id"], r["subdomain"], r["path"]) for w in ISOLATION["workers"] for r in w["routes"]}
        apps = {(a["worker"], a["subdomain"], a["path"]) for a in SPEC["access"]["applications"]}
        self.assertEqual(routes, apps)
        secrets = {(w["id"], s) for w in ISOLATION["workers"] for s in w["secrets"]}
        self.assertEqual(secrets, {(c["worker"], c["secret"]) for c in SPEC["runtime_credentials"]})


NEGATIVE = [
    ("wrong schema", lambda s: s.update(schema="gefi.intel-infra.identities.v0"), "schema_mismatch"),
    ("unknown key", lambda s: s.update(tokens=[]), "unknown_key"),
    ("account ref differs from isolation", lambda s: s.update(account_ref="production"), "account_mismatch"),
    ("no tokens", lambda s: s.update(cloudflare_tokens=[]), "missing_key"),
    ("duplicate token id", lambda s: s["cloudflare_tokens"].append(copy.deepcopy(s["cloudflare_tokens"][0])), "duplicate"),
    ("unknown role", lambda s: token(s, "auditor").update(role="admin"), "role_unknown"),
    ("account-wide Worker write", lambda s: token(s, "deployer")["permissions"].append(
        {"group": "Workers Scripts Write", "scope": "account"}), "permission_forbidden"),
    ("token minting", lambda s: token(s, "provisioner")["permissions"].append(
        {"group": "API Tokens Write", "scope": "account"}), "permission_forbidden"),
    ("DNS write", lambda s: token(s, "deployer")["permissions"].append({"group": "DNS Write", "scope": "zone"}),
     "permission_forbidden"),
    ("Access organisation admin", lambda s: token(s, "provisioner")["permissions"].append(
        {"group": "Access: Organizations, Identity Providers, and Groups Write", "scope": "account"}), "permission_forbidden"),
    ("billing read", lambda s: token(s, "auditor")["permissions"].append({"group": "Billing Read", "scope": "account"}),
     "permission_forbidden"),
    ("uncatalogued group", lambda s: token(s, "auditor")["permissions"].append(
        {"group": "Super Admin All Privileges", "scope": "account"}), "permission_unknown"),
    ("zone permission scoped to account", lambda s: token(s, "deployer")["permissions"][2].update(scope="account"),
     "permission_scope"),
    ("worker permission without named workers", lambda s: token(s, "deployer")["permissions"][0].pop("workers"),
     "missing_key"),
    ("worker permission with empty list", lambda s: token(s, "deployer")["permissions"][0].update(workers=[]),
     "permission_scope"),
    ("worker permission on a production worker", lambda s: token(s, "deployer")["permissions"][0]["workers"].append(
        "gefi-api"), "unknown_worker"),
    ("permission repeats", lambda s: token(s, "auditor")["permissions"].append({"group": "D1 Read", "scope": "account"}),
     "duplicate"),
    ("audit token writes", lambda s: token(s, "auditor")["permissions"].append({"group": "D1 Write", "scope": "account"}),
     "audit_writes"),
    ("emergency token can provision storage", lambda s: token(s, "emergency")["permissions"].append(
        {"group": "Workers R2 Storage Write", "scope": "account"}), "emergency_scope"),
    ("emergency token can open Access", lambda s: token(s, "emergency")["permissions"].append(
        {"group": "Access: Apps and Policies Write", "scope": "account"}), "emergency_scope"),
    ("code and Access in one token", lambda s: token(s, "provisioner")["permissions"].append(
        {"group": "Individual Workers Editor", "scope": "workers", "workers": ["reader"]}), "separation_of_duties"),
    ("holder approves itself", lambda s: token(s, "deployer").update(approver_role="intelligence-operator"),
     "separation_of_duties"),
    ("approver also holds a token", lambda s: token(s, "auditor").update(approver_role="intelligence-operator"),
     "separation_of_duties"),
    ("person instead of role", lambda s: token(s, "deployer").update(holder_role="alice@example.com"), "malformed"),
    ("standing deploy token", lambda s: token(s, "deployer").update(standing=True), "standing_write"),
    ("long just-in-time token", lambda s: token(s, "provisioner").update(max_ttl_hours=9), "ttl"),
    ("never-expiring standing token", lambda s: token(s, "auditor").update(max_ttl_hours=2161), "ttl"),
    ("ttl as float", lambda s: token(s, "auditor").update(max_ttl_hours=1.5), "ttl"),
    ("ttl as bool", lambda s: token(s, "auditor").update(max_ttl_hours=True), "ttl"),
    ("standing as string", lambda s: token(s, "auditor").update(standing="no"), "malformed"),
    ("secret in production environment", lambda s: token(s, "deployer")["secret_ref"].update(environment="cloudflare-prod"),
     "secret_store"),
    ("secret in unknown store", lambda s: token(s, "deployer")["secret_ref"].update(store="repository_file"),
     "secret_store"),
    ("product secret name", lambda s: token(s, "deployer")["secret_ref"].update(name="CLOUDFLARE_API_TOKEN"), "secret_name"),
    ("secret value inline", lambda s: token(s, "deployer")["secret_ref"].update(value="abc"), "unknown_key"),
    ("two tokens share a secret name", lambda s: token(s, "auditor")["secret_ref"].update(name="INTEL_CF_DEPLOY_TOKEN"),
     "duplicate"),
    ("two tokens share an environment", lambda s: token(s, "auditor")["secret_ref"].update(environment="intelligence-deploy"),
     "duplicate"),
    ("runtime write permission", lambda s: s["runtime_credentials"][0]["permissions"].update(contents="write"),
     "permission_write"),
    ("runtime admin permission", lambda s: s["runtime_credentials"][0]["permissions"].update(administration="read"),
     "permission_forbidden"),
    ("runtime secrets permission", lambda s: s["runtime_credentials"][0]["permissions"].update(secrets="read"),
     "permission_forbidden"),
    ("runtime other organisation", lambda s: s["runtime_credentials"][0]["repositories"].append("someone/else"),
     "repository_scope"),
    ("runtime wildcard repository", lambda s: s["runtime_credentials"][0].update(repositories=["GenerativeFinance/*"]),
     "repository_scope"),
    ("runtime long-lived", lambda s: s["runtime_credentials"][0].update(max_ttl_hours=2), "ttl"),
    ("runtime personal token", lambda s: s["runtime_credentials"][0].update(kind="personal_access_token"),
     "credential_kind"),
    ("runtime secret not in isolation spec", lambda s: s["runtime_credentials"][0].update(secret="INTEL_OTHER"),
     "secret_undeclared"),
    ("runtime on unknown worker", lambda s: s["runtime_credentials"][0].update(worker="gefi-api"), "unknown_worker"),
    ("isolation secret left uncovered", lambda s: s.update(runtime_credentials=[]), "secret_uncovered"),
    ("Access default allow", lambda s: s["access"].update(default_decision="allow"), "access_default"),
    ("bypass policy", lambda s: policy(s).update(decision="bypass"), "access_bypass"),
    ("service-auth policy", lambda s: policy(s).update(decision="service_auth"), "access_bypass"),
    ("everyone group", lambda s: policy(s).update(include_groups=["everyone"]), "access_everyone"),
    ("undeclared group", lambda s: policy(s).update(include_groups=["intelligence-other"]), "access_group"),
    ("email domain group", lambda s: s["access"]["groups"][0].update(source="email_domain"), "access_group"),
    ("MFA off", lambda s: policy(s).update(require_mfa=False), "access_mfa"),
    ("MFA as string", lambda s: policy(s).update(require_mfa="true"), "access_mfa"),
    ("only a deny policy", lambda s: policy(s).update(decision="deny"), "access_policy"),
    ("no policies", lambda s: app(s).update(policies=[]), "access_policy"),
    ("route without application", lambda s: s["access"].update(applications=[]), "access_uncovered"),
    ("application for a route that does not exist", lambda s: app(s).update(path="/admin/*"), "access_route"),
    ("week-long session", lambda s: app(s).update(session_duration_hours=168), "access_session"),
    ("IP-range rule", lambda s: policy(s).update(include_ips=["10.0.0.0/8"]), "unknown_key"),
]


class NegativeCases(unittest.TestCase):
    def test_each_mutation_fails_closed_with_its_finding(self):
        self.assertGreaterEqual(len(NEGATIVE), 55)
        for name, fn, code in NEGATIVE:
            with self.subTest(name):
                self.assertIn(code, codes(ids.validate_identities(mutate(fn), ISOLATION)))

    def test_non_object_inputs_are_malformed(self):
        for spec in ([], None, "x"):
            with self.subTest(spec=spec):
                self.assertEqual(codes(ids.validate_identities(spec, ISOLATION)), ["malformed"])

    def test_missing_isolation_spec_cannot_satisfy_coverage(self):
        found = codes(ids.validate_identities(SPEC, None))
        self.assertIn("account_mismatch", found)
        self.assertIn("access_route", found)


class Boundaries(unittest.TestCase):
    def check(self, fn, clean):
        found = ids.validate_identities(mutate(fn), ISOLATION)
        self.assertEqual(found == [], clean, found)

    def test_ttl_edges(self):
        self.check(lambda s: token(s, "provisioner").update(max_ttl_hours=8), True)
        self.check(lambda s: token(s, "provisioner").update(max_ttl_hours=0), False)
        self.check(lambda s: token(s, "auditor").update(max_ttl_hours=2160), True)
        self.check(lambda s: s["runtime_credentials"][0].update(max_ttl_hours=0), False)

    def test_session_edges(self):
        for hours, clean in ((1, True), (24, True), (0, False), (25, False)):
            with self.subTest(hours=hours):
                self.check(lambda s: app(s).update(session_duration_hours=hours), clean)

    def test_a_route_added_to_isolation_without_an_application_is_refused(self):
        iso = copy.deepcopy(ISOLATION)
        next(w for w in iso["workers"] if w["id"] == "reader")["routes"].append({"subdomain": "intel", "path": "/admin/*"})
        self.assertIn("access_uncovered", codes(ids.validate_identities(SPEC, iso)))

    def test_a_secret_added_to_isolation_without_a_credential_contract_is_refused(self):
        iso = copy.deepcopy(ISOLATION)
        next(w for w in iso["workers"] if w["id"] == "indexer")["secrets"].append("INTEL_NEW_KEY")
        self.assertIn("secret_uncovered", codes(ids.validate_identities(SPEC, iso)))


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


class Evidence(unittest.TestCase):
    def repo(self, tmp, identities=SPEC, isolation=ISOLATION):
        root = Path(tmp)
        env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@example.invalid",
                   GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@example.invalid", GIT_CONFIG_GLOBAL=os.devnull)
        run = lambda *a: subprocess.run(["git", "-C", tmp, *a], check=True, capture_output=True, env=env)
        run("init", "-q")
        write(root / "infrastructure/cloudflare/workers/api/wrangler.jsonc", '{"name": "gefi-api"}')
        write(root / infra.INTEL_DIR / "isolation.v1.json", json.dumps(isolation))
        write(root / infra.INTEL_DIR / "identities.v1.json", json.dumps(identities))
        for tool in sorted(INTEL.glob("intel_*.py")):  # evidence is verified only if the tools match the revision
            write(root / infra.INTEL_DIR / tool.name, tool.read_text(encoding="utf-8"))
        run("add", "-A")
        run("commit", "-q", "-m", "fixture")
        return root, run("rev-parse", "HEAD").stdout.decode().strip()

    def paths(self, root):
        return root / infra.INTEL_DIR / "identities.v1.json", root / infra.INTEL_DIR / "isolation.v1.json"

    def test_both_subjects_at_one_commit_pass(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, sha = self.repo(tmp)
            spec, iso = self.paths(root)
            report = ids.evidence(spec, root, sha, iso)
        self.assertEqual(report["result"], "passed", report["findings"])
        self.assertEqual(report["check"], "identities")
        self.assertEqual([s["schema"] for s in report["subjects"]],
                         ["gefi.intel-infra.isolation.v1", "gefi.intel-infra.identities.v1"])
        self.assertEqual([t["path"].rsplit("/", 1)[1] for t in report["tools"]], ["intel_infra.py", "intel_identities.py"])

    def test_uncommitted_isolation_change_is_inconclusive(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, sha = self.repo(tmp)
            spec, iso = self.paths(root)
            iso.write_text(iso.read_text() + "\n")
            report = ids.evidence(spec, root, sha, iso)
        self.assertEqual(report["result"], "inconclusive")
        self.assertIn("isolation.v1.json differs", report["source"]["reason"])

    def test_invalid_isolation_fails_identities(self):
        bad = copy.deepcopy(ISOLATION)
        bad["workers"][0]["workers_dev"] = True
        with tempfile.TemporaryDirectory() as tmp:
            root, sha = self.repo(tmp, isolation=bad)
            spec, iso = self.paths(root)
            report = ids.evidence(spec, root, sha, iso)
        self.assertEqual(report["result"], "failed")
        self.assertIn("isolation_invalid", codes(report["findings"]))

    def test_cli(self):
        bad = mutate(lambda s: policy(s).update(decision="bypass"))
        with tempfile.TemporaryDirectory() as tmp:
            root, sha = self.repo(tmp)
            spec, iso = self.paths(root)
            args = ["validate", "--spec", str(spec), "--isolation", str(iso), "--root", str(root), "--source-sha", sha]
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(ids.main(args), 0)
                spec.write_text(json.dumps(bad))
                self.assertEqual(ids.main(args), 1)


if __name__ == "__main__":
    unittest.main()
