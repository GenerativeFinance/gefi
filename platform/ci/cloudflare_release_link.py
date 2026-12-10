"""Prototype, not enforced: how staging and prod Worker sets from one `verify` artifact relate (#93 row 10).

Nothing imports this module and no workflow runs it. `cloudflare_release.candidate` still refuses prod with
`manifest_not_staged` unless a staging success names prod's own manifest digest, which today cannot happen: staging
deploys auth, compliance and api; prod deploys auth, compliance, api-eu, api-us and api, so the two manifests (and
their digests) always differ. This file gives the owner evidence for choosing a linking policy; it does not choose one.

- `executable_digest`: a bundle's digest without the files wrangler writes beside the code that never run:
  `README.md` (build timestamp, Worker name) and `*.map` (absolute output directory).
- `provenance`: first verifies both environments' downloaded trees with `verify_downloaded` (every byte, unchanged
  rules), then lists per component and environment the Worker, the verified bundle digest, the executable digest,
  the configuration digest and the D1 migration digest.
- `link_preview`: what a future policy would decide for prod, given staging deployment records. It never relaxes
  byte verification; it only adds a link. Two variants are reported side by side, and neither is applied:
  - `same_component`: each prod component ran in staging under the same component name with the same executable
    and configuration bytes (regional siblings `api-eu`/`api-us` never run in staging, so this refuses today);
  - `code_linked`: each prod component's executable and configuration bytes ran in staging under some component,
    and components linked only by code are listed for the owner.
"""
import argparse
import hashlib
import json
from pathlib import Path
import sys

import cloudflare_release as release

_NOT_EXECUTED = ("README.md",)


def executable_digest(bundle):
    """`tree_digest` restricted to files that run: everything but README.md and *.map."""
    root = Path(bundle)
    release.tree_digest(root)  # same existence, emptiness and symlink refusals as the full digest
    entries = [f"{path.relative_to(root).as_posix()}\0{release.sha256(path.read_bytes())}\n"
               for path in sorted(p for p in root.rglob("*") if p.is_file())
               if path.name not in _NOT_EXECUTED and path.suffix != ".map"]
    if not entries:
        raise release.Refused("bundle_missing", f"{root} has no executable files")
    return hashlib.sha256("".join(entries).encode()).hexdigest()


def provenance(root, *, source_sha, run_id):
    """Both environments of one downloaded `verify` artifact, verified, then compared component by component."""
    digests, manifests = {}, {}
    for environment in release.ENVIRONMENTS:
        digests[environment] = release.verify_downloaded(root, environment, source_sha=source_sha, run_id=run_id)
        manifests[environment] = json.loads((Path(root) / environment / "release-manifest.json").read_text())
    components = []
    for environment in release.ENVIRONMENTS:
        base = Path(root) / environment
        databases = manifests[environment]["d1_migrations"]
        for item in manifests[environment]["components"]:
            name = item["component"]
            components.append({
                "environment": environment, "component": name, "worker": item["worker"],
                "bundle_sha256": item["bundle_sha256"], "executable_sha256": executable_digest(base / "bundles" / name),
                "config_sha256": item["config_sha256"],
                "d1_migrations_sha256": databases.get(f"{item['worker']}/DB"),
            })
    return {"source_sha": source_sha, "run_id": str(run_id), "manifest_digests": digests,
            "manifest_digests_equal": digests["staging"] == digests["prod"], "components": components}


def _staged(records, digest, source_sha, run_id):
    return [record for record in records if isinstance(record, dict) and record.get("environment") == "staging"
            and record.get("manifest_digest") == digest and record.get("outcome") == "success"
            and record.get("source_sha") == source_sha and str(record.get("run_id")) == str(run_id)]


def link_preview(root, staged, *, source_sha, run_id):
    """A non-enforcing decision preview for prod. Byte refusals from `provenance` propagate unchanged."""
    found = provenance(root, source_sha=source_sha, run_id=run_id)
    staging_digest = found["manifest_digests"]["staging"]
    preview = {"enforced": False, "source_sha": source_sha, "run_id": str(run_id), "staging_manifest_digest": staging_digest,
               "prod_manifest_digest": found["manifest_digests"]["prod"],
               # What `candidate` decides today: only a staging success naming prod's own digest admits prod.
               "current_policy": "accepted" if _staged(staged, found["manifest_digests"]["prod"], source_sha, run_id)
               else "manifest_not_staged"}
    if not _staged(staged, staging_digest, source_sha, run_id):
        return {**preview, "staged": False, "links": [], "same_component": "refused", "code_linked": "refused",
                "code": "staging_not_recorded"}
    ran = {(row["executable_sha256"], row["config_sha256"]): row["component"]
           for row in found["components"] if row["environment"] == "staging"}
    links = []
    for row in (row for row in found["components"] if row["environment"] == "prod"):
        match = ran.get((row["executable_sha256"], row["config_sha256"]))
        relation = "unlinked" if match is None else "same_component" if match == row["component"] else "code_only"
        links.append({"component": row["component"], "worker": row["worker"], "staged_as": match, "relation": relation})
    relations = {link["relation"] for link in links}
    return {**preview, "staged": True, "links": links,
            "same_component": "would_admit" if relations == {"same_component"} else "refused",
            "code_linked": "would_admit" if "unlinked" not in relations else "refused",
            "code_only": [link["component"] for link in links if link["relation"] == "code_only"],
            "unlinked": [link["component"] for link in links if link["relation"] == "unlinked"]}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("root", help="a downloaded `verify` artifact: <root>/{staging,prod}/...")
    parser.add_argument("--source-sha", required=True)
    parser.add_argument("--run-id", required=True)
    parser.add_argument("--staged", help="JSON list of deployment records; without it, print provenance only")
    args = parser.parse_args(argv)
    try:
        if args.staged:
            result = link_preview(args.root, json.loads(Path(args.staged).read_text()), source_sha=args.source_sha, run_id=args.run_id)
        else:
            result = provenance(args.root, source_sha=args.source_sha, run_id=args.run_id)
    except release.Refused as refusal:
        print(json.dumps({"status": "refused", "code": refusal.code, "detail": refusal.detail}))
        return 1
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
