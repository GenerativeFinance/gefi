"""Exact-artifact checks for Cloudflare Worker releases (#93, 9 December scope extension, steps 1-3).

Offline and stdlib only: every function works on bytes, files and values it is given. Fetching check runs,
uploading bundles or calling wrangler belongs to the workflow that uses this module.

- `manifest`: write `release-manifest.json` for bundles `verify` built: source SHA, run id and attempt, the
  environment, wrangler's version, and per component the Worker name and the SHA-256 of its bundle and resolved
  configuration, plus the digest of each D1 database's migration list. `manifest_digest` covers all of it. The
  databases must be exactly the ones the environment's components own (`databases_invalid`), so none is left out.
- `verify`: before any wrangler call, the manifest must be intact and every bundle and configuration on disk
  must be the bytes it records (`manifest_digest_mismatch` otherwise); given an expected source SHA, run id or
  run attempt, the manifest must name them (`manifest_identity_mismatch`). It must list a migration digest for
  every database its components own and no other (`databases_invalid`); given the checkout's Worker sources, each
  list's `*.sql` must still be the names and bytes it records (`manifest_digest_mismatch`, `migrations_missing`).
- `candidate`: only `refs/heads/main`, a SHA on main, `Platform / Required` and `verify` both a single
  completed success on that SHA; prod also needs a staging success with the same manifest digest.
- `candidate-check`: the read-only gate a dispatched run applies before `deploy`. From saved API responses it decides
  main ancestry (`compare/main...<sha>` is `identical` or `behind` with the SHA as merge base), takes exact-head
  evidence (`Platform / Required` check runs on that SHA; this run's own `verify` job), verifies the downloaded
  `verify` artifact for this SHA, run and attempt, with the migrations re-read from this checkout (`artifact_missing`,
  `bundle_missing`, `manifest_digest_mismatch`, `manifest_identity_mismatch`, `databases_invalid`,
  `migrations_missing`) and then applies `candidate`. It always writes its decision, refusals included.
- `readback`: each component's `/health` must say `ok: true` and name this manifest's source SHA and digest;
  `ok: true` from another version is `version_mismatch`.
- `record`: a deploy's outcome (row 8) for `candidate-check --staged`: `success` only for verified downloaded bytes
  (`record_unverified_bytes`) and a full readback; otherwise `failure` with the refusal code.
- `prior`: each component's live version before a deploy (`prior_version_unknown` if any is missing).
- `drill`: the staging partial-deployment drill (row 9): approved monitoring (`drill_monitoring_absent`), staging only
  (`drill_environment_not_staging`), a deploy stopped before the edge (`drill_order_invalid`), and every component
  reading back its recorded prior version (`restore_incomplete`) give `rolled_back`; the run stays failed.

Each refusal is a stable code. Exit status 0 means accepted, 1 refused, 2 unusable input.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys

SCHEMA = "gefi.cloudflare-release-manifest/v1"
REQUIRED = "Platform / Required"
VERIFY = "Typecheck + test"
MAIN = "refs/heads/main"
ENVIRONMENTS = ("staging", "prod")
# Release order: auth, compliance, regional api siblings (prod only), then the edge api. `verify` still builds and binds all
# of them while their sources are in the repository; since #1256 the deploy job deploys only auth.
COMPONENTS = {"staging": ("auth", "compliance", "api"), "prod": ("auth", "compliance", "api-eu", "api-us", "api")}
# Components with a D1 `DB` binding, and the Worker source directory whose `migrations/` that database takes (the
# regional siblings are built from api's sources). auth has no database. A release that leaves one of these out, or
# adds another, is refused instead of being described by whatever inventory its builder happened to pass.
D1 = {"compliance": "compliance", "api-eu": "api", "api-us": "api", "api": "api"}
_SHA = re.compile(r"^[0-9a-f]{40}$")
_DIGEST = re.compile(r"^[0-9a-f]{64}$")


class Refused(Exception):
    def __init__(self, code, detail):
        super().__init__(f"{code}: {detail}")
        self.code, self.detail = code, detail


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def tree_digest(root):
    """Digest of a bundle directory: every regular file's relative path and SHA-256, in path order."""
    root = Path(root)
    if not root.is_dir():
        raise Refused("bundle_missing", f"{root} is not a directory")
    entries = []
    for path in sorted(p for p in root.rglob("*") if p.is_file() or p.is_symlink()):
        if path.is_symlink():
            raise Refused("bundle_invalid", f"{path} is a symbolic link")
        entries.append(f"{path.relative_to(root).as_posix()}\0{sha256(path.read_bytes())}\n")
    if not entries:
        raise Refused("bundle_missing", f"{root} is empty")
    return sha256("".join(entries).encode())


