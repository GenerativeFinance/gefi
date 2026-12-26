# Base-image digest pins (#1286)

Every base image in `platform/infra/docker/` is written as `name:tag@sha256:<digest>`. The builder resolves
the digest; the tag is there for readers. `platform/ci/tests/test_image_pins.py` fails on any tag-only `FROM`
or compose `image:`. It is collected by the existing `python-ci-tests` suite, so no CI file changes.

## Pins (resolved 14 December 2026)

| File | Tag | Digest (OCI image index) |
|---|---|---|
| `Dockerfile.api`, `Dockerfile.web` | `node:24.22.3-bookworm-slim` | `sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530` |
| `Dockerfile.calculation` | `python:3.12-slim-bookworm` | `sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64` |
| `Dockerfile.quant` | `python:3.12-slim-bookworm` | `sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64` |
| `Dockerfile.verifier` (builder) | `rust:1.91.1-bookworm` | `sha256:c1e5f19e773b7878c3f7a805dd00a495e747acbdc76fb2337a4ebf0418896b33` |
| `Dockerfile.verifier` (runtime) | `debian:bookworm-slim` | `sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e` |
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

## The PostgreSQL 17 test image

`Platform / TypeScript` fetches `postgres:17` once, by digest, with `platform/ci/fetch-postgres-image.sh`. It tries Docker Hub, then the AWS mirror of Docker's official images, then Google's Artifact Registry public Docker Hub cache (`mirror.gcr.io`), in two rounds. Each pull has a 90-second deadline (with a five-second forced termination grace period), leaving time for the required database tests. The same digest is required from every source; Google's cache is best-effort and may evict images. On 24 December 2026 both served it for the `17` tag. Refresh it with the monthly pins: resolve the tag as above and change the digest in the script. That change starts `postgres-image-fallback.yml`, which simulates refused pull requests for Docker Hub, then for both Docker Hub and ECR, at the CLI boundary on separate hosted runners. Non-refused pulls use the real Docker daemon; it checks the digest and starts the database. The test does not claim that a real network outage was induced. If all three registries are unavailable, CI remains blocked rather than skipping database tests. A repository-controlled, digest-preserving mirror is the longer-term availability solution.

## SBOM and scan policy (prepared, not wired)

### SBOM

`platform/ci/image_sbom.py` converts the #92 inventory of a built image into a CycloneDX 1.6 JSON SBOM. The
inventory is `inventory.json` plus `image-binding.json`, from `container_inventory.py` on the image's OCI layout.

- **Why a converter.** #1286 allows a converter or a generator. A converter reuses the inventory's digest binding of every blob, and needs no second, unpinned generator.
- **What the SBOM is bound to.** The root component's version is the image manifest digest. Properties carry the config digest, the rootfs digest and the source revision.
- **Packages.** They get Debian, PyPI and npm purls. No licence is stated, because that is a licence decision (#92).
- **Schema.** It is validated against the CycloneDX 1.6.1 schema, which is vendored under `platform/ci/schemas/cyclonedx/` and pinned by SHA-256 (Apache-2.0, CycloneDX/specification tag `1.6.1`).

### Scan policy

`platform/ci/image_scan_policy.py` evaluates one `gefi.image-scan/v1` report against
`platform/security/dispositions.json`. It applies #1286's default until #1281 records another rule:

| Condition | Result |
|---|---|
| High or critical finding | fails, whether or not it has a disposition |
| Expired or incomplete disposition | fails |
| Severity unknown | fails |
| Report for another image digest or commit, or a scanner not pinned by digest | fails |
| Scanner unavailable or did not complete | `blocked`, never passed |
| Medium, low or negligible finding | reported; it does not fail the build, as in the JavaScript gate |

### Not done yet

These steps need `platform-docker.yml`, which the #971 order holds (#1159, merged on 14 December 2026; then #970, then #1286, both open on 15 December 2026):

- running the OCI export, inventory, SBOM and a pinned scanner for each built image in the workflow;
- uploading the results named with the commit and the image digest.

The choice of scanner and its pinned checksum go with that change. No SBOM of a real built image and no real
scan exist yet. Each image row stays `not_run`.
