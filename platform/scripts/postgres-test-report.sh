#!/usr/bin/env bash
# Source this from the PostgreSQL fixture scripts after entering platform/.
run_suite() {
  local name=$1
  local test_file=$2
  shift 2
  local -a report=()
  if [[ -n "${GEFI_POSTGRES_REPORT_DIR:-}" ]]; then
    report=(--reporter=json "--outputFile.json=$GEFI_POSTGRES_REPORT_DIR/$name.json")
  fi
  # A database test may wait on purpose and run a real calculation, and two scripts share the machine, so Vitest's default of
  # 5 seconds stopped a test that had no fault. A script can give its own limit. Vitest accepts the option once only.
  local -a limit=(--testTimeout=30000)
  if [[ " $* " == *" --testTimeout="* ]]; then
    limit=()
  fi
  pnpm --filter @gefi/db exec vitest run "$test_file" "${limit[@]}" "$@" "${report[@]}"
}
