#!/usr/bin/env python3
"""Reviewable dry-run deployment plan for the GeFi engineering intelligence system (GEFI-INT-01.03, #1607).

This tool renders what an operator WOULD create from the validated isolation (#1605), identities (#1606) and limits
(#1608) contracts. It has no apply path: no command, flag or function here calls Cloudflare, runs wrangler, reads a
credential or writes inside the repository. The plan it prints, and optionally writes to a directory OUTSIDE the
repository, contains:

- one rendered wrangler configuration per Worker, with every account, zone and resource ID left as a
  `REPLACE_WITH_INTEL_*` placeholder and the kill switch set to `engaged`, so the file cannot deploy as written;
- an ordered operator plan (provision, deploy, verify) naming the identity of #1606 each step needs, and the same
  for teardown;
- every approval the plan still needs, each `pending`: the plan never reads `ready_to_apply: true`;
- safeguard results: the contracts validate, the rendered configs name nothing in production and keep their
  placeholders, and the existing deploy pipeline (`pnpm-workspace.yaml`, every workflow) cannot reach this folder;
- the source commit, the digest of every input and tool, and the digest of the plan itself.

A plan is written only when every safeguard passes and every input is attributed to one exact commit. Otherwise the
tool prints the refusal and writes nothing.

    python3 infrastructure/cloudflare/intelligence/intel_plan.py plan --source-sha "$(git rev-parse HEAD)"
    python3 infrastructure/cloudflare/intelligence/intel_plan.py plan --out /tmp/intel-plan

Exit codes: 0 plan produced (still not ready to apply), 1 refused, 2 usage error, 3 inconclusive (inputs not
attributed to a commit; nothing written).
"""
from __future__ import annotations

import argparse
import copy
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import intel_identities as identities  # noqa: E402
import intel_infra as infra  # noqa: E402
import intel_limits as limits_mod  # noqa: E402

PLAN_SCHEMA = "gefi.intel-infra.plan.v1"
COMPATIBILITY_DATE = "2026-12-01"
ACCOUNT_PLACEHOLDER = "REPLACE_WITH_INTEL_ACCOUNT_ID"
QUEUE_CONSUMER = {"max_batch_size": 10, "max_batch_timeout": 30, "max_retries": 3}
WORKER_DIR = "workers"
WORKER_CONTRACTS = ("isolation.v1.json", "limits.v1.json")  # the Workers bundle these from the folder above theirs
NOT_DEPLOYABLE = ("Rendered by intel_plan.py for review only. Every ID is a REPLACE_WITH_INTEL_* placeholder and "
                  "INTEL_KILL_SWITCH is engaged. Provisioning needs the pending approvals listed in the plan.")
PLACEHOLDER_ANY_RE = re.compile(r"REPLACE_WITH_INTEL_[A-Z0-9_]+", re.IGNORECASE)


def render_worker(worker, isolation, kill_switch):
    """The wrangler configuration a reviewer would see for one intelligence Worker (a dict, never a file in repo)."""
    resources = {r["id"]: r for r in isolation["resources"]}
    zone = isolation["zone"]["name"]
    config = {
        "//": NOT_DEPLOYABLE,
        "name": worker["name"],
        "main": f"{WORKER_DIR}/{worker['id']}.ts",
        "account_id": ACCOUNT_PLACEHOLDER,
        "compatibility_date": COMPATIBILITY_DATE,
        "workers_dev": False,
        "vars": {kill_switch["variable"]: kill_switch["default"]},
    }
    routes = [{"pattern": f"{r['subdomain']}.{zone}{r['path']}", "zone_name": zone} for r in worker["routes"]]
    if routes:
        config["routes"] = routes
    d1, r2, producers, consumers = [], [], [], []
    for b in worker["bindings"]:
        res = resources[b["resource"]]
        if b["type"] == "d1":
            d1.append({"binding": b["binding"], "database_name": res["name"], "database_id": res["resource_id"]})
        elif b["type"] == "r2":
            r2.append({"binding": b["binding"], "bucket_name": res["name"]})
        elif b["type"] == "queue_producer":
            producers.append({"binding": b["binding"], "queue": res["name"]})
        elif b["type"] == "queue_consumer":
            consumers.append({"queue": res["name"], **QUEUE_CONSUMER})
    if d1:
        config["d1_databases"] = d1
    if r2:
        config["r2_buckets"] = r2
    if producers or consumers:
        config["queues"] = {k: v for k, v in (("producers", producers), ("consumers", consumers)) if v}
    return config


