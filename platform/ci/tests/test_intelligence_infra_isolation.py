"""GEFI-INT-01.01 (#1605): isolation boundary and binding allowlist for the engineering intelligence system.

The validator (`infrastructure/cloudflare/intelligence/intel_infra.py`) is pure: it reads the isolation spec and the
repository's own wrangler configs and provisions nothing. Each case below states its expected outcome independently of
the code: the finding code a mutation must raise, or that the shipped spec raises none.

- positive: the shipped spec is clean against the real production inventory;
- negative: each mutation of a copy of the spec fails closed with its named finding;
- boundary: name and binding lengths at and past their limits, placeholder zone, empty egress;
- regression: the production inventory still holds the product's known Workers, stores, hosts and zone, and the
  existing deploy pipeline cannot reach the intelligence folder;
- evidence: `passed` only when the spec bytes match an exact commit; otherwise `inconclusive` or `failed`.
"""
import copy
import contextlib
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

SPEC = json.loads((INTEL / "isolation.v1.json").read_text())


def codes(findings):
    return sorted({f["code"] for f in findings})


def fake_inventory(names=(), hosts=(), zones=(), ids=()):
    inv = infra.Inventory()
    inv.sources = [{"path": "fixture/wrangler.jsonc", "sha256": "0" * 64}]
    inv.names, inv.hosts, inv.zones, inv.resource_ids = set(names), set(hosts), set(zones), set(ids)
    return inv


PRODUCTION = fake_inventory(names={"gefi-api", "gefi-auth", "gefi-api-prod", "gefi-artifacts-prod", "gefi-jobs"},
                            hosts={"api.gefi.io", "staging.gefi.io"}, zones={"gefi.io"},
                            ids={"0123456789abcdef0123456789abcdef"})


def mutate(fn):
    spec = copy.deepcopy(SPEC)
    fn(spec)
    return spec


def worker(spec, wid):
    return next(w for w in spec["workers"] if w["id"] == wid)


def resource(spec, rid):
    return next(r for r in spec["resources"] if r["id"] == rid)


class ShippedSpec(unittest.TestCase):
    def test_shipped_spec_is_clean_against_the_real_inventory(self):
        inv = infra.production_inventory(ROOT)
        self.assertEqual(infra.validate_isolation(SPEC, inv), [])

    def test_shipped_spec_is_clean_against_the_fixture_inventory(self):
        self.assertEqual(infra.validate_isolation(SPEC, PRODUCTION), [])

    def test_shipped_spec_declares_three_workers_and_three_stores(self):
        self.assertEqual(sorted(w["name"] for w in SPEC["workers"]),
                         ["gefi-intel-collector", "gefi-intel-indexer", "gefi-intel-reader"])
        self.assertEqual(sorted((r["type"], r["name"]) for r in SPEC["resources"]),
                         [("d1", "gefi-intel-metadata"), ("queue", "gefi-intel-ingest"), ("r2", "gefi-intel-artifacts")])
        self.assertEqual(SPEC["provisioning_state"], "unprovisioned")


