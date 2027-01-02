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

A third, Node image shaped like `platform/infra/docker/Dockerfile.web` (a Node base with a global `pnpm`, a
`pnpm install --frozen-lockfile`, then the built web app), with three layers:
- base (gzip): Debian metadata for `libfixture1`, a Node runtime stand-in and the global `pnpm` package.
- install (gzip): `app/pnpm-lock.yaml` (lockfile v9) and its `node_modules/.pnpm` store with `left-pad`, a scoped
  package with a peer suffix (`@fixture/ui`, which also carries a non-package `dist/esm/package.json`) and
  `orphan`, which the lockfile does not list and which ships no licence; plus an npm project in `opt/tool` with a
  nested `node_modules` and a `package-lock.json` entry for a package that is not installed.
- app (uncompressed): the built web app files.

A fourth, Node API image shaped like `platform/infra/docker/Dockerfile.api` (the same Node base and global `pnpm`,
then a filtered `pnpm install` of a workspace with first-party packages), with three layers:
- base (gzip): three Debian packages whose copyright file is shipped (`libfixture1`), empty (`libempty-notice1`)
  or absent (`fixture-tzdata`), a Node runtime stand-in and the global `pnpm` package.
- install (gzip): `app/pnpm-lock.yaml` (v9) and its store with `fixture-http` (licence shipped),
  `@fixture/server-adapter` (peer-suffixed store key, empty `LICENSE`) and `fixture-schema` (no licence file), the
  workspace package `app/packages/schemas` (first-party, not in `node_modules`) and pnpm's links.
- app (uncompressed): `app/apps/api` sources.

A fifth, Rust verifier image shaped like `platform/infra/docker/Dockerfile.verifier` (a `debian:bookworm-slim` runtime,
`apt-get install curl ca-certificates` with the apt lists removed, then `COPY` of the release binary), with three layers:
- base (gzip): Debian metadata for `libfixture1` (copyright shipped) and `libfixture-nodoc0` (none), and an apt list.
- apt (gzip): an updated dpkg status adding `fixture-curl` and `fixture-ca-certificates` (copyright shipped), a CA bundle
  that no package lists, and a whiteout of the apt list.
- binary (uncompressed): `usr/local/bin/gefi-zk-verifier`, synthetic bytes that no package lists.

The committed `layout/`, `quant/layout/`, `web/layout/`, `api/layout/` and `verifier/layout/` were written by this script; tests rebuild them in a temporary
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


def package_json(name, version, license=None, **extra):
    return json.dumps({"name": name, "version": version, **({"license": license} if license else {}), **extra}, sort_keys=True).encode()


STORE = "app/node_modules/.pnpm"
PNPM_LOCK = b"""lockfileVersion: '9.0'

settings:
  autoInstallPeers: true

importers:

  .:
    dependencies:
      '@fixture/ui':
        specifier: 2.0.0
        version: 2.0.0(react@18.2.0)
      left-pad:
        specifier: 1.3.0
        version: 1.3.0

packages:

  '@fixture/ui@2.0.0':
    resolution: {integrity: sha512-c3ludGhldGljLXVp}

  left-pad@1.3.0:
    resolution: {integrity: sha512-c3ludGhldGljLWxlZnQ=}

snapshots:

  orphan@0.0.1: {}
"""
NPM_LOCK = json.dumps({"name": "fixture-tool", "lockfileVersion": 3, "requires": True, "packages": {
    "": {"name": "fixture-tool", "dependencies": {"fixture-cli": "1.0.0"}},
    "node_modules/fixture-cli": {"version": "1.0.0", "resolved": "https://registry.example/fixture-cli-1.0.0.tgz",
                                 "integrity": "sha512-Zml4dHVyZS1jbGk=", "license": "MIT"},
    "node_modules/fixture-cli/node_modules/fixture-dep": {"version": "0.2.0", "integrity": "sha512-ZGVw", "license": "ISC"},
    "node_modules/gone": {"version": "3.0.0", "integrity": "sha512-Z29uZQ=="}}}, indent=2, sort_keys=True).encode()
