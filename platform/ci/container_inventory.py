"""Offline component inventory for one container image (#92).

Reads an OCI image layout (``oci-layout``, ``index.json``, ``blobs/sha256/*``), as written by
``docker buildx build --output type=oci`` or ``skopeo copy ... oci:``. No daemon or network is used.

Every blob is bound by digest before it is read: the index names one manifest; the manifest, config and
each layer must hash to the digest and size their descriptor states; and each uncompressed layer must hash
to the config's ``rootfs.diff_ids`` entry. Layers are applied in order, with OCI whiteouts, into a flat
regular-file root filesystem tar (``gefi-bundle-tar-v1``, sorted, fixed metadata), which is the candidate the
shared scanner (``scan_release.py``) and assessor (``components.ts``) read. Symlinks and directories are not
regular files; they are listed in ``image-binding.json`` as excluded, not packaged.

Components use the current inventory contract (``ComponentInventory``):
- the image itself, a ``native_package`` that owns every file no Debian package lists;
- each installed Debian package (``var/lib/dpkg/status``, or ``status.d`` in a distroless image), embedded in the image, owning the files its
  ``var/lib/dpkg/info/<package>.list`` names, with ``usr/share/doc/<package>/copyright`` as its required
  license text when the image ships it. A listed file that a layer after the one that last wrote the dpkg status
  replaced keeps its package but is a finding, ``package_file_replaced_by_later_layer``, naming the layer's diff_id;
- each installed Python distribution (``*/site-packages/*.dist-info`` or ``dist-packages``), embedded in the
  image, owning the files its ``RECORD`` names. Every ``RECORD`` row is bound to the flattened file it names:
  a path that escapes the root, or a stated sha256 or size that differs from the packaged bytes, refuses the
  whole layout. A listed file that a later layer removed is a finding, ``python_record_file_absent``. Licence
  files in the ``.dist-info`` directory (``licenses/**``, ``LICENSE*``, ``LICENCE*``, ``COPYING*``,
  ``NOTICE*``) are its required texts;
- each installed Node package (``node_modules/<name>`` or ``node_modules/@scope/<name>`` with a
  ``package.json``), embedded in the image, owning the files under its directory except those of packages nested
  in its own ``node_modules``. A pnpm store directory (``node_modules/.pnpm/<name>@<version>...``) must encode the
  version its ``package.json`` states, or the layout is refused. The version is attributed to the lockfile that
  covers the package: an npm ``package-lock.json`` (or ``node_modules/.package-lock.json``) entry at the same
  relative path, which must state the same version, or a ``pnpm-lock.yaml`` (lockfile v9) ``name@version`` key.
  A package no lockfile attributes is a finding, ``node_package_not_in_lockfile``; an npm lockfile entry with no
  installed directory is ``node_lockfile_package_absent``. Licence files at the package root are required texts.

No license is declared for any component. Debian copyright files are shipped and their ``License:`` short
names, like Python ``License-Expression``, ``License`` and ``License ::`` classifier metadata, are recorded as
evidence for review, but choosing an expression is a licence decision, so the
assessor reports ``software_license_unresolved``. No rights decision is supplied, so every component also
reports ``exact_component_rights_unresolved_or_prohibited``. A package without its copyright file is a
producer finding, ``required_notice_unavailable``.

First-party files are split out of the image component when the build context is given (``--context``, the
directory the Dockerfile's ``COPY`` instructions read, e.g. ``platform``, checked out at the source revision).
The final build stage's ``COPY`` instructions from the context are parsed, with ``WORKDIR``, and so are an earlier
stage's when the final stage takes the directory that holds them (``COPY --from=build /app /app``), into
rules that map an image path back to a context path. A file no package owns is first-party only if a rule
maps it, the context path is not excluded by the context's ``.dockerignore``, is not vendored third-party
source (``vendor/`` or ``node_modules/``), stays inside the context, and holds exactly the image file's bytes.
First-party files form ``code`` components embedded in the image. Under the owner's decisions (#92, #656) the
two approved crates, ``packages/service-contracts`` and ``services/zk-verifier``, are ``Apache-2.0``, with their
``LICENSE`` (and ``NOTICE`` when the context has one) as required texts; every other first-party file is
``LicenseRef-GeFi-Proprietary``. A mapped file whose bytes differ, such as a build output, stays in the image
component and is listed in one finding, ``first_party_copy_not_verbatim``. The image component keeps what the
base image and ``RUN`` steps installed, which is third-party runtimes and build outputs, and keeps no licence.
Real images must be given a context; only synthetic fixture images may omit it. Instructions the parser does
not model (``ADD``, JSON form, globs, variables, heredocs, ``--parents`` or ``--exclude``) in the final stage
refuse the run, ``dockerfile_unsupported``.

Images ship the third-party notices they install (owner decision, #92). The command line therefore exits 3
with ``status: blocked`` when any package's notice is absent or empty, after writing (or checking) the outputs
so the evidence is kept. ``--allow-missing-notices`` records such findings without blocking, and is accepted
only for synthetic fixture images, whose names end in ``fixture``.

Stdlib only.
"""
import argparse
import base64
import csv
from email.parser import HeaderParser
import gzip
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import posixpath
import re
import tarfile

DOMAIN_VERSION = "gefi.domain.v1"
SCOPE = {"tenantId": "service-release", "projectId": "platform-containers"}
MANIFEST_TYPES = ("application/vnd.oci.image.manifest.v1+json", "application/vnd.docker.distribution.manifest.v2+json")
CONFIG_TYPES = ("application/vnd.oci.image.config.v1+json", "application/vnd.docker.container.image.v1+json")
LAYER_TYPES = {
    "application/vnd.oci.image.layer.v1.tar": False,
    "application/vnd.oci.image.layer.v1.tar+gzip": True,
    "application/vnd.docker.image.rootfs.diff.tar": False,
    "application/vnd.docker.image.rootfs.diff.tar.gzip": True,
}
# Docker's older image store, which hosted runners use, saves layers uncompressed. The web image has one of 912 MB.
MAX_BLOB_BYTES = 4 * 1024 * 1024 * 1024
LIMITATION = "Declared package metadata and shipped texts are not a licence interpretation or a redistribution decision."


