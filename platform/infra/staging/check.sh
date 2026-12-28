#!/usr/bin/env bash
# Every check that needs no credentials. `check.sh --self-test` also breaks a copy in several ways and expects a refusal.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
export CHECKPOINT_DISABLE=1 TF_IN_AUTOMATION=1

check() {
  terraform fmt -check -recursive -no-color &&
    terraform init -backend=false -input=false -lockfile=readonly -no-color >/dev/null &&
    terraform validate -no-color &&
    terraform test -no-color &&
    node --check start-api.mjs
}

if [ "${1:-}" != "--self-test" ]; then check; exit; fi

scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
broken=0
while IFS='|' read -r name file from to; do
  copy="$scratch/$name"
  mkdir "$copy"
  cp -R . "$copy"
  FROM="$from" TO="$to" python3 - "$copy/$file" <<'PY'
import os, sys
text = open(sys.argv[1]).read()
if text.count(os.environ["FROM"]) != 1:
    sys.exit(f"self-test no longer matches: {os.environ['FROM']}")
open(sys.argv[1], "w").write(text.replace(os.environ["FROM"], os.environ["TO"]))
PY
  if (cd "$copy" && check) >"$scratch/$name.log" 2>&1; then
    echo "NOT CAUGHT: $name"; broken=1
  else
    echo "refused: $name: $(sed 's/^[^A-Za-z]*//' "$scratch/$name.log" | grep -E '^(Error: [^T]|(The|Everything|Every|Temporary|Backups|Only|Each) )' | head -n 1)"
  fi
done <<'CASES'
syntax|main.tf|format        = "DOCKER"|format        = 
public-database|database.tf|ipv4_enabled    = false|ipv4_enabled    = true
unencrypted-database|database.tf|ENCRYPTED_ONLY|ALLOW_UNENCRYPTED_AND_ENCRYPTED
no-recovery|database.tf|point_in_time_recovery_enabled = true|point_in_time_recovery_enabled = false
open-egress|network.tf|ranges = null, hosts = [var.auth_host]|ranges = ["0.0.0.0/0"], hosts = null
demo-api|runtime.tf|GEFI_MODE                  = "staging"|GEFI_MODE                  = "demo"
wider-secret|secrets.tf|DATABASE_URL_ADMIN    = "setup"|DATABASE_URL_ADMIN    = "runtime"
no-approval|access.tf|approvals_needed = 1|approvals_needed = 0
long-access|access.tf|"${each.value.seconds}s"|"86400s"
CASES
exit "$broken"
