"""Write the synthetic OCI image layout the container inventory tests read (#92).

Synthetic bytes only: no real base image, package or binary. Two layers:
- base (gzip): Debian metadata for two installed packages and one removed one. `libfixture1` ships its
  copyright file (DEP-5, `License: MIT`); `fixture-tool` ships none. Also a symlink, a hardlink, a file
  the next layer whites out and a directory the next layer makes opaque.
- app (uncompressed): a first-party service file, a whiteout and an opaque-directory marker.

The committed `layout/` was written by this script; tests rebuild it in a temporary directory to mutate it.
"""
import hashlib
import io
import json
from pathlib import Path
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


def write_layout(root, base=BASE, app=APP):
    root = Path(root)
    root.mkdir(parents=True, exist_ok=False)
    (root/"oci-layout").write_text('{"imageLayoutVersion":"1.0.0"}')
    base_tar, app_tar = layer(base), layer(app)
    base_gz = gzip_stored(base_tar)
    layers = [{"mediaType": "application/vnd.oci.image.layer.v1.tar+gzip", "digest": blob(root, base_gz), "size": len(base_gz)},
              {"mediaType": "application/vnd.oci.image.layer.v1.tar", "digest": blob(root, app_tar), "size": len(app_tar)}]
    config = json.dumps({"architecture": "amd64", "os": "linux", "rootfs": {"type": "layers", "diff_ids": [
        "sha256:" + hashlib.sha256(base_tar).hexdigest(), "sha256:" + hashlib.sha256(app_tar).hexdigest()]}}, sort_keys=True).encode()
    manifest = json.dumps({"schemaVersion": 2, "mediaType": "application/vnd.oci.image.manifest.v1+json",
                           "config": {"mediaType": "application/vnd.oci.image.config.v1+json", "digest": blob(root, config), "size": len(config)},
                           "layers": layers}, sort_keys=True).encode()
    index = {"schemaVersion": 2, "manifests": [{"mediaType": "application/vnd.oci.image.manifest.v1+json", "digest": blob(root, manifest),
                                                "size": len(manifest), "annotations": {"org.opencontainers.image.ref.name": "fixture"}}]}
    (root/"index.json").write_text(json.dumps(index, sort_keys=True))
    return root


if __name__ == "__main__":
    write_layout(Path(sys.argv[1]))