class InventoryRefused(ValueError):
    """The layout cannot be bound to exact bytes; nothing is inventoried."""

    def __init__(self, reason, detail=""):
        super().__init__(f"{reason}: {detail}" if detail else reason)
        self.reason = reason


def sha(data):
    return hashlib.sha256(data).hexdigest()


def _json(data, reason):
    try:
        return json.loads(data)
    except (UnicodeDecodeError, ValueError) as error:
        raise InventoryRefused(reason, str(error)) from None


def read_blob(layout, descriptor, allowed_types):
    """Read one blob, refusing it unless its bytes hash to the descriptor's digest and size."""
    media_type, digest, size = descriptor.get("mediaType"), descriptor.get("digest"), descriptor.get("size")
    if media_type not in allowed_types:
        raise InventoryRefused("oci_media_type_unsupported", str(media_type))
    if not isinstance(digest, str) or not re.fullmatch(r"sha256:[a-f0-9]{64}", digest) or type(size) is not int or not 0 <= size <= MAX_BLOB_BYTES:
        raise InventoryRefused("oci_descriptor_invalid", str(descriptor))
    path = layout/"blobs"/"sha256"/digest.removeprefix("sha256:")
    if not path.is_file() or path.is_symlink():
        raise InventoryRefused("oci_blob_missing", digest)
    data = path.read_bytes()
    if len(data) != size:
        raise InventoryRefused("oci_blob_size_mismatch", f"{digest} is {len(data)} bytes, descriptor says {size}")
    if "sha256:" + sha(data) != digest:
        raise InventoryRefused("oci_blob_digest_mismatch", digest)
    return data


def canonical(name):
    """A layer member name as a canonical relative path, or a refusal for one that escapes the root."""
    parts = [part for part in PurePosixPath(name.lstrip("/")).parts if part != "."]
    if not parts or any(part == ".." for part in parts) or "\\" in name or "\0" in name:
        raise InventoryRefused("oci_layer_path_unsafe", name)
    return "/".join(parts)


def bind_layout(layout):
    """Resolve the single image in an OCI layout to its manifest, config and verified layer bytes."""
    layout = Path(layout)
    marker = _json((layout/"oci-layout").read_bytes() if (layout/"oci-layout").is_file() else b"null", "oci_layout_invalid")
    if not isinstance(marker, dict) or marker.get("imageLayoutVersion") != "1.0.0":
        raise InventoryRefused("oci_layout_invalid", "oci-layout must declare imageLayoutVersion 1.0.0")
    index = _json((layout/"index.json").read_bytes() if (layout/"index.json").is_file() else b"null", "oci_layout_invalid")
    manifests = index.get("manifests") if isinstance(index, dict) else None
    if not isinstance(manifests, list) or len(manifests) != 1:
        raise InventoryRefused("oci_index_ambiguous", "the layout must name exactly one image manifest")
    manifest_bytes = read_blob(layout, manifests[0], MANIFEST_TYPES)
    manifest = _json(manifest_bytes, "oci_manifest_invalid")
    config_bytes = read_blob(layout, manifest.get("config") or {}, CONFIG_TYPES)
    config = _json(config_bytes, "oci_config_invalid")
    diff_ids = (config.get("rootfs") or {}).get("diff_ids")
    descriptors = manifest.get("layers")
    if not isinstance(descriptors, list) or not descriptors or not isinstance(diff_ids, list) or len(diff_ids) != len(descriptors):
        raise InventoryRefused("oci_diff_id_mismatch", "config rootfs.diff_ids must name every layer")
    layers = []
    for descriptor, diff_id in zip(descriptors, diff_ids):
        blob = read_blob(layout, descriptor, tuple(LAYER_TYPES))
        try:
            data = gzip.decompress(blob) if LAYER_TYPES[descriptor["mediaType"]] else blob
        except (OSError, EOFError) as error:
            raise InventoryRefused("oci_layer_unreadable", f"{descriptor['digest']}: {error}") from None
        if "sha256:" + sha(data) != diff_id:
            raise InventoryRefused("oci_diff_id_mismatch", f"{descriptor['digest']} does not decompress to {diff_id}")
        layers.append({"digest": descriptor["digest"], "diffId": diff_id, "mediaType": descriptor["mediaType"], "tar": data})
    return {"manifestDigest": manifests[0]["digest"], "configDigest": manifest["config"]["digest"],
            "reference": (manifests[0].get("annotations") or {}).get("org.opencontainers.image.ref.name"), "layers": layers}


def flatten(layers, origins=None):
    """Apply layers in order with OCI whiteouts; return regular files and the entries left out.

    When given, ``origins`` is filled with the index of the layer that last wrote each regular file."""
    files, other, folders = {}, {}, set()
    origins = {} if origins is None else origins

    def remove(prefix, keep_self=False):
        for table in (files, other):
            for path in [p for p in table if p == prefix or p.startswith(prefix + "/")]:
                if not (keep_self and path == prefix):
                    del table[path]

    def members(archive):
        for member in archive:
            # "./" is the root itself, which real layers list. It holds nothing of its own.
            if not (member.isdir() and not [part for part in PurePosixPath(member.name).parts if part not in ("/", ".")]):
                yield member, canonical(member.name)

    for number, layer in enumerate(layers):
        with tarfile.open(fileobj=io.BytesIO(layer["tar"]), mode="r:") as archive:
            entries = list(members(archive))
            # A whiteout hides what lower layers wrote, wherever it stands in its own layer, so all of them come first.
            for _, path in entries:
                parent, _, base = path.rpartition("/")
                if base == ".wh..wh..opq":
                    remove(parent, keep_self=True) if parent else (files.clear(), other.clear())
                elif base.startswith(".wh."):
                    remove((parent + "/" if parent else "") + base[4:])
            for member, path in entries:
                if path.rpartition("/")[2].startswith(".wh."):
                    continue
                # A directory entry over an existing directory keeps what is in it. Anything else replaces the whole path.
                if member.isdir():
                    files.pop(path, None)
                    other[path] = "directory"
                    continue
                if path in folders or other.get(path) == "directory":
                    remove(path)
                files.pop(path, None)
                other.pop(path, None)
                if member.isfile():
                    files[path], origins[path] = archive.extractfile(member).read(), number
                elif member.islnk():
                    target = canonical(member.linkname)
                    if target not in files:
                        raise InventoryRefused("oci_hardlink_target_missing", f"{path} -> {target}")
                    files[path], origins[path] = files[target], number
                elif member.issym():
                    other[path] = "symlink"
                else:
                    raise InventoryRefused("oci_entry_unsupported", path)
                folders.update(str(parent) for parent in PurePosixPath(path).parents)
    for path in [p for p in origins if p not in files]:
        del origins[path]
    return files, {path: kind for path, kind in other.items() if kind != "directory"}


