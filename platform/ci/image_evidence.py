"""SBOM and vulnerability scan of the images the container smoke just built and tested (#1286).

platform-docker.yml runs this after docker-smoke.py. For the api, web, quant and verifier images named in the smoke's
`result.json`, and never rebuilt:

1. `docker save` writes the image as an OCI layout; `container_inventory.py` binds every blob by digest and lists its packages;
2. `image_sbom.py` turns that list into a CycloneDX 1.6 SBOM and validates it against the pinned schema;
3. Trivy, pinned by digest, scans the same layout with no network. The vulnerability database is fetched once, before the scans;
4. `image_scan_policy.py` decides, against `platform/security/dispositions.json`.

Each image gets `<image>/{inventory,...}.json`, `sbom.cdx.json`, `scan.json` and Trivy's own `trivy.json`; `summary.json` has the verdicts and
the digest of every SBOM and scan. All four images are always reported. Notices missing from an image are recorded here and do not
decide the result: they are #92's.

Exit 0: all four passed. Exit 1: any failed, or could not be scanned (`blocked`, never a pass). Exit 2: no smoke result to read.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile

import container_inventory
import image_sbom
import image_scan_policy

PLATFORM = Path(__file__).resolve().parents[1]
IMAGES = ("api", "web", "quant", "verifier")
TRIVY = "0.76.2"
# Pinned by digest because a tag can move: in March 2026 a compromised account pushed malicious Trivy images to Docker Hub.
TRIVY_IMAGE = f"docker.io/aquasec/trivy:{TRIVY}@sha256:8f6bb947dbc528902e11f2f5be52f7b519f6a39d5d148f41166f2040499768fb"
DATABASES = ("ghcr.io/aquasecurity/trivy-db:2", "docker.io/aquasec/trivy-db:2")


class Unavailable(Exception):
    """The scan did not complete, which is reported as blocked."""


def run(command, timeout=600):
    try:
        done = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise Unavailable(type(error).__name__) from None
    if done.returncode:
        print(done.stdout[-2000:], file=sys.stderr)
        raise Unavailable(f"{' '.join(command[:2])} exited {done.returncode}")
    return done.stdout


def export(reference, layout):
    """Unpack `docker save` as it is written: the web image is over 3 GB, and a hosted runner has no room for two copies."""
    with subprocess.Popen(["docker", "save", reference], stdout=subprocess.PIPE) as saving:
        with tarfile.open(fileobj=saving.stdout, mode="r|") as stream:
            stream.extractall(layout, filter="data")
        saving.stdout.read()
    if saving.returncode:
        raise Unavailable(f"docker save exited {saving.returncode}")


def trivy(cache, *arguments, mounts=(), network=True):
    command = ["docker", "run", "--rm", "--user", f"{os.getuid()}:{os.getgid()}", "--cap-drop", "ALL"]
    if not network:
        command += ["--network", "none"]
    for source, target in ((cache, "/cache"), *mounts):
        command += ["--volume", f"{source}:{target}"]
    run([*command, TRIVY_IMAGE, "--cache-dir", "/cache", "image", *arguments])


def fetch_database(cache):
    """When the vulnerability database was last updated, from the first registry that answers."""
    reason = None
    for repository in DATABASES:
        try:
            trivy(cache, "--download-db-only", "--db-repository", repository)
            return json.loads((cache/"db"/"metadata.json").read_text())["UpdatedAt"]
        except (Unavailable, OSError, ValueError, KeyError) as error:
            reason = error
    raise Unavailable(f"vulnerability database: {reason}")


def scan(cache, layout, folder, config_digest):
    """Findings from Trivy's report, refused unless it is about the image that was inventoried."""
    trivy(cache, "--skip-db-update", "--skip-java-db-update", "--offline-scan", "--scanners", "vuln", "--format", "json",
          "--input", "/image", "--output", "/out/trivy.json", network=False,
          mounts=((layout, "/image:ro"), (folder, "/out")))
    try:
        report = json.loads((folder/"trivy.json").read_text())
        if report["Metadata"]["ImageID"] != config_digest:
            raise Unavailable("the scan is of another image")
        # An image with no recognised operating system is scanned as if it had no packages.
        if not report["Metadata"]["OS"]["Family"] or not report["Results"]:
            raise Unavailable("no operating system packages were recognised")
        return [{"advisory": row["VulnerabilityID"], "package": row["PkgName"], "installed": row.get("InstalledVersion"),
                 "fixed": row.get("FixedVersion"), "vendorStatus": row.get("Status"), "severity": row["Severity"].lower()}
                for result in report["Results"] for row in result.get("Vulnerabilities") or []]
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        raise Unavailable(f"trivy.json: {type(error).__name__}") from None


def digest(path):
    return "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()


