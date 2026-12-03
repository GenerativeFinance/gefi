# Session 01 operational integration evidence

Foundation head `e9fd08d32ce14f9acae44b7482af06768a5c0f67` integrates
main `602281bc`. Authentication is already on main through PR #316.
The foundation preserves the accepted SQL migrations `0000` through `0014`.
The upstream implementation order is:

| Foundation migration | Integration |
| --- | --- |
| `0000–0002` | Persistence, #284 |
| `0003` | Authentication, #289 and main promotion #316 |
| `0004` | Signed contributions, #294 |
| `0005` | Validated tools and immutable artifact state, #295 |
| `0006` | Durable round acceptance, #296 |
| `0007–0008` | Governance and canonical billing foundations |
| `0009` | Genuine verifier admission, #299 |
| `0010` | Durable privacy ledger, #305 |
| `0011` | Immutable manifests, #300 |
| `0012` | Durable experiment evidence, #301 |
| `0013` | Registry/model versions, #302 |
| `0014` | Durable jobs, #307 |

The implementation parents of the published #295, #301, and #302 merge
wrappers are already ancestors of #322. Independently merging each wrapper
into the tested foundation produces its exact tree `05bbe153`.

The shared job contract resolution matches the reviewed Session 02 source
adopted by #311. Run the foundation checks with:

```sh
pnpm -C platform --filter @gefi/schemas exec vitest run src/domain/jobs.test.ts
pnpm -C platform --filter @gefi/api exec vitest run --exclude src/zk-verifier.integration.test.ts
pnpm -C platform --filter @gefi/api exec tsc --noEmit
pnpm -C platform --filter @gefi/db exec tsc --noEmit -p tsconfig.integration.json
bash platform/scripts/test-persistence.sh
bash platform/scripts/test-run-manifests.sh
```

With PostgreSQL 17.12 and Node 24.22.3, foundation verification passed
eight shared job checks, 56 API tests, both typechecks, and the disposable
persistence and manifest/worker gates with backup and restore phases.

| Migration | Scope |
| --- | --- |
| `0015` | Exact cash run identities and receipts |
| `0016` | Dataset rights and correction lineage |
| `0017` | Project, provider, and admitted cash context authority |
| `0018` | Replay attempts and immutable terminal outcomes |

The exact composed source `f9664adf5f290389298cb8283e41c5b22d8d934e` passed a
PostgreSQL migration upgrade from `0014` to `0018`. All 15 prior migration
hashes and a pre-upgrade tenant row were retained. On composed source
`f8d29a84153a423cf0ceae0380563417a9473943`, both TypeScript checks, 56 API tests,
`test-cash-runs.sh` (four live and one restored), and `test-dataset-rights.sh`
(three live) passed. The later composition changed only the native owner
implementation/tests and model-registry test coverage. On `f9664adf`,
`test-run-manifests.sh` passed nine live and one restored test, and
`test-privacy-ledger.sh` passed 13 live and one restored test with the
pinned e780ab03 accountant. The first parallel privacy run reached a
test-level deadline. The sequential rerun passed. The scoped governance
fixture passed 17 live tests and one restore test on `f9664adf`.

See [cash API and browser transport](../../financial/cash-api.md),
[project evidence](../../financial/project-evidence.md),
[model versions](../../financial/model-capabilities.md),
[replay](../../financial/cash-replay.md), and
[the Linux and ledger composition](../s01-supervised-ledger/README.md).