def flat_tar(files):
    output = io.BytesIO()
    with tarfile.open(fileobj=output, mode="w", format=tarfile.USTAR_FORMAT) as bundle:
        for name in sorted(files):
            info = tarfile.TarInfo(name)
            info.size, info.mode, info.mtime, info.uid, info.gid = len(files[name]), 0o644, 0, 0, 0
            try:
                info.tobuf(tarfile.USTAR_FORMAT)
                bundle.format = tarfile.USTAR_FORMAT
            except ValueError:  # a name too long for a ustar header, as in a pnpm store
                bundle.format = tarfile.PAX_FORMAT
            bundle.addfile(info, io.BytesIO(files[name]))
    return output.getvalue()


DISTROLESS_RECORD = re.compile(r"var/lib/dpkg/status\.d/(?!.*\.md5sums$)[^/]+")


def dpkg_packages(files, links=()):
    """Installed packages from var/lib/dpkg/status or, in a distroless image, var/lib/dpkg/status.d, each with its listed
    regular files and the path of its record.

    Debian links /bin, /lib and /sbin into /usr, while some packages still list the old path. `links` names those links."""
    def located(line):
        path = canonical(line)
        return f"usr/{path}" if path not in files and path.partition("/")[0] in links else path

    # A distroless image has one record for each package. It states no installation status and lists files as `<md5>  <path>`.
    records = [path for path in sorted(files) if path == "var/lib/dpkg/status" or DISTROLESS_RECORD.fullmatch(path)]
    packages = []
    for record, stanza in ((record, stanza) for record in records for stanza in files[record].decode("utf-8", "replace").split("\n\n")):
        fields, key = {}, None
        for line in stanza.splitlines():
            if line[:1] in (" ", "\t") and key:
                continue
            key, _, value = line.partition(":")
            fields[key.strip()] = value.strip()
        single = record != "var/lib/dpkg/status"
        if not fields.get("Package") or fields.get("Status", "installed" if single else "").split()[-1:] != ["installed"]:
            continue
        name, arch, version = fields["Package"], fields.get("Architecture", "all"), fields.get("Version", "")
        if single:
            lines = [line.partition("  ")[2] for line in files.get(f"{record}.md5sums", b"").decode("utf-8", "replace").splitlines()]
        else:
            listing = files.get(f"var/lib/dpkg/info/{name}:{arch}.list") or files.get(f"var/lib/dpkg/info/{name}.list") or b""
            lines = listing.decode("utf-8", "replace").splitlines()
        owned = sorted({located(line) for line in lines if line.strip() not in ("", "/.")} & set(files))
        packages.append({"name": name, "architecture": arch, "version": version, "files": owned, "record": record})
    return sorted(packages, key=lambda p: (p["name"], p["architecture"]))


def stated_distribution(files):
    """The ID the image states in os-release, such as `debian` or `ubuntu`; None without one."""
    text = files.get("usr/lib/os-release", files.get("etc/os-release", b"")).decode("utf-8", "replace")
    found = re.search(r"""^ID=(["']?)([a-z0-9._-]+)\1\s*$""", text, re.M)
    return found and found.group(2)


PYTHON_RECORD = re.compile(r"((?:.+/)?(?:site|dist)-packages)/([^/]+)\.dist-info/RECORD")
PYTHON_TEXT = re.compile(r"licenses/.+|(?:LICEN[CS]E|COPYING|NOTICE)[^/]*", re.IGNORECASE)


def record_path(site, name):
    """A RECORD row's path, relative to its site-packages directory, as a canonical rootfs path."""
    if not name or "\\" in name or "\0" in name:
        raise InventoryRefused("python_record_path_unsafe", repr(name))
    joined = posixpath.normpath(name if name.startswith("/") else f"{site}/{name}").lstrip("/")
    if joined in ("", ".") or joined == ".." or joined.startswith("../"):
        raise InventoryRefused("python_record_path_unsafe", f"{site}: {name}")
    return canonical(joined)


