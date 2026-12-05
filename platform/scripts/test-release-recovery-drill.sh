#!/usr/bin/env bash
# Release recovery drill (#93) in a disposable PostgreSQL cluster. Run from a clean candidate checkout.
#
#   TEST_CASH_PYTHON=/usr/bin/python3 platform/scripts/test-release-recovery-drill.sh
#
# Prior release: GEFI_DRILL_PRIOR_REVISION (default 75e59a6, the last main commit before migrations 0020-0021),
# checked out as a temporary worktree and installed from the frozen lockfile. Its own cash suite writes the accepted
# result, receipt, review decisions and audit events, and later reads them back after recovery.
# PostgreSQL: a fresh initdb cluster from GEFI_DRILL_PG_BIN (default: the newest /usr/lib/postgresql/*/bin; as root,
# GEFI_DRILL_PG_OS_USER owns it), else a container matching the local pg_dump major version.
# Needs the prior revision in the local object store (fetch-depth 0, or fetch it first).
# Evidence: GEFI_DRILL_EVIDENCE_DIR (default: a temporary directory, printed). Everything else is removed on exit.
set -euo pipefail
cd "$(dirname "$0")/.."
platform=$(pwd)
source scripts/postgres-test-report.sh
: "${TEST_CASH_PYTHON:?set an absolute path to the reviewed Python interpreter}"
prior_revision=${GEFI_DRILL_PRIOR_REVISION:-75e59a60a5e5bd587b3ba882d9abf4968131f701}
evidence=${GEFI_DRILL_EVIDENCE_DIR:-$(mktemp -d)}
mkdir -p "$evidence"
export GEFI_POSTGRES_REPORT_DIR=${GEFI_POSTGRES_REPORT_DIR:-$evidence}
work=$(mktemp -d)
prior="$work/prior"
container="" pgdata="" pg_user=""
cleanup() {
  if [[ -n "$container" ]]; then docker rm -fv "$container" >/dev/null 2>&1 || true; fi
  if [[ -n "$pgdata" ]]; then
    if [[ -n "$pg_user" ]]; then runuser -u "$pg_user" -- "$pg_bin/pg_ctl" -D "$pgdata/data" -m immediate stop >/dev/null 2>&1 || true
    else "$pg_bin/pg_ctl" -D "$pgdata/data" -m immediate stop >/dev/null 2>&1 || true; fi
  fi
  git -C "$platform" worktree remove --force "$prior" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
if [[ -n "$(git status --porcelain)" ]]; then echo "commit the candidate before the drill" >&2; exit 1; fi
candidate=$(git rev-parse HEAD)

# Disposable cluster: a fresh initdb cluster when PostgreSQL server binaries exist (GitHub's ubuntu-24.04 image ships
# them), otherwise a container whose major version matches the local pg_dump/pg_restore the driver uses.
pg_bin=${GEFI_DRILL_PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)}
if [[ -n "$pg_bin" && -x "$pg_bin/initdb" ]]; then
  pgdata=$(mktemp -d)
  port=$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1])')
  as_pg=()
  if [[ $(id -u) == 0 ]]; then pg_user=${GEFI_DRILL_PG_OS_USER:?as root, set an unprivileged OS user to own the cluster}; chown "$pg_user" "$pgdata"; as_pg=(runuser -u "$pg_user" --); fi
  "${as_pg[@]}" "$pg_bin/initdb" -D "$pgdata/data" -U gefi --auth=trust >/dev/null
  "${as_pg[@]}" "$pg_bin/pg_ctl" -D "$pgdata/data" -l "$pgdata/log" -w \
    -o "-p $port -k $pgdata -c listen_addresses=127.0.0.1" start >/dev/null
  admin="postgres://gefi@127.0.0.1:$port/postgres"
  isolation="fresh initdb cluster (port $port), removed on exit"