def migration_digest(directory):
    """Digest of a D1 migration list: the ordered `*.sql` names and their bytes."""
    files = sorted(Path(directory).glob("*.sql"))
    if not files:
        raise Refused("migrations_missing", f"no *.sql in {directory}")
    return sha256("".join(f"{path.name}\0{sha256(path.read_bytes())}\n" for path in files).encode())


def database_sources(components):
    """{database: Worker source directory} a component list must carry; release-bundles.sh names each `<worker>/DB`."""
    return {f"{item['worker']}/DB": D1[item["component"]] for item in components if item["component"] in D1}


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def body_digest(manifest):
    return sha256(canonical({key: value for key, value in manifest.items() if key != "manifest_digest"}))


def build_manifest(*, source_sha, run_id, run_attempt, environment, wrangler, components, databases):
    """`components`: [{component, worker, bundle, config}] (paths); `databases`: {name: migrations directory}."""
    if not _SHA.match(source_sha or ""):
        raise Refused("candidate_sha_invalid", f"{source_sha!r} is not a full commit SHA")
    if environment not in ENVIRONMENTS:
        raise Refused("environment_invalid", f"{environment!r} is not one of {ENVIRONMENTS}")
    names = [item["component"] for item in components]
    if tuple(names) != COMPONENTS[environment]:
        raise Refused("components_invalid", f"{environment} deploys {COMPONENTS[environment]}, got {tuple(names)}")
    if set(databases) != set(database_sources(components)):
        raise Refused("databases_invalid", f"{environment} carries D1 migrations for {sorted(database_sources(components))}, got {sorted(databases)}")
    manifest = {
        "schema": SCHEMA, "source_sha": source_sha, "run_id": str(run_id), "run_attempt": int(run_attempt),
        "environment": environment, "wrangler": wrangler,
        "components": [{"component": item["component"], "worker": item["worker"], "bundle_sha256": tree_digest(item["bundle"]),
                        "config_sha256": sha256(Path(item["config"]).read_bytes())} for item in components],
        "d1_migrations": {name: migration_digest(path) for name, path in sorted(databases.items())},
    }
    manifest["manifest_digest"] = body_digest(manifest)
    return manifest


