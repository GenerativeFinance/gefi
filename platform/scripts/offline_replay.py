"""Rebuild and rerun the quant engine from an archive alone, with no network (#1528).

`capture` needs the network once. It stores the pinned base image, every wheel, the source, the inputs and the expected outputs by
digest, and signs the inventory. `replay` starts from an empty directory. It checks the signature, the rights, the expiry date and
every digest first, and only then unpacks the image and runs the fixtures in namespaces that have no network.

A directory stands in for the private archive bucket. The seal stops accidents, not a hostile archive: only replay an archive whose
signing key you trust. A replay proves that a result can be repeated. It authorises nothing in production.
"""
import argparse
import datetime
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request

SCHEMA = "gefi.replay-archive.v1"
DIGEST = re.compile(r"sha256:[0-9a-f]{64}\Z")
PLATFORM = Path(__file__).resolve().parents[1]


class ReplayRefused(ValueError):
    pass


def need(condition, reason):
    if not condition:
        raise ReplayRefused(reason)


def sha(data):
    return "sha256:" + hashlib.sha256(data).hexdigest()


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def blob(archive, digest):
    need(isinstance(digest, str) and DIGEST.match(digest), "digest_invalid")
    return Path(archive) / "objects" / digest[7:]


# --- What an archive must prove before anything in it runs ---

def references(inventory):
    """Every digest that a replay reads."""
    image = inventory["baseImage"]
    found = [image["index"], image["manifest"], image["config"], *image["layers"], inventory["source"], inventory["sbom"]]
    found += [wheel["digest"] for wheel in inventory["wheels"]]
    for fixture in inventory["fixtures"]:
        found += [fixture[key] for key in ("input", "expected", "protocol") if fixture.get(key) is not None]
    return found


def verify(archive, public_key, today=None):
    """The inventory, after the signature, rights, expiry and all bytes have been checked. Runs nothing from the archive."""
    archive, today = Path(archive), today or datetime.date.today()
    raw = (archive / "inventory.json").read_bytes()
    signed = subprocess.run(["openssl", "pkeyutl", "-verify", "-pubin", "-inkey", str(public_key), "-rawin", "-in", str(archive / "inventory.json"),
                             "-sigfile", str(archive / "inventory.sig")], capture_output=True)
    need(signed.returncode == 0, "signature_invalid")
    inventory = json.loads(raw)
    need(inventory.get("schema") == SCHEMA, "schema_unknown")
    need(datetime.date.fromisoformat(inventory["retention"]["expiresOn"]) >= today, "archive_expired")
    objects = inventory["objects"]
    for digest in references(inventory):
        need(digest in objects, "object_not_listed")
    for digest, item in objects.items():
        rights = item.get("rights") or {}
        need(rights.get("retain") is True and rights.get("replay") is True and rights.get("basis") and rights.get("decidedBy"), "rights_missing")
        path = blob(archive, digest)
        need(path.is_file() and not path.is_symlink(), "object_missing")
        need(sha(path.read_bytes()) == digest, "object_changed")
    need({path.name for path in (archive / "objects").iterdir()} == {digest[7:] for digest in objects}, "object_unlisted")
    # The image's own documents must name the layers and architecture that the inventory names.
    image = inventory["baseImage"]
    index, manifest, config = (json.loads(blob(archive, image[key]).read_bytes()) for key in ("index", "manifest", "config"))
    need(any(entry["digest"] == image["manifest"] for entry in index["manifests"]), "image_mismatch")
    need(manifest["config"]["digest"] == image["config"] and [layer["digest"] for layer in manifest["layers"]] == image["layers"], "image_mismatch")
    need(config["architecture"] == inventory["architecture"], "image_mismatch")
    for fixture in inventory["fixtures"]:
        need(fixture["class"] in ("exact", "tolerance"), "fixture_class_unknown")
        need(fixture["class"] == "exact" or (fixture.get("checks") and fixture.get("protocol")), "tolerance_not_registered")
    return inventory


# --- Comparison ---