elif docker info >/dev/null 2>&1 && command -v pg_dump >/dev/null; then
  pg_bin=$(dirname "$(command -v pg_dump)")
  major=$(pg_dump --version | sed -E 's/.* ([0-9]+)\..*/\1/')
  container="gefi-release-drill-$$"
  docker run -d --name "$container" -e POSTGRES_USER=gefi -e POSTGRES_PASSWORD=fixture-only -e POSTGRES_DB=postgres \
    -p 127.0.0.1::5432 "postgres:$major" >/dev/null
  for _ in $(seq 1 60); do docker exec "$container" pg_isready -U gefi -h 127.0.0.1 >/dev/null 2>&1 && break; sleep 1; done
  port=$(docker port "$container" 5432/tcp | sed 's/.*://')
  admin="postgres://gefi:fixture-only@127.0.0.1:$port/postgres"
  isolation="postgres:$major container, removed on exit"
else
  echo "need PostgreSQL server binaries (initdb) or a Docker daemon plus pg_dump/pg_restore" >&2; exit 1
fi
target=release-validation-drill
url="${admin%/postgres}/$target"
"$pg_bin/psql" "$admin" -qc "create database \"$target\""

git -C "$platform" worktree add -q --detach "$prior" "$prior_revision"
(cd "$prior/platform" && pnpm install --frozen-lockfile --prefer-offline >"$evidence/prior-install.txt" 2>&1)
{
  echo "candidate $candidate"; echo "prior $prior_revision"; echo "isolation $isolation"
  "$pg_bin/postgres" --version; node --version; "$TEST_CASH_PYTHON" --version
} >"$evidence/execution.txt"

export DRILL_ADMIN_URL="$admin" DRILL_TARGET="$target" DRILL_DIR="$evidence" DRILL_PG_BIN="$pg_bin" \
  DRILL_PRIOR_MIGRATIONS="$prior/platform/packages/db/drizzle" TEST_CASH_PYTHON
restored_reads="reopens an approved review|returns identical bytes|reopens the current runway activation"
prior_gate() {
  (cd "$prior/platform" && U="$url" pnpm --filter @gefi/api exec node --import tsx --input-type=module -e \
    "import {assertPostgresMigrations} from '$prior/platform/packages/db/src/migration-state.ts'; await assertPostgresMigrations(process.env.U); console.log('prior startup gate: passed')")
}

# 1. Prior release writes the accepted result, receipt, review and audit history.
(cd "$prior/platform" && TEST_CASH_DATABASE_URL="$url" run_suite drill-1-prior-seed tests/cash-runs.test.ts --reporter=verbose)
prior_gate | tee -a "$evidence/execution.txt"
# 2. Candidate rollout fails under the controlled configuration fault; documented recovery restores the prior state.
DRILL_PHASE=rollout run_suite drill-2-rollout-and-recovery tests/release-recovery-drill.integration.ts --config vitest.release-drill.config.ts --reporter=verbose
# 3. The prior release starts against the recovered database and reads its own result back.
prior_gate | tee -a "$evidence/execution.txt"
(cd "$prior/platform" && TEST_CASH_RESTORED=1 TEST_CASH_DATABASE_URL="$url" run_suite drill-3-prior-read tests/cash-runs.test.ts \
  --reporter=verbose -t "$restored_reads")
DRILL_PHASE=prior-read run_suite drill-3b-prior-read-effects tests/release-recovery-drill.integration.ts --config vitest.release-drill.config.ts --reporter=verbose
# 4. Candidate rolls forward with its approved configuration and reads the original result through its service.
DRILL_PHASE=rollforward run_suite drill-4-rollforward tests/release-recovery-drill.integration.ts --config vitest.release-drill.config.ts --reporter=verbose
TEST_CASH_RESTORED=1 TEST_CASH_DATABASE_URL="$url" run_suite drill-5-candidate-read tests/cash-runs.test.ts --reporter=verbose -t "$restored_reads"
DRILL_PHASE=final run_suite drill-6-audit-continuity tests/release-recovery-drill.integration.ts --config vitest.release-drill.config.ts --reporter=verbose
rm -f "$evidence"/*.dump
echo "drill passed; evidence in $evidence"