# (case name, mutation, finding code that must appear). Expected codes are fixed by the issue's rules, not read
# back from the implementation.
NEGATIVE = [
    ("wrong schema", lambda s: s.update(schema="gefi.intel-infra.isolation.v2"), "schema_mismatch"),
    ("unknown top-level key", lambda s: s.update(extra=True), "unknown_key"),
    ("missing workers", lambda s: s.pop("workers"), "missing_key"),
    ("empty workers", lambda s: s.update(workers=[]), "missing_key"),
    ("resources not a list", lambda s: s.update(resources={"a": 1}), "malformed"),
    ("provisioned state", lambda s: s.update(provisioning_state="provisioned"), "provisioning_state"),
    ("shared account flag", lambda s: s["account"].update(shared_with_production=True), "account_shared"),
    ("shared account flag as string", lambda s: s["account"].update(shared_with_production="false"), "account_shared"),
    ("product account ref", lambda s: s["account"].update(ref="production"), "account_shared"),
    ("account id instead of ref", lambda s: s["account"].update(ref="0123456789abcdef0123456789abcdef"), "malformed"),
    ("changed prefix", lambda s: s.update(name_prefix="gefi-"), "name_prefix"),
    ("worker name without prefix", lambda s: worker(s, "reader").update(name="intel-reader"), "name_prefix"),
    ("worker reuses production name", lambda s: worker(s, "reader").update(name="gefi-api"), "production_name"),
    ("bucket reuses production name", lambda s: resource(s, "artifacts").update(name="gefi-artifacts-prod"), "production_name"),
    ("queue reuses production name", lambda s: resource(s, "ingest").update(name="gefi-jobs"), "production_name"),
    ("two resources share a name", lambda s: resource(s, "ingest").update(name="gefi-intel-artifacts"), "duplicate"),
    ("duplicate worker id", lambda s: s["workers"].append(copy.deepcopy(s["workers"][0])), "duplicate"),
    ("service binding", lambda s: worker(s, "reader")["bindings"].append(
        {"type": "service", "binding": "INTEL_API", "resource": "metadata"}), "binding_type_forbidden"),
    ("kv binding", lambda s: worker(s, "reader")["bindings"].append(
        {"type": "kv", "binding": "INTEL_CACHE", "resource": "metadata"}), "binding_type_forbidden"),
    ("durable object binding", lambda s: worker(s, "reader")["bindings"].append(
        {"type": "durable_object", "binding": "INTEL_DO", "resource": "metadata"}), "binding_type_forbidden"),
    ("kv resource type", lambda s: s["resources"].append(
        {"id": "cache", "type": "kv", "name": "gefi-intel-cache", "allowed_workers": ["reader"]}), "resource_type_forbidden"),
    ("binding to undeclared resource", lambda s: worker(s, "reader")["bindings"].append(
        {"type": "r2", "binding": "INTEL_OTHER", "resource": "gefi-artifacts-prod"}), "unknown_resource"),
    ("binding type does not match resource", lambda s: worker(s, "reader")["bindings"].__setitem__(
        0, {"type": "r2", "binding": "INTEL_DB", "resource": "metadata"}), "binding_type_mismatch"),
    ("worker binds a store it is not allowed", lambda s: worker(s, "collector")["bindings"].append(
        {"type": "d1", "binding": "INTEL_DB", "resource": "metadata"}), "binding_not_allowed"),
    ("grant without binding", lambda s: resource(s, "metadata")["allowed_workers"].append("collector"), "grant_unused"),
    ("grant to unknown worker", lambda s: resource(s, "metadata")["allowed_workers"].append("ghost"), "unknown_worker"),
    ("binding name without INTEL_ prefix", lambda s: worker(s, "reader")["bindings"][0].update(binding="DB"), "binding_name"),
    ("binding name repeats", lambda s: worker(s, "reader")["bindings"][1].update(binding="INTEL_DB"), "duplicate"),
    ("second queue consumer", lambda s: (resource(s, "ingest")["allowed_workers"].append("reader"),
                                         worker(s, "reader")["bindings"].append(
                                             {"type": "queue_consumer", "binding": "INTEL_INGEST", "resource": "ingest"})),
     "queue_consumers"),
    ("workers.dev enabled", lambda s: worker(s, "reader").update(workers_dev=True), "workers_dev_enabled"),
    ("workers.dev missing", lambda s: worker(s, "reader").pop("workers_dev"), "missing_key"),
    ("wildcard egress", lambda s: worker(s, "collector")["egress_hosts"].append("*.github.com"), "egress_wildcard"),
    ("IP egress", lambda s: worker(s, "collector")["egress_hosts"].append("140.82.112.6"), "egress_ip_literal"),
    ("IPv6 egress", lambda s: worker(s, "collector")["egress_hosts"].append("[::1]"), "egress_ip_literal"),
    ("egress to production host", lambda s: worker(s, "collector")["egress_hosts"].append("api.gefi.io"), "egress_production"),
    ("egress under production zone", lambda s: worker(s, "collector")["egress_hosts"].append("new.gefi.io"), "egress_production"),
    ("egress to localhost", lambda s: worker(s, "collector")["egress_hosts"].append("metadata.localhost"), "egress_local"),
    ("egress with scheme", lambda s: worker(s, "collector")["egress_hosts"].append("https://api.github.com"), "egress_malformed"),
    ("egress uppercase", lambda s: worker(s, "collector")["egress_hosts"].append("API.GITHUB.COM"), "egress_malformed"),
    ("egress repeats", lambda s: worker(s, "collector")["egress_hosts"].append("api.github.com"), "duplicate"),
    ("production zone", lambda s: s["zone"].update(name="gefi.io"), "zone_production"),
    ("zone under production", lambda s: s["zone"].update(name="intel.gefi.io"), "zone_production"),
    ("zone wildcard", lambda s: s["zone"].update(name="*.example.org"), "zone_wildcard"),
    ("route subdomain malformed", lambda s: worker(s, "reader")["routes"][0].update(subdomain="Intel_API"), "route_malformed"),
    ("route path relative", lambda s: worker(s, "reader")["routes"][0].update(path="api/*"), "route_malformed"),
    ("route path inner wildcard", lambda s: worker(s, "reader")["routes"][0].update(path="/*/api"), "route_malformed"),
    ("route with explicit host", lambda s: worker(s, "reader")["routes"][0].update(host="api.gefi.io"), "unknown_key"),
    ("real-looking D1 id while unprovisioned", lambda s: resource(s, "metadata").update(
        resource_id="8c1f3c4e-1d2b-4b5a-9f00-123456789abc"), "resource_id_not_placeholder"),
    ("resource id on an R2 bucket", lambda s: resource(s, "artifacts").update(resource_id="REPLACE_WITH_INTEL_X"), "unknown_key"),
    ("secret value inline", lambda s: worker(s, "collector").update(secret_values={"INTEL_GITHUB_TOKEN": "x"}), "unknown_key"),
    ("secret name without INTEL_", lambda s: worker(s, "collector")["secrets"].append("CLOUDFLARE_API_TOKEN"), "secret_name"),
    ("secret name equals binding", lambda s: worker(s, "collector")["secrets"].append("INTEL_INGEST"), "duplicate"),
    ("owner missing", lambda s: s.pop("owner"), "missing_key"),
]