def operator_steps(isolation, idents):
    """Ordered provision, deploy and verify steps, and teardown in reverse; each names its #1606 identity."""
    tokens = {t["id"]: t for t in idents["cloudflare_tokens"]}
    steps = []
    for res in isolation["resources"]:
        command = {"d1": f"wrangler d1 create {res['name']}", "r2": f"wrangler r2 bucket create {res['name']}",
                   "queue": f"wrangler queues create {res['name']}"}[res["type"]]
        steps.append({"phase": "provision", "identity": "provisioner", "command": command})
    for app in idents["access"]["applications"]:
        steps.append({"phase": "provision", "identity": "provisioner",
                      "command": f"create Access application {app['id']} for {app['subdomain']}.<zone>{app['path']} "
                                 f"(deny by default; allow {', '.join(p['include_groups'][0] for p in app['policies'])}; MFA)"})
    for res in isolation["resources"]:
        if res["type"] == "r2":
            steps.append({"phase": "provision", "identity": "provisioner",
                          "command": f"set the lifecycle rule on {res['name']} from limits.v1.json retention"})
    for worker in isolation["workers"]:
        for secret in worker["secrets"]:
            steps.append({"phase": "deploy", "identity": "deployer",
                          "command": f"wrangler secret put {secret} --name {worker['name']} (value from its store; never echoed)"})
        steps.append({"phase": "deploy", "identity": "deployer",
                      "command": f"wrangler deploy --config <rendered>/{worker['id']}.wrangler.json --dry-run, then without --dry-run"})
    steps.append({"phase": "verify", "identity": "auditor",
                  "command": "read back every Worker, binding, route, Access policy and lifecycle rule; compare with this plan"})
    steps.append({"phase": "verify", "identity": "auditor",
                  "command": "confirm every Worker reports INTEL_KILL_SWITCH=engaged and the gate halts (no usage evidence yet)"})
    teardown = [{"phase": "teardown", "identity": "emergency", "command": "run the shutdown runbook of limits.v1.json, steps 1 to 5"}]
    for worker in reversed(isolation["workers"]):
        teardown.append({"phase": "teardown", "identity": "deployer", "command": f"wrangler delete --name {worker['name']}"})
    for res in reversed(isolation["resources"]):
        command = {"d1": f"wrangler d1 delete {res['name']}", "r2": f"wrangler r2 bucket delete {res['name']} (after retention export, if any)",
                   "queue": f"wrangler queues delete {res['name']}"}[res["type"]]
        teardown.append({"phase": "teardown", "identity": "provisioner", "command": command})
    teardown.append({"phase": "teardown", "identity": "external:cloudflare-account-owner",
                     "command": "revoke every intelligence API token; delete the Access application"})
    for i, step in enumerate(steps + teardown, 1):
        step["order"] = i
        ident = step["identity"]
        step["identity_kind"] = "external" if ident.startswith("external:") else (
            "just_in_time" if tokens.get(ident, {}).get("standing") is False else "standing")
    return steps + teardown