def python_distributions(files):
    """Installed Python distributions, each with its RECORD rows bound to the packaged bytes."""
    distributions = []
    for record in sorted(path for path in files if PYTHON_RECORD.fullmatch(path)):
        site, stem = PYTHON_RECORD.fullmatch(record).groups()
        info = f"{site}/{stem}.dist-info"
        metadata = HeaderParser().parsestr(files.get(f"{info}/METADATA", b"").decode("utf-8", "replace"))
        name, version = (metadata.get("Name") or "").strip(), (metadata.get("Version") or "").strip()
        if not name or not version:
            raise InventoryRefused("python_metadata_invalid", f"{info}/METADATA must state Name and Version")
        owned, absent = set(), []
        try:
            rows = list(csv.reader(io.StringIO(files[record].decode("utf-8"))))
        except (UnicodeDecodeError, csv.Error) as error:
            raise InventoryRefused("python_record_invalid", f"{record}: {error}") from None
        for row in rows:
            if not row:
                continue
            if len(row) != 3:
                raise InventoryRefused("python_record_invalid", f"{record}: {row}")
            path, stated, size = record_path(site, row[0]), row[1], row[2]
            if path not in files:
                absent.append(path)
                continue
            if stated:
                algorithm, _, value = stated.partition("=")
                if algorithm != "sha256":
                    raise InventoryRefused("python_record_hash_unsupported", f"{record}: {path} uses {algorithm}")
                actual = base64.urlsafe_b64encode(hashlib.sha256(files[path]).digest()).rstrip(b"=").decode()
                if value != actual:
                    raise InventoryRefused("python_record_digest_mismatch", f"{record}: {path}")
            if size and size != str(len(files[path])):
                raise InventoryRefused("python_record_size_mismatch", f"{record}: {path} is {len(files[path])} bytes, RECORD says {size}")
            owned.add(path)
        owned.add(record)
        candidates = sorted(p for p in owned if p.startswith(info + "/") and PYTHON_TEXT.fullmatch(p[len(info) + 1:]))
        texts = [p for p in candidates if files[p]]
        declared = {"licenseExpression": (metadata.get("License-Expression") or "").strip() or None,
                    "license": (metadata.get("License") or "").strip().splitlines()[0] if (metadata.get("License") or "").strip() else None,
                    "classifiers": sorted(c.strip() for c in metadata.get_all("Classifier") or [] if c.strip().startswith("License ::"))}
        distributions.append({"name": name, "version": version, "site": site, "info": info, "files": sorted(owned),
                              "texts": texts, "noticeStatus": notice_status(candidates, texts),
                              "absent": sorted(absent), "declared": declared})
    return distributions


NODE_PACKAGE = re.compile(r"((?:.+/)?node_modules)/((?:@[^/.][^/]*/)?[^/.@][^/]*)/package\.json")
PNPM_STORE = re.compile(r"((?:.+/)?)node_modules/\.pnpm/([^/]+)/node_modules/((?:@[^/]+/)?[^/]+)")
NODE_TEXT = re.compile(r"(?:LICEN[CS]E|COPYING|NOTICE)[^/]*", re.IGNORECASE)


def pnpm_lock_keys(text):
    """`name@version` keys of a pnpm lockfile v9 `packages:` section (line-based; no YAML parser in the stdlib)."""
    lines = text.decode("utf-8", "replace").splitlines()
    if not any(re.fullmatch(r"lockfileVersion: '?9\.\d+'?", line.strip()) for line in lines[:5]):
        return None
    keys, section = set(), None
    for line in lines:
        if line and not line.startswith(" "):
            section = line.rstrip(":")
        elif section == "packages" and (key := re.fullmatch(r"  ([^\s:][^:]*):(?:\s.*)?", line)):
            keys.add(key.group(1).strip("'\""))
    return keys


def node_packages(files):
    """Installed Node packages, each bound to its directory, its pnpm store key and the lockfile that covers it."""
    packages = {}
    for path in sorted(files):
        match = NODE_PACKAGE.fullmatch(path)
        if not match:
            continue
        directory = path[: -len("/package.json")]
        try:
            manifest = json.loads(files[path])
        except (UnicodeDecodeError, ValueError):
            manifest = None
        name, version = (manifest or {}).get("name") if isinstance(manifest, dict) else None, (manifest or {}).get("version") if isinstance(manifest, dict) else None
        if not isinstance(name, str) or not name or not isinstance(version, str) or not version:
            raise InventoryRefused("node_package_metadata_invalid", f"{path} must state a name and version")
        store = PNPM_STORE.fullmatch(directory)
        if store and not (store.group(2) == (expected := name.replace("/", "+") + "@" + version) or store.group(2).startswith((expected + "_", expected + "("))):
            raise InventoryRefused("node_package_version_mismatch", f"{directory} is not {name}@{version}")
        declared = manifest.get("license") if isinstance(manifest.get("license"), str) else (manifest.get("license") or {}).get("type") if isinstance(manifest.get("license"), dict) else None
        packages[directory] = {"name": name, "version": version, "directory": directory, "installedAs": match.group(2),
                               "store": store, "declared": declared, "files": [], "lockfile": None, "lockEntry": None}
    for path in files:  # each file belongs to the deepest package directory that contains it
        parts = path.split("/")
        for end in range(len(parts) - 1, 0, -1):
            if "/".join(parts[:end]) in packages:
                packages["/".join(parts[:end])]["files"].append(path)
                break
    npm_locks = {}
    for path in sorted(files):  # a project's package-lock.json wins over npm's hidden node_modules/.package-lock.json
        directory, _, base = path.rpartition("/")
        if base == "package-lock.json":
            # A lockfile inside an installed package came with it and describes its own development tree, not this image.
            if any("/".join(directory.split("/")[:end]) in packages for end in range(directory.count("/") + 1, 0, -1)):
                continue
            root, rank = directory, 0
        elif base == ".package-lock.json" and (directory == "node_modules" or directory.endswith("/node_modules")):
            root, rank = directory.removesuffix("node_modules").removesuffix("/"), 1
        else:
            continue
        lock = _json(files[path], "node_lockfile_invalid")
        if not isinstance(lock, dict) or not isinstance(lock.get("packages"), dict):
            raise InventoryRefused("node_lockfile_invalid", f"{path} has no packages map (lockfileVersion 2 or 3)")
        if root not in npm_locks or rank < npm_locks[root][0]:
            npm_locks[root] = (rank, path, lock["packages"])
    absent = []
    for root, (_, lock_path, entries) in sorted(npm_locks.items()):
        prefix = f"{root}/" if root else ""
        for key, entry in sorted(entries.items()):
            if not key.startswith("node_modules/") or not isinstance(entry, dict) or entry.get("link"):
                continue
            package = packages.get(prefix + key)
            if package is None:
                absent.append({"lockfile": lock_path, "path": prefix + key, "version": entry.get("version")})
            elif package["store"] is None:
                if entry.get("version") != package["version"]:
                    raise InventoryRefused("node_lock_version_mismatch", f"{prefix + key}: installed {package['version']}, {lock_path} says {entry.get('version')}")
                package.update(lockfile=lock_path, lockEntry={k: entry.get(k) for k in ("version", "resolved", "integrity", "license")})
    for package in packages.values():
        if package["store"] is None:
            continue
        lock_path = package["store"].group(1) + "pnpm-lock.yaml"
        keys = pnpm_lock_keys(files[lock_path]) if lock_path in files else None
        if keys is not None and f"{package['name']}@{package['version']}" in keys:
            package.update(lockfile=lock_path, lockEntry={"version": package["version"], "resolved": None, "integrity": None, "license": None})
    for package in packages.values():
        candidates = sorted(p for p in package["files"] if NODE_TEXT.fullmatch(p[len(package["directory"]) + 1:]))
        package["texts"] = [p for p in candidates if files[p]]
        package["noticeStatus"] = notice_status(candidates, package["texts"])
        package.pop("store")
    return sorted(packages.values(), key=lambda p: p["directory"]), absent


