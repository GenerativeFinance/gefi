# Base-image digest pins (#1286)

Every base image in `platform/infra/docker/` is written as `name:tag@sha256:<digest>`. The builder resolves
the digest; the tag is there for readers. `platform/ci/tests/test_image_pins.py` fails on any tag-only `FROM`
or compose `image:`. It is collected by the existing `python-ci-tests` suite, so no CI file changes.

## Pins (resolved 14 December 2026)

| File | Tag | Digest (OCI image index) |
|---|---|---|
| `Dockerfile.api`, `Dockerfile.web` | `node:24.22.3-bookworm-slim` | `sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530` |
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