# GitHub's published artifact storage hosts (api.github.com/meta, domains.actions_inbound.full_domains, read
# 2026-12-22): productionresultssa<N>.blob.core.windows.net for N in 0-19, 30-49 and 100-199. Owner-approved on #1605.
GITHUB_STORAGE_NUMBERS = [*range(0, 20), *range(30, 50), *range(100, 200)]
GITHUB_STORAGE_HOSTS = [f"productionresultssa{n}.blob.core.windows.net" for n in GITHUB_STORAGE_NUMBERS]
DOWNLOAD_HOSTS_SNAPSHOT = ROOT / "platform/ci/intelligence/github-download-hosts.v1.json"


class CollectorEgress(unittest.TestCase):
    """The collector may reach the GitHub API and GitHub's exact artifact storage hosts, nothing else."""

    def test_collector_egress_is_the_api_plus_exactly_the_published_storage_hosts(self):
        self.assertEqual(worker(SPEC, "collector")["egress_hosts"], ["api.github.com", *GITHUB_STORAGE_HOSTS])
        self.assertEqual(len(GITHUB_STORAGE_HOSTS), 140)

    def test_only_the_collector_calls_out(self):
        for wid in ("indexer", "reader"):
            self.assertEqual(worker(SPEC, wid)["egress_hosts"], [], wid)

    def test_the_redirect_hosts_observed_on_this_repository_are_allowed(self):
        hosts = set(worker(SPEC, "collector")["egress_hosts"])
        for n in (3, 5, 6, 31):
            self.assertIn(f"productionresultssa{n}.blob.core.windows.net", hosts)

    def test_a_storage_host_outside_the_published_set_is_refused(self):
        hosts = set(worker(SPEC, "collector")["egress_hosts"])
        for n in (20, 29, 50, 99, 200):
            self.assertNotIn(f"productionresultssa{n}.blob.core.windows.net", hosts)
        spec = mutate(lambda s: worker(s, "collector")["egress_hosts"].append("*.blob.core.windows.net"))
        self.assertIn("egress_wildcard", codes(infra.validate_isolation(spec, PRODUCTION)))

    def test_every_storage_host_list_on_this_revision_is_the_same(self):
        # The CI intelligence work (#1614, draft #1819) adds its own snapshot of these hosts. The isolation spec is always
        # compared; the snapshot joins the comparison once it is in the tree, so from then on both must change together.
        lists = {"isolation.v1.json": [h for h in worker(SPEC, "collector")["egress_hosts"] if h.startswith("productionresultssa")]}
        if DOWNLOAD_HOSTS_SNAPSHOT.exists():
            lists[DOWNLOAD_HOSTS_SNAPSHOT.name] = json.loads(DOWNLOAD_HOSTS_SNAPSHOT.read_text())["hosts"]
        for name, hosts in lists.items():
            with self.subTest(name):
                self.assertEqual(len(hosts), len(set(hosts)))
                self.assertEqual(sorted(hosts), sorted(GITHUB_STORAGE_HOSTS))


