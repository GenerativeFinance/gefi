"""GEFI-INT-01.03 (#1607): reviewable dry-run plan and deployment safeguards for the engineering intelligence system.

`intel_plan.py` renders wrangler configs and an operator plan from the validated contracts and has no apply path.
Expected outcomes are fixed by the issue's rules, not read from the code:

- the real repository plans (`planned`) yet the plan never reads `ready_to_apply: true`, and every approval is pending;
- rendered configs keep every placeholder, keep the kill switch engaged and name nothing in production;
- the tool refuses (and writes nothing) when a contract is invalid, when the deploy pipeline could reach the folder,
  when output would land in the repository or a non-empty directory, or when a rendered config could deploy;
- there is no apply command or flag; plans are deterministic and bound to the source commit and input digests.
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
import intel_plan as planner  # noqa: E402

DOCS = {name: json.loads((INTEL / name).read_text()) for name in
        ("isolation.v1.json", "identities.v1.json", "limits.v1.json", "shutdown-fixtures.v1.json")}
WORKSPACE = 'packages:\n  - "workers/*"\n  - "packages/*"\n  - "apps/*"\n'
WORKFLOW = "name: Deploy Cloudflare backend\non: workflow_dispatch\njobs: {}\n"


def codes(findings):
    return sorted({f["code"] for f in findings})


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def fixture_repo(tmp, docs=None, workspace=WORKSPACE, workflow=WORKFLOW, extra=None, drop_worker=None):
    root = Path(tmp)
    env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@example.invalid",
               GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@example.invalid", GIT_CONFIG_GLOBAL=os.devnull)
    run = lambda *a: subprocess.run(["git", "-C", tmp, *a], check=True, capture_output=True, env=env)
    run("init", "-q")
    write(root / "infrastructure/cloudflare/workers/api/wrangler.jsonc",
          '{"name": "gefi-api", "routes": [{"pattern": "api.gefi.io/*", "zone_name": "gefi.io"}]}')
    write(root / "infrastructure/cloudflare/pnpm-workspace.yaml", workspace)
    write(root / ".github/workflows/deploy-cloudflare.yml", workflow)
    for name, doc in (docs or DOCS).items():
        write(root / infra.INTEL_DIR / name, json.dumps(doc))
    for rel, text in (extra or {}).items():
        write(root / rel, text)
    for tool in sorted(INTEL.glob("intel_*.py")):  # evidence is verified only if the tools match the revision
        write(root / infra.INTEL_DIR / tool.name, tool.read_text(encoding="utf-8"))
    for source in sorted((INTEL / "workers").glob("*.ts")):
        if source.name != drop_worker:
            write(root / infra.INTEL_DIR / "workers" / source.name, source.read_text(encoding="utf-8"))
    run("add", "-A")
    run("commit", "-q", "-m", "fixture")
    return root, run("rev-parse", "HEAD").stdout.decode().strip()


def paths(root):
    d = root / infra.INTEL_DIR
    return {"isolation": d / "isolation.v1.json", "identities": d / "identities.v1.json",
            "limits": d / "limits.v1.json", "fixtures": d / "shutdown-fixtures.v1.json"}


class RealRepository(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.plan, cls.files, cls.findings = planner.build_plan(ROOT)
        cls.rendered = {name.split(".")[0]: json.loads(data) for name, data in cls.files.items() if name.endswith(".wrangler.json")}

    def test_contracts_plan_without_findings_but_never_ready(self):
        self.assertEqual(self.findings, [])
        self.assertIn(self.plan["result"], ("planned", "inconclusive"))  # inconclusive only with uncommitted edits
        self.assertIs(self.plan["ready_to_apply"], False)
        self.assertEqual(self.plan["mode"], "dry_run")
        self.assertTrue(self.plan["approvals"])
        self.assertEqual({a["status"] for a in self.plan["approvals"]}, {"pending"})

    def test_rendered_configs_keep_placeholders_and_engage_the_kill_switch(self):
        self.assertEqual(sorted(self.rendered), ["collector", "indexer", "reader"])
        for wid, cfg in self.rendered.items():
            with self.subTest(wid):
                self.assertEqual(cfg["account_id"], "REPLACE_WITH_INTEL_ACCOUNT_ID")
                self.assertIs(cfg["workers_dev"], False)
                self.assertEqual(cfg["vars"], {"INTEL_KILL_SWITCH": "engaged"})
                self.assertTrue(cfg["name"].startswith("gefi-intel-"))
                self.assertNotIn("services", cfg)
                self.assertNotIn("kv_namespaces", cfg)
        self.assertEqual(self.rendered["reader"]["routes"],
                         [{"pattern": "intel.REPLACE_WITH_INTEL_ZONE/api/*", "zone_name": "REPLACE_WITH_INTEL_ZONE"}])
        self.assertEqual(self.rendered["indexer"]["queues"]["consumers"][0]["queue"], "gefi-intel-ingest")
        self.assertEqual(self.rendered["collector"]["queues"], {"producers": [{"binding": "INTEL_INGEST", "queue": "gefi-intel-ingest"}]})

    def test_every_step_names_an_identity_from_the_contract(self):
        tokens = {t["id"] for t in DOCS["identities.v1.json"]["cloudflare_tokens"]}
        self.assertEqual([s["order"] for s in self.plan["steps"]], list(range(1, len(self.plan["steps"]) + 1)))
        for s in self.plan["steps"]:
            self.assertTrue(s["identity"] in tokens or s["identity"].startswith("external:"), s)
        phases = [s["phase"] for s in self.plan["steps"]]
        self.assertEqual(phases, sorted(phases, key=["provision", "deploy", "verify", "teardown"].index))
        commands = " ".join(s["command"] for s in self.plan["steps"])
        self.assertIn("--dry-run", commands)
        self.assertNotIn("gefi-api", commands)
        self.assertIn("never echoed", commands)

    def test_plan_is_deterministic_and_self_digested(self):
        again, _, _ = planner.build_plan(ROOT)
        self.assertEqual(self.plan, again)
        body = {k: v for k, v in self.plan.items() if k != "plan_sha256"}
        self.assertEqual(self.plan["plan_sha256"], infra.sha256(planner.canonical(body)))
        for wid, entry in self.plan["rendered"].items():
            self.assertEqual(entry["sha256"], infra.sha256(self.files[entry["file"]]))

    def test_the_plan_carries_every_worker_source_that_a_config_names(self):
        for cfg in self.rendered.values():
            self.assertIn(cfg["main"], self.files)
        sources = {name: data for name, data in self.files.items() if not name.endswith(".wrangler.json")}
        self.assertEqual({s["path"]: s["sha256"] for s in self.plan["worker_sources"]},
                         {f"{infra.INTEL_DIR}/{name}": infra.sha256(data) for name, data in sources.items()})
        self.assertFalse([name for name in sources if "test" in name])

    def test_real_deploy_pipeline_cannot_reach_the_folder(self):
        self.assertEqual(planner.deploy_pipeline_safeguards(ROOT), [])


class NoApplyPath(unittest.TestCase):
    def test_there_is_no_apply_command_or_flag(self):
        for argv in (["apply"], ["deploy"], ["plan", "--apply"], ["plan", "--yes"], []):
            with self.subTest(argv=argv), contextlib.redirect_stderr(io.StringIO()):
                with self.assertRaises(SystemExit) as ctx:
                    planner.main(argv)
                self.assertEqual(ctx.exception.code, 2)

    def test_tool_source_never_invokes_a_process_or_network(self):
        source = (INTEL / "intel_plan.py").read_text()
        for needle in ("subprocess", "urllib", "http.client", "socket", "os.system", "requests"):
            self.assertNotIn(needle, source)


class Planning(unittest.TestCase):
    def test_planned_writes_configs_and_plan_outside_the_repository(self):
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as out_tmp:
            root, sha = fixture_repo(tmp)
            out = Path(out_tmp) / "plan"
            args = ["plan", "--root", str(root), "--source-sha", sha, "--out", str(out)]
            args += [x for k, v in paths(root).items() for x in (f"--{k}", str(v))]
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(planner.main(args), 0)
            written = sorted(p.name for p in out.iterdir())
            plan = json.loads((out / "plan.json").read_text())
        self.assertEqual(written, ["collector.wrangler.json", "indexer.wrangler.json", "isolation.v1.json", "limits.v1.json",
                                   "plan.json", "reader.wrangler.json", "workers"])
        self.assertEqual(plan["result"], "planned")
        self.assertEqual(plan["source"], {"sha": sha, "attribution": "verified", "reason": None})
        self.assertEqual(len(plan["inputs"]), 4)
        self.assertEqual([t["path"].rsplit("/", 1)[1] for t in plan["tools"]],
                         ["intel_infra.py", "intel_identities.py", "intel_limits.py", "intel_plan.py"])

    def refused(self, **kwargs):
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as out_tmp:
            root, sha = fixture_repo(tmp, **kwargs)
            out = Path(out_tmp) / "plan"
            args = ["plan", "--root", str(root), "--source-sha", sha, "--out", str(out)]
            args += [x for k, v in paths(root).items() for x in (f"--{k}", str(v))]
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                code = planner.main(args)
            self.assertFalse(out.exists(), "nothing is written on refusal")
            return code, json.loads(buf.getvalue())

    def test_invalid_contract_is_refused(self):
        docs = copy.deepcopy(DOCS)
        docs["isolation.v1.json"]["workers"][2]["workers_dev"] = True
        code, plan = self.refused(docs=docs)
        self.assertEqual((code, plan["result"]), (1, "refused"))
        self.assertIn("contracts_invalid", codes(plan["findings"]))
        self.assertEqual(plan["rendered"], {})

    def test_workspace_that_reaches_the_folder_is_refused(self):
        for glob in ('"intelligence"', '"intelligence/*"', '"*"', '"**/*"', '"./intelligence/*"'):
            with self.subTest(glob=glob):
                code, plan = self.refused(workspace=WORKSPACE + f"  - {glob}\n")
                self.assertEqual(code, 1)
                self.assertIn("safeguard_workspace", codes(plan["findings"]))

    def test_a_config_whose_worker_is_missing_is_refused(self):
        code, plan = self.refused(drop_worker="indexer.ts")
        self.assertEqual((code, codes(plan["findings"])), (1, codes([{"code": "worker_source_missing"}])))

    def test_missing_workspace_file_is_unverifiable(self):
        code, plan = self.refused(workspace="")
        self.assertIn("safeguard_unverifiable", codes(plan["findings"]))

    def test_workflow_naming_the_system_is_refused(self):
        for text in ("run: wrangler deploy --name gefi-intel-reader\n", "working-directory: infrastructure/cloudflare/intelligence\n"):
            with self.subTest(text=text):
                code, plan = self.refused(workflow=WORKFLOW + text)
                self.assertIn("safeguard_workflow", codes(plan["findings"]))

    def test_wrangler_file_in_the_folder_is_refused(self):
        code, plan = self.refused(extra={f"{infra.INTEL_DIR}/wrangler.jsonc": '{"name": "gefi-intel-reader"}'})
        self.assertIn("safeguard_wrangler_in_repo", codes(plan["findings"]))

    def test_output_inside_the_repository_or_not_empty_is_refused(self):
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as busy:
            root, sha = fixture_repo(tmp)
            (Path(busy) / "keep.txt").write_text("x")
            base = ["plan", "--root", str(root), "--source-sha", sha]
            base += [x for k, v in paths(root).items() for x in (f"--{k}", str(v))]
            for out, code in ((root / "rendered", "output_in_repository"), (root, "output_in_repository"),
                              (Path(busy), "output_not_empty")):
                with self.subTest(out=out):
                    buf = io.StringIO()
                    with contextlib.redirect_stdout(buf):
                        self.assertEqual(planner.main(base + ["--out", str(out)]), 1)
                    response = json.loads(buf.getvalue())
                    self.assertIn(code, codes(response["findings"]))
                    digest = response.pop("plan_sha256")
                    self.assertEqual(digest, infra.sha256(planner.canonical(response)))
            self.assertFalse((root / "rendered").exists())
            self.assertEqual(sorted(p.name for p in Path(busy).iterdir()), ["keep.txt"])

    def test_uncommitted_input_is_inconclusive_and_writes_nothing(self):
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as out_tmp:
            root, sha = fixture_repo(tmp)
            p = paths(root)
            p["limits"].write_text(p["limits"].read_text() + "\n")
            out = Path(out_tmp) / "plan"
            args = ["plan", "--root", str(root), "--source-sha", sha, "--out", str(out)]
            args += [x for k, v in p.items() for x in (f"--{k}", str(v))]
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(planner.main(args), 3)
            self.assertFalse(out.exists())


    def test_workflow_and_workspace_bytes_are_pinned_even_on_benign_edits(self):
        for rel in (".github/workflows/deploy-cloudflare.yml", planner.WORKSPACE_PATH):
            with self.subTest(rel=rel), tempfile.TemporaryDirectory() as tmp:
                root, sha = fixture_repo(tmp)
                target = root / rel
                target.write_text(target.read_text() + "\n# local-only note\n")
                plan, _, findings = planner.build_plan(root, sha, paths(root))
                self.assertEqual(findings, [])
                self.assertEqual(plan["result"], "inconclusive")
                self.assertIn(f"pipeline {rel}", plan["source"]["reason"])

    def test_workflow_membership_is_pinned_in_both_directions(self):
        extra = ".github/workflows/check.yml"
        for removed in (False, True):
            with self.subTest(removed=removed), tempfile.TemporaryDirectory() as tmp:
                root, sha = fixture_repo(tmp, extra={extra: WORKFLOW} if removed else None)
                if removed:
                    (root / extra).unlink()
                else:
                    write(root / extra, WORKFLOW)
                plan, _, findings = planner.build_plan(root, sha, paths(root))
                self.assertEqual(findings, [])
                self.assertEqual(plan["result"], "inconclusive")
                self.assertIn("pipeline input path set", plan["source"]["reason"])

    def test_executed_planner_bytes_must_match_the_revision(self):
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as output:
            root, sha = fixture_repo(tmp)
            script = root / infra.INTEL_DIR / "intel_plan.py"
            script.write_text(script.read_text() + "\n# local-only planner note\n")
            out = Path(output) / "plan"
            cli = subprocess.run([sys.executable, str(script), "plan", "--source-sha", sha, "--out", str(out)],
                                 capture_output=True, text=True)
            self.assertEqual(cli.returncode, 3, cli.stderr)
            self.assertFalse(out.exists())
            plan = json.loads(cli.stdout)
            self.assertEqual(plan["result"], "inconclusive")
            self.assertIn("tool infrastructure/cloudflare/intelligence/intel_plan.py", plan["source"]["reason"])


class RenderedSafeguards(unittest.TestCase):
    def setUp(self):
        iso, lim = DOCS["isolation.v1.json"], DOCS["limits.v1.json"]
        self.rendered = {w["id"]: planner.render_worker(w, iso, lim["kill_switch"]) for w in iso["workers"]}
        self.inv = infra.Inventory()
        self.inv.names, self.inv.hosts, self.inv.zones = {"gefi-api", "gefi-artifacts-prod"}, {"api.gefi.io"}, {"gefi.io"}

    def check(self, fn):
        rendered = copy.deepcopy(self.rendered)
        fn(rendered)
        return codes(planner.rendered_safeguards(rendered, self.inv))

    def test_clean(self):
        self.assertEqual(self.check(lambda r: None), [])

    def test_each_deployable_or_production_rendering_is_refused(self):
        cases = [
            ("real account id", lambda r: r["reader"].update(account_id="0123456789abcdef0123456789abcdef"), "rendered_deployable"),
            ("workers.dev on", lambda r: r["reader"].update(workers_dev=True), "rendered_deployable"),
            ("real D1 id", lambda r: r["reader"]["d1_databases"][0].update(database_id="8c1f3c4e-1d2b-4b5a-9f00-123456789abc"),
             "rendered_deployable"),
            ("real zone", lambda r: r["reader"]["routes"][0].update(zone_name="example.org", pattern="intel.example.org/api/*"),
             "rendered_deployable"),
            ("kill switch released", lambda r: r["indexer"].update(vars={"INTEL_KILL_SWITCH": "released"}), "rendered_kill_switch"),
            ("kill switch removed", lambda r: r["indexer"].pop("vars"), "rendered_kill_switch"),
            ("production bucket", lambda r: r["reader"]["r2_buckets"][0].update(bucket_name="gefi-artifacts-prod"),
             "rendered_production_name"),
            ("production worker name", lambda r: r["reader"].update(name="gefi-api"), "rendered_production_name"),
            ("production route", lambda r: r["reader"]["routes"][0].update(pattern="intel.gefi.io/api/*"), "rendered_production_host"),
        ]
        for name, fn, code in cases:
            with self.subTest(name):
                self.assertIn(code, self.check(fn))


if __name__ == "__main__":
    unittest.main()