def examine(name, reference, revision, out, cache, database, dispositions):
    """One image's row for summary.json."""
    folder = out/name
    folder.mkdir(parents=True)
    row = {"image": name, "status": "failed", "imageDigest": None, "notices": None}
    with tempfile.TemporaryDirectory(dir=os.environ.get("RUNNER_TEMP")) as scratch:
        layout = Path(scratch)/"layout"
        try:
            export(reference, layout)
            code = container_inventory.main([str(layout), "--source-revision", revision, "--image", name, "--dockerfile",
                                             f"platform/infra/docker/Dockerfile.{name}", "--context", str(PLATFORM), "--out", str(folder/"inventory")])
        except (Unavailable, tarfile.TarError, OSError) as error:
            return {**row, "status": "blocked", "reasons": [f"image_not_exported:{error}"]}
        # 3: every output was written, but a package's notice is missing.
        if code not in (0, 3):
            return {**row, "reasons": ["inventory_refused"]}
        row["notices"] = "missing" if code else "present"
        # The flattened file system is as large as the image. Its digest is in image-binding.json.
        for archived in (folder/"inventory").glob("*.tar"):
            archived.unlink()
        if image_sbom.main([str(folder/"inventory"), "--out", str(folder/"sbom.cdx.json")]):
            return {**row, "reasons": ["sbom_invalid"]}
        binding = json.loads((folder/"inventory"/"image-binding.json").read_text())
        report = {"schema": image_scan_policy.SCAN_SCHEMA, "imageDigest": binding["manifestDigest"], "sourceRevision": revision,
                  "scanner": {"name": "trivy", "version": TRIVY, "sha256": TRIVY_IMAGE.partition("@")[2]},
                  "database": database if isinstance(database, str) else None}
        try:
            if not isinstance(database, str):
                raise database
            report.update(completed=True, findings=scan(cache, layout, folder, binding["configDigest"]))
        except Unavailable as error:
            report.update(completed=False, unavailableReason=str(error), findings=[])
    (folder/"scan.json").write_text(json.dumps(report, indent=2) + "\n")
    verdict = image_scan_policy.assess(report, dispositions, binding["manifestDigest"], revision, image_scan_policy.utc_now())
    counts = {}
    for finding in verdict["findings"]:
        counts[finding["severity"]] = counts.get(finding["severity"], 0) + 1
    return {**row, "status": verdict["status"], "imageDigest": binding["manifestDigest"], "reasons": verdict["reasons"], "findings": counts,
            "accepted": sum(finding["outcome"] == "accepted" for finding in verdict["findings"]),
            "sbom": digest(folder/"sbom.cdx.json"), "scan": digest(folder/"scan.json")}


def markdown(summary):
    lines = ["### Image SBOMs and scans", "", f"Trivy {TRIVY}, database of {summary['database'] or 'unavailable'}, commit `{summary['sourceRevision']}`.", "",
             "| Image | Result | Critical | High | Accepted, no fix | Severity not stated | Digest |", "|---|---|---|---|---|---|---|"]
    for row in summary["images"]:
        counts = row.get("findings", {})
        cells = [counts.get(level, 0) if "findings" in row and row["status"] != "blocked" else "-" for level in ("critical", "high", "unknown")]
        accepted = row["accepted"] if cells[0] != "-" else "-"
        lines.append(f"| {row['image']} | {row['status']} | {cells[0]} | {cells[1]} | {accepted} | {cells[2]} | `{row['imageDigest']}` |")
    return "\n".join([*lines, "", "A high or critical finding, or one of unstated severity, fails the job, unless it has no fix and an active entry in `platform/security/dispositions.json` accepts it (#1281).", ""])


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--smoke", type=Path, required=True, help="the directory docker-smoke.py wrote")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        smoke = json.loads((args.smoke/"result.json").read_text())
        project, revision = smoke["project"], smoke["sourceRevision"]
        dispositions = json.loads((PLATFORM/"security"/"dispositions.json").read_text())
    except (OSError, ValueError, KeyError) as error:
        print(f"image evidence: no smoke result to read: {type(error).__name__}", file=sys.stderr)
        return 2
    args.out.mkdir(parents=True)
    out = args.out.resolve()
    with tempfile.TemporaryDirectory(dir=os.environ.get("RUNNER_TEMP")) as cache:
        try:
            database = fetch_database(Path(cache))
        except Unavailable as error:
            database = error
        rows = [examine(name, f"{project}-{name}", revision, out, Path(cache), database, dispositions) for name in IMAGES]
    summary = {"schema": "gefi.image-evidence/v1", "sourceRevision": revision, "database": database if isinstance(database, str) else None,
               "status": "passed" if all(row["status"] == "passed" for row in rows) else "failed", "images": rows}
    (out/"summary.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(markdown(summary))
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as stream:
            stream.write(markdown(summary))
    return 0 if summary["status"] == "passed" else 1


if __name__ == "__main__":
    sys.exit(main())