def verify(manifest, components, *, source_sha=None, run_id=None, run_attempt=None, workers_root=None):
    """The manifest is intact, names the expected source, run and attempt, lists every database its components own, and
    every component's bytes on disk are the ones it records. `workers_root` is the checkout's Worker source directory
    (infrastructure/cloudflare/workers): the bundles carry no SQL, so each migration list is re-read from there."""
    if not isinstance(manifest, dict) or manifest.get("schema") != SCHEMA:
        raise Refused("manifest_invalid", "not a release manifest")
    if not _DIGEST.match(str(manifest.get("manifest_digest"))) or body_digest(manifest) != manifest["manifest_digest"]:
        raise Refused("manifest_digest_mismatch", "the manifest was changed after it was written")
    # A rerun keeps the run id, so the attempt is what separates this attempt's bundles from an earlier attempt's.
    for field, expected in (("source_sha", source_sha), ("run_id", run_id), ("run_attempt", run_attempt)):
        if expected is not None and str(manifest.get(field)) != str(expected):
            raise Refused("manifest_identity_mismatch", f"the manifest names {field} {manifest.get(field)!r}, expected {str(expected)!r}")
    recorded = {item["component"]: item for item in manifest["components"]}
    listed, sources = manifest.get("d1_migrations"), database_sources(manifest["components"])
    if not isinstance(listed, dict) or set(listed) != set(sources) or not all(_DIGEST.match(str(value)) for value in listed.values()):
        raise Refused("databases_invalid", f"the manifest lists D1 migrations for {sorted(listed) if isinstance(listed, dict) else listed!r}, "
                                           f"its components own {sorted(sources)}")
    if set(components) != set(recorded):
        raise Refused("manifest_digest_mismatch", f"components on disk {sorted(components)} differ from the manifest {sorted(recorded)}")
    for name, paths in components.items():
        if tree_digest(paths["bundle"]) != recorded[name]["bundle_sha256"]:
            raise Refused("manifest_digest_mismatch", f"{name} bundle bytes differ from the manifest")
        if sha256(Path(paths["config"]).read_bytes()) != recorded[name]["config_sha256"]:
            raise Refused("manifest_digest_mismatch", f"{name} configuration differs from the manifest")
    if workers_root is not None:
        for name, directory in sorted(sources.items()):
            if migration_digest(Path(workers_root) / directory / "migrations") != listed[name]:
                raise Refused("manifest_digest_mismatch", f"{name} migrations in {directory}/migrations differ from the manifest")
    return manifest["manifest_digest"]


def _single_success(check_runs, name, sha):
    matching = [run for run in check_runs if run.get("name") == name and run.get("head_sha") == sha
                and run.get("app_slug") == "github-actions"]
    return len(matching) == 1 and matching[0].get("status") == "completed" and matching[0].get("conclusion") == "success"


def _gate(*, ref, sha, on_main, check_runs, environment):
    if environment not in ENVIRONMENTS:
        raise Refused("environment_invalid", f"{environment!r} is not one of {ENVIRONMENTS}")
    if ref != MAIN:
        raise Refused("candidate_ref_not_main", f"{ref} is not {MAIN}")
    if not _SHA.match(sha or "") or on_main is not True:
        raise Refused("candidate_not_on_main", f"{sha} is not a commit on main")
    if not _single_success(check_runs, REQUIRED, sha):
        raise Refused("candidate_required_not_success", f"{REQUIRED} is not one completed success on {sha}")
    if not _single_success(check_runs, VERIFY, sha):
        raise Refused("candidate_verify_not_success", f"{VERIFY} is not one completed success on {sha}")


def candidate(*, ref, sha, on_main, check_runs, environment, manifest_digest=None, staged=()):
    """Refuse a deploy candidate unless it is main's, green under Required and verify, and (prod) staged."""
    _gate(ref=ref, sha=sha, on_main=on_main, check_runs=check_runs, environment=environment)
    if environment == "prod":
        if not _DIGEST.match(str(manifest_digest)):
            raise Refused("manifest_not_staged", "prod needs the manifest digest that staging deployed")
        if not any(item.get("environment") == "staging" and item.get("manifest_digest") == manifest_digest
                   and item.get("outcome") == "success" for item in staged):
            raise Refused("manifest_not_staged", f"no staging success for manifest {manifest_digest}")
    return {"status": "accepted", "ref": ref, "sha": sha, "environment": environment, "manifest_digest": manifest_digest}


def on_main_from_compare(compare, sha):
    """True only when `GET compare/main...<sha>` shows the SHA is main's head or one of its ancestors."""
    if not isinstance(compare, dict) or not _SHA.match(sha or ""):
        return False
    return compare.get("status") in ("identical", "behind") and (compare.get("merge_base_commit") or {}).get("sha") == sha