WEB_BASE = [
    ("usr/lib/libfixture.so.1", "file", b"synthetic shared library\n"),
    ("usr/share/doc/libfixture1/copyright", "file", COPYRIGHT),
    ("var/lib/dpkg/status", "file", STATUS.split(b"\n\n")[0] + b"\n"),
    ("var/lib/dpkg/info/libfixture1:amd64.list", "file", b"/.\n/usr/lib/libfixture.so.1\n/usr/share/doc/libfixture1/copyright\n"),
    ("usr/local/bin/node", "file", b"synthetic node runtime stand-in\n"),
    ("usr/local/lib/node_modules/pnpm/package.json", "file", package_json("pnpm", "10.33.3", "MIT")),
    ("usr/local/lib/node_modules/pnpm/bin/pnpm.cjs", "file", b"// synthetic pnpm entry\n"),
    ("usr/local/lib/node_modules/pnpm/LICENSE", "file", b"Synthetic licence text for the global pnpm stand-in.\n"),
    ("usr/local/bin/pnpm", "symlink", "../lib/node_modules/pnpm/bin/pnpm.cjs"),
]
WEB_INSTALL = [
    ("app/package.json", "file", package_json("gefi-platform-fixture", "0.1.0", private=True)),
    ("app/pnpm-lock.yaml", "file", PNPM_LOCK),
    ("app/node_modules/.modules.yaml", "file", b"layoutVersion: 5\nnodeLinker: isolated\n"),
    (f"{STORE}/left-pad@1.3.0/node_modules/left-pad/package.json", "file", package_json("left-pad", "1.3.0", "WTFPL")),
    (f"{STORE}/left-pad@1.3.0/node_modules/left-pad/index.js", "file", b"module.exports = (s) => s;\n"),
    (f"{STORE}/left-pad@1.3.0/node_modules/left-pad/LICENSE", "file", b"Synthetic WTFPL-style text for left-pad.\n"),
    (f"{STORE}/@fixture+ui@2.0.0_react@18.2.0/node_modules/@fixture/ui/package.json", "file", package_json("@fixture/ui", "2.0.0", "MIT")),
    (f"{STORE}/@fixture+ui@2.0.0_react@18.2.0/node_modules/@fixture/ui/index.js", "file", b"export const ui = 1;\n"),
    (f"{STORE}/@fixture+ui@2.0.0_react@18.2.0/node_modules/@fixture/ui/dist/esm/package.json", "file", b'{"type":"module"}\n'),
    (f"{STORE}/@fixture+ui@2.0.0_react@18.2.0/node_modules/@fixture/ui/NOTICE", "file", b"Synthetic notice for @fixture/ui.\n"),
    (f"{STORE}/orphan@0.0.1/node_modules/orphan/package.json", "file", package_json("orphan", "0.0.1")),
    (f"{STORE}/orphan@0.0.1/node_modules/orphan/index.js", "file", b"module.exports = 0;\n"),
    ("app/node_modules/left-pad", "symlink", ".pnpm/left-pad@1.3.0/node_modules/left-pad"),
    ("app/node_modules/@fixture/ui", "symlink", "../.pnpm/@fixture+ui@2.0.0_react@18.2.0/node_modules/@fixture/ui"),
    ("opt/tool/package.json", "file", package_json("fixture-tool", "0.0.0", private=True)),
    ("opt/tool/package-lock.json", "file", NPM_LOCK),
    ("opt/tool/node_modules/fixture-cli/package.json", "file", package_json("fixture-cli", "1.0.0", "MIT")),
    ("opt/tool/node_modules/fixture-cli/cli.js", "file", b"require('fixture-dep');\n"),
    ("opt/tool/node_modules/fixture-cli/LICENSE", "file", b"Synthetic MIT-style text for fixture-cli.\n"),
    ("opt/tool/node_modules/fixture-cli/node_modules/fixture-dep/package.json", "file", package_json("fixture-dep", "0.2.0", "ISC")),
    ("opt/tool/node_modules/fixture-cli/node_modules/fixture-dep/index.js", "file", b"module.exports = 2;\n"),
    ("opt/tool/node_modules/fixture-cli/node_modules/fixture-dep/LICENSE.md", "file", b"Synthetic ISC-style text for fixture-dep.\n"),
]
WEB_APP = [
    ("app/apps/web/package.json", "file", package_json("@gefi/web-fixture", "0.1.0", private=True)),
    ("app/apps/web/.next/BUILD_ID", "file", b"synthetic-build\n"),
    ("app/apps/web/.next/server/app.js", "file", b"// synthetic server bundle\n"),
]


