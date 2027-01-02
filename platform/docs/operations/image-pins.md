# Base-image digest pins (#1286)

Every base image in `platform/infra/docker/` is written as `name:tag@sha256:<digest>`. The builder resolves
the digest; the tag is there for readers. `platform/ci/tests/test_image_pins.py` fails on any tag-only `FROM`
or compose `image:`. It is collected by the existing `python-ci-tests` suite, so no CI file changes.

## Pins (resolved 14 December 2026; Python for the calculation image on 24 December; the runtime base and quant on 25 December)

| File | Tag | Digest (OCI image index) |
|---|---|---|
| `Dockerfile.api`, `Dockerfile.web` (build) | `node:24.22.3-bookworm-slim` | `sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530` |
| `Dockerfile.calculation` | `python:3.12-slim-bookworm` | `sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2` |
| `Dockerfile.quant` (build), `Dockerfile.api` (Python for the models) | `python:3.12-slim-trixie` | `sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76` |
| `Dockerfile.verifier` (builder) | `rust:1.91.1-bookworm` | `sha256:c1e5f19e773b7878c3f7a805dd00a495e747acbdc76fb2337a4ebf0418896b33` |
| `Dockerfile.api`, `Dockerfile.web`, `Dockerfile.quant`, `Dockerfile.verifier` (runtime files) | `python:3.12-slim-bookworm`, as for the calculation image | `sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2` |
| `docker-compose.yml` | `postgres:16-alpine` | `sha256:38fc304aa5b136f221507ef048367b45c83eb46f171b72bb944de128966a79d6` |

**The verifier builder.** It moves from the floating `rust:1-bookworm` to `rust:1.91.1-bookworm`. That is the version
`platform/rust-toolchain.toml` states, so the builder is pinned at a stated Rust version, as #1286 asks.

**The toolchain file.** The builder still does not copy `rust-toolchain.toml`. Moving it there stays with the native track.

**The runtime.** The four service images start from an empty image and hold 12 Ubuntu 26.04 packages: the C and C++ libraries, OpenSSL,
certificates, time zones and what they need. quant has one more, `libffi8`. The API also holds Python without pip, because it starts the models itself. There is no shell, package manager or Perl. To look inside a
running container, use `docker debug` or a second container in its namespaces; `docker exec ... sh` does not work.

- **What fixes the content.** `infra/docker/runtime-packages.txt` names each package file and its SHA-256, for amd64 and arm64.
  `infra/docker/runtime_files.py` downloads and unpacks them in a build stage and refuses other bytes. No maintainer script runs.
- **Where the digests come from.** Ubuntu's `resolute`, `resolute-updates` and `resolute-security` indexes of 26 December 2026. The
  signature of each release file was checked with Ubuntu's archive key, and each index against its release file.
- **Where the files come from.** `snapshot.ubuntu.com`, which keeps every version, then Ubuntu's archive.
- **Refreshing.** Until #970 decides on automation, a reviewed PR takes the current versions from the signed indexes, at least each month
  and whenever the scan reports a fixed package. `tests/test_runtime_files.py` keeps both architectures at the same versions.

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

## SBOM and scan

### SBOM

`platform/ci/image_sbom.py` converts the #92 inventory of a built image into a CycloneDX 1.6 JSON SBOM. The
inventory is `inventory.json` plus `image-binding.json`, from `container_inventory.py` on the image's OCI layout.

- **Why a converter.** #1286 allows a converter or a generator. A converter reuses the inventory's digest binding of every blob, and needs no second, unpinned generator.
- **What the SBOM is bound to.** The root component's version is the image manifest digest. Properties carry the config digest, the rootfs digest and the source revision.
- **Packages.** They get Debian or Ubuntu (the distribution the image states), PyPI and npm purls. No licence is stated, because that is a licence decision (#92).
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

What is left has no fix from Debian. In quant, 68 of the high findings are Kerberos libraries that the Python image brings.

### After the change of runtime base, 25 December 2026

Most of those findings were in packages that no service uses: Kerberos, SQLite, Perl, systemd, `dpkg` and the shell tools. All four
images moved to Google's distroless Debian 13 base, so the packages are absent, not ignored. Same scanner, database of 25 December, 19:14 UTC,
images built locally:

| Image | Critical | High | Severity not stated | Critical or high, with a fix |
|---|---|---|---|---|
| api | 0 | 1 | 0 | 0 |
| web | 0 | 1 | 0 | 0 |
| quant | 0 | 1 | 0 | 0 |
| verifier | 0 | 1 | 0 | 0 |

**The one advisory left was CVE-2026-146838 in `libc6`**, the C library, so removing packages could not help. The overflow is in converting
text to the CP1255 character set, which only the `yi_US` locale uses. No service does that. Debian 13 had no fix.

### After the change to Ubuntu packages, 26 December 2026

Ubuntu has fixed it in [`2.43-2ubuntu2.9`](https://ubuntu.com/security/CVE-2026-146838) for 26.04. No published Ubuntu image had that version yet, so
the images take the packages themselves. Same scanner, database of 26 December, 19:10 UTC, images built locally:

| Image | Critical | High | Medium | Critical or high, with a fix |
|---|---|---|---|---|
| api | 0 | 0 | 23 | 0 |
| web | 0 | 0 | 23 | 0 |
| quant | 0 | 0 | 23 | 0 |
| verifier | 0 | 0 | 23 | 0 |

- **Nothing was accepted or ignored.** The scan policy and `security/dispositions.json` are unchanged, and the owner's exception is no longer needed.
- **The 23 are 13 advisories** in OpenSSL, the C library and the C++ libraries, counted once for each package. Ubuntu has no fix for them yet.
- **The rating is Ubuntu's.** The scanner uses the distribution's own severity. AlmaLinux, Rocky and Oracle Linux rate four of the OpenSSL advisories
  (CVE-2026-35190, CVE-2026-84785, CVE-2026-88822 and CVE-2026-95690) high; Red Hat itself rates them low or medium. Two are in QUIC and one is
  in DTLS. `node` has its own OpenSSL inside the binary; Python uses the packaged one.

Python
modules that need the removed libraries (`sqlite3`, `lzma`, `bz2`, `curses`, `readline`, `dbm`) cannot be imported there. The service
uses none of them, and the build imports the service once to prove that.

The Debian and Python packages in each SBOM were compared with the scanner's own list and are the same. For Node, the scanner also
lists GeFi's own workspace packages, which the SBOM holds as first-party components. The SBOM does not list what is compiled into a
binary, such as the Go modules inside `esbuild`; the scan does.

## The database image of the container smoke test

`platform/scripts/docker-smoke.py` reads the digest that `docker-compose.yml` pins for `postgres:16-alpine` and pulls it from
the same three sources, twice at most, before it starts the stack. If all refuse, the job fails and says so. The base images of
the Dockerfiles still come from Docker Hub only.
