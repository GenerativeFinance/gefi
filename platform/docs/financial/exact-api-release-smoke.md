# Exact canonical API container smoke

Refs #93. Run this read-only probe from an authorized operator host with the
Docker context for the intended target. Supply the **full container ID** and
the **platform-specific repository image digest and Git revision from the
approved release inventory**. Container tags and Git branch names are mutable.

```sh
python3 platform/scripts/release-api-smoke.py \
  --container "$GEFI_RUNNING_CONTAINER_ID" \
  --image "$GEFI_APPROVED_IMAGE_REFERENCE" \
  --revision "$GEFI_APPROVED_SOURCE_REVISION" \
  --output /tmp/gefi-api-smoke.json
```

The image reference has the form `registry/repository@sha256:<hex>`. The
image must carry `org.opencontainers.image.revision`. The probe reads the
running container's image ID and finds the expected repository digest and
revision in that image. It compares entrypoint, command and working directory,
and refuses mounts or writable-layer changes over the canonical `/app`
tree. It executes a single bounded loopback `GET /ready` inside that exact
container, then checks that the container identity and application tree still
match. Use `--port` only if the API is listening on another internal port.
The observation trusts the operator's Docker daemon and does not perform a
remote attestation of that host or its live process memory.

The CLI exits `0` for a passed smoke, `1` for observed identity, integrity
or readiness failure, and `2` when Docker cannot supply an observation.
It reserves a new JSON file per attempt. The report keeps deployment action,
publication and financial-use approval as `not_run`. It records no Docker
environment variables, raw readiness response or command stderr.

Passing readiness requires the canonical API, a successful HTTP 200 response,
explicit production readiness, PostgreSQL storage and readiness, and a
verification state without a simulation fallback. The current API reports
`productionReady: false` even with durable storage, so its demo deployment
fails this check. This probe supplies a host-local observation for a release
reviewer. The approved release broker still has to bind that observation to
the approved configuration, environment, release plan and immutable artifact.

## Validation

```sh
cd platform
python3 -m unittest discover -s ci/tests -p 'test_release_api_smoke.py'
```

The tests apply controlled Docker observations and cover wrong image identities,
application overlays and file changes, restarted instances, incorrect service
identity, demo and storage fallbacks, PostgreSQL outages, and missing Docker.
The existing Canonical platform CI Python suite discovers these tests.

In local validation, the probe's HTTP code read the candidate's actual Hono
API on loopback. The API returned HTTP 200 with demo mode, memory storage and
simulated verification. The release criterion returned
`production_readiness_unavailable`. The Docker CLI was absent on that host,
so the full operator command recorded exit 2 (`docker_cli_unavailable`).
Container cases use controlled Docker responses. A qualified deployed API
image is still needed for positive deployment evidence.

Docker interfaces used by the probe are
[container inspect](https://docs.docker.com/reference/cli/docker/container/inspect/),
[image inspect](https://docs.docker.com/reference/cli/docker/image/inspect/),
[container diff](https://docs.docker.com/reference/cli/docker/container/diff/),
and [container exec](https://docs.docker.com/reference/cli/docker/container/exec/).