def write_web_layout(root, base=WEB_BASE, install=WEB_INSTALL, app=WEB_APP):
    return write_layers(root, [(base, True), (install, True), (app, False)], "web-fixture")


API_STATUS = (STATUS.split(b"\n\n")[0] + b"\n\n" + b"""Package: libempty-notice1
Status: install ok installed
Architecture: amd64
Version: 3.0.1-1

Package: fixture-tzdata
Status: install ok installed
Architecture: all
Version: 2026a-1
""")
API_STORE = "app/node_modules/.pnpm"
ADAPTER = f"{API_STORE}/@fixture+server-adapter@2.1.0_fixture-http@4.1.0/node_modules/@fixture/server-adapter"
API_LOCK = b"""lockfileVersion: '9.0'

importers:

  apps/api:
    dependencies:
      '@fixture/server-adapter':
        specifier: ^2.1.0
        version: 2.1.0(fixture-http@4.1.0)
      fixture-http:
        specifier: ^4.1.0
        version: 4.1.0
      fixture-schema:
        specifier: ^4.6.0
        version: 4.6.7

packages:

  '@fixture/server-adapter@2.1.0':
    resolution: {integrity: sha512-YWRhcHRlcg==}

  fixture-http@4.1.0:
    resolution: {integrity: sha512-aHR0cA==}

  fixture-schema@4.6.7:
    resolution: {integrity: sha512-c2NoZW1h}
"""
API_BASE = [
    ("usr/lib/libfixture.so.1", "file", b"synthetic shared library\n"),
    ("usr/share/doc/libfixture1/copyright", "file", COPYRIGHT),
    ("usr/lib/libempty-notice.so.3", "file", b"synthetic library whose copyright file is empty\n"),
    ("usr/share/doc/libempty-notice1/copyright", "file", b""),
    ("usr/share/zoneinfo/Fixture/Zone", "file", b"synthetic zone data\n"),
    ("var/lib/dpkg/status", "file", API_STATUS),
    ("var/lib/dpkg/info/libfixture1:amd64.list", "file", b"/.\n/usr/lib/libfixture.so.1\n/usr/share/doc/libfixture1/copyright\n"),
    ("var/lib/dpkg/info/libempty-notice1:amd64.list", "file", b"/.\n/usr/lib/libempty-notice.so.3\n/usr/share/doc/libempty-notice1/copyright\n"),
    ("var/lib/dpkg/info/fixture-tzdata.list", "file", b"/.\n/usr/share/zoneinfo/Fixture/Zone\n"),
    ("usr/local/bin/node", "file", b"synthetic node runtime stand-in\n"),
    ("usr/local/lib/node_modules/pnpm/package.json", "file", package_json("pnpm", "10.33.3", "MIT")),
    ("usr/local/lib/node_modules/pnpm/bin/pnpm.cjs", "file", b"// synthetic pnpm entry\n"),
    ("usr/local/lib/node_modules/pnpm/LICENSE", "file", b"Synthetic licence text for the global pnpm stand-in.\n"),
    ("usr/local/bin/pnpm", "symlink", "../lib/node_modules/pnpm/bin/pnpm.cjs"),
]
API_INSTALL = [
    ("app/package.json", "file", package_json("gefi-platform-fixture", "0.1.0", private=True)),
    ("app/pnpm-lock.yaml", "file", API_LOCK),
    ("app/pnpm-workspace.yaml", "file", b"packages:\n  - packages/*\n  - apps/*\n"),
    ("app/node_modules/.modules.yaml", "file", b"layoutVersion: 5\nnodeLinker: isolated\n"),
    (f"{API_STORE}/fixture-http@4.1.0/node_modules/fixture-http/package.json", "file", package_json("fixture-http", "4.1.0", "MIT")),
    (f"{API_STORE}/fixture-http@4.1.0/node_modules/fixture-http/index.js", "file", b"export const serve = () => 0;\n"),
    (f"{API_STORE}/fixture-http@4.1.0/node_modules/fixture-http/LICENSE", "file", b"Synthetic MIT-style text for fixture-http.\n"),
    (f"{ADAPTER}/package.json", "file", package_json("@fixture/server-adapter", "2.1.0", "MIT")),
    (f"{ADAPTER}/dist/index.js", "file", b"export const adapter = 1;\n"),
    (f"{ADAPTER}/LICENSE", "file", b""),
    (f"{API_STORE}/fixture-schema@4.6.7/node_modules/fixture-schema/package.json", "file", package_json("fixture-schema", "4.6.7", "MIT")),
    (f"{API_STORE}/fixture-schema@4.6.7/node_modules/fixture-schema/index.js", "file", b"export const object = () => ({});\n"),
    ("app/packages/schemas/package.json", "file", package_json("@gefi/schemas-fixture", "0.1.0", private=True)),
    ("app/packages/schemas/src/index.ts", "file", b"export const schemaVersion = 'fixture';\n"),
    ("app/apps/api/node_modules/fixture-http", "symlink", "../../../node_modules/.pnpm/fixture-http@4.1.0/node_modules/fixture-http"),
    ("app/apps/api/node_modules/@gefi/schemas-fixture", "symlink", "../../../../packages/schemas"),
]
API_APP = [
    ("app/apps/api/package.json", "file", package_json("@gefi/api-fixture", "0.1.0", private=True)),
    ("app/apps/api/src/serve.ts", "file", b"import { serve } from 'fixture-http';\nserve();\n"),
]


