# Offline container inventory fixture (#92)

`platform/ci/container_inventory.py` turns an OCI image layout on disk into the shared component inventory contract
(`packages/schemas/src/domain/components.ts`), with no registry, daemon or network access.

- **Binding.** Every blob is checked against its descriptor's size and sha256. Each layer must decompress to its
  config `diff_id`. The manifest, config and layer digests are recorded in `image-binding.json`.
- **Flattening.** Layers are applied in order, honouring whiteouts, opaque directories and hardlinks. The result is
  the flat regular-file `rootfs.tar` that `ci/scan_release.py` accepts, and its sha256 and size are the inventory
  candidate. Symlinks are not regular files; they are listed as excluded in `image-binding.json`.
- **Components.** The image is one `native_package`. Each installed dpkg package is a `dependency` embedded in it and
  owns the files that its `.list` names. When `/usr/share/doc/<package>/copyright` is present and non-empty, it is that
  package's required licence text.
- **First-party files.** With `--context` (the build context the Dockerfile's `COPY` reads, e.g. `platform`, at the
  source revision), files that a final-stage `COPY` from the context placed, and whose bytes equal the context file,
  become a `code` component embedded in the image. See "First-party split" below.
- **Owner decisions.** `rightsDecisionId` is always `null`. `softwareLicenseExpression` is `null` for the image and
  every third-party package; only first-party code carries the expression the owner decided on #92 and #656. DEP-5
  `License:` names are recorded in `license-evidence.json` only as declared metadata. They are not a licence
  interpretation or a redistribution decision. Every component is therefore blocked until the owner decides.

`build_layout.py` writes a synthetic two-layer layout. That layout covers a gzip and an uncompressed layer, a whiteout,
an opaque directory, a symlink, a hardlink, a removed dpkg package and a package with no copyright file. `layout/`
and `expected/` are its committed output.

To regenerate the expected output, or to check it (the fixtures carry deliberately missing notices, so their
commands pass `--allow-missing-notices`, which the collector accepts only for image names ending in `fixture`):

```bash
python3 ci/container_inventory.py ci/fixtures/container-inventory/layout --out ci/fixtures/container-inventory/expected \
  --source-revision ffffffffffffffffffffffffffffffffffffffff --image fixture \
  --dockerfile platform/ci/fixtures/container-inventory/build_layout.py --check \
  --allow-missing-notices
```

### Second image: `quant/` (shaped like `infra/docker/Dockerfile.quant`)

`build_layout.py ... quant` writes a three-layer Python image: a slim Debian base with a CPython stand-in under
`usr/local`, a `pip install` layer with two distributions, and `app/main.py` with `app/requirements.txt`.

- **Python packages.** Each `*.dist-info` in `site-packages` or `dist-packages` is a `dependency` embedded in the
  image. It owns the files its `RECORD` names, including the console script, which `RECORD` names via `../../../bin`.
- **Binding.** Every `RECORD` row is bound to the flattened bytes. Refusals:
  - `python_record_path_unsafe`: a path that escapes the root;
  - `python_record_digest_mismatch` or `python_record_size_mismatch`: a stated sha256 or size that differs,
    including after a later layer replaced the file;
  - `python_record_hash_unsupported`: a hash algorithm other than sha256;
  - `python_record_invalid`: a malformed `RECORD`;
  - `python_metadata_invalid`: `METADATA` without `Name` or `Version`.

  A listed file that the image does not contain is a finding, `python_record_file_absent`.
- **Licence texts.** Licence files in the `.dist-info` directory are required texts. A distribution without any
  reports `required_notice_unavailable`.
- **Evidence only.** `License-Expression`, `License` and `License ::` classifiers go into `license-evidence.json`
  as declared metadata. They are never declared as an expression.
- **Known gap.** A CPython built from source into `usr/local`, as in the official `python` images, is listed by
  no package database. Its files therefore belong to the image component, whose licence and notices the owner
  has to resolve.
- **First-party.** `app/main.py` is a verbatim copy of `quant/context/`, so it forms `first-party-quant-fixture`
  (`LicenseRef-GeFi-Proprietary`); CPython stays in the image component. So does `app/requirements.txt`: the real
  Dockerfile now reads it only in its build stage, so no instruction accounts for it in the image.

Regenerate with:

```bash
python3 ci/container_inventory.py ci/fixtures/container-inventory/quant/layout --out ci/fixtures/container-inventory/quant/expected \
  --source-revision ffffffffffffffffffffffffffffffffffffffff --image quant-fixture \
  --dockerfile platform/infra/docker/Dockerfile.quant --context ci/fixtures/container-inventory/quant/context --check \
  --allow-missing-notices
```