class NegativeCases(unittest.TestCase):
    def test_each_mutation_fails_closed_with_its_finding(self):
        self.assertGreaterEqual(len(NEGATIVE), 50)
        for name, fn, code in NEGATIVE:
            with self.subTest(name):
                found = infra.validate_isolation(mutate(fn), PRODUCTION)
                self.assertIn(code, codes(found), found)

    def test_non_object_spec_is_malformed(self):
        for spec in ([], "spec", None, 3):
            with self.subTest(spec=spec):
                self.assertEqual(codes(infra.validate_isolation(spec, PRODUCTION)), ["malformed"])

    def test_inventory_findings_are_carried_into_the_result(self):
        inv = fake_inventory()
        inv.findings.append(infra.finding("production_inventory_unreadable", "x/wrangler.toml", "bad"))
        self.assertIn("production_inventory_unreadable", codes(infra.validate_isolation(SPEC, inv)))

    def test_a_production_name_using_the_intelligence_prefix_breaks_the_boundary(self):
        inv = fake_inventory(names={"gefi-intel-legacy"})
        self.assertIn("prefix_collision", codes(infra.validate_isolation(SPEC, inv)))

    def test_production_resource_id_is_refused_even_if_shaped_like_a_placeholder_rule_allows(self):
        inv = fake_inventory(ids={"replace_with_intel_metadata_d1_id"})
        self.assertIn("production_resource_id", codes(infra.validate_isolation(SPEC, inv)))

    def test_duplicate_keys_and_non_finite_numbers_are_malformed_input(self):
        for text in ('{"schema": "a", "schema": "b"}', '{"x": NaN}', '{"x": Infinity}', "{", ""):
            with self.subTest(text=text):
                with self.assertRaises(infra.InputError):
                    infra.loads_strict(text)