def approvals(limits):
    """Everything a human must still decide or confirm; v1 can record none of them, so all are pending."""
    budget = limits["budget"]
    return [
        {"id": "owner-authorizes-provisioning", "status": "pending",
         "detail": "Separate owner authorization to provision, deploy or spend (#1593)."},
        {"id": "independent-review", "status": "pending",
         "detail": "A reviewer other than the author approves #1605, #1606, #1607 and #1608."},
        {"id": "budget-ceiling", "status": "pending",
         "detail": f"Budget status is {budget['status']!r}; the gate halts until a ceiling is approved."},
        {"id": "caps-and-retention", "status": "pending",
         "detail": f"Caps are {limits['caps_status']!r} and retention is {limits['retention_status']!r}."},
        {"id": "separate-account", "status": "pending",
         "detail": "The operator confirms the intelligence account is not the product account (#1605)."},
        {"id": "separate-zone", "status": "pending",
         "detail": "The owner chooses the intelligence zone; it may not be gefi.io or under it."},
        {"id": "permission-groups-live", "status": "pending",
         "detail": "Each permission group name in identities.v1.json is confirmed against Cloudflare's live list."},
        {"id": "identity-provider-and-holders", "status": "pending",
         "detail": "Identity provider, the intelligence-engineers group and role holders (#1256 row 2, #1258)."},
        {"id": "gate-register", "status": "pending",
         "detail": "The platform gate register (#1281) records this system's rows before any data enters."},
        {"id": "usage-evidence-source", "status": "pending",
         "detail": "A usage-evidence producer exists; until then the gate halts with usage_missing."},
        {"id": "ingest-key-custody", "status": "pending",
         "detail": "Who creates, holds and rotates INTEL_INGEST_KEYS (#1618). The v1 contracts name no such secret, so a v2 must "
                   "add it for the collector and the indexer; until then both refuse with keyring_invalid."},
        {"id": "access-verification-values", "status": "pending",
         "detail": "INTEL_ACCESS_ISSUER, INTEL_ACCESS_AUDIENCE, INTEL_ACCESS_KEYS and INTEL_PROJECT for the reader, and who updates "
                   "the keys when Access rotates them (#1606). They are public values; without them the reader refuses everyone."},
        {"id": "processing-runtime", "status": "pending",
         "detail": "Where the Python parser and redaction (#1616, #1617) run. Until then the collector has no processing step."},
    ]


WORKSPACE_PATH = "infrastructure/cloudflare/pnpm-workspace.yaml"
WORKSPACE_PACKAGES = {"workers/*", "packages/*", "apps/*"}
WORKSPACE_ENTRY = re.compile(r"""-\s+(?:"([^"\\]+)"|'([^']+)'|([a-z]+/\*))""")


def _is_workflow(path):
    return Path(path).parent.as_posix() == ".github/workflows" and Path(path).suffix in {".yml", ".yaml"}


def _pipeline_snapshot(root):
    """Check the declared product boundary over the bytes reported in the plan."""
    root = Path(root)
    out, files = [], []

    def take(path):
        rel = path.relative_to(root).as_posix()
        try:
            data = path.read_bytes()
            text = data.decode("utf-8")
        except (OSError, UnicodeError):
            out.append(infra.finding("safeguard_unverifiable", rel, "cannot read the file as UTF-8"))
            return None
        files.append({"path": rel, "sha256": infra.sha256(data)})
        return text

    workspace = take(root / WORKSPACE_PATH)
    if workspace is not None:
        lines = [line.strip() for line in workspace.splitlines() if line.strip() and not line.lstrip().startswith("#")]
        entries = [WORKSPACE_ENTRY.fullmatch(line) for line in lines[1:]]
        globs = [next(group for group in entry.groups() if group is not None) for entry in entries if entry]
        if not lines or lines[0] != "packages:" or not globs or len(globs) != len(lines) - 1:
            out.append(infra.finding("safeguard_unverifiable", WORKSPACE_PATH, "expected the reviewed package-list format"))
        elif set(globs) != WORKSPACE_PACKAGES or len(globs) != len(WORKSPACE_PACKAGES):
            out.append(infra.finding("safeguard_workspace", WORKSPACE_PATH, "package list differs from the reviewed product roots"))

    workflows = sorted(p for p in (root / ".github/workflows").glob("*") if _is_workflow(p.relative_to(root)))
    if not workflows:
        out.append(infra.finding("safeguard_unverifiable", ".github/workflows", "no workflow found to check"))
    for wf in workflows:
        text = take(wf)
        if text is not None and ("gefi-intel-" in text or "cloudflare/intelligence" in text):
            out.append(infra.finding("safeguard_workflow", f".github/workflows/{wf.name}", "names the intelligence system"))
    intel = root / infra.INTEL_DIR
    for p in sorted(intel.rglob("*")):
        if p.name in infra.WRANGLER_FILES:
            out.append(infra.finding("safeguard_wrangler_in_repo", p.relative_to(root).as_posix(), "a deployable config in the repo"))
    return out, files


