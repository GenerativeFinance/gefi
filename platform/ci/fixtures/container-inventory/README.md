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

These tests cover the fixture:

- `ci/tests/test_container_inventory.py` covers digest binding, flattening, missing notices and the scanner.
- `apps/api/src/container-inventory.test.ts` covers the TypeScript contract assessment.

## Not covered here

- **A real platform image.** For example, the `Dockerfile.verifier` image. It needs an OCI layout built on a host
  that has a Docker daemon, such as `docker buildx build --output type=oci,dest=image.tar`, at an exact source
  revision. That build was not available where this fixture was made.
- **The scanner's 32 MiB archive limit.** A full Debian-based rootfs is usually larger than this. Either that limit
  or the image itself has to change before a real image can be assessed.
- **Owner decisions.** Licence expressions, rights decisions and release approval stay with the owner.
