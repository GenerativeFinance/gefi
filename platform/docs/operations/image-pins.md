# Base-image digest pins (#1286)

Every base image in `platform/infra/docker/` is written as `name:tag@sha256:<digest>`. The builder resolves
the digest; the tag is there for readers. `platform/ci/tests/test_image_pins.py` fails on any tag-only `FROM`
or compose `image:`. It is collected by the existing `python-ci-tests` suite, so no CI file changes.

## Pins (resolved 14 December 2026; Debian and Python on 24 December)

| File | Tag | Digest (OCI image index) |
|---|---|---|
| `Dockerfile.api`, `Dockerfile.web` (build) | `node:24.22.3-bookworm-slim` | `sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530` |
| `Dockerfile.calculation` | `python:3.12-slim-bookworm` | `sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2` |
| `Dockerfile.quant` | `python:3.12-slim-bookworm` | `sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2` |
| `Dockerfile.verifier` (builder) | `rust:1.91.1-bookworm` | `sha256:c1e5f19e773b7878c3f7a805dd00a495e747acbdc76fb2337a4ebf0418896b33` |
| `Dockerfile.api`, `Dockerfile.web`, `Dockerfile.verifier` (runtime) | `debian:bookworm-slim` | `sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c` |
| `docker-compose.yml` | `postgres:16-alpine` | `sha256:38fc304aa5b136f221507ef048367b45c83eb46f171b72bb944de128966a79d6` |

**The verifier builder.** It moves from the floating `rust:1-bookworm` to `rust:1.91.1-bookworm`. That is the version
`platform/rust-toolchain.toml` states, so the builder is pinned at a stated Rust version, as #1286 asks.

**The toolchain file.** The builder still does not copy `rust-toolchain.toml`. Moving it there stays with the native track.

## How each digest was verified

1. **Resolve.** Send an anonymous `HEAD` to `registry-1.docker.io/v2/library/<repo>/manifests/<tag>`, using a pull token from `auth.docker.io` and the OCI and Docker index media types. Record `Docker-Content-Digest`.
2. **Check the content.** Make a second request: `GET` the same manifest by that digest. Hash the body with SHA-256. Each body hashed to its digest.
3. **Check the platform.** Each index lists `linux/amd64`.

Only the index digest was verified. The layers were not pulled, because no Docker daemon is available here. A
container build of these Dockerfiles has not been observed yet. The first hosted `Platform / Containers` run on
the PR will be the first.

## Refreshing digests

- **Until #970 accepts a Docker ecosystem.** A reviewed PR refreshes the digests each month, using the same two steps, and the #1281 row records it.
- **The proposed Dependabot entry.** It is a `docker` entry for `/platform/infra/docker` in `.github/dependabot.yml`. It is not sent and not applied, because it needs #970's owner. `dependency_updates.py` and `tests/test_dependency_updates.py`, which are #970's files, would need to allow a second ecosystem:

  ```yaml
  - package-ecosystem: docker
    directory: /platform/infra/docker
    schedule:
      interval: monthly
  ```

## Not covered

Workflow service containers are test-only database containers, which #1286 puts out of scope:

- `postgres:16` in `platform-dependency-security.yml`;
- `postgres:17.12` in `durable-native-job.yml` and `admitted-native-artifact.yml`.

Pinning them changes workflows, which goes through S02 and #970.

## SBOM and scan

### SBOM

`platform/ci/image_sbom.py` converts the #92 inventory of a built image into a CycloneDX 1.6 JSON SBOM. The
inventory is `inventory.json` plus `image-binding.json`, from `container_inventory.py` on the image's OCI layout.