def compare(fixture, expected, output):
    """`exact` only for a fixture registered as exact whose bytes are equal. A close result never gets that label."""
    same = output == expected
    result = {"id": fixture["id"], "class": fixture["class"], "expected": sha(expected), "output": sha(output), "bytesEqual": same}
    if fixture["class"] == "exact":
        return {**result, "label": "exact" if same else "different"}
    checks = []
    for check in fixture["checks"]:
        value = json.loads(output)
        for step in check["path"]:
            value = value[step]
        numeric = type(value) in (int, float) and math.isfinite(value)
        difference = abs(value - check["reference"]) if numeric else None
        checks.append({**check, "value": value, "difference": difference, "within": numeric and difference <= check["limit"]})
    return {**result, "checks": checks, "label": "within_registered_tolerance" if all(check["within"] for check in checks) else "different"}


# --- The sealed run ---

DRIVER = r'''
import importlib, json, platform, socket, subprocess, sys
job = json.load(open("/replay/job.json"))
subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "--no-index", "--no-deps", "--no-cache-dir", "--root-user-action=ignore", "--disable-pip-version-check",
                "--find-links", "/replay/wheels", "--require-hashes", "-r", "/replay/lock.txt"], check=True)
subprocess.run([sys.executable, "-m", "pip", "--disable-pip-version-check", "check"], check=True, stdout=subprocess.DEVNULL)
sys.path.insert(0, "/replay/source")
outputs = {}
for fixture in job:
    module, _, name = fixture["entry"].partition(":")
    target = importlib.import_module(module)
    for part in name.split("."):
        target = getattr(target, part)
    value = target() if fixture["input"] is None else target(fixture["input"])
    outputs[fixture["id"]] = json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)
try:
    socket.create_connection(("1.1.1.1", 443), timeout=3).close()
    outside = "reached"
except OSError as error:
    outside = type(error).__name__ + ": " + str(error)
interfaces = {line.split(":")[0].strip(): [int(line.split(":")[1].split()[n]) for n in (0, 8)] for line in open("/proc/net/dev").readlines()[2:]}
json.dump({"outputs": outputs, "outside": outside, "interfaces": interfaces, "python": platform.python_version(), "libc": " ".join(platform.libc_ver()),
           "compiler": platform.python_compiler(), "machine": platform.machine()}, open("/replay/result.json", "w"))
'''

SEAL = r'''set -e
mount -t proc proc "$1/proc"
for d in null urandom; do touch "$1/dev/$d"; mount --bind "/dev/$d" "$1/dev/$d"; done
cd "$1"
exec chroot "$1" /usr/bin/env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/tmp LANG=C.UTF-8 PYTHONHASHSEED=0 PYTHONDONTWRITEBYTECODE=1 python3 -I /replay/driver.py
'''


def unpack(archive, layers, root):
    """Apply image layers in order, with their deletion markers."""
    for digest in layers:
        with tarfile.open(blob(archive, digest)) as layer:
            for member in layer:
                folder, name = os.path.split(member.name)
                if name.startswith(".wh."):
                    parent = (root / folder).resolve()
                    need(parent.is_relative_to(root.resolve()), "layer_unsafe")
                    victims = list(parent.iterdir()) if name == ".wh..wh..opq" else [parent / name[4:]]
                    for victim in victims:
                        shutil.rmtree(victim) if victim.is_dir() and not victim.is_symlink() else victim.unlink(missing_ok=True)
                elif member.isfile() or member.isdir() or member.issym() or member.islnk():
                    layer.extract(member, root, filter="tar")


