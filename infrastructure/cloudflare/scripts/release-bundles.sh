#!/usr/bin/env bash
# #93 row 6: build each Worker's dry-run bundle once per environment and bind the exact bytes into a release manifest.
#
#   release-bundles.sh build  OUT SOURCE_SHA RUN_ID RUN_ATTEMPT
#   release-bundles.sh verify OUT SOURCE_SHA RUN_ID
#
# `build` writes OUT/<env>/bundles/<component>/ (wrangler's --dry-run output), OUT/<env>/configs/<component>/wrangler.jsonc
# (the file `wrangler deploy --env` reads) and OUT/<env>/release-manifest.json from platform/ci/cloudflare_release.py,
# then verifies them. `verify` re-checks a downloaded copy: the manifest is intact, names this SHA and run, and every
# bundle and config is the bytes it records. Nothing here deploys, reads secrets or needs an environment.
# Run from infrastructure/cloudflare after `pnpm install --frozen-lockfile`.
set -euo pipefail

mode=${1:?build or verify}
out=${2:?output directory}
source_sha=${3:?source SHA}
run_id=${4:?run id}
helper="$(cd "$(dirname "$0")/../../.." && pwd)/platform/ci/cloudflare_release.py"
export WRANGLER_SEND_METRICS=false

# component:worker-directory:wrangler-env, in the deploy job's order (cloudflare_release.COMPONENTS).
components() {
  case "$1" in
    staging) echo "auth:auth:staging compliance:compliance:staging api:api:staging" ;;
    prod) echo "auth:auth:prod compliance:compliance:prod api-eu:api:eu api-us:api:us api:api:prod" ;;
    *) echo "unknown environment $1" >&2; return 1 ;;
  esac
}

build() {
  local run_attempt=${1:?run attempt} wrangler env spec component directory target bundle config worker
  wrangler=$(cd workers/auth && pnpm exec wrangler --version | tail -n 1)
  rm -rf "$out"
  for env in staging prod; do
    local args=()
    for spec in $(components "$env"); do
      IFS=: read -r component directory target <<<"$spec"
      bundle="$out/$env/bundles/$component"
      config="$out/$env/configs/$component/wrangler.jsonc"
      (cd "workers/$directory" && pnpm exec wrangler deploy --dry-run --env "$target" --outdir "$bundle" >/dev/null)
      # wrangler names the Worker it built for this environment in the bundle's README.
      worker=$(sed -n 's/.*for the worker "\([^"]*\)".*/\1/p' "$bundle/README.md")
      [ -n "$worker" ] || { echo "no Worker name in $bundle/README.md" >&2; return 1; }
      mkdir -p "$(dirname "$config")"
      cp "workers/$directory/wrangler.jsonc" "$config"
      args+=(--component "$component=$worker,$bundle,$config")
      if [ -d "workers/$directory/migrations" ]; then
        args+=(--database "$worker/DB=workers/$directory/migrations")
      fi
    done
    python3 "$helper" manifest --source-sha "$source_sha" --run-id "$run_id" --run-attempt "$run_attempt" \
      --environment "$env" --wrangler "$wrangler" "${args[@]}" --output "$out/$env/release-manifest.json"
  done
  verify
}

verify() {
  local env spec component worker
  for env in staging prod; do
    local args=()
    for spec in $(components "$env"); do
      component=${spec%%:*}
      worker=$(python3 -c 'import json, sys
manifest = json.load(open(sys.argv[1]))
print(next(item["worker"] for item in manifest["components"] if item["component"] == sys.argv[2]))' \
        "$out/$env/release-manifest.json" "$component")
      args+=(--component "$component=$worker,$out/$env/bundles/$component,$out/$env/configs/$component/wrangler.jsonc")
    done
    python3 "$helper" verify --manifest "$out/$env/release-manifest.json" --source-sha "$source_sha" --run-id "$run_id" "${args[@]}"
  done
}

case "$mode" in
  build) build "${5:-}" ;;
  verify) verify ;;
  *) echo "unknown mode $mode" >&2; exit 2 ;;
esac