### Third image: `web/` (shaped like `infra/docker/Dockerfile.web`)

`build_layout.py ... web` writes a three-layer Node image:

1. A Debian base, a Node runtime stand-in and the global `pnpm` package.
2. A `pnpm install` layer with `app/pnpm-lock.yaml` (lockfile v9) and its `node_modules/.pnpm` store, plus an npm
   project in `opt/tool` with a `package-lock.json` (lockfile v3) and a nested `node_modules`.
3. The built web app.

- **Packages.** Every `node_modules/<name>` or `node_modules/@scope/<name>` directory with a `package.json` is a
  `dependency` embedded in the image. It owns the files under its directory, except those of a package nested in
  its own `node_modules`. A `package.json` deeper inside a package, such as `dist/esm/package.json`, is not a
  package. Symlinks, including pnpm's top-level links, are excluded and listed in `image-binding.json`.
- **Version binding.** A pnpm store directory must encode the version its `package.json` states. For example,
  `.pnpm/left-pad@1.3.0/...` must hold version `1.3.0`, optionally followed by a peer suffix such as
  `_react@18.2.0`. A mismatch is the refusal `node_package_version_mismatch`. An npm lockfile entry at the same
  relative path must state the installed version, or the refusal is `node_lock_version_mismatch`.
- **Attribution.**
  - A store package is attributed to the `name@version` key in the `packages:` section of the `pnpm-lock.yaml`
    beside its `node_modules`. Only lockfile v9 is read; keys in `snapshots:` do not count.
  - An npm package is attributed to its `package-lock.json` entry, which falls back to
    `node_modules/.package-lock.json`. The entry's `resolved`, `integrity` and `license` are recorded as evidence.
  - A package no lockfile attributes is the finding `node_package_not_in_lockfile`. For example, a global
    `npm install -g` package.
  - A lockfile entry without an installed directory is the finding `node_lockfile_package_absent`.
- **Licence texts.** `LICENSE*`, `LICENCE*`, `COPYING*` and `NOTICE*` at the package root are required texts. A
  package without one reports `required_notice_unavailable`. The `package.json` `license` field is evidence only.
- **Known gap.** The Node runtime in `usr/local` comes from the official `node` image tarball. No package database
  lists it, so it stays in the image component, like CPython in `quant/`.
- **First-party.** `app/package.json`, `app/pnpm-lock.yaml` and `app/apps/web/package.json` match `web/context/`
  and form `first-party-web-fixture`. The `.next` build output sits under the `COPY apps/web` destination but is
  excluded by the context's `.dockerignore` and is not in the context, so it stays in the image component and is
  listed in `first_party_copy_not_verbatim`.

```bash
python3 ci/container_inventory.py ci/fixtures/container-inventory/web/layout --out ci/fixtures/container-inventory/web/expected \
  --source-revision ffffffffffffffffffffffffffffffffffffffff --image web-fixture \
  --dockerfile platform/infra/docker/Dockerfile.web --context ci/fixtures/container-inventory/web/context --check \
  --allow-missing-notices
```

These tests cover the fixture:

- `ci/tests/test_container_inventory.py` covers digest binding, flattening, missing notices, the scanner and, for
  `quant/`, RECORD binding and, for `web/`, lockfile attribution and nested packages, with deterministic output.
- `apps/api/src/container-inventory.test.ts` covers the TypeScript contract assessment of every fixture.

## Not covered here

- **A real platform image.** For example, the `Dockerfile.verifier` image. It needs an OCI layout built on a host
  that has a Docker daemon, such as `docker buildx build --output type=oci,dest=image.tar`, at an exact source
  revision. That build was not available where this fixture was made.
- **The scanner's 32 MiB archive limit.** A full Debian-based rootfs is usually larger than this. Either that limit
  or the image itself has to change before a real image can be assessed. `ScannerBoundary` pins where the limit
  falls on collector output (below).
- **Owner decisions.** Licence expressions, rights decisions and release approval stay with the owner.

### Fourth image: `api/` (shaped like `infra/docker/Dockerfile.api`)

`build_layout.py ... api` writes three layers: Debian packages with a Node runtime and the global `pnpm`; a filtered
`pnpm install` of a workspace; and the API sources.

- **Mixed attribution.** Debian files belong to Debian packages and store files to Node packages. The workspace
  package `app/packages/schemas` is not in `node_modules`. It and the other verbatim context copies (`app/apps/api`,
  the root manifests and lockfile) form `first-party-api-fixture`; pnpm's generated `app/node_modules/.modules.yaml`
  and the Node runtime stay in the image component.
