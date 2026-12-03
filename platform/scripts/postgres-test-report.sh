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
  pnpm --filter @gefi/db exec vitest run "$test_file" "$@" "${report[@]}"
}
