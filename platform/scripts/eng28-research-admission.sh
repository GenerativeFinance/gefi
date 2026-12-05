#!/usr/bin/env bash
# The registered ENG-28 study (#87), reproduced end to end:
#   1. regenerate the synthetic population from its pinned inputs (evaluation/eng28_handoff.py, #426);
#   2. check that the committed handoff files are unchanged and the records file has the pinned bytes;
#   3. admit it as a project-scoped durable snapshot on PostgreSQL (admitGeneratedSnapshot, #433);
#   4. admit the study against that snapshot (#432) and refuse each altered case.
# Usage: bash scripts/eng28-research-admission.sh [output directory]   (default: ci-results/eng28-research)
# Uses TEST_ENG28_DATABASE_URL when set (an empty database); otherwise starts postgres:17 in Docker.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh
out=$(mkdir -p "${1:-ci-results/eng28-research}" && cd "${1:-ci-results/eng28-research}" && pwd)
started=$(date +%s)

PYTHONPATH=evaluation:services/quant-engine python3 evaluation/eng28_handoff.py > "$out/handoff-summary.json"
git diff --exit-code -- evaluation/results/eng28/handoff
generated=$(date +%s)

if [[ -z "${TEST_ENG28_DATABASE_URL:-}" ]]; then
  fixture="gefi-eng28-research-$$"
  trap 'docker rm -fv "$fixture" >/dev/null 2>&1 || true' EXIT
  docker run -d --name "$fixture" -e POSTGRES_USER=gefi -e POSTGRES_PASSWORD=fixture-only \
    -e POSTGRES_DB=gefi_eng28 -p 127.0.0.1::5432 postgres:17 >/dev/null
  for _ in $(seq 1 60); do
    if docker exec "$fixture" pg_isready -U gefi -h 127.0.0.1 >/dev/null; then break; fi
    sleep 1
  done
  docker exec "$fixture" pg_isready -U gefi -h 127.0.0.1
  TEST_ENG28_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:$(docker port "$fixture" 5432/tcp | sed 's/.*://')/gefi_eng28"
fi
GEFI_POSTGRES_REPORT_DIR=${GEFI_POSTGRES_REPORT_DIR:-$out} TEST_ENG28_DATABASE_URL=$TEST_ENG28_DATABASE_URL \
  ENG28_HANDOFF_ROOT=$PWD ENG28_OUT=$out run_suite postgres-eng28-research tests/eng28-research-admission.integration.ts --config vitest.eng28.config.ts \
  --reporter=verbose --hookTimeout=60000 --testTimeout=120000
finished=$(date +%s)
python3 - "$out" "$started" "$generated" "$finished" <<'PY'
import json, os, sys
out, started, generated, finished = sys.argv[1], *map(int, sys.argv[2:])
files = {os.path.relpath(os.path.join(d, f), out): os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(out) for f in fs}
json.dump({"seconds": {"regenerate": generated - started, "admit": finished - generated, "total": finished - started},
           "artifactBytes": sum(files.values()), "files": dict(sorted(files.items()))}, open(f"{out}/cost.json", "w"), indent=1)
PY
cat "$out/cost.json"
# The identities and refusals, in the log as well as the artifact.
python3 - "$out" <<'PY'
import json, pathlib, sys
out = pathlib.Path(sys.argv[1])
report = json.loads((out / "eng28-admission.json").read_text())
binding = json.loads((out / "generated-snapshot-binding.json").read_text())
print(json.dumps({"status": report["status"], "resultId": report["resultId"], "manifestId": report["manifestId"],
                  "snapshot": report["snapshot"], "counts": report["split"]["counts"], "metrics": [[m["id"], m["value"], m.get("interval")] for m in report["metrics"]],
                  "retained": [[a["id"], a["registeredStatus"]] for a in report["retainedAttempts"]],
                  "bindingDigest": binding["bindingDigest"], "platformSnapshotDigest": binding["platform"]["snapshotDigest"],
                  "policyDigest": binding["platform"]["policyDigest"],
                  "refusals": {p.stem: json.loads(p.read_text())["reason"] for p in sorted((out / "refusals").glob("*.json"))}}, indent=1))
PY