def write_api_layout(root, base=API_BASE, install=API_INSTALL, app=API_APP):
    return write_layers(root, [(base, True), (install, True), (app, False)], "api-fixture")


VERIFIER_STATUS = (STATUS.split(b"\n\n")[0] + b"\n\n" + b"""Package: libfixture-nodoc0
Status: install ok installed
Architecture: amd64
Version: 0.4-1
""")
VERIFIER_APT_STATUS = VERIFIER_STATUS + b"""
Package: fixture-curl
Status: install ok installed
Architecture: amd64
Version: 7.88.1-10+fixture1

Package: fixture-ca-certificates
Status: install ok installed
Architecture: all
Version: 20230311+fixture1
"""
CURL_COPYRIGHT = COPYRIGHT.replace(b"libfixture", b"fixture-curl").replace(b"License: MIT", b"License: curl")
CA_COPYRIGHT = COPYRIGHT.replace(b"libfixture", b"fixture-ca-certificates").replace(b"License: MIT", b"License: MPL-2.0")
VERIFIER_BINARY = b"\x7fELF\x02\x01\x01\x00" + b"synthetic gefi-zk-verifier release binary stand-in, not built from source\n"
VERIFIER_BASE = [
    ("usr/lib/libfixture.so.1", "file", b"synthetic shared library\n"),
    ("usr/share/doc/libfixture1/copyright", "file", COPYRIGHT),
    ("usr/lib/libnodoc.so.0", "file", b"synthetic runtime library that ships no copyright file\n"),
    ("var/lib/dpkg/status", "file", VERIFIER_STATUS),
    ("var/lib/dpkg/info/libfixture1:amd64.list", "file", b"/.\n/usr/lib/libfixture.so.1\n/usr/share/doc/libfixture1/copyright\n"),
    ("var/lib/dpkg/info/libfixture-nodoc0:amd64.list", "file", b"/.\n/usr/lib/libnodoc.so.0\n"),
    ("var/lib/apt/lists/fixture_bookworm_main_Packages", "file", b"synthetic apt list, removed by the next layer\n"),
]
VERIFIER_APT = [
    ("var/lib/dpkg/status", "file", VERIFIER_APT_STATUS),
    ("usr/bin/curl", "file", b"synthetic curl stand-in\n"),
    ("usr/share/doc/fixture-curl/copyright", "file", CURL_COPYRIGHT),
    ("var/lib/dpkg/info/fixture-curl.list", "file", b"/.\n/usr/bin/curl\n/usr/share/doc/fixture-curl/copyright\n"),
    ("usr/share/ca-certificates/fixture/Fixture_Root.crt", "file", b"synthetic certificate, not a real CA\n"),
    ("usr/share/doc/fixture-ca-certificates/copyright", "file", CA_COPYRIGHT),
    ("var/lib/dpkg/info/fixture-ca-certificates.list", "file",
     b"/.\n/usr/share/ca-certificates/fixture/Fixture_Root.crt\n/usr/share/doc/fixture-ca-certificates/copyright\n"),
    ("etc/ssl/certs/ca-certificates.crt", "file", b"synthetic bundle generated at install time; no package lists it\n"),
    ("etc/ssl/certs/Fixture_Root.pem", "symlink", "/usr/share/ca-certificates/fixture/Fixture_Root.crt"),
    ("var/lib/apt/lists/.wh.fixture_bookworm_main_Packages", "file", b""),
]
VERIFIER_COPY = [("usr/local/bin/gefi-zk-verifier", "file", VERIFIER_BINARY)]


