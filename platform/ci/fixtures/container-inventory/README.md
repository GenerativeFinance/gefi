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
- **Owner decisions.** `softwareLicenseExpression` and `rightsDecisionId` are always `null`. DEP-5 `License:` names are
  recorded in `license-evidence.json` only as declared metadata. They are not a licence interpretation or a
  redistribution decision. Every component is therefore blocked until the owner decides.

`build_layout.py` writes a synthetic two-layer layout. That layout covers a gzip and an uncompressed layer, a whiteout,
an opaque directory, a symlink, a hardlink, a removed dpkg package and a package with no copyright file. `layout/`
and `expected/` are its committed output.

To regenerate the expected output, or to check it:

```bash
python3 ci/container_inventory.py ci/fixtures/container-inventory/layout --out ci/fixtures/container-inventory/expected \
  --source-revision ffffffffffffffffffffffffffffffffffffffff --image fixture \
  --dockerfile platform/ci/fixtures/container-inventory/build_layout.py --check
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

Regenerate with:

```bash
python3 ci/container_inventory.py ci/fixtures/container-inventory/quant/layout --out ci/fixtures/container-inventory/quant/expected \
  --source-revision ffffffffffffffffffffffffffffffffffffffff --image quant-fixture \
  --dockerfile platform/infra/docker/Dockerfile.quant --check
```

These tests cover the fixture:

- `ci/tests/test_container_inventory.py` covers digest binding, flattening, missing notices, the scanner and, for
  `quant/`, RECORD binding and deterministic output.
- `apps/api/src/container-inventory.test.ts` covers the TypeScript contract assessment of both fixtures.

## Not covered here

- **A real platform image.** For example, the `Dockerfile.verifier` image. It needs an OCI layout built on a host
  that has a Docker daemon, such as `docker buildx build --output type=oci,dest=image.tar`, at an exact source
  revision. That build was not available where this fixture was made.
- **The scanner's 32 MiB archive limit.** A full Debian-based rootfs is usually larger than this. Either that limit
  or the image itself has to change before a real image can be assessed.
- **Owner decisions.** Licence expressions, rights decisions and release approval stay with the owner.
