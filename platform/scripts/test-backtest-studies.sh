#!/usr/bin/env bash
# #1548: project backtests through the API, on a disposable loopback server that the suite crashes and restarts once.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh

pg_bin=${GEFI_BACKTEST_STUDIES_PG_BIN:-$(pg_config --bindir 2>/dev/null || true)}
if [[ -z "${GEFI_BACKTEST_STUDIES_PG_BIN:-}" && ! -x "$pg_bin/initdb" ]]; then
  pg_bin=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
fi
if [[ ! -x "$pg_bin/initdb" || ! -x "$pg_bin/pg_ctl" ]]; then
  echo "need PostgreSQL server binaries (initdb and pg_ctl) in $pg_bin" >&2
  exit 1
fi

fixture=$(mktemp -d /tmp/gefi-backtest-studies-ci.XXXXXX)
cleanup() {
  local status=$?
  if [[ "$status" != 0 && -f "$fixture/postgres.log" ]]; then tail -40 "$fixture/postgres.log" >&2; fi
  "$pg_bin/pg_ctl" -D "$fixture/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$fixture"
}
trap cleanup EXIT

port=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
"$pg_bin/initdb" -D "$fixture/data" -U gefi --auth-local=reject --auth-host=trust >/dev/null
"$pg_bin/pg_ctl" -D "$fixture/data" -l "$fixture/postgres.log" -o "-c listen_addresses=127.0.0.1 -c unix_socket_directories='' -p $port" -w start
# "immediate" stops the server without a checkpoint, so committed records must come back from the write-ahead log.
cat >"$fixture/restart" <<RESTART
#!/usr/bin/env bash
exec "$pg_bin/pg_ctl" -D "$fixture/data" -m immediate -l "$fixture/postgres.log" -w restart >/dev/null
RESTART
chmod +x "$fixture/restart"

export TEST_BACKTEST_STUDIES_DATABASE_URL="postgresql://gefi@127.0.0.1:$port/postgres" TEST_BACKTEST_STUDIES_RESTART="$fixture/restart"
run_suite postgres-backtest-studies tests/backtest-studies.test.ts