def notice_status(candidates, texts):
    """How a package's required notice stands: `shipped`, `empty` (only empty licence files) or `absent`."""
    return "shipped" if texts else "empty" if candidates else "absent"


def copyright_licenses(text):
    """`License:` short names a Debian copyright file names; recorded for review, never declared."""
    return sorted({line.split(":", 1)[1].strip() for line in text.decode("utf-8", "replace").splitlines()
                   if line.startswith("License:") and line.split(":", 1)[1].strip()})


REPOSITORY_ROOT = Path(__file__).resolve().parents[2]
FIRST_PARTY_LICENSE = "LicenseRef-GeFi-Proprietary"
# Owner decisions (#92, #656): Apache-2.0 for these first-party crates only, keyed by context path.
APACHE_FIRST_PARTY = {"packages/service-contracts": "service-contracts", "services/zk-verifier": "zk-verifier"}
THIRD_PARTY_SOURCE = re.compile(r"(?:^|/)(?:vendor|node_modules)(?:/|$)")
COPY_FLAGS = re.compile(r"--(?:chown|chmod)=\S+|--link(?:=true|=false)?")


def dockerfile_lines(text):
    """Logical instructions: comments and blank lines dropped, backslash continuations joined."""
    lines, current = [], ""
    for raw in text.splitlines():
        stripped = raw.strip()
        if not current and (not stripped or stripped.startswith("#")):
            continue
        if stripped.endswith("\\"):
            current += stripped[:-1] + " "
            continue
        lines.append(current + stripped)
        current = ""
    return lines + ([current] if current.strip() else [])


def follow_stage(stage, args, workdir, line):
    """The context copies of an earlier stage that `COPY --from` brings along, moved to their new place.

    Only a copied path that holds whole context copies is followed. A path below one (a compiled binary in a source
    tree) is a build output and is not. Anything about a followed stage or copy that is not modelled is unsupported."""
    copies, unsupported = stage
    *sources, target = args if len(args) > 1 else ["", ""]
    into = target.endswith("/")
    sources = [posixpath.normpath("/" + s).lstrip("/") for s in sources]
    held = [(source, copy) for source in sources for copy in copies
            if source == "" or copy[1] == source or copy[1].startswith(source + "/")]
    if not held:
        return [], []
    if unsupported or len(sources) > 1 or any(c in " ".join(args) for c in "$*?[<") or not (target.startswith("/") or workdir):
        return [], [line]
    target = posixpath.normpath(posixpath.join(workdir or "/", target)).lstrip("/")
    followed = []
    for source, (origins, destination, directory) in held:
        if destination == source and into and not directory:
            return [], [line]  # whether that path is a file or a directory decides where it lands
        below = destination[len(source):].lstrip("/")
        followed.append((origins, posixpath.normpath(posixpath.join(target, below)) if target or below else "", directory))
    return followed, []


def dockerfile_copies(text):
    """(sources, destination, into_directory) for each context COPY that reaches the final stage, in order.

    A final stage that takes a directory from an earlier stage (`COPY --from=build /app /app`) also takes what that
    stage copied from the context into that directory, so those copies are followed, at their final place."""
    copies, unsupported, workdir = [], [], None
    stages, number = {}, -1
    for line in dockerfile_lines(text):
        instruction, _, rest = line.partition(" ")
        instruction, rest = instruction.upper(), rest.strip()
        if instruction == "FROM":
            copies, unsupported, workdir = [], [], None
            words = rest.split()
            named = words[-1].lower() if len(words) >= 3 and words[-2].upper() == "AS" else None
            number += 1
            for name in {str(number), named} - {None}:
                stages[name] = (copies, unsupported)
        elif instruction == "WORKDIR":
            if "$" in rest or not rest:
                unsupported.append(line)
            # A relative WORKDIR before any absolute one depends on the base image, so it stays unknown.
            workdir = posixpath.normpath(rest) if rest.startswith("/") else posixpath.normpath(posixpath.join(workdir, rest)) if workdir else None
        elif instruction == "ADD":
            unsupported.append(line)
        elif instruction == "COPY":
            words = rest.split()
            flags = [w for w in words if w.startswith("--")]
            args = [w for w in words if not w.startswith("--")]
            origin = next((w[len("--from="):].lower() for w in flags if w.startswith("--from=")), None)
            if origin is not None:
                if origin in stages:
                    followed = follow_stage(stages[origin], args, workdir, line)
                    copies.extend(followed[0])
                    unsupported.extend(followed[1])
                continue  # anything else from another stage or image is a build output, not the context
            if (any(not COPY_FLAGS.fullmatch(w) for w in flags) or len(args) < 2 or rest.startswith("[") or "<<" in rest
                    or any(c in rest for c in "$*?[")):
                unsupported.append(line)
                continue
            *sources, destination = args
            into = destination.endswith("/") or len(sources) > 1 or posixpath.normpath(destination) == "."
            if not destination.startswith("/"):
                if workdir is None:
                    unsupported.append(line)
                    continue
                destination = posixpath.join(workdir, destination)
            sources = [posixpath.normpath(s) for s in sources]
            if any(s.startswith("../") or s == ".." or s.startswith("/") for s in sources):
                unsupported.append(line)
                continue
            copies.append((sources, posixpath.normpath(destination).lstrip("/"), into))
    if unsupported:
        raise InventoryRefused("dockerfile_unsupported", unsupported[0])
    return copies