def write_verifier_layout(root, base=VERIFIER_BASE, apt=VERIFIER_APT, copy=VERIFIER_COPY):
    return write_layers(root, [(base, True), (apt, True), (copy, False)], "verifier-fixture")


def write_layout(root, base=BASE, app=APP):
    return write_layers(root, [(base, True), (app, False)], "fixture")


def write_quant_layout(root, base=QUANT_BASE, pip=QUANT_PIP, app=QUANT_APP):
    return write_layers(root, [(base, True), (pip, True), (app, False)], "quant-fixture")


# Synthetic build contexts for the first-party split: each holds every source its real Dockerfile's final stage
# copies, with the bytes the image layout carries for the files that reach the image. Files the image does not
# contain (tsconfig.base.json, the contracts and examples directories) exist only so each COPY source resolves.
# The web image's `.next` output is not in the context, as `.dockerignore` excludes it from real builds.
DOCKERIGNORE = b"**/node_modules\n**/.next\n**/target\n"
FILLER = b"synthetic build-context file that the image does not contain\n"
API_CONTEXT = {
    ".dockerignore": DOCKERIGNORE,
    "package.json": dict((n, v) for n, _, v in API_INSTALL)["app/package.json"],
    "pnpm-lock.yaml": API_LOCK,
    "pnpm-workspace.yaml": dict((n, v) for n, _, v in API_INSTALL)["app/pnpm-workspace.yaml"],
    "tsconfig.base.json": FILLER,
    "packages/schemas/package.json": dict((n, v) for n, _, v in API_INSTALL)["app/packages/schemas/package.json"],
    "packages/schemas/src/index.ts": dict((n, v) for n, _, v in API_INSTALL)["app/packages/schemas/src/index.ts"],
    "contracts/README.md": FILLER,
    "patches/README.md": FILLER,
    "apps/api/package.json": dict((n, v) for n, _, v in API_APP)["app/apps/api/package.json"],
    "apps/api/src/serve.ts": dict((n, v) for n, _, v in API_APP)["app/apps/api/src/serve.ts"],
    "services/quant-engine/gefi_quant/README.md": FILLER,
    "services/quant-engine/declarations/README.md": FILLER,
    "evaluation/gfm_protocols/README.md": FILLER,
    "docs/financial/model-evidence-register.json": FILLER,
}
STUDIES = "services/quant-engine/tests/reference_studies"
WEB_CONTEXT = {
    ".dockerignore": DOCKERIGNORE,
    "package.json": dict((n, v) for n, _, v in WEB_INSTALL)["app/package.json"],
    "pnpm-lock.yaml": PNPM_LOCK,
    "pnpm-workspace.yaml": FILLER,
    "tsconfig.base.json": FILLER,
    "packages/README.md": FILLER,
    "contracts/README.md": FILLER,
    "patches/README.md": FILLER,
    "domain/examples/README.md": FILLER,
    f"{STUDIES}/carve-out-2026-12-04-observed.json": FILLER,
    "evaluation/fixtures/carve-out-allocation-policies-v1.json": FILLER,
    "evaluation/results/gfm09-reviewer-case/attempt-1.json": FILLER,
    f"{STUDIES}/purchase-allocation-2026-12-04-observed.json": FILLER,
    f"{STUDIES}/purchase-allocation-stepup-2026-12-04-observed.json": FILLER,
    f"{STUDIES}/purchase-journals-2026-12-04-observed.json": FILLER,
    "evaluation/protocols/gfm67-ranking-walk-forward-v1.json": FILLER,
    "evaluation/results/gfm67-ranking-walk-forward/final-attempt-1.json": FILLER,
    "apps/web/package.json": dict((n, v) for n, _, v in WEB_APP)["app/apps/web/package.json"],
    "services/quant-engine/tests/reference_studies/spin-off-2026-12-04-observed.json": FILLER,
    "services/quant-engine/tests/spin-off-delay-diagnostic.json": FILLER,
    "docs/financial/examples/lease-buy-worked-example.json": FILLER,
    "evaluation/fixtures/lease-buy-receipt-context-v1.json": FILLER,
    "services/quant-engine/tests/lease-buy-observed.json": FILLER,
    "services/quant-engine/tests/reference_studies/lease-buy-2026-12-04-observed.json": FILLER,
    "evaluation/results/gfm07-liquidity-readback/archived-attempts.json": FILLER,
    "docs/financial/model-evidence-register.json": FILLER,
    "services/quant-engine/declarations/runway-1.0.0.json": FILLER,
    "services/quant-engine/declarations/startup-1.0.0.json": FILLER,
    "services/quant-engine/declarations/vc-valuation-1.0.0.json": FILLER,
    "services/quant-engine/declarations/accountability/runway-1.0.0.json": FILLER,
    "services/quant-engine/declarations/accountability/startup-1.0.0.json": FILLER,
    "services/quant-engine/declarations/accountability/vc-valuation-1.0.0.json": FILLER,
    "services/quant-engine/tests/reference_studies/runway-2026-12-04-observed.json": FILLER,
    "services/quant-engine/tests/reference_studies/startup-2026-12-04-observed.json": FILLER,
    "services/quant-engine/tests/reference_studies/vc-valuation-2026-12-04-observed.json": FILLER,
    "apps/api/src/model-results/project-finance-schedule-readback.ts": FILLER,
}
QUANT_CONTEXT = {
    "services/quant-engine/requirements.lock": dict((n, v) for n, _, v in QUANT_APP)["app/requirements.txt"],
    "services/quant-engine/main.py": dict((n, v) for n, _, v in QUANT_APP)["app/main.py"],
}
CONTEXTS = {"api": API_CONTEXT, "web": WEB_CONTEXT, "quant": QUANT_CONTEXT}


def write_context(root, files):
    root = Path(root)
    root.mkdir(parents=True, exist_ok=False)
    for name, data in files.items():
        (root/name).parent.mkdir(parents=True, exist_ok=True)
        (root/name).write_bytes(data)
    return root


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


if __name__ == "__main__" and sys.argv[2:3] == ["context"]:
    write_context(Path(sys.argv[1]), CONTEXTS[sys.argv[3]])
elif __name__ == "__main__":
    {"quant": write_quant_layout, "web": write_web_layout, "api": write_api_layout, "verifier": write_verifier_layout}.get((sys.argv[2:] or [None])[0], write_layout)(Path(sys.argv[1]))