def run_sealed(archive, inventory, work):
    root = Path(work) / "root"
    root.mkdir()
    unpack(archive, inventory["baseImage"]["layers"], root)
    replay = root / "replay"
    for folder in (replay / "wheels", replay / "source", root / "proc", root / "dev"):
        folder.mkdir(parents=True, exist_ok=True)
    for wheel in inventory["wheels"]:
        need(re.fullmatch(r"[A-Za-z0-9_.+-]+\.whl", wheel["file"]), "wheel_name_invalid")
        shutil.copy(blob(archive, wheel["digest"]), replay / "wheels" / wheel["file"])
    (replay / "lock.txt").write_text("".join(f"{w['name']}=={w['version']} --hash={w['digest']}\n" for w in inventory["wheels"]))
    with tarfile.open(blob(archive, inventory["source"])) as source:
        source.extractall(replay / "source", filter="data")
    (replay / "job.json").write_text(json.dumps([{"id": f["id"], "entry": f["entry"], "input": None if f["input"] is None else json.loads(blob(archive, f["input"]).read_bytes())}
                                                 for f in inventory["fixtures"]]))
    (replay / "driver.py").write_text(DRIVER)
    done = subprocess.run(["unshare", "--user", "--map-root-user", "--net", "--mount", "--pid", "--ipc", "--uts", "--fork", "--kill-child", "sh", "-c", SEAL, "seal", str(root)],
                          capture_output=True, text=True, timeout=900)
    need(done.returncode == 0 and (replay / "result.json").is_file(), "sealed_run_failed: " + done.stderr[-600:])
    return json.loads((replay / "result.json").read_text())


def replay(archive, public_key, work, today=None, run=run_sealed):
    work = Path(work)
    work.mkdir(parents=True, exist_ok=True)
    need(not any(work.iterdir()), "work_directory_not_empty")
    inventory = verify(archive, public_key, today)
    result = run(archive, inventory, work)
    # Only the loopback interface may exist, and it must have carried nothing.
    need(set(result["interfaces"]) == {"lo"} and result["interfaces"]["lo"] == [0, 0] and result["outside"] != "reached", "network_was_available")
    fixtures = []
    for fixture in inventory["fixtures"]:
        need(fixture["id"] in result["outputs"], "output_missing")
        fixtures.append(compare(fixture, blob(archive, fixture["expected"]).read_bytes(), result["outputs"][fixture["id"]].encode()))
    return {"schema": "gefi.replay-record.v1", "inventory": sha((Path(archive) / "inventory.json").read_bytes()), "sourceRevision": inventory["sourceRevision"],
            "driver": sha(DRIVER.encode()), "environment": {key: result[key] for key in ("python", "libc", "compiler", "machine")},
            "network": {"interfaces": result["interfaces"], "attempt": result["outside"]}, "fixtures": fixtures,
            "accepted": all(fixture["label"] != "different" for fixture in fixtures), "authorizesProduction": False}


# --- Capture, the only part that uses the network ---

def registry(repository):
    token = json.load(urllib.request.urlopen(f"https://auth.docker.io/token?service=registry.docker.io&scope=repository:{repository}:pull", timeout=30))["token"]
    accept = ", ".join(f"application/vnd.{kind}+json" for kind in ("oci.image.index.v1", "docker.distribution.manifest.list.v2", "oci.image.manifest.v1", "docker.distribution.manifest.v2"))

    def fetch(kind, digest):
        request = urllib.request.Request(f"https://registry-1.docker.io/v2/{repository}/{kind}/{digest}", headers={"Accept": accept})
        request.add_unredirected_header("Authorization", "Bearer " + token)
        data = urllib.request.urlopen(request, timeout=120).read()
        need(sha(data) == digest, "download_changed")
        return data
    return fetch


