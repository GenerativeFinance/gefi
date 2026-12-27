#!/usr/bin/env bash
# Put the PostgreSQL 17 test image on this runner before any suite starts it as `postgres:17` (#1216).
# Docker Hub sometimes refuses a hosted runner, which failed every database suite of an unrelated change. The image is
# fetched by digest, so all configured sources must return the same bytes. Google’s Artifact Registry cache is best-effort.
set -euo pipefail
digest="sha256:00bac32e99d4924150fa2a55aa5ae7ef0cea493b04f9484af55219ca20152a57" # postgres:17, resolved 24 December 2026
for wait in 0 5; do
  sleep "${POSTGRES_IMAGE_WAIT:-$wait}"
  for source in docker.io/library/postgres public.ecr.aws/docker/library/postgres mirror.gcr.io/library/postgres; do
    if timeout --kill-after=5 90 docker pull --quiet "$source@$digest"; then
      docker tag "$source@$digest" postgres:17
      echo "postgres:17 is $digest from $source"
      exit 0
    fi
    echo "could not fetch the PostgreSQL image from $source" >&2
  done
done
echo "::error title=PostgreSQL test image unavailable::Docker Hub and both external mirrors refused $digest. No database suite can run. This is not a test failure." >&2
exit 1