class Boundaries(unittest.TestCase):
    def test_resource_name_length(self):
        ok = "gefi-intel-" + "a" * 52  # 63 characters
        self.assertEqual(len(ok), 63)
        self.assertEqual(infra.validate_isolation(mutate(lambda s: resource(s, "artifacts").update(name=ok)), PRODUCTION), [])
        bad = ok + "a"
        self.assertIn("malformed", codes(infra.validate_isolation(
            mutate(lambda s: resource(s, "artifacts").update(name=bad)), PRODUCTION)))

    def test_binding_name_length(self):
        ok = "INTEL_" + "A" * 58  # 64 characters
        spec = mutate(lambda s: worker(s, "reader")["bindings"][0].update(binding=ok))
        self.assertEqual(infra.validate_isolation(spec, PRODUCTION), [])
        spec = mutate(lambda s: worker(s, "reader")["bindings"][0].update(binding=ok + "A"))
        self.assertIn("binding_name", codes(infra.validate_isolation(spec, PRODUCTION)))
        spec = mutate(lambda s: worker(s, "reader")["bindings"][0].update(binding="INTEL_"))
        self.assertIn("binding_name", codes(infra.validate_isolation(spec, PRODUCTION)))

    def test_placeholder_zone_and_a_separate_real_zone_are_both_accepted(self):
        self.assertEqual(infra.validate_isolation(mutate(lambda s: s["zone"].update(name="gefi-intel.example")), PRODUCTION), [])

    def test_route_host_under_a_real_zone_is_checked_against_production(self):
        # The zone itself is fine, but a production host listed exactly is still refused for a route.
        inv = fake_inventory(hosts={"intel.gefi-intel.example"}, zones={"gefi.io"})
        spec = mutate(lambda s: s["zone"].update(name="gefi-intel.example"))
        self.assertIn("route_production", codes(infra.validate_isolation(spec, inv)))

    def test_empty_egress_and_no_routes_are_allowed(self):
        spec = mutate(lambda s: (worker(s, "collector").update(egress_hosts=[]), worker(s, "reader").update(routes=[])))
        self.assertEqual(infra.validate_isolation(spec, PRODUCTION), [])

    def test_single_label_and_numeric_tld_hosts_are_malformed(self):
        for host in ("github", "api.github.123", "-bad.example.org", "a..b.org"):
            with self.subTest(host=host):
                spec = mutate(lambda s: worker(s, "collector")["egress_hosts"].append(host))
                self.assertIn("egress_malformed", codes(infra.validate_isolation(spec, PRODUCTION)))


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def copy_tools(root, tamper=None):
    """Commit the validators into a fixture repo too: evidence is verified only if the tools match the revision."""
    for tool in sorted(INTEL.glob("intel_*.py")):
        text = tool.read_text(encoding="utf-8")
        write(root / infra.INTEL_DIR / tool.name, text + ("# probe\n" if tool.name == tamper else ""))