def evidence(required_api, jobs_api, run_id):
    """Check-run-shaped evidence: `Platform / Required` runs from the check-runs API, and this run's own verify job."""
    found = [{"name": run.get("name"), "head_sha": run.get("head_sha"), "app_slug": (run.get("app") or {}).get("slug"),
              "status": run.get("status"), "conclusion": run.get("conclusion")}
             for run in (required_api or {}).get("check_runs", []) if run.get("name") == REQUIRED]
    found += [{"name": VERIFY, "head_sha": job.get("head_sha"), "app_slug": "github-actions", "status": job.get("status"),
               "conclusion": job.get("conclusion")}
              for job in (jobs_api or {}).get("jobs", []) if job.get("name") == VERIFY and str(job.get("run_id")) == str(run_id)]
    return found


def verify_downloaded(root, environment, *, source_sha, run_id, run_attempt, workers_root):
    """Verify `verify`'s downloaded artifact for one environment: <root>/<env>/{release-manifest.json,bundles,configs}.

    The identity is the whole of it: this source SHA, this run and this attempt. The artifact holds no SQL, so the
    migration lists are checked against `workers_root`, the caller's checkout of the same SHA."""
    if environment not in ENVIRONMENTS:
        raise Refused("environment_invalid", f"{environment!r} is not one of {ENVIRONMENTS}")
    if run_attempt is None or workers_root is None:  # `verify` skips a check it is not given; the gate never skips one
        raise ValueError("the gate needs this run's attempt and this checkout's Worker sources")
    base = Path(root) / environment
    path = base / "release-manifest.json"
    if not path.is_file():
        raise Refused("artifact_missing", f"no release manifest at {path}")
    try:
        manifest = json.loads(path.read_text())
    except ValueError as error:
        raise Refused("manifest_invalid", f"{path} is not JSON: {error}")
    if not isinstance(manifest, dict) or manifest.get("environment") != environment:
        raise Refused("manifest_invalid", f"{path} is not the {environment} manifest")
    names = tuple(item.get("component") for item in manifest.get("components", []))
    if names != COMPONENTS[environment]:
        raise Refused("manifest_invalid", f"{environment} manifest lists {names}, expected {COMPONENTS[environment]}")
    components = {}
    for name in names:
        config = base / "configs" / name / "wrangler.jsonc"
        if not config.is_file():
            raise Refused("artifact_missing", f"no {name} configuration at {config}")
        components[name] = {"bundle": base / "bundles" / name, "config": config}
    return verify(manifest, components, source_sha=source_sha, run_id=run_id, run_attempt=run_attempt, workers_root=workers_root)


def candidate_check(*, ref, sha, environment, run_id, run_attempt, compare, required_api, jobs_api, artifact_root, workers_root, staged=()):
    """The read-only deploy gate: ancestry, exact-head evidence, downloaded bytes and migrations, then `candidate`."""
    on_main, check_runs = on_main_from_compare(compare, sha), evidence(required_api, jobs_api, run_id)
    _gate(ref=ref, sha=sha, on_main=on_main, check_runs=check_runs, environment=environment)
    digest = verify_downloaded(artifact_root, environment, source_sha=sha, run_id=run_id, run_attempt=run_attempt, workers_root=workers_root)
    return candidate(ref=ref, sha=sha, on_main=on_main, check_runs=check_runs, environment=environment,
                     manifest_digest=digest, staged=staged)


def readback(manifest, health):
    """`health`: {component: parsed /health body or None}. Returns one line per component on success."""
    lines = []
    for item in manifest["components"]:
        name = item["component"]
        body = health.get(name)
        if not isinstance(body, dict):
            raise Refused("readback_missing", f"no /health body for {name}")
        if body.get("ok") is not True:
            raise Refused("readback_not_ok", f"{name} /health is not ok:true")
        release = body.get("release") if isinstance(body.get("release"), dict) else {}
        if release.get("source_sha") != manifest["source_sha"] or release.get("manifest_digest") != manifest["manifest_digest"]:
            raise Refused("version_mismatch", f"{name} answers ok:true for {release.get('source_sha')!r}/{release.get('manifest_digest')!r}, "
                                              f"not {manifest['source_sha']}/{manifest['manifest_digest']}")
        lines.append(f"readback {item['worker']} version={manifest['source_sha']} match")
    return lines


