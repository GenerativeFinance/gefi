"""Write the synthetic OCI image layout the container inventory tests read (#92).

Synthetic bytes only: no real base image, package or binary. Two layers:
- base (gzip): Debian metadata for two installed packages and one removed one. `libfixture1` ships its
  copyright file (DEP-5, `License: MIT`); `fixture-tool` ships none. Also a symlink, a hardlink, a file
  the next layer whites out and a directory the next layer makes opaque.
- app (uncompressed): a first-party service file, a whiteout and an opaque-directory marker.

A second, Python image shaped like `platform/infra/docker/Dockerfile.quant` (a slim Python base, `pip install` of
a requirements file, then `COPY main.py`), with three layers:
- base (gzip): Debian metadata for `libfixture1` and a CPython stand-in under `usr/local` that no package lists.
- pip (gzip): two distributions in `usr/local/lib/python3.12/site-packages`. `fixture-web` ships `licenses/LICENSE`
  and a console script in `usr/local/bin`; `fixture-unlicensed` ships no licence file, and its RECORD names a
  bytecode file that the image does not contain.
- app (uncompressed): `app/main.py` and `app/requirements.txt`.

The committed `layout/` and `quant/layout/` were written by this script; tests rebuild them in a temporary
directory to mutate them.
"""
import base64
import hashlib
import io
import json
from pathlib import Path
import posixpath
import sys
import tarfile
import zlib

STATUS = b"""Package: libfixture1
Status: install ok installed
Architecture: amd64
Version: 1.2-3

Package: fixture-tool
Status: install ok installed
Architecture: amd64
Version: 0.9
Description: synthetic tool
 continued description line

Package: removed-fixture
Status: deinstall ok config-files
Architecture: amd64
Version: 2.0
"""
COPYRIGHT = b"""Format: https://www.debian.org/doc/packaging-manuals/copyright-format/1.0/
Upstream-Name: libfixture

Files: *
Copyright: 2026 Synthetic Fixture Authors
License: MIT
 Synthetic licence text for a test fixture.
"""


def layer(entries):
    output = io.BytesIO()
    with tarfile.open(fileobj=output, mode="w", format=tarfile.PAX_FORMAT) as archive:
        for name, kind, value in entries:
            info = tarfile.TarInfo(name)
            info.mtime = 0
            if kind == "file":
                info.size, info.mode = len(value), 0o644
                archive.addfile(info, io.BytesIO(value))
            elif kind == "dir":
                info.type, info.mode = tarfile.DIRTYPE, 0o755
                archive.addfile(info)
            elif kind == "symlink":
                info.type, info.linkname = tarfile.SYMTYPE, value
                archive.addfile(info)
            elif kind == "hardlink":
                info.type, info.linkname = tarfile.LNKTYPE, value
                archive.addfile(info)
    return output.getvalue()


BASE = [
    ("usr", "dir", None), ("usr/lib", "dir", None),
    ("usr/lib/libfixture.so.1", "file", b"synthetic shared library\n"),
    ("usr/lib/libfixture.so", "symlink", "libfixture.so.1"),
    ("usr/bin/fixture-tool", "file", b"#!/bin/sh\necho synthetic tool\n"),
    ("usr/bin/fixture-tool-alias", "hardlink", "usr/bin/fixture-tool"),
    ("usr/share/doc/libfixture1/copyright", "file", COPYRIGHT),
    ("var/lib/dpkg/status", "file", STATUS),
    ("var/lib/dpkg/info/libfixture1:amd64.list", "file", b"/.\n/usr\n/usr/lib\n/usr/lib/libfixture.so.1\n/usr/lib/libfixture.so\n/usr/share/doc/libfixture1/copyright\n"),
    ("var/lib/dpkg/info/fixture-tool.list", "file", b"/.\n/usr/bin/fixture-tool\n/usr/bin/fixture-tool-alias\n"),
    ("etc/stale.conf", "file", b"removed by the next layer\n"),
    ("opt/app/old.txt", "file", b"hidden by the next layer's opaque marker\n"),
]
APP = [
    ("etc/.wh.stale.conf", "file", b""),
    ("opt/app/.wh..wh..opq", "file", b""),
    ("opt/app/new.txt", "file", b"kept\n"),
    ("usr/local/bin/gefi-fixture-service", "file", b"synthetic first-party service\n"),
]


def gzip_stored(data):
    """A gzip member of stored (uncompressed) deflate blocks, the same bytes on every Python and zlib version.

    `gzip.compress` output depends on the interpreter and zlib build, so a layout it writes would not regenerate
    byte for byte on another runner. Stored blocks are fully specified by RFC 1951, and the header fixes
    MTIME 0, no flags and OS 255 (unknown)."""
    blocks = [data[i:i + 65535] for i in range(0, len(data), 65535)] or [b""]
    body = b"".join(bytes([int(i == len(blocks) - 1)]) + len(chunk).to_bytes(2, "little") + (0xFFFF ^ len(chunk)).to_bytes(2, "little") + chunk
                    for i, chunk in enumerate(blocks))
    return (b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\xff" + body + zlib.crc32(data).to_bytes(4, "little")
            + (len(data) & 0xFFFFFFFF).to_bytes(4, "little"))


def blob(root, data):
    digest = hashlib.sha256(data).hexdigest()
    (root/"blobs"/"sha256").mkdir(parents=True, exist_ok=True)
    (root/"blobs"/"sha256"/digest).write_bytes(data)
    return "sha256:" + digest


