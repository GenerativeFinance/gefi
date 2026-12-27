"""The file system of the four runtime images: Ubuntu 26.04 packages, each fixed by SHA-256 (#1281, #1286).

Usage: runtime_files.py <amd64|arm64> <destination> [additional package ...]

A Dockerfile stage runs this and the runtime stage copies the result into an empty image. `runtime-packages.txt` names each
package, its file on Ubuntu's snapshot server and its digest. A file with another digest is refused, so the same commit always
gives the same packages. Maintainer scripts never run, and there is no shell or package manager in the result.

Every package keeps its record and file list under var/lib/dpkg/status.d, as in a distroless image, so the inventory, the
SBOM and the scan see all of it. The licence files stay in usr/share/doc.
"""
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import urllib.request

# The snapshot server keeps every version. The archive keeps the current one, and answers when the snapshot server does not.
SOURCES = {"amd64": ("https://snapshot.ubuntu.com/ubuntu/20261226T000000Z/", "http://archive.ubuntu.com/ubuntu/"),
           "arm64": ("https://snapshot.ubuntu.com/ubuntu/20261226T000000Z/", "http://ports.ubuntu.com/ubuntu-ports/")}
LIST = Path(__file__).with_name("runtime-packages.txt")
ARCHITECTURES = tuple(SOURCES)
# In every image. A package outside this list is copied only where a Dockerfile names it.
COMMON = ("base-files", "ca-certificates", "gcc-16-base", "libc6", "libgcc-s1", "libssl3t64", "libstdc++6", "libzstd1", "media-types", "netbase",
          "tzdata", "zlib1g")
ACCOUNTS = {
    "etc/passwd": "root:x:0:0:root:/root:/sbin/nologin\nnobody:x:65534:65534:nobody:/nonexistent:/sbin/nologin\n",
    "etc/group": "root:x:0:\nnogroup:x:65534:\n",
    "etc/nsswitch.conf": "passwd: files\ngroup: files\nhosts: files dns\nnetworks: files\nprotocols: files\nservices: files\n",
}


def packages(text):
    """{(name, architecture): (path on the snapshot server, sha256)}; an `all` package counts for both architectures."""
    found = {}
    for line in text.splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        name, architecture, path, digest = line.split()
        if len(digest) != 64 or set(digest) - set("0123456789abcdef"):
            raise ValueError(f"{name}: not a SHA-256 digest")
        for one in ARCHITECTURES if architecture == "all" else (architecture,):
            if (name, one) in found:
                raise ValueError(f"{name} {one}: listed twice")
            found[name, one] = (path, digest)
    return found


def fetch(path, digest, sources, rounds=3):
    """The package from the first source that has it. The digest decides whether the bytes are right, not the source."""
    problem = None
    for attempt in range(rounds):
        for source in sources:
            try:
                with urllib.request.urlopen(source + path, timeout=30) as answer:
                    body = answer.read()
            except OSError as error:
                problem = error
                continue
            if hashlib.sha256(body).hexdigest() == digest:
                return body
            problem = ValueError("its SHA-256 is not the listed one")
        if attempt < rounds - 1:
            time.sleep(2 ** attempt)
    raise ValueError(f"{path}: {problem}")


def unpack(archive, root):
    """The package's files into `root`, and its record and file list where a distroless image keeps them."""
    records = root/"var/lib/dpkg/status.d"
    records.mkdir(parents=True, exist_ok=True)
    subprocess.run(["dpkg-deb", "--extract", archive, root], check=True)
    with tempfile.TemporaryDirectory() as control:
        subprocess.run(["dpkg-deb", "--control", archive, control], check=True)
        record = (Path(control)/"control").read_text()
        name = next(line.split(":", 1)[1].strip() for line in record.splitlines() if line.startswith("Package:"))
        (records/name).write_text(record)
        listed = Path(control)/"md5sums"
        (records/f"{name}.md5sums").write_text(listed.read_text() if listed.exists() else "")


def assemble(architecture, root, extra=(), fetch=fetch):
    listed = packages(LIST.read_text())
    root.mkdir(parents=True)
    for name in (*COMMON, *extra):
        path, digest = listed[name, architecture]
        with tempfile.NamedTemporaryFile(suffix=".deb") as archive:
            archive.write(fetch(path, digest, SOURCES[architecture]))
            archive.flush()
            unpack(archive.name, root)
    # Some packages link their licence directory to another package's. Each gets its own copy, so the inventory finds its notice.
    for link in [path for path in (root/"usr/share/doc").iterdir() if path.is_symlink()]:
        texts = {name: (link/name).read_bytes() for name in ("copyright",) if (link/name).is_file()}
        link.unlink()
        link.mkdir()
        for name, text in texts.items():
            (link/name).write_bytes(text)
    # What the maintainer scripts would have made: the certificate bundle, the account files and the temporary directory.
    certificates = sorted((root/"usr/share/ca-certificates").rglob("*.crt"))
    if not certificates:
        raise ValueError("no certificate authorities")
    (root/"etc/ssl/certs").mkdir(parents=True, exist_ok=True)
    (root/"etc/ssl/certs/ca-certificates.crt").write_text("".join(one.read_text().rstrip("\n") + "\n" for one in certificates))
    for path, text in ACCOUNTS.items():
        (root/path).write_text(text)
    for link in ("bin", "lib", "lib64", "sbin"):
        if not (root/link).is_symlink():
            (root/link).symlink_to(f"usr/{link}")
    (root/"tmp").mkdir(exist_ok=True)
    (root/"tmp").chmod(0o1777)


if __name__ == "__main__":
    assemble(sys.argv[1], Path(sys.argv[2]), sys.argv[3:])