class ProductionInventory(unittest.TestCase):
    def test_real_inventory_holds_the_known_product_resources(self):
        inv = infra.production_inventory(ROOT)
        self.assertEqual(inv.findings, [])
        for name in ("gefi-api", "gefi-api-eu", "gefi-api-us", "gefi-auth", "gefi-compliance", "gefi", "gefi-web",
                     "gefi-api-prod", "gefi-artifacts-prod", "gefi-evidence-prod", "gefi-vectors-prod",
                     "gefi-compliance-prod", "gefi-playground-api", "gefi-jobs", "gefi-models"):
            self.assertIn(name, inv.names)
        self.assertIn("api.gefi.io", inv.hosts)
        self.assertIn("gefi.io", inv.zones)
        paths = [s["path"] for s in inv.sources]
        self.assertIn("infrastructure/cloudflare/workers/api/wrangler.jsonc", paths)
        self.assertIn("platform/wrangler.jsonc", paths)
        self.assertIn("playground/apps/api/wrangler.toml", paths)
        self.assertFalse([p for p in paths if p.startswith(infra.INTEL_DIR)])
        self.assertFalse([n for n in inv.names if n.startswith(infra.NAME_PREFIX)])

    def test_placeholders_are_not_inventoried(self):
        with tempfile.TemporaryDirectory() as tmp:
            write(Path(tmp) / "w/wrangler.jsonc", """{
              // comment with "quotes" and a , trailing comma
              "name": "prod-worker", /* block */
              "d1_databases": [{"binding": "DB", "database_name": "prod-db", "database_id": "REPLACE_WITH_PROD_DB_ID"},],
              "kv_namespaces": [{"binding": "K", "id": "00000000000000000000000000000000"}],
              "vars": {"URL": "https://app.example.com/x", "LOCAL": "http://localhost:8787", "S": "a // not a comment"},
            }""")
            inv = infra.production_inventory(Path(tmp))
        self.assertEqual(inv.findings, [])
        self.assertEqual(inv.names, {"prod-worker", "prod-db"})
        self.assertEqual(inv.resource_ids, set())
        self.assertEqual(inv.hosts, {"app.example.com"})
        self.assertEqual(inv.zones, {"example.com"})

    def test_toml_env_routes_and_queues_are_inventoried(self):
        with tempfile.TemporaryDirectory() as tmp:
            write(Path(tmp) / "a/wrangler.toml", """
name = "tw"
[env.production]
name = "tw-prod"
routes = [{ pattern = "x.prod.example.net/*", zone_name = "prod.example.net" }]
[[env.production.queues.producers]]
binding = "Q"
queue = "jobs-prod"
[[env.production.d1_databases]]
binding = "DB"
database_name = "db-prod"
database_id = "8c1f3c4e-1d2b-4b5a-9f00-123456789abc"
""")
            inv = infra.production_inventory(Path(tmp))
        self.assertEqual(inv.names, {"tw", "tw-prod", "jobs-prod", "db-prod"})
        self.assertEqual(inv.resource_ids, {"8c1f3c4e-1d2b-4b5a-9f00-123456789abc"})
        self.assertIn("x.prod.example.net", inv.hosts)
        self.assertIn("prod.example.net", inv.zones)

    def test_no_config_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            inv = infra.production_inventory(Path(tmp))
        self.assertEqual(codes(inv.findings), ["production_inventory_empty"])
        self.assertIn("production_inventory_empty", codes(infra.validate_isolation(SPEC, inv)))

    def test_unreadable_config_fails_closed(self):
        for name, text in (("wrangler.jsonc", '{"name": "a", /* open'), ("wrangler.toml", "name = "),
                           ("wrangler.json", '{"name": "a", "name": "b"}'), ("wrangler.json", "[1, 2]")):
            with self.subTest(text=text), tempfile.TemporaryDirectory() as tmp:
                write(Path(tmp) / "ok/wrangler.jsonc", '{"name": "fine"}')
                write(Path(tmp) / "bad" / name, text)
                inv = infra.production_inventory(Path(tmp))
                self.assertIn("production_inventory_unreadable", codes(inv.findings))

    def test_configs_inside_the_intelligence_folder_and_node_modules_are_ignored(self):
        with tempfile.TemporaryDirectory() as tmp:
            write(Path(tmp) / "w/wrangler.jsonc", '{"name": "prod"}')
            write(Path(tmp) / infra.INTEL_DIR / "rendered/wrangler.jsonc", '{"name": "gefi-intel-reader"}')
            write(Path(tmp) / "node_modules/x/wrangler.toml", 'name = "vendored"')
            inv = infra.production_inventory(Path(tmp))
        self.assertEqual(inv.names, {"prod"})


class DeployPipelineCannotReachIntelligence(unittest.TestCase):
    """Regression guards: the definitions are reviewable files, not something the existing pipeline deploys."""

    def test_intelligence_folder_is_outside_the_pnpm_workspace(self):
        text = (ROOT / "infrastructure/cloudflare/pnpm-workspace.yaml").read_text()
        globs = [line.strip()[2:].strip().strip("\"'") for line in text.splitlines() if line.strip().startswith("- ")]
        self.assertTrue(globs)
        for glob in globs:
            self.assertFalse(glob.startswith("intelligence") or glob in ("*", "**"), glob)

    def test_deploy_workflow_does_not_name_the_intelligence_folder_or_workers(self):
        text = (ROOT / ".github/workflows/deploy-cloudflare.yml").read_text()
        self.assertNotIn("intelligence", text)
        self.assertNotIn("gefi-intel", text)

    def test_no_workflow_deploys_an_intelligence_worker(self):
        for path in sorted((ROOT / ".github/workflows").glob("*.y*ml")):
            text = path.read_text()
            with self.subTest(workflow=path.name):
                self.assertNotIn("gefi-intel-", text)
                self.assertNotIn("cloudflare/intelligence", text)

    def test_no_deployable_wrangler_config_lives_in_the_intelligence_folder(self):
        self.assertEqual([p.name for p in INTEL.rglob("*") if p.name in infra.WRANGLER_FILES], [])