SITE = "usr/local/lib/python3.12/site-packages"
WEB_INFO, UNLICENSED_INFO = f"{SITE}/fixture_web-1.4.0.dist-info", f"{SITE}/fixture_unlicensed-2.0.dist-info"
WEB_LICENSE = b"Synthetic MIT-style licence text for the fixture-web test distribution.\n"
PY_FILES = {
    f"{SITE}/fixture_web/__init__.py": b"VERSION = '1.4.0'\n",
    f"{SITE}/fixture_web/__pycache__/__init__.cpython-312.pyc": b"synthetic bytecode\n",
    "usr/local/bin/fixture-web": b"#!/usr/local/bin/python3.12\nfrom fixture_web import main\n",
    f"{WEB_INFO}/METADATA": b"Metadata-Version: 2.4\nName: fixture-web\nVersion: 1.4.0\nLicense-Expression: MIT\n"
                           b"License-File: LICENSE\nClassifier: License :: OSI Approved :: MIT License\n",
    f"{WEB_INFO}/WHEEL": b"Wheel-Version: 1.0\nGenerator: synthetic\nRoot-Is-Purelib: true\nTag: py3-none-any\n",
    f"{WEB_INFO}/INSTALLER": b"pip\n",
    f"{WEB_INFO}/licenses/LICENSE": WEB_LICENSE,
    f"{UNLICENSED_INFO}/METADATA": b"Metadata-Version: 2.1\nName: fixture-unlicensed\nVersion: 2.0\nLicense: UNKNOWN\n",
    f"{SITE}/fixture_unlicensed.py": b"def answer():\n    return 42\n",
}


def record(info, members):
    """A pip RECORD naming `members` relative to site-packages, with sha256 and size, and itself unhashed."""
    rows = []
    for path in members:
        data = PY_FILES[path]
        digest = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b"=").decode()
        rows.append(f"{posixpath.relpath(path, SITE)},sha256={digest},{len(data)}")
    return ("\n".join(rows + [f"{posixpath.relpath(info, SITE)}/RECORD,,"]) + "\n").encode()


WEB_RECORD = record(WEB_INFO, [p for p in PY_FILES if "fixture_web" in p or p == "usr/local/bin/fixture-web"])
UNLICENSED_RECORD = record(UNLICENSED_INFO, [f"{UNLICENSED_INFO}/METADATA", f"{SITE}/fixture_unlicensed.py"]).replace(
    b"fixture_unlicensed.py,", b"__pycache__/fixture_unlicensed.cpython-312.pyc,,\nfixture_unlicensed.py,")
QUANT_BASE = [
    ("usr/lib/libfixture.so.1", "file", b"synthetic shared library\n"),
    ("usr/share/doc/libfixture1/copyright", "file", COPYRIGHT),
    ("var/lib/dpkg/status", "file", STATUS.split(b"\n\n")[0] + b"\n"),
    ("var/lib/dpkg/info/libfixture1:amd64.list", "file", b"/.\n/usr/lib/libfixture.so.1\n/usr/share/doc/libfixture1/copyright\n"),
    ("usr/local/bin/python3.12", "file", b"synthetic interpreter stand-in\n"),
    ("usr/local/bin/python3", "symlink", "python3.12"),
]
QUANT_PIP = [(path, "file", data) for path, data in PY_FILES.items()] + [
    (f"{WEB_INFO}/RECORD", "file", WEB_RECORD), (f"{UNLICENSED_INFO}/RECORD", "file", UNLICENSED_RECORD)]
QUANT_APP = [
    ("app/requirements.txt", "file", b"fixture-web==1.4.0\nfixture-unlicensed==2.0\n"),
    ("app/main.py", "file", b"from fixture_web import VERSION\n"),
]


def write_layout(root, base=BASE, app=APP):
    return write_layers(root, [(base, True), (app, False)], "fixture")


def write_quant_layout(root, base=QUANT_BASE, pip=QUANT_PIP, app=QUANT_APP):
    return write_layers(root, [(base, True), (pip, True), (app, False)], "quant-fixture")


def write_layers(root, entries, reference):
    root = Path(root)
    root.mkdir(parents=True, exist_ok=False)
    (root/"oci-layout").write_text('{"imageLayoutVersion":"1.0.0"}')
    layers, diff_ids = [], []
    for members, compressed in entries:
        data = layer(members)
        diff_ids.append("sha256:" + hashlib.sha256(data).hexdigest())
        stored = gzip_stored(data) if compressed else data
        media_type = "application/vnd.oci.image.layer.v1.tar" + ("+gzip" if compressed else "")
        layers.append({"mediaType": media_type, "digest": blob(root, stored), "size": len(stored)})
    config = json.dumps({"architecture": "amd64", "os": "linux", "rootfs": {"type": "layers", "diff_ids": diff_ids}}, sort_keys=True).encode()
    manifest = json.dumps({"schemaVersion": 2, "mediaType": "application/vnd.oci.image.manifest.v1+json",
                           "config": {"mediaType": "application/vnd.oci.image.config.v1+json", "digest": blob(root, config), "size": len(config)},
                           "layers": layers}, sort_keys=True).encode()
    index = {"schemaVersion": 2, "manifests": [{"mediaType": "application/vnd.oci.image.manifest.v1+json", "digest": blob(root, manifest),
                                                "size": len(manifest), "annotations": {"org.opencontainers.image.ref.name": reference}}]}
    (root/"index.json").write_text(json.dumps(index, sort_keys=True))
    return root


if __name__ == "__main__":
    (write_quant_layout if sys.argv[2:] == ["quant"] else write_layout)(Path(sys.argv[1]))
