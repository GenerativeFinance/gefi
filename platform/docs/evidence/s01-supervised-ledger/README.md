# Linux worker and conditional privacy ledger

The observed run combines native service source
`65f879d0c08441697123ab131e816decd94b20a4`, the Session 01 worker/ledger seam
`45a1bc39396675f400ac6063d3a1e5701a42f55c`, and accountant source
`e780ab03b6529726d7cb94a582537706f6f9591e`. Build the normal worker and the
resource-conformance fixture/driver with the exact Rust 1.91.1 commands from
the [native job workflow](https://github.com/GenerativeFinance/gefi/blob/65f879d0c08441697123ab131e816decd94b20a4/.github/workflows/durable-native-job.yml).
Use a fresh disposable PostgreSQL 17.12 database named
`gefi_durable_native_test` on loopback and the pinned CPython 3.11.14
accountant environment. Set the existing `TEST_ACCOUNTANT_PYTHON`,
`TEST_ACCOUNTANT_ROOT`, `TEST_ACCOUNTANT_SOURCE_REVISION` and
`GEFI_DURABLE_NATIVE_DATABASE` fixture settings.

Apply the retained patch to a scratch copy of the native composition fixture
and run it with the approved owner checkout. The native binaries remain
byte-identical to the upstream worker gate.

```sh
cp "$native_source/platform/services/zk-verifier/job-conformance/compose.mts" "$scratch/compose.mts"
patch "$scratch/compose.mts" < native-ledger-composition.patch
export GEFI_NATIVE_CONTRACT_FIXTURES="$native_source/platform/contracts/v2/fixtures.json"
node --import "$owner_source/platform/apps/api/node_modules/tsx/dist/loader.mjs" \
  "$scratch/compose.mts" "$owner_source" "$driver" "$normal" "$genuine_work_fixture" "$out" \
  65f879d0c08441697123ab131e816decd94b20a4
```

The owner fixture first commits a real pinned-accountant reservation for
public synthetic sample bytes. The trusted planner binds it to the lease job
and run. It records possible exposure at the simulated dispatch boundary
using the real ledger, before native work. The fixture exercises lease
authority loss, killed-child wait/reap and subsequent attempts, then verifies
the original exposure ID and sole reservation/possible events in PostgreSQL.
Production private release still requires an approved sampler and authorized
transport. The exercised proof is scoped to the numeric statement.