def dockerignore(context):
    """The context's .dockerignore as one matcher; `!` exceptions are not modelled and refuse."""
    path = Path(context)/".dockerignore"
    patterns = [line.strip() for line in path.read_text().splitlines()] if path.is_file() else []
    patterns = [p for p in patterns if p and not p.startswith("#")]
    if any(p.startswith("!") for p in patterns):
        raise InventoryRefused("dockerignore_unsupported", next(p for p in patterns if p.startswith("!")))
    def translate(pattern):
        pattern = posixpath.normpath(pattern.strip("/"))
        out, i = "", 0
        while i < len(pattern):
            if pattern.startswith("**/", i):
                out, i = out + "(?:.*/)?", i + 3
            elif pattern.startswith("**", i):
                out, i = out + ".*", i + 2
            else:
                c = pattern[i]
                out, i = out + ("[^/]*" if c == "*" else "[^/]" if c == "?" else re.escape(c)), i + 1
        return out + "(?:/.*)?"  # a pattern also excludes everything under a matched directory
    matcher = re.compile("|".join(f"(?:{translate(p)})" for p in patterns)) if patterns else None
    return lambda relative: bool(matcher and matcher.fullmatch(relative))


def first_party_sources(copies, context, paths):
    """Image path -> context path for each path a context COPY rule covers (the latest rule whose source has it)."""
    context = Path(context)
    rules = []
    for sources, destination, into in copies:
        for source in sources:
            local = context if source == "." else context/source
            if not local.exists():
                raise InventoryRefused("dockerfile_source_absent_from_context", source)
            if local.is_dir():
                rules.append((destination, "" if source == "." else source, True))
            else:
                rules.append((posixpath.join(destination, posixpath.basename(source)) if into else destination, source, False))
    mapped = {}
    for path in paths:
        covering = []
        for target, source, directory in reversed(rules):
            if directory and (target == "" or path.startswith(target + "/")):
                relative = path[len(target) + 1:] if target else path
                covering.append(posixpath.join(source, relative) if source else relative)
            elif not directory and path == target:
                covering.append(source)
        if covering:
            mapped[path] = next((c for c in covering if (context/c).is_file()), covering[0])
    return mapped


def apache_root(source):
    return next((root for root in APACHE_FIRST_PARTY if source == root or source.startswith(root + "/")), None)


def context_label(context):
    resolved = Path(context).resolve()
    return resolved.relative_to(REPOSITORY_ROOT).as_posix() if resolved.is_relative_to(REPOSITORY_ROOT) else resolved.name