def deploy_pipeline_safeguards(root):
    """Checks that the existing product deploy path cannot reach the intelligence folder."""
    return _pipeline_snapshot(root)[0]


def _pipeline_attribution(root, source, files):
    sha = source["sha"]
    reasons = [source["reason"]] if source["reason"] else []
    names = infra.revision_paths(root, sha)
    inspected = {entry["path"] for entry in files}
    if names is None or ({name for name in names if _is_workflow(name)} | {WORKSPACE_PATH}) != inspected:
        reasons.append(f"pipeline input path set differs from revision {sha}")
    reasons.extend(infra.file_attribution_reasons(root, sha, files, "pipeline"))
    if reasons:
        return {"sha": sha, "attribution": "unverified", "reason": "; ".join(reasons)}
    return source


def rendered_safeguards(rendered, inv, switch_var="INTEL_KILL_SWITCH"):
    """The rendered configs name nothing in production and keep their placeholders."""
    out = []
    probe = infra.Inventory()
    for wid, config in sorted(rendered.items()):
        probe.add_config(config)
        if config.get("account_id") != ACCOUNT_PLACEHOLDER:
            out.append(infra.finding("rendered_deployable", wid, "account_id is not the placeholder"))
        if config.get("workers_dev") is not False:
            out.append(infra.finding("rendered_deployable", wid, "workers_dev is not false"))
        for db in config.get("d1_databases", []):
            if not infra.INTEL_PLACEHOLDER_RE.match(str(db.get("database_id"))):
                out.append(infra.finding("rendered_deployable", wid, "a D1 id is not a placeholder"))
        for route in config.get("routes", []):
            if not PLACEHOLDER_ANY_RE.search(route.get("zone_name", "")):
                out.append(infra.finding("rendered_deployable", wid, "a route names a real zone; v1 plans keep the zone placeholder"))
        variables = config.get("vars") if isinstance(config.get("vars"), dict) else {}
        if variables.get(switch_var) != "engaged":
            out.append(infra.finding("rendered_kill_switch", wid, f"{switch_var} is not engaged"))
    for name in sorted(probe.names & inv.names):
        out.append(infra.finding("rendered_production_name", "rendered", f"{name!r} is a production name"))
    for host in sorted(probe.hosts):
        if not PLACEHOLDER_ANY_RE.search(host):
            conflict = inv.host_conflict(host)
            if conflict:
                out.append(infra.finding("rendered_production_host", "rendered", f"{host!r} sits under {conflict!r}"))
    return out


def build_plan(root=infra.REPO, source_sha=None, paths=None):
    """(plan dict, {file name: bytes}, findings). The files are the rendered configs and the Worker sources they name.
    The plan always reads ready_to_apply false."""
    paths = paths or {}
    root = Path(root)
    report, (isolation, idents, limits), inv = limits_mod.checked_snapshot(
        paths.get("limits", limits_mod.DEFAULT_SPEC), root, source_sha,
        paths.get("isolation", infra.DEFAULT_SPEC), paths.get("identities", identities.DEFAULT_SPEC),
        paths.get("fixtures", limits_mod.FIXTURES), tools=(Path(__file__),))
    findings = list(report["findings"])
    if findings:
        findings.insert(0, infra.finding("contracts_invalid", "contracts", f"{len(findings)} contract finding(s)"))
    pipeline_findings, pipeline_files = _pipeline_snapshot(root)
    findings += pipeline_findings
    source = _pipeline_attribution(root, report["source"], pipeline_files)
    rendered, steps, pending, sources = {}, [], [], {}
    if not report["findings"]:
        rendered = {w["id"]: render_worker(w, isolation, limits["kill_switch"]) for w in isolation["workers"]}
        findings += rendered_safeguards(rendered, inv, limits["kill_switch"]["variable"])
        sources, missing = worker_sources(root, isolation["workers"])
        findings += missing
        steps = operator_steps(isolation, idents)
        pending = approvals(limits)
    source_files = [{"path": f"{infra.INTEL_DIR}/{name}", "sha256": infra.sha256(data)} for name, data in sorted(sources.items())]
    unattributed = infra.file_attribution_reasons(root, source["sha"], source_files, "worker source") if source_files else []
    if unattributed:
        source = {**source, "attribution": "unverified", "reason": "; ".join(filter(None, [source["reason"], *unattributed]))}
    if findings:
        result = "refused"
    elif source["attribution"] != "verified":
        result = "inconclusive"
    else:
        result = "planned"
    plan = {
        "schema": PLAN_SCHEMA,
        "mode": "dry_run",
        "result": result,
        "ready_to_apply": False,
        "source": source,
        "inputs": report["subjects"],
        "tools": report["tools"],
        "production_inventory": report["production_inventory"],
        "pipeline_inputs": pipeline_files,
        "worker_sources": source_files,
        "rendered": {wid: {"file": f"{wid}.wrangler.json", "sha256": infra.sha256(canonical(cfg))}
                     for wid, cfg in sorted(rendered.items())},
        "steps": steps,
        "approvals": pending,
        "findings": sorted(findings, key=lambda x: (x["path"], x["code"], x["detail"])),
    }
    plan["plan_sha256"] = infra.sha256(canonical(plan))
    return plan, {**{f"{wid}.wrangler.json": canonical(cfg) for wid, cfg in rendered.items()}, **sources}, plan["findings"]