def capture(archive, revision, spec, private_key):
    archive = Path(archive)
    (archive / "objects").mkdir(parents=True)
    objects = {}

    def add(data, role):
        digest = sha(data)
        blob(archive, digest).write_bytes(data)
        objects.setdefault(digest, {"size": len(data), "role": role, "rights": spec["rights"].get(role)})
        return digest

    def git(*command):
        return subprocess.run(["git", "-C", str(PLATFORM), *command], check=True, capture_output=True).stdout
    revision = git("rev-parse", revision + "^{commit}").decode().strip()
    pinned = re.match(r"FROM python:\S+@(sha256:[0-9a-f]{64})\s", git("show", f"{revision}:./infra/docker/Dockerfile.quant").decode())
    need(pinned, "base_image_not_pinned")
    fetch = registry("library/python")
    index = fetch("manifests", pinned[1])
    entry = next(m for m in json.loads(index)["manifests"] if m["platform"]["os"] == "linux" and m["platform"]["architecture"] == spec["architecture"])
    manifest = json.loads(fetch("manifests", entry["digest"]))
    image = {"index": add(index, "base-image"), "manifest": add(fetch("manifests", entry["digest"]), "base-image"),
             "config": add(fetch("blobs", manifest["config"]["digest"]), "base-image"), "layers": [add(fetch("blobs", layer["digest"]), "base-image") for layer in manifest["layers"]]}
    with tempfile.TemporaryDirectory() as folder:
        requirements = Path(folder) / "requirements.lock"  # The versions and hashes that the image is built from.
        requirements.write_bytes(git("show", f"{revision}:./services/quant-engine/requirements.lock"))
        subprocess.run([sys.executable, "-m", "pip", "download", "--quiet", "--no-deps", "--require-hashes", "--only-binary=:all:", "--implementation", "cp", "--python-version", spec["python"],
                        *[part for tag in spec["wheelPlatforms"] for part in ("--platform", tag)], "-r", str(requirements), "-d", folder + "/wheels"], check=True)
        wheels = []
        for path in sorted(Path(folder, "wheels").iterdir()):
            name, version = path.name.split("-")[:2]
            wheels.append({"name": name.replace("_", "-"), "version": version, "file": path.name, "digest": add(path.read_bytes(), "wheel")})
    sbom = {"bomFormat": "CycloneDX", "specVersion": "1.6", "version": 1, "components": [
        {"type": "library", "name": w["name"], "version": w["version"], "purl": f"pkg:pypi/{w['name']}@{w['version']}", "hashes": [{"alg": "SHA-256", "content": w["digest"][7:]}]} for w in wheels]}
    source = git("-C", "services/quant-engine", "archive", "--format=tar", revision, "gefi_quant", "main.py", "requirements.lock")
    fixtures = [{"id": f["id"], "entry": f["entry"], "class": f["class"], "seeds": f.get("seeds"), "calendar": f.get("calendar"), "expectedFrom": f["expectedFrom"],
                 "input": None if f["input"] is None else add(canonical(f["input"]), "fixture"), "expected": add(f["expected"].encode(), "fixture"),
                 **({"checks": f["checks"], "protocol": add(git("show", f"{revision}:./{f['protocol']}"), "fixture")} if f["class"] == "tolerance" else {})} for f in spec["fixtures"]]
    inventory = {"schema": SCHEMA, "sourceRevision": revision, "architecture": spec["architecture"], "baseImage": image, "wheels": wheels,
                 "source": add(source, "source"), "sbom": add(canonical(sbom), "sbom"), "fixtures": fixtures, "objects": objects,
                 "retention": spec["retention"], "rehearsal": spec["rehearsal"]}
    sign(archive, inventory, private_key)
    return inventory


def sign(archive, inventory, private_key):
    (Path(archive) / "inventory.json").write_bytes(canonical(inventory))
    subprocess.run(["openssl", "pkeyutl", "-sign", "-rawin", "-inkey", str(private_key), "-in", str(Path(archive) / "inventory.json"), "-out", str(Path(archive) / "inventory.sig")], check=True)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    for name, options in {"capture": ("archive", "revision", "spec", "private-key"), "verify": ("archive", "public-key"), "replay": ("archive", "public-key", "work", "record")}.items():
        command = commands.add_parser(name)
        for option in options:
            command.add_argument("--" + option, required=True)
    args = parser.parse_args(argv)
    try:
        if args.command == "capture":
            capture(args.archive, args.revision, json.loads(Path(args.spec).read_text()), args.private_key)
        elif args.command == "verify":
            verify(args.archive, args.public_key)
        else:
            record = replay(args.archive, args.public_key, args.work)
            Path(args.record).write_text(json.dumps(record, indent=2, sort_keys=True) + "\n")
            return 0 if record["accepted"] else 1
    except ReplayRefused as refused:
        print("refused:", refused, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