def build(layout, source_revision, image_name, dockerfile, repository="https://github.com/GenerativeFinance/gefi", context=None):
    if not re.fullmatch(r"[a-f0-9]{40}", source_revision or ""):
        raise InventoryRefused("source_revision_invalid", str(source_revision))
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", image_name):
        raise InventoryRefused("image_name_invalid", image_name)
    bound = bind_layout(layout)
    origins = {}
    files, excluded = flatten(bound["layers"], origins)
    if not files:
        raise InventoryRefused("rootfs_empty")
    archive = flat_tar(files)
    file_sha = {path: sha(data) for path, data in files.items()}
    image_id = "image-" + image_name
    owners = {path: [] for path in files}
    components, evidence, findings = [], [], []

    def component(identity, name, kind, version, digest, path, payload, embedded, texts, expression=None, roles=None):
        components.append({"id": identity, "name": name, "kind": kind, "version": version, "scope": SCOPE,
                           "source": {"repository": repository, "revision": source_revision if kind in ("native_package", "code") else None,
                                      "artifactDigest": digest, "path": path},
                           "payloadPaths": payload, "embeddedIn": embedded, "softwareLicenseExpression": expression,
                           "requiredTexts": [{"path": p, "sha256": file_sha[p], "role": (roles or {}).get(p, "license")} for p in texts],
                           "intendedUses": ["execute", "redistribute_code"], "rightsDecisionId": None, "datasetPolicyDigest": None,
                           "limitations": [LIMITATION]})
        for path in set(payload) | set(texts):
            owners[path].append(identity)

    packages = dpkg_packages(files, [path for path, kind in excluded.items() if kind == "symlink" and re.fullmatch("bin|sbin|lib[a-z0-9]*", path)])
    owned = set()
    for package in packages:
        identity = "deb-" + sha(f"{package['name']}:{package['architecture']}:{package['version']}".encode())[:16]
        copyright_path = f"usr/share/doc/{package['name']}/copyright"
        texts = [copyright_path] if copyright_path in files and files[copyright_path] else []
        payload = [p for p in package["files"] if p not in texts] or texts
        if not payload:
            findings.append({"component": identity, "reason": "package_files_absent"})
            continue
        owned |= set(payload) | set(texts)
        component(identity, package["name"], "dependency", package["version"],
                  sha(json.dumps({p: file_sha[p] for p in payload + texts}, sort_keys=True).encode()),
                  f"deb:{package['name']}:{package['architecture']}", payload, image_id, texts)
        unresolved = ["software_license_not_declared"] + ([] if texts else ["required_notice_unavailable"])
        findings.extend({"component": identity, "reason": reason} for reason in unresolved)
        # dpkg recorded these bytes when it last wrote its status; a later layer (a COPY of a release binary, say) that
        # replaced one keeps the package's attribution but not its provenance, so the replacement is shown, never hidden.
        findings.extend({"component": identity, "reason": "package_file_replaced_by_later_layer", "path": path,
                         "diffId": bound["layers"][origins[path]]["diffId"]}
                        for path in sorted(set(payload) | set(texts)) if origins[path] > origins[package["record"]])
        evidence.append({"componentId": identity, "name": package["name"], "version": package["version"],
                         "architecture": package["architecture"], "copyright": copyright_path if texts else None,
                         "copyrightLicenseNames": copyright_licenses(files[copyright_path]) if texts else [],
                         "noticeStatus": notice_status([copyright_path] if copyright_path in files else [], texts),
                         "unresolvedInterpretation": unresolved})
    for distribution in python_distributions(files):
        identity = "py-" + sha(f"{distribution['info']}:{distribution['name']}:{distribution['version']}".encode())[:16]
        texts = distribution["texts"]
        payload = [p for p in distribution["files"] if p not in texts]
        owned |= set(distribution["files"])
        component(identity, distribution["name"], "dependency", distribution["version"],
                  sha(json.dumps({p: file_sha[p] for p in distribution["files"]}, sort_keys=True).encode()),
                  f"python:{distribution['info']}", payload, image_id, texts)
        unresolved = (["software_license_not_declared"] + ([] if texts else ["required_notice_unavailable"])
                      + (["python_record_file_absent"] if distribution["absent"] else []))
        findings.extend({"component": identity, "reason": reason} for reason in unresolved)
        evidence.append({"componentId": identity, "name": distribution["name"], "version": distribution["version"],
                         "distInfo": distribution["info"], "licenseTexts": texts, "declaredLicenseMetadata": distribution["declared"],
                         "recordFilesAbsent": distribution["absent"], "noticeStatus": distribution["noticeStatus"],
                         "unresolvedInterpretation": unresolved})
    installed, lock_absent = node_packages(files)
    for package in installed:
        identity = "npm-" + sha(package["directory"].encode())[:16]
        texts, owned_files = package["texts"], sorted(package["files"])
        payload = [p for p in owned_files if p not in texts]
        owned |= set(owned_files)
        component(identity, package["name"], "dependency", package["version"],
                  sha(json.dumps({p: file_sha[p] for p in owned_files}, sort_keys=True).encode()),
                  f"npm:{package['directory']}", payload, image_id, texts)
        unresolved = (["software_license_not_declared"] + ([] if texts else ["required_notice_unavailable"])
                      + ([] if package["lockfile"] else ["node_package_not_in_lockfile"]))
        findings.extend({"component": identity, "reason": reason} for reason in unresolved)
        evidence.append({"componentId": identity, "name": package["name"], "version": package["version"],
                         "directory": package["directory"], "installedAs": package["installedAs"], "licenseTexts": texts,
                         "declaredLicenseMetadata": {"packageJson": package["declared"],
                                                     "lockfile": (package["lockEntry"] or {}).get("license")},
                         "lockfile": package["lockfile"], "lockEntry": package["lockEntry"], "noticeStatus": package["noticeStatus"],
                         "unresolvedInterpretation": unresolved})
    copies, not_verbatim = [], []
    if context is not None:
        context = Path(context)
        dockerfile_path = REPOSITORY_ROOT/dockerfile
        if not dockerfile_path.is_file():
            raise InventoryRefused("dockerfile_unreadable", dockerfile)
        copies = dockerfile_copies(dockerfile_path.read_text())
        ignored, root = dockerignore(context), context.resolve()
        groups = {}
        for path, source in sorted(first_party_sources(copies, context, set(files) - owned).items()):
            local = context/source
            if (THIRD_PARTY_SOURCE.search(source) or ignored(source) or not local.is_file()
                    or not local.resolve().is_relative_to(root) or local.read_bytes() != files[path]):
                not_verbatim.append(path)
                continue
            groups.setdefault(apache_root(source), []).append((path, source))
        label = context_label(context)
        for licence_root, members in sorted(groups.items(), key=lambda item: (item[0] is not None, item[0] or "")):
            paths = [path for path, _ in members]
            if licence_root is None:
                identity, name, expression, texts, roles, wanted = f"first-party-{image_name}", f"{image_name}-first-party", FIRST_PARTY_LICENSE, [], {}, []
            else:
                slug = APACHE_FIRST_PARTY[licence_root]
                identity, name, expression = f"first-party-{image_name}-{slug}", f"{image_name}-{slug}", "Apache-2.0"
                wanted = [(f"{licence_root}/LICENSE", "license")] + ([(f"{licence_root}/NOTICE", "notice")] if (context/licence_root/"NOTICE").is_file() else [])
                roles = {path: role for path, source in members for leaf, role in wanted if source == leaf and files[path]}
                texts = sorted(roles)
            payload = [p for p in paths if p not in roles] or texts
            owned |= set(paths)
            component(identity, name, "code", source_revision, sha(json.dumps({p: file_sha[p] for p in paths}, sort_keys=True).encode()),
                      posixpath.join(label, licence_root) if licence_root else label, payload, image_id, texts, expression, roles)
            unresolved = ((["first_party_license_text_not_shipped"]) if licence_root is None
                          else [NOTICE_MISSING] if len(texts) < len(wanted) else [])
            findings.extend({"component": identity, "reason": reason} for reason in unresolved)
            evidence.append({"componentId": identity, "name": name, "context": label, "contextRoot": licence_root or ".",
                             "licenseExpression": expression, "licenseBasis": "owner decision #92 and #656" if licence_root else "owner decision #92",
                             "files": len(paths), "requiredTexts": [leaf for leaf, _ in wanted],
                             "noticeStatus": None if licence_root is None else notice_status(wanted, texts) if len(texts) == len(wanted) else "absent",
                             "unresolvedInterpretation": unresolved})
    overlapping = {path: ids for path, ids in owners.items() if len(ids) > 1}
    if overlapping:
        path = min(overlapping)
        raise InventoryRefused("component_attribution_overlap", f"{path} is claimed by {', '.join(sorted(overlapping[path]))}"
                               + (f" and {len(overlapping) - 1} more files" if len(overlapping) > 1 else ""))
    image_payload = sorted(set(files) - owned)
    if not image_payload:
        raise InventoryRefused("image_payload_empty", "every file belongs to a package; nothing identifies the image")
    component(image_id, image_name, "native_package", bound["manifestDigest"], bound["manifestDigest"].removeprefix("sha256:"),
              dockerfile, image_payload, None, [])
    components.insert(0, components.pop())  # the image first, then its packages
    findings[0:0] = [{"component": image_id, "reason": "software_license_not_declared"}] + [
        {"component": image_id, "reason": "node_lockfile_package_absent", "path": entry["path"], "lockfile": entry["lockfile"]} for entry in lock_absent] + (
        [{"component": image_id, "reason": "first_party_copy_not_verbatim", "paths": not_verbatim}] if not_verbatim else [])
    evidence.insert(0, {"componentId": image_id, "name": image_name, "version": bound["manifestDigest"], "copyright": None,
                        "copyrightLicenseNames": [], "unresolvedInterpretation": ["software_license_not_declared"]})
    inventory = {"schemaVersion": DOMAIN_VERSION, "id": f"container-{image_name}", "sourceRevision": source_revision,
                 "candidate": {"id": f"container-{image_name}-rootfs", "sha256": sha(archive), "mediaType": "application/x-tar", "bytes": len(archive)},
                 "components": components,
                 "files": [{"path": p, "sha256": file_sha[p], "bytes": len(files[p]), "componentIds": sorted(owners[p])} for p in sorted(files)]}
    binding = {"sourceRevision": source_revision, "image": image_name, "dockerfile": dockerfile, "reference": bound["reference"],
               "manifestDigest": bound["manifestDigest"], "configDigest": bound["configDigest"],
               "layers": [{"digest": l["digest"], "diffId": l["diffId"], "mediaType": l["mediaType"]} for l in bound["layers"]],
               "rootfsSha256": sha(archive), "rootfsBytes": len(archive), "regularFiles": len(files),
               "excluded": [{"path": p, "kind": k} for p, k in sorted(excluded.items())]}
    if stated_distribution(files):
        binding["distribution"] = stated_distribution(files)
    if context is not None:
        binding["firstPartyContext"] = {"path": context_label(context),
                                        "copies": [{"sources": s, "destination": d, "intoDirectory": i} for s, d, i in copies]}
    return archive, inventory, binding, {"components": evidence, "findings": findings}