- **Overlap.** Every file has exactly one owner. A file claimed by two components refuses the whole inventory with
  `component_attribution_overlap`, for example two Debian packages or a Debian package and a Node package.
- **Missing notices.** Each package's `noticeStatus` in `license-evidence.json` is `shipped`, `empty` (only empty
  licence files) or `absent`. Both `empty` and `absent` report `required_notice_unavailable`; an empty file is never a
  required text. The fixture has one of each per Debian and Node: `libempty-notice1` and `@fixture/server-adapter` are
  empty, `fixture-tzdata` and `fixture-schema` are absent.
- **Byte-stable reruns.** The layout rebuilds byte for byte. Three CLI runs under different `PYTHONHASHSEED` values
  write identical outputs, equal to `expected/`.

```bash
python3 ci/container_inventory.py ci/fixtures/container-inventory/api/layout --out ci/fixtures/container-inventory/api/expected \
  --source-revision ffffffffffffffffffffffffffffffffffffffff --image api-fixture \
  --dockerfile platform/infra/docker/Dockerfile.api --context ci/fixtures/container-inventory/api/context --check \
  --allow-missing-notices
```

### Fifth image: `verifier/` (shaped like `infra/docker/Dockerfile.verifier`)

The real image no longer installs `curl`; the fixture keeps that layer to cover installed packages.

`build_layout.py ... verifier` writes three layers: a `debian:bookworm-slim`-like base; `apt-get install curl
ca-certificates` with the apt lists removed; and a `COPY` of `usr/local/bin/gefi-zk-verifier` (synthetic bytes, not
built from source).

- **Distinct provenance.** The binary has no package metadata, so it belongs to the image component only. It is
  identified by its own file sha256, which differs from the manifest, config, rootfs and every package digest.
  Changing only the binary moves the binary, its layer, the manifest and the rootfs, and no package. Changing only a
  copyright file moves that package's digest and required text, and not the binary or its layer.
- **Licence evidence.** `License:` names from the shipped copyright files (`MIT`, `curl`, `MPL-2.0`) are recorded for
  review; no component declares a licence expression.
- **Missing notices.** `libfixture-nodoc0` ships no copyright file (`noticeStatus: absent`,
  `required_notice_unavailable`). If the owner requires notice files for the binary, as #656 ships beside the native
  candidate, an image without them is refused with `required_license_notice_or_attribution_missing` (vitest).
- **Replaced package files.** A file a Debian package lists, written again by a layer after the one that last wrote
  the dpkg status (a later `COPY`), keeps its package but is a finding, `package_file_replaced_by_later_layer`,
  naming that layer's `diff_id`. A package that lists the binary or another package's file is refused with
  `component_attribution_overlap`.
- **Byte-stable reruns.** As for `api/`.

```bash
python3 ci/container_inventory.py ci/fixtures/container-inventory/verifier/layout --out ci/fixtures/container-inventory/verifier/expected \
  --source-revision ffffffffffffffffffffffffffffffffffffffff --image verifier-fixture \
  --dockerfile platform/infra/docker/Dockerfile.verifier --check \
  --allow-missing-notices
```

## First-party split

`--context DIR` names the build context. The collector reads the Dockerfile (`--dockerfile`, a repository path),
keeps the final stage, and turns each `COPY` without `--from` into rules from image paths back to context paths,
resolving relative destinations against `WORKDIR`. A file no package owns is first-party only if:

- a rule maps it, and the latest rule whose source has the file wins;
- the context path is not excluded by the context's `.dockerignore`;
- it is not vendored third-party source (`vendor/` or `node_modules/`);
- the context file stays inside the context (no symlink out); and
- the context file holds exactly the image file's bytes.

Licences follow the owner's decisions:

| Context path | Component | `softwareLicenseExpression` | Required texts |
|---|---|---|---|
| `packages/service-contracts/**` | `first-party-<image>-service-contracts` | `Apache-2.0` | `LICENSE`, and `NOTICE` when the context has one |
| `services/zk-verifier/**` | `first-party-<image>-zk-verifier` | `Apache-2.0` | `LICENSE`, and `NOTICE` when the context has one |
| any other first-party file | `first-party-<image>` | `LicenseRef-GeFi-Proprietary` | none (finding `first_party_license_text_not_shipped`) |

