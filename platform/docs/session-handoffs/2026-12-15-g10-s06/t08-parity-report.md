# S06-T08 native workflow toolchain / runner / dependency parity (main 49803a89, read 15 Dec 2026)

Declared: platform/rust-toolchain.toml 1.91.1 | platform/.node-version 24.22.3 | platform/package.json packageManager pnpm@10.33.3
(engines node ^20.19.0 || >=22.12.0) | Cargo.lock per crate, `--locked` | platform/pnpm-lock.yaml, `--frozen-lockfile`.

| Item | platform-ci.yml (canonical) | admitted-native-artifact | durable-native-job | native-resource-limits | native-service-distribution | service-contracts | Local (this session) |
|---|---|---|---|---|---|---|---|
| Runner | ubuntu-24.04 | ubuntu-24.04 | ubuntu-24.04 | ubuntu-24.04 | ubuntu-24.04 | **ubuntu-latest (= ubuntu-26.04 on 15 Dec, per #1447)** | Ubuntu 24.04.5 container |
| Rust | 1.91.1 (genuine job: 1.85.1 from FZKML lock, by design) | 1.91.1 (`cargo +1.91.1`) | 1.91.1 | 1.91.1 (`--toolchain`) | 1.91.1 (`--toolchain`) | 1.91.1 | 1.91.1 via rust-toolchain.toml override (default stable 1.97.0) |
| Node | 24.22.3 | 24.22.3 | 24.22.3 | n/a | 24.22.3 | **"22" (floating)** | v22.23.5 |
| pnpm | 10.33.3 (action-setup) | 10.33.3 (corepack) | 10.33.3 (corepack) | n/a | 10.33.3 (corepack) | 10.33.3 | **10.28.0** |
| Python | 3.11.14 + 3.12.14 | **runner image python3 (unpinned; receipts say 3.12.3)** | 3.11.14 (setup-python) + image python3 | **runner image python3 (unpinned; receipts 3.12.3)** | **runner image /usr/bin/python3 (scanner passes it explicitly)** | **"3.12" (floating; 3.12.16 on 26.04)** | 3.13.18 default; 3.11/3.12 present |
| PostgreSQL | n/a (initdb clusters) | postgres:17.12 | postgres:17.12 | n/a | n/a | n/a | psql 16.15 |
| Other Postgres | platform-dependency-security.yml `postgres:16`; docker-compose `postgres:16-alpine@sha256` | | | | | | |
| Lockfiles | --locked / --frozen-lockfile | yes / yes (`--ignore-scripts`) | yes / yes | yes (run.py) | yes / yes | yes / yes | n/a |
| Actions | v7.x | **v4.x (checkout 4.2.2, setup-node 4.4.0, upload 4.6.2)** | **v4.x/v5.6.0** | **v4.x** | **v4.x** | v7.x | n/a |
| Images | Dockerfile.api/web node:24.22.3 (match); Dockerfile.verifier rust:1.91.1 (match); Dockerfile.quant python:3.12-slim (floating tag, digest-pinned) | | | | | | |

## Status of each gap
- Action versions in the four native workflows: owned by S02, **PR #1447** (moves them to v7.x, makes multi-version fail). Not duplicated.
- ubuntu-latest / node "22" / python "3.12" in service-contracts.yml (and other ubuntu-latest workflows): S02, #970 owner decision 3 and #968 decision 6 (#1446 notes them). Not duplicated.
- **Unpinned Python in native evidence producers** (admitted-native-artifact, native-resource-limits; native-service-distribution uses /usr/bin/python3 deliberately as the scanner interpreter): not tracked elsewhere. Handoff patch for S02:
  /tmp/claude-0/s/206289752821/scratchpad/g10s06/handoff-patches/g10s06-t08-toolchain-parity.patch (applies on #1447 head 15e5bff6; adds setup-python v7.1.0 with 3.12.14 before the Rust step in the two workflows). Owner decision: this changes the runtime recorded in new receipts (3.12.3 -> 3.12.14); retained receipts stay as recorded. native-service-distribution left alone because assess.mts is passed /usr/bin/python3 explicitly.
- PostgreSQL 17.12 (native) vs 16 (dependency-compatibility integration, demo compose): report only; no declared single version exists. Owner question for #971/#966.
- Local pnpm 10.28.0 vs declared 10.33.3: local-environment only; `corepack` would select 10.33.3 from packageManager.

## Check added (S06-T08 branch)
platform/ci/tests/test_native_toolchain_parity.py (python-ci-tests group, files only): Node/pnpm/Rust run-line/Python/runner/Postgres/lockfile parity of the four native workflows and platform-ci.yml against the declarations, plus Node/Rust Dockerfile tags. Passes on main, on #1447 and on #1446 workflow trees; scratch mutations of 5 workflow values each fail by name.