NOTICE_MISSING = "required_notice_unavailable"
FIXTURE_IMAGE = re.compile(r"(?:^|-)fixture$")

OUTPUTS = ("rootfs.tar", "inventory.json", "image-binding.json", "license-evidence.json")


def render(archive, inventory, binding, evidence):
    text = lambda value: (json.dumps(value, indent=2, sort_keys=True) + "\n").encode()
    return dict(zip(OUTPUTS, (archive, text(inventory), text(binding), text(evidence))))


def write(out, outputs):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=False)
    for name, data in outputs.items():
        (out/name).write_bytes(data)


def check(out, outputs):
    """Refuse a retained inventory that no longer matches what the layout produces now."""
    out = Path(out)
    stale = [name for name, data in outputs.items() if not (out/name).is_file() or (out/name).read_bytes() != data]
    if stale:
        raise InventoryRefused("container_inventory_stale", ", ".join(stale))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("layout", type=Path, help="OCI image layout directory")
    parser.add_argument("--source-revision", required=True)
    parser.add_argument("--image", required=True, help="image name, e.g. verifier")
    parser.add_argument("--dockerfile", required=True, help="repository path of the Dockerfile that built it")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--check", action="store_true", help="compare with a retained output instead of writing")
    parser.add_argument("--context", type=Path, help="build context the Dockerfile's COPY reads (e.g. platform), at the source revision;"
                        " required for real images, which split first-party files into their own components")
    parser.add_argument("--allow-missing-notices", action="store_true",
                        help="synthetic fixtures only (image name ending in 'fixture'): record missing notices without blocking")
    args = parser.parse_args(argv)
    if args.allow_missing_notices and not FIXTURE_IMAGE.search(args.image):
        print(json.dumps({"status": "refused", "reason": "missing_notice_allowance_not_for_real_images",
                          "detail": f"{args.image!r} is not a synthetic fixture image; a real image must ship every notice (#92)"}))
        return 2
    if args.context is None and not FIXTURE_IMAGE.search(args.image):
        print(json.dumps({"status": "refused", "reason": "first_party_context_required",
                          "detail": f"{args.image!r} is a real image; pass --context so first-party files are their own components (#92)"}))
        return 2
    try:
        outputs = render(*build(args.layout, args.source_revision, args.image, args.dockerfile, context=args.context))
        check(args.out, outputs) if args.check else write(args.out, outputs)
    except InventoryRefused as error:
        print(json.dumps({"status": "refused", "reason": error.reason, "detail": str(error)}))
        return 2
    binding = json.loads(outputs["image-binding.json"])
    missing = sorted({f["component"] for f in json.loads(outputs["license-evidence.json"])["findings"] if f["reason"] == NOTICE_MISSING})
    if missing and not args.allow_missing_notices:
        # Owner decision (#92): images ship the notices they install; the outputs are kept as evidence.
        print(json.dumps({"status": "blocked", "reason": NOTICE_MISSING, "components": missing,
                          "manifestDigest": binding["manifestDigest"], "rootfsSha256": binding["rootfsSha256"]}))
        return 3
    print(json.dumps({"status": "checked" if args.check else "written", "manifestDigest": binding["manifestDigest"],
                      "rootfsSha256": binding["rootfsSha256"], "components": len(json.loads(outputs["inventory.json"])["components"])}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