A missing or empty Apache `LICENSE` or `NOTICE` is `required_notice_unavailable`, which blocks a real image (exit 3).
A mapped file whose bytes differ, such as a build output, stays in the image component and is listed in one finding,
`first_party_copy_not_verbatim`. `image-binding.json` records the context path and the parsed copies under
`firstPartyContext`. Final-stage `ADD`, JSON-form `COPY`, globs, variables, heredocs, `--parents` and `--exclude`
are not modelled and refuse with `dockerfile_unsupported`; a `COPY` source absent from the context refuses with
`dockerfile_source_absent_from_context`.

`--context` is required for a real image (exit 2, `first_party_context_required`); only images whose names end in
`fixture` may omit it. The verifier's runtime stage copies only `--from=builder`, so it has no first-party
component: the release binary is a build output and stays in the image component. The assessor still blocks every
first-party component: no licence text ships with the proprietary component and no rights decision exists.

## Evidence matrix (#92)

The `evidence-matrix.json` file is checked by the `EvidenceMatrix` tests. Each image row is derived from its
Dockerfile, and each fixture number is recomputed from the committed `expected/` outputs. If either drifts, the
tests fail.

**Container images**

| Image | Runtime contents | Fixture | Covered by collector | Image-owned (owner item) |
|---|---|---|---|---|
| `Dockerfile.api` | Debian, Node packages (pnpm store v9, global pnpm), Node runtime, CPython | `api/` | dpkg, node | Node runtime, CPython runtime |
| `Dockerfile.calculation` | Debian, first-party source, CPython | `quant/` | dpkg | CPython runtime |
| `Dockerfile.quant` | Debian, pip distributions, CPython | `quant/` | dpkg, python | CPython runtime |
| `Dockerfile.verifier` | Debian (`curl`, `ca-certificates`), `gefi-zk-verifier` release binary | `verifier/` | dpkg | Rust binary, see handoff |
| `Dockerfile.web` | Debian, Node packages, Node runtime, `.next` build | `web/` | dpkg, node | Node runtime |

