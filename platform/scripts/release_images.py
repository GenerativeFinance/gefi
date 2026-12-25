#!/usr/bin/env python3
"""Build record and readback for one exact image set (#1284). It pushes nothing and deploys nothing.

    python3 platform/scripts/release_images.py build --repository <registry>/<project>/gefi --out record.json
    python3 platform/scripts/release_images.py pushed --record record.json            # after a person pushed the tags it prints
    python3 platform/scripts/release_images.py check --record record.json --observed <description>.json --out readback.json

`build` builds from an export of the committed tree, so an uncommitted or ignored file cannot get in, and labels each image with
the commit. `pushed` adds the digests that the registry gave and prints them as Terraform settings. `check` compares them with
the platform's own description of what runs (`gcloud beta run worker-pools describe <name> --format=json`).

Exit status: 0 done or equal, 1 different or refused, 3 usage.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
IMAGES = ("api", "quant", "verifier")  # The web application runs on Cloudflare Pages.
SCHEMA = "gefi.release-images/v1"
REVISION_LABEL = "org.opencontainers.image.revision"
PINNED = re.compile(r"^(?P<repository>[a-z0-9][a-z0-9./_-]*)@(?P<digest>sha256:[a-f0-9]{64})$")


class Refused(Exception):
    pass


def run(*argv):
    try:
        return subprocess.run(argv, cwd=ROOT, check=True, stdout=subprocess.PIPE, text=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError) as error:
        raise Refused(f"command_failed:{argv[0]} {argv[1]}") from error


def inspect(reference):
    return json.loads(run("docker", "image", "inspect", reference))[0]


def build(repository, images=IMAGES):
    if not re.fullmatch(r"[a-z0-9][a-z0-9.-]*(:[0-9]+)?(/[a-z0-9._-]+)+", repository):
        raise Refused("repository_invalid")
    if run("git", "status", "--porcelain"):
        raise Refused("checkout_not_clean")
    commit = run("git", "rev-parse", "HEAD")
    record = {"schema": SCHEMA, "commit": commit, "images": {}}
    with tempfile.TemporaryDirectory(prefix="gefi-release-") as folder:
        archive = Path(folder) / "tree.tar"
        run("git", "archive", "--format=tar", f"--output={archive}", commit, "platform")
        run("tar", "-xf", str(archive), "-C", folder)
        archive.unlink()
        context = Path(folder) / "platform"
        for name in images:
            dockerfile = context / f"infra/docker/Dockerfile.{name}"
            tag = f"{repository}/{name}:{commit}"
            run("docker", "build", "--platform", "linux/amd64", "--label", f"{REVISION_LABEL}={commit}", "--file", str(dockerfile), "--tag", tag, str(context))
            image = inspect(tag)
            if (image["Config"].get("Labels") or {}).get(REVISION_LABEL) != commit:
                raise Refused(f"image_label_missing:{name}")
            record["images"][name] = {"tag": tag, "imageId": image["Id"], "dockerfileSha256": hashlib.sha256(dockerfile.read_bytes()).hexdigest(), "digest": None}
    return record


def pushed(record):
    """The registry's digest is known only after a push, and Docker then lists it for the same image."""
    for name, row in record["images"].items():
        repository = row["tag"].rsplit(":", 1)[0]
        image = inspect(row["tag"])
        if image["Id"] != row["imageId"]:
            raise Refused(f"image_changed_since_build:{name}")
        digests = {match["digest"] for match in map(PINNED.match, image.get("RepoDigests") or []) if match and match["repository"] == repository}
        if len(digests) != 1:
            raise Refused(f"image_not_pushed:{name}")
        row["digest"] = digests.pop()
    return record


def references(value):
    """Every `image` in a description, wherever the platform puts it."""
    if isinstance(value, dict):
        return [item for key, inner in value.items() for item in ([inner] if key == "image" and isinstance(inner, str) else references(inner))]
    return [item for inner in value for item in references(inner)] if isinstance(value, list) else []


def check(record, observed):
    expected = {}
    if record.get("schema") != SCHEMA or set(record.get("images", {})) != set(IMAGES):
        raise Refused("record_incomplete")
    for name, row in record["images"].items():
        if not row.get("digest"):
            raise Refused(f"image_not_pushed:{name}")
        expected[row["tag"].rsplit(":", 1)[0]] = (name, row["digest"])
    found, problems = {}, []
    for reference in references(observed):
        match = PINNED.match(reference)
        if not match:
            problems.append(f"not_named_by_digest:{reference}")
        elif match["repository"] in expected:
            name, digest = expected[match["repository"]]
            found[name] = match["digest"]
            if match["digest"] != digest:
                problems.append(f"other_digest:{name}")
        else:
            found[match["repository"]] = match["digest"]  # Not built here, such as cloudflared: reported, for a person to compare.
    problems += [f"not_running:{name}" for name in IMAGES if name not in found]
    # Status and generation change without a deployment, so the hash covers the declared configuration only.
    configuration = observed.get("spec") or observed.get("template") if isinstance(observed, dict) else None
    if not configuration:
        problems.append("configuration_missing")
    text = json.dumps(configuration, sort_keys=True, separators=(",", ":"))
    return {"schema": "gefi.release-readback/v1", "status": "failed" if problems else "passed", "commit": record["commit"], "observed": found,
            "configurationSha256": hashlib.sha256(text.encode()).hexdigest() if configuration else None, "problems": sorted(set(problems))}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    for name, fields in {"build": ("repository", "out"), "pushed": ("record",), "check": ("record", "observed", "out")}.items():
        command = commands.add_parser(name)
        for field in fields:
            command.add_argument(f"--{field}", required=True, type=str if field == "repository" else Path)
    try:
        options = parser.parse_args(argv)
    except SystemExit as error:
        return 3 if error.code else 0
    try:
        if options.command == "build":
            result, target = build(options.repository), options.out
            print("\n".join(f"docker push {row['tag']}" for row in result["images"].values()))
        elif options.command == "pushed":
            result, target = pushed(json.loads(options.record.read_text())), options.record
            print("\n".join(f'{name} = "{row["tag"].rsplit(":", 1)[0]}@{row["digest"]}"' for name, row in result["images"].items()))
        else:
            result, target = check(json.loads(options.record.read_text()), json.loads(options.observed.read_text())), options.out
            print(json.dumps(result, indent=2))
        target.write_text(json.dumps(result, indent=2) + "\n")
        return 1 if result.get("status") == "failed" else 0
    except (Refused, OSError, ValueError, KeyError) as error:
        print(f"refused: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