def _identity(body):
    release = body.get("release") if isinstance(body, dict) and isinstance(body.get("release"), dict) else {}
    sha, digest = release.get("source_sha"), release.get("manifest_digest")
    if not (isinstance(body, dict) and body.get("ok") is True and _SHA.match(str(sha)) and _DIGEST.match(str(digest))):
        return None
    return {"source_sha": sha, "manifest_digest": digest}


def deployment_record(manifest, health, *, verified_digest, run_id):
    """Row 8: the outcome a deploy run records and `candidate --staged` later reads.

    Only bytes that `verify_downloaded` accepted (`verified_digest`) and a full readback of this manifest give
    `outcome: success`; any other result is recorded as `failure` with its refusal code, never dropped."""
    record = {"environment": manifest["environment"], "source_sha": manifest["source_sha"],
              "manifest_digest": manifest["manifest_digest"], "run_id": str(run_id), "readback": []}
    try:
        if verified_digest != manifest["manifest_digest"]:
            raise Refused("record_unverified_bytes", f"deployed bytes verified as {verified_digest!r}, not {manifest['manifest_digest']}")
        record["readback"] = readback(manifest, health if isinstance(health, dict) else {})
    except Refused as refusal:
        return {**record, "outcome": "failure", "code": refusal.code, "detail": refusal.detail}
    return {**record, "outcome": "success"}


def prior_versions(environment, health):
    """Before a deploy: each component's live version, the target a rollback restores and reads back."""
    if environment not in ENVIRONMENTS:
        raise Refused("environment_invalid", f"{environment!r} is not one of {ENVIRONMENTS}")
    health, prior = health if isinstance(health, dict) else {}, {}
    for name in COMPONENTS[environment]:
        identity = _identity(health.get(name))
        if identity is None:
            raise Refused("prior_version_unknown", f"{name} has no ok:true /health naming a source SHA and manifest digest")
        prior[name] = identity
    return prior


def drill_decision(manifest, *, prior, deployed, restored, monitoring):
    """Row 9: the staging partial-deployment drill, decided from what the run recorded.

    `prior`: `prior_versions` before the deploy; `deployed`: components the run deployed before it stopped;
    `restored`: {component: /health body} after the restore; `monitoring`: the owner's approval for this drill,
    `{"approved": true, "reference": ...}`. The deploy must stop before the edge; every component, deployed or not,
    must read back its recorded prior version. The run itself stays failed; D1 is forward-only and only recorded."""
    environment = manifest["environment"]
    if environment != "staging":
        raise Refused("drill_environment_not_staging", f"drills run in staging only, not {environment}")
    if not (isinstance(monitoring, dict) and monitoring.get("approved") is True and str(monitoring.get("reference") or "").strip()):
        raise Refused("drill_monitoring_absent", "no approved monitoring reference for this drill")
    order = COMPONENTS[environment]
    prior = {name: _identity({"ok": True, "release": prior.get(name)}) for name in order} if isinstance(prior, dict) else {}
    if not prior or None in prior.values():
        raise Refused("prior_version_unknown", "the drill needs every component's prior version recorded before the deploy")
    if any(prior[name]["manifest_digest"] == manifest["manifest_digest"] for name in order):
        raise Refused("drill_prior_is_candidate", "a component already ran this manifest, so restoring it proves nothing")
    deployed = list(deployed)
    if not deployed or deployed != list(order[:len(deployed)]) or len(deployed) >= len(order):
        raise Refused("drill_order_invalid", f"the drill deploys a non-empty prefix of {order} and stops before the edge {order[-1]}, got {deployed}")
    restored = restored if isinstance(restored, dict) else {}
    lines, incomplete = [], []
    for item in manifest["components"]:
        name = item["component"]
        if _identity(restored.get(name)) != prior[name]:
            incomplete.append(name)
        else:
            lines.append(f"readback {item['worker']} version={prior[name]['source_sha']} prior match")
    if incomplete:
        raise Refused("restore_incomplete", f"{', '.join(incomplete)} did not read back the recorded prior version")
    return {"environment": environment, "status": "failed", "outcome": "rolled_back", "source_sha": manifest["source_sha"],
            "manifest_digest": manifest["manifest_digest"], "deployed": deployed, "stopped_before": order[len(deployed)],
            "prior": prior, "readback": lines, "monitoring": str(monitoring["reference"]),
            "d1": {"policy": "forward_only", "migrations": manifest["d1_migrations"]}}