All base images are pinned by digest (`digestPinnedBases: true`, #1286). The tag stays for readability; `tests/test_image_pins.py` fails on a tag-only reference. The verifier builder is pinned at `rust:1.91.1-bookworm`, the version `platform/rust-toolchain.toml` states; the builder still does not copy that file (`copiesRustToolchain: false`), and moving it there stays with the native track.

**Fixtures**

| Fixture | rootfs sha256 | Bytes | Files | Components | Findings beyond the licence finding |
|---|---|---|---|---|---|
| `./` | `3f3f4553…` | 10,240 | 9 | image, 2 deb | 1 missing notice |
| `quant/` | `18b2ccdf…` | 20,480 | 18 | image, 1 deb, 2 py | 1 missing notice, 1 absent RECORD file |
| `web/` | `2e1262a6…` | 40,960 | 31 | image, 1 deb, 6 npm | 1 missing notice, 2 not in lockfile, 1 absent lockfile entry |
| `api/` | `8194d37b…` | 30,720 | 29 | image, 3 deb, 4 npm | 4 missing notices (2 empty, 2 absent), 1 not in lockfile |
| `verifier/` | `66e5fce9…` | 20,480 | 14 | image, 4 deb | 1 missing notice |

Every component in every fixture reports `software_license_not_declared`, with no licence expression and no
rights decision.

**Native verifier distribution**

This row comes from PR evidence and is not checked by these tests. The verifier is assessed by #1068 with that
revision's own rules; #656 adds the first-party licence.

| | Candidate | Rights failures | Gate |
|---|---|---|---|
| #1068 alone (`ee45a10c`) | `7c4ae2b5…`, 28,129,280 bytes, 416 files | 224 (plus 4 software licence failures) | exits 2 |
| main `7a6ce559` + #1068 + #656 (`e333cbe0`) | `13b1cc70…`, 15,011,840 bytes, 411 files | 224 (rights only) | exits 2 |

### Handoff for the API and verifier images

- **API.** The `api/` fixture has this image's shape: Debian packages beside a pnpm workspace store. The workspace sources
  copied from `packages/` and `apps/api` are a first-party component. `COPY packages ./packages` also copies
  `packages/service-contracts`, which is Apache-2.0 under #656, so a real API image has a second first-party
  component for that crate, with its `LICENSE` and `NOTICE` as required texts.
- **Verifier.**
  - The runtime stage is Debian packages, which the collector covers, plus `/usr/local/bin/gefi-zk-verifier`. A
    release binary carries no package metadata, so the collector can only attribute it to the image component;
    the `verifier/` fixture checks that attribution and its distinct digest.
  - Its crate components are the native distribution inventory (#1068). That inventory describes the pinned
    candidate tar, not this binary: the builder stage does not copy `platform/rust-toolchain.toml` (1.91.1), so
    `cargo` uses the image's own toolchain, now pinned at `rust:1.91.1-bookworm` by digest (#1286), not the file
    (`copiesRustToolchain: false`).
  - Joining the two needs the container binary's sha256 to equal the native candidate's binary entry. That needs
    the image built from the same pinned toolchain and source. That Dockerfile change and the join are decisions
    for the owner and the release path, outside these fixtures. The image also ships none of the native
    candidate's `notices/` texts; which notices it must ship is the same owner decision.
- **Both.** A real inventory needs an OCI layout built at an exact revision on a host with a Docker daemon, and a
  scanner archive limit above 32 MiB.
- **Owner decisions.** Licence choices, the 224 native rights approvals, any container rights decisions and
  release approval stay with the owner. Worker packaging (#1054, #1070) is out of scope here.

### Scanner boundary (`ScannerBoundary`)

The collector's flat `rootfs.tar` is padded to whole 10,240-byte tar records, and 32 MiB (33,554,432 bytes) is not
a whole number of records. On synthetic bytes:

| Input | Bytes | Scanner result |
|---|---|---|
| Largest rootfs: 3,276 records (two files, 16 MiB and the rest) | 33,546,240 | scanned |
| The same with one more byte, so 3,277 records | 33,556,480 | `archive size limit` |
| One 16 MiB file | under 32 MiB | scanned |
| One file of 16 MiB + 1 byte | under 32 MiB | `unsupported entry or file size limit` |
| Verifier-shaped image: 12 MiB binary + 16 MiB + 5 MiB data | over 32 MiB | inventoried with stable digests; scanner refuses |

Only the size decides: zero bytes of the same sizes classify the same way. `scan_release.py` refuses an oversized
file by its size before reading it, and writes no output.

For scale, the native verifier candidates in the table above are 28,129,280 bytes (#1068 alone) and 15,011,840 bytes
(with #656), each with a `bin/gefi-zk-verifier` of about 12.27 MB. Both fit. A real `debian:bookworm-slim` runtime
rootfs does not.

### Read-only handoff for a real verifier image

These steps let the owner inventory a real verifier image reproducibly. They read the image and write only to a new
scratch directory. They change no Dockerfile, pin, workflow, licence or rights decision.

1. **Build at an exact revision `R`, with a host that has a Docker daemon.** This is an owner or release-path
   step.

   ```bash
   docker buildx build -f platform/infra/docker/Dockerfile.verifier --output type=oci,dest=verifier.oci.tar platform
   ```

   Unpack `verifier.oci.tar` into an empty directory, `layout/`.
2. **Inventory.** Run the collector against a new `--out` directory. It refuses an existing one.

   ```bash
   python3 platform/ci/container_inventory.py layout --source-revision R --image verifier \
     --dockerfile platform/infra/docker/Dockerfile.verifier --context platform --out "$SCRATCH/verifier-inventory"
   ```

   Do not pass `--allow-missing-notices`: the collector refuses it for any image name that does not end in
   `fixture` (exit 2, `missing_notice_allowance_not_for_real_images`). The images ship the notices that dpkg
   installs, so when any component's required notice is missing or empty the run writes its outputs and then
   exits 3 with `"status": "blocked"`, the `required_notice_unavailable` reason and the affected component ids.
   Treat exit 3 as a blocker; do not delete the finding.

   Pass `--context platform` from the checkout of `R`; the verifier image has no first-party component, but the
   collector requires the context for every real image.

   Running it again with `--check` must exit 0. Then record `image-binding.json`'s `manifestDigest` and
   `rootfsSha256`.
3. **Scan.**

   ```bash
   python3 platform/ci/scan_release.py "$SCRATCH/verifier-inventory/rootfs.tar" --output "$SCRATCH/scan.json"
   ```

   Expect `archive size limit` for a real runtime rootfs. That is the blocker recorded above, not a defect of the
   image.
4. **Compare the binary with the native candidate.** Compare the `usr/local/bin/gefi-zk-verifier` sha256 in
   `inventory.json` with the `bin/gefi-zk-verifier` entry of the native candidate that #1068's `package.py` builds
   at the same `R`.
   - Equal Rust versions (1.91.1, #1286) do not make them match: the builds differ in toolchain source and settings, and no equality has been observed.
   - Equality is what a join would require.
   - The Dockerfile change and the join stay with the owner.
5. **Findings to review.** In `license-evidence.json`, review:
   - `required_notice_unavailable`;
   - `package_file_replaced_by_later_layer`;
   - `first_party_copy_not_verbatim`, if any;
   - `software_license_not_declared` on every component.

   Each one is an owner decision, not something these tools resolve.