- **Why a converter.** #1286 allows a converter or a generator. A converter reuses the inventory's digest binding of every blob, and needs no second, unpinned generator.
- **What the SBOM is bound to.** The root component's version is the image manifest digest. Properties carry the config digest, the rootfs digest and the source revision.
- **Packages.** They get Debian, PyPI and npm purls. No licence is stated, because that is a licence decision (#92).
- **Schema.** It is validated against the CycloneDX 1.6.1 schema, which is vendored under `platform/ci/schemas/cyclonedx/` and pinned by SHA-256 (Apache-2.0, CycloneDX/specification tag `1.6.1`).

### Scan policy

`platform/ci/image_scan_policy.py` evaluates one `gefi.image-scan/v1` report against
`platform/security/dispositions.json`. It applies the owner's rule of 24 December 2026, recorded on #1281:

| Condition | Result |
|---|---|
| High or critical finding, or one of unstated severity, with a fix | fails, whether or not it has a disposition |
| The same, but the scanner says there is no fix yet | fails, unless a complete disposition accepts it for 90 days or less. The scan shows it as accepted |
| The same, in a release that no longer gets fixes, or without a stated fix status | fails |
| Expired, incomplete or longer disposition | fails |
| Report for another image digest or commit, or a scanner not pinned by digest | fails |
| Scanner unavailable or did not complete | `blocked`, never passed |
| Medium, low or negligible finding | reported; it does not fail the build, as in the JavaScript gate |

### Where it runs

`platform-docker.yml` runs `platform/ci/image_evidence.py` after the container smoke, on the api, web, quant and verifier images that
smoke built and tested. The `platform-images-<commit>` artifact, kept for 30 days, holds each image's SBOM, scan and inventory, and
`summary.json` with their digests and the image digest. The digest is that of the image as `docker save` exports it. No image is pushed
to a registry, so there is no registry digest to compare.

- **Scanner.** Trivy 0.76.2, pinned by image digest. In March 2026 a compromised account published malicious Trivy images 0.69.4 to
  0.69.6 ([GHSA-69fq-xp46-6x23](https://github.com/aquasecurity/trivy/security/advisories/GHSA-69fq-xp46-6x23)), so change the version
  and digest together, in a reviewed PR.
- **Network.** Only the vulnerability database download has one. The scans run without.
- **Not in Required.** The job is a separate check. Adding it to `Platform / Required` is a later decision (#971).

### First scan of the real images, 23 December 2026

The api, web and quant Dockerfiles were built locally. The verifier was built without its `apt-get` step, because Debian's package
server was not reachable. Database of 23 December, 19:14 UTC.

| Image | Critical | High | Severity not stated | Critical or high, with a fix | Without a fix |
|---|---|---|---|---|---|
| api | 4 | 128 | 10 | 119 | 13 |
| web | 3 | 99 | 10 | 89 | 13 |
| quant | 2 | 105 | 21 | 18 | 89 |
| verifier | 1 | 29 | 10 | 18 | 12 |

**All four fail the default rule.** Newer base images and packages remove the findings that have a fix. They cannot make the job pass:
Debian 12 has no fix for the rest, and marks one critical finding, CVE-2023-45853 in `zlib1g`, as one it will not fix. Debian 13 images
have no critical finding, but about 52 high ones without a fix. The owner decided on 24 December that a finding without a fix may be
accepted for a limited time. No finding has been accepted yet, so all four images still fail.

The first hosted run, on 24 December ([job](https://github.com/GenerativeFinance/gefi/actions/runs/51464237156/job/159037027614)), gave
the same counts for api and quant. The verifier, there with its `apt-get` step, had 1 critical and 108 high. The web image was not
inventoried, because the runner saves layers uncompressed and one of 912 MB was over the size limit, which has since been raised.

### After the updates of 24 December 2026

Every finding with a fix came from one of three places, and each is gone:

- **Older builds of the base images.** The Debian and Python digests are now the current ones. The current official Node image still
  has the old Debian packages, so the api and web images take only the `node` executable from it and run on the Debian image.
- **npm and pnpm.** They are needed to build and not to run, so the api and web images no longer hold them.
- **Development packages in the api image.** It installs production dependencies only. `tsx` starts the API, so it is now a
  production dependency.

The verifier no longer installs `curl`, which brought most of its findings; its health check uses bash. Same scanner and database
as above, on images built locally:

| Image | Critical | High | Severity not stated | Critical or high, with a fix |
|---|---|---|---|---|
| api | 1 | 11 | 10 | 0 |
| web | 1 | 11 | 10 | 0 |
| quant | 2 | 87 | 21 | 0 |
| verifier | 1 | 11 | 10 | 0 |

What is left has no fix from Debian, so it needs the owner's time-limited acceptance or a different base image. In quant, 68 of the
high findings are Kerberos libraries that the Python image brings.

The Debian and Python packages in each SBOM were compared with the scanner's own list and are the same. For Node, the scanner also
lists GeFi's own workspace packages, which the SBOM holds as first-party components. The SBOM does not list what is compiled into a
binary, such as the Go modules inside `esbuild`; the scan does.