def _components(values):
    found = {}
    for value in values:
        try:
            name, worker, bundle, config = value.split("=", 1)[0], *value.split("=", 1)[1].split(",")
        except ValueError:
            raise SystemExit(f"--component needs NAME=WORKER,BUNDLE_DIR,CONFIG, got {value!r}")
        found[name] = {"component": name, "worker": worker, "bundle": bundle, "config": config}
    return found


def _load(path):
    """A saved API response; a missing or empty file (a failed fetch) reads as {} and refuses downstream."""
    path = Path(path)
    text = path.read_text().strip() if path.is_file() else ""
    return json.loads(text) if text else {}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)
    make = commands.add_parser("manifest")
    make.add_argument("--source-sha", required=True)
    make.add_argument("--run-id", required=True)
    make.add_argument("--run-attempt", required=True, type=int)
    make.add_argument("--environment", required=True)
    make.add_argument("--wrangler", required=True)
    make.add_argument("--component", action="append", default=[], help="NAME=WORKER,BUNDLE_DIR,CONFIG, in deploy order")
    make.add_argument("--database", action="append", default=[], help="NAME=MIGRATIONS_DIR")
    make.add_argument("--output", required=True)
    check = commands.add_parser("verify")
    check.add_argument("--manifest", required=True)
    check.add_argument("--component", action="append", default=[])
    check.add_argument("--source-sha", help="refuse unless the manifest names this source SHA")
    check.add_argument("--run-id", help="refuse unless the manifest names this run id")
    check.add_argument("--run-attempt", type=int, help="refuse unless the manifest names this run attempt")
    check.add_argument("--workers", help="Worker source directory; refuse unless each D1 migration list there is the one recorded")
    check_gate = commands.add_parser("candidate-check")
    for flag in ("--ref", "--sha", "--environment", "--run-id", "--compare", "--required", "--jobs", "--artifact", "--output"):
        check_gate.add_argument(flag, required=True)
    check_gate.add_argument("--run-attempt", required=True, type=int, help="this run's attempt; a manifest from another attempt is refused")
    check_gate.add_argument("--workers", required=True, help="this checkout's infrastructure/cloudflare/workers, for the migration lists")
    check_gate.add_argument("--staged", help="JSON list of staging deployment outcomes; none yet exist (#93 rows 8 and 10)")
    gate = commands.add_parser("candidate")
    gate.add_argument("--input", required=True, help="JSON: ref, sha, on_main, check_runs, environment, manifest_digest, staged")
    back = commands.add_parser("readback")
    back.add_argument("--manifest", required=True)
    back.add_argument("--health", required=True, help="JSON: {component: /health body}")
    rec = commands.add_parser("record")
    rec.add_argument("--manifest", required=True)
    rec.add_argument("--health", required=True, help="JSON: {component: /health body} after the deploy")
    rec.add_argument("--verified-digest", required=True, help="the manifest digest verify_downloaded accepted")
    rec.add_argument("--run-id", required=True)
    rec.add_argument("--output", required=True)
    before = commands.add_parser("prior")
    before.add_argument("--environment", required=True)
    before.add_argument("--health", required=True)
    drill = commands.add_parser("drill")
    for flag in ("--manifest", "--prior", "--deployed", "--restored", "--output"):
        drill.add_argument(flag, required=True)
    drill.add_argument("--monitoring", help="JSON: the owner's monitoring approval; absent refuses")
    args = parser.parse_args(argv)
    try:
        if args.command == "manifest":
            databases = dict(value.split("=", 1) for value in args.database)
            manifest = build_manifest(source_sha=args.source_sha, run_id=args.run_id, run_attempt=args.run_attempt, environment=args.environment,
                                      wrangler=args.wrangler, components=list(_components(args.component).values()), databases=databases)
            Path(args.output).write_text(json.dumps(manifest, indent=2) + "\n")
            print(json.dumps({"status": "written", "manifest_digest": manifest["manifest_digest"]}))
        elif args.command == "verify":
            digest = verify(json.loads(Path(args.manifest).read_text()), _components(args.component),
                            source_sha=args.source_sha, run_id=args.run_id, run_attempt=args.run_attempt, workers_root=args.workers)
            print(json.dumps({"status": "verified", "manifest_digest": digest}))
        elif args.command == "candidate-check":
            context = {"ref": args.ref, "sha": args.sha, "environment": args.environment, "run_id": str(args.run_id),
                       "run_attempt": args.run_attempt}
            # The downloaded bytes are always checked and recorded, even when an earlier check refuses the candidate.
            try:
                context["artifact"] = {"status": "verified", "manifest_digest": verify_downloaded(
                    args.artifact, args.environment, source_sha=args.sha, run_id=args.run_id, run_attempt=args.run_attempt,
                    workers_root=args.workers)}
            except Refused as refusal:
                context["artifact"] = {"status": "refused", "code": refusal.code, "detail": refusal.detail}
            try:
                decision = {**context, **candidate_check(
                    ref=args.ref, sha=args.sha, environment=args.environment, run_id=args.run_id, run_attempt=args.run_attempt,
                    compare=_load(args.compare), required_api=_load(args.required), jobs_api=_load(args.jobs),
                    artifact_root=args.artifact, workers_root=args.workers, staged=_load(args.staged) if args.staged else ())}
            except Refused as refusal:
                decision = {**context, "status": "refused", "code": refusal.code, "detail": refusal.detail}
            Path(args.output).write_text(json.dumps(decision, indent=2) + "\n")
            print(json.dumps(decision))
            return 0 if decision["status"] == "accepted" else 1
        elif args.command == "record":
            record = deployment_record(json.loads(Path(args.manifest).read_text()), _load(args.health),
                                       verified_digest=args.verified_digest, run_id=args.run_id)
            Path(args.output).write_text(json.dumps(record, indent=2) + "\n")
            print(json.dumps(record))
            return 0 if record["outcome"] == "success" else 1
        elif args.command == "prior":
            print(json.dumps(prior_versions(args.environment, _load(args.health))))
        elif args.command == "drill":
            manifest = json.loads(Path(args.manifest).read_text())
            context = {"environment": manifest.get("environment"), "manifest_digest": manifest.get("manifest_digest")}
            try:
                decision = drill_decision(manifest, prior=_load(args.prior), deployed=json.loads(args.deployed),
                                          restored=_load(args.restored), monitoring=_load(args.monitoring) if args.monitoring else None)
            except Refused as refusal:
                decision = {**context, "status": "refused", "code": refusal.code, "detail": refusal.detail}
            Path(args.output).write_text(json.dumps(decision, indent=2) + "\n")
            print(json.dumps(decision))
            return 0 if decision.get("outcome") == "rolled_back" else 1
        elif args.command == "candidate":
            print(json.dumps(candidate(**json.loads(Path(args.input).read_text()))))
        else:
            for line in readback(json.loads(Path(args.manifest).read_text()), json.loads(Path(args.health).read_text())):
                print(line)
    except Refused as refusal:
        print(json.dumps({"status": "refused", "code": refusal.code, "detail": refusal.detail}))
        return 1
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(json.dumps({"status": "unusable", "detail": f"{type(error).__name__}: {error}"}))
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