def worker_sources(root, workers):
    """({path below this folder: bytes}, findings): every file a rendered config needs, read once."""
    folder, out, files = Path(root) / infra.INTEL_DIR, [], {}
    for path in sorted((folder / WORKER_DIR).glob("*.ts")):
        if not path.name.endswith(".test.ts"):
            files[f"{WORKER_DIR}/{path.name}"] = path.read_bytes()
    files.update({name: (folder / name).read_bytes() for name in WORKER_CONTRACTS if (folder / name).is_file()})
    for name in [*(f"{WORKER_DIR}/{worker['id']}.ts" for worker in workers), *WORKER_CONTRACTS]:
        if name not in files:
            out.append(infra.finding("worker_source_missing", f"{infra.INTEL_DIR}/{name}", "a rendered config needs this file"))
    return files, out


def canonical(obj) -> bytes:
    return (json.dumps(obj, indent=2, sort_keys=True) + "\n").encode("utf-8")


def check_out_dir(out, root):
    """An output directory must be outside the repository, so a rendered config is never committed or deployed."""
    out, root = Path(out).resolve(), Path(root).resolve()
    if out == root or root in out.parents:
        return infra.finding("output_in_repository", str(out), "write plans outside the repository")
    if out.exists() and (not out.is_dir() or any(out.iterdir())):
        return infra.finding("output_not_empty", str(out), "use a new or empty directory")
    return None


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    sub = parser.add_subparsers(dest="command", required=True)
    plan_cmd = sub.add_parser("plan", help="render the dry-run plan (there is no apply command)")
    plan_cmd.add_argument("--root", type=Path, default=infra.REPO)
    plan_cmd.add_argument("--source-sha")
    plan_cmd.add_argument("--out", type=Path, help="an empty directory outside the repository")
    for key in ("isolation", "identities", "limits", "fixtures"):
        plan_cmd.add_argument(f"--{key}", type=Path)
    args = parser.parse_args(argv)
    paths = {k: getattr(args, k) for k in ("isolation", "identities", "limits", "fixtures") if getattr(args, k)}
    plan, files, findings = build_plan(args.root, args.source_sha, paths)
    if args.out is not None:
        problem = check_out_dir(args.out, args.root)
        if problem:
            del plan["plan_sha256"]
            plan.update(result="refused", findings=[*plan["findings"], problem])
            plan["plan_sha256"] = infra.sha256(canonical(plan))
        elif plan["result"] == "planned":
            args.out.mkdir(parents=True, exist_ok=True)
            (args.out / WORKER_DIR).mkdir()
            for name, data in files.items():
                (args.out / name).write_bytes(data)
            (args.out / "plan.json").write_bytes(canonical(plan))
    sys.stdout.write(canonical(plan).decode())
    return {"planned": 0, "refused": 1, "inconclusive": 3}[plan["result"]]


if __name__ == "__main__":
    sys.exit(main())