class Evidence(unittest.TestCase):
    def repo(self, tmp):
        root = Path(tmp)
        env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@example.invalid",
                   GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@example.invalid", GIT_CONFIG_GLOBAL=os.devnull)
        run = lambda *a: subprocess.run(["git", "-C", tmp, *a], check=True, capture_output=True, env=env)
        run("init", "-q")
        write(root / "infrastructure/cloudflare/workers/api/wrangler.jsonc", '{"name": "gefi-api", "routes": ["api.gefi.io/*"]}')
        spec = root / infra.INTEL_DIR / "isolation.v1.json"
        write(spec, json.dumps(SPEC, indent=2))
        copy_tools(root)
        run("add", "-A")
        run("commit", "-q", "-m", "fixture")
        sha = run("rev-parse", "HEAD").stdout.decode().strip()
        return root, spec, sha

    def test_clean_spec_at_an_exact_commit_passes_and_records_digests(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, spec, sha = self.repo(tmp)
            report = infra.evidence(spec, root, sha)
            again = infra.evidence(spec, root, sha)
        self.assertEqual(report["result"], "passed", report["findings"])
        self.assertEqual(report, again)  # deterministic
        self.assertEqual(report["source"], {"sha": sha, "attribution": "verified", "reason": None})
        self.assertEqual(report["subjects"], [{"path": "infrastructure/cloudflare/intelligence/isolation.v1.json",
                                                "sha256": infra.sha256(json.dumps(SPEC, indent=2).encode()),
                                                "schema": "gefi.intel-infra.isolation.v1"}])
        self.assertEqual(report["schema"], "gefi.intel-infra.evidence.v1")
        self.assertEqual([t["path"] for t in report["tools"]], ["infrastructure/cloudflare/intelligence/intel_infra.py"])
        self.assertEqual(report["production_inventory"]["counts"]["names"], 1)

    def test_default_revision_is_head(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, spec, sha = self.repo(tmp)
            report = infra.evidence(spec, root)
        self.assertEqual((report["result"], report["source"]["sha"]), ("passed", sha))

    def test_uncommitted_change_is_inconclusive_not_passed(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, spec, sha = self.repo(tmp)
            spec.write_text(spec.read_text() + "\n")
            report = infra.evidence(spec, root, sha)
        self.assertEqual(report["result"], "inconclusive")
        self.assertIn("differs", report["source"]["reason"])

    def test_a_tool_that_differs_from_the_revision_is_inconclusive(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, spec, sha = self.repo(tmp)
            copy_tools(root, tamper="intel_infra.py")
            subprocess.run(["git", "-C", tmp, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit",
                            "-qam", "tamper"], check=True, capture_output=True, env=dict(os.environ, GIT_CONFIG_GLOBAL=os.devnull))
            sha2 = subprocess.run(["git", "-C", tmp, "rev-parse", "HEAD"], check=True, capture_output=True).stdout.decode().strip()
            report = infra.evidence(spec, root, sha2)
        self.assertEqual(report["result"], "inconclusive")
        self.assertIn("tool infrastructure/cloudflare/intelligence/intel_infra.py", report["source"]["reason"])

    def test_a_production_config_that_differs_from_the_revision_is_inconclusive(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, spec, sha = self.repo(tmp)
            config = root / "infrastructure/cloudflare/workers/api/wrangler.jsonc"
            config.write_text(config.read_text() + "\n// probe\n")
            report = infra.evidence(spec, root, sha)
        self.assertEqual(report["result"], "inconclusive")
        self.assertIn("inventory infrastructure/cloudflare/workers/api/wrangler.jsonc", report["source"]["reason"])

    def test_pinned_inventory_rejects_an_incomplete_index_path_set(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, spec, _ = self.repo(tmp)
            rel = "workers/extra/wrangler.toml"
            write(root / rel, 'name = "fixture-other-production-service"')
            def git(*args):
                return subprocess.run(["git", "-C", tmp, *args], check=True, capture_output=True,
                                      env=dict(os.environ, GIT_CONFIG_GLOBAL=os.devnull)).stdout
            git("add", rel)
            git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "new fixture config")
            sha = git("rev-parse", "HEAD").decode().strip()
            self.assertEqual(infra.evidence(spec, root, sha)["result"], "passed")
            git("rm", "--cached", "-q", rel)
            report = infra.evidence(spec, root, sha)
        self.assertEqual(report["result"], "inconclusive")
        self.assertIn("production inventory path set", report["source"]["reason"])

    def test_tree_hash_does_not_count_as_a_commit(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, spec, _ = self.repo(tmp)
            tree = subprocess.run(["git", "-C", tmp, "rev-parse", "HEAD^{tree}"],
                                  check=True, capture_output=True, text=True).stdout.strip()
            report = infra.evidence(spec, root, tree)
        self.assertEqual(report["result"], "inconclusive")
        self.assertIn("is not a commit", report["source"]["reason"])

    def test_no_subject_is_never_passed(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, spec, sha = self.repo(tmp)
            self.assertEqual(infra.build_evidence("x", root, [], [], sha)["result"], "inconclusive")

    def test_short_or_unknown_sha_is_inconclusive(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, spec, sha = self.repo(tmp)
            self.assertEqual(infra.evidence(spec, root, sha[:12])["result"], "inconclusive")
            self.assertEqual(infra.evidence(spec, root, "f" * 40)["result"], "inconclusive")

    def test_no_git_is_inconclusive(self):
        with tempfile.TemporaryDirectory() as tmp:
            write(Path(tmp) / "w/wrangler.jsonc", '{"name": "gefi-api"}')
            spec = Path(tmp) / "isolation.v1.json"
            write(spec, json.dumps(SPEC))
            report = infra.evidence(spec, Path(tmp))
        self.assertEqual(report["result"], "inconclusive")
        self.assertEqual(report["findings"], [])

    def test_findings_fail_even_at_an_exact_commit(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, spec, sha = self.repo(tmp)
            bad = mutate(lambda s: worker(s, "reader").update(name="gefi-api"))
            spec.write_text(json.dumps(bad))
            report = infra.evidence(spec, root, sha)
        self.assertEqual(report["result"], "failed")
        self.assertIn("production_name", codes(report["findings"]))

    def test_unreadable_or_malformed_subject_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, spec, sha = self.repo(tmp)
            self.assertEqual(infra.evidence(Path(tmp) / "missing.json", root, sha)["result"], "failed")
            spec.write_text("{not json")
            report = infra.evidence(spec, root, sha)
        self.assertEqual(report["result"], "failed")
        self.assertEqual(codes(report["findings"]), ["malformed"])

    def test_cli_exit_codes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, spec, sha = self.repo(tmp)
            out = Path(tmp) / "evidence.json"
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(infra.main(["validate", "--spec", str(spec), "--root", str(root),
                                             "--source-sha", sha, "--out", str(out)]), 0)
                self.assertEqual(json.loads(out.read_text())["result"], "passed")
                spec.write_text(spec.read_text() + " ")
                self.assertEqual(infra.main(["validate", "--spec", str(spec), "--root", str(root), "--source-sha", sha]), 3)
                spec.write_text("[]")
                self.assertEqual(infra.main(["validate", "--spec", str(spec), "--root", str(root), "--source-sha", sha]), 1)
            with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as ctx:
                infra.main(["apply"])
            self.assertEqual(ctx.exception.code, 2)


if __name__ == "__main__":
    unittest.main()
